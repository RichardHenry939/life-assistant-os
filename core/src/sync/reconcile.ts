// Phần gộp phải tính lại SAU khi hợp sổ: phiên tập trung chồng giờ giữa hai máy, dòng ví thừa bị revoke,
// số dư = tổng sổ cái, phiên đang chạy ở máy khác. Hàm thuần của SyncState đã gộp: cùng sổ thì cùng kết quả.

import { applyOp, liveRows, type Json, type JsonObject, type Op, type SyncState } from './merge.ts';
import { instantOf } from '../time/instant.ts';

export interface SessionRow {
  id: string;
  type: 'focus' | 'fun';
  start: string; // ISO 8601 có múi giờ
  end: string;
  focus_min: number;
  blocks: number;
  cut: number; // số phút bị cắt khi gộp
  device: string;
  [k: string]: Json;
}

export interface LedgerRow {
  id: string;
  at: string;
  kind: 'focus' | 'deadline' | 'fun' | 'revoke';
  min: number; // luôn >= 0; dấu do `kind` quyết định (xem signedMin)
  ref: string | null; // revoke: id dòng bị thu hồi
  note: string;
  device: string;
}

/** Hàm đếm khối của một phiên sau khi bị cắt; luật khối thuộc ví nên lõi đồng bộ nhận vào, không tự định nghĩa. */
export type BlocksOf = (s: SessionRow) => number;

function ms(iso: string): number {
  const t = instantOf(iso); // chỉ đọc chuỗi, không đọc đồng hồ hệ thống; thiếu múi giờ → TzError
  if (Number.isNaN(t)) throw new RangeError(`thời điểm không hợp lệ: ${iso}`);
  return t;
}

function asSession(id: string, d: JsonObject): SessionRow {
  return { ...d, id, cut: typeof d['cut'] === 'number' ? d['cut'] : 0 } as SessionRow;
}

function asLedger(id: string, d: JsonObject): LedgerRow {
  return {
    id,
    at: String(d['at']),
    kind: d['kind'] as LedgerRow['kind'],
    min: Number(d['min']),
    ref: typeof d['ref'] === 'string' ? d['ref'] : null,
    note: typeof d['note'] === 'string' ? d['note'] : '',
    device: String(d['device']),
  };
}

/** Tổng thời lượng (ms) phần giao của [s, e) với hợp các khoảng `kept` (đã sắp, không chồng). */
function overlapMs(s: number, e: number, kept: Array<[number, number]>): number {
  let total = 0;
  for (const [a, b] of kept) {
    const lo = Math.max(a, s);
    const hi = Math.min(b, e);
    if (hi > lo) total += hi - lo;
  }
  return total;
}

function addInterval(kept: Array<[number, number]>, s: number, e: number): Array<[number, number]> {
  const all = [...kept, [s, e] as [number, number]].sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const iv of all) {
    const last = out[out.length - 1];
    if (last !== undefined && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

/** Hai máy cùng bấm tập trung lúc mất mạng: cả hai thành phiên; phiên bắt đầu trước giữ,
 *  phiên sau bị cắt phần chồng. Hoà giờ bắt đầu → id nhỏ hơn coi là trước.
 *  Đi tắt: phần cắt trừ thẳng vào `focus_min`; chưa xét quãng nghỉ / tạm dừng trong phần chồng (cần tính lại từ `pauses`). */
export function cutOverlaps(sessions: SessionRow[], blocksOf: BlocksOf): SessionRow[] {
  const focus = sessions
    .filter((s) => s.type === 'focus')
    .sort((x, y) => ms(x.start) - ms(y.start) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  let kept: Array<[number, number]> = [];
  const cutById = new Map<string, SessionRow>();
  for (const s of focus) {
    const a = ms(s.start);
    const b = Math.max(a, ms(s.end));
    const ov = overlapMs(a, b, kept);
    if (ov > 0) {
      const cutMin = ov / 60000;
      const next: SessionRow = { ...s, cut: s.cut + cutMin, focus_min: Math.max(0, s.focus_min - cutMin) };
      next.blocks = Math.min(s.blocks, blocksOf(next));
      cutById.set(s.id, next);
    }
    kept = addInterval(kept, a, b);
  }
  return sessions.map((s) => cutById.get(s.id) ?? s);
}

const FOCUS_ROW = /^f:(.+):(\d+)$/;

/** Dòng revoke suy ra khi gộp: dòng sổ `f:<session>:<k>` với k > số khối còn lại.
 *  Mã revoke xác định `r:<ref>` → hai máy suy ra cùng một dòng, không thu hồi đôi.
 *  Dòng đã ghi vào sổ (`writeRevokes`) thì không suy ra lại. */
export function derivedRevokes(sessions: SessionRow[], ledger: LedgerRow[]): LedgerRow[] {
  const blocks = new Map(sessions.map((s) => [s.id, s] as const));
  const revoked = new Set(ledger.filter((r) => r.kind === 'revoke' && r.ref !== null).map((r) => r.ref));
  const out: LedgerRow[] = [];
  for (const r of ledger) {
    if (r.kind !== 'focus') continue;
    const m = FOCUS_ROW.exec(r.id);
    if (m === null) continue;
    const s = blocks.get(m[1]!);
    if (s === undefined || Number(m[2]) <= s.blocks || revoked.has(r.id)) continue;
    out.push({
      id: `r:${r.id}`,
      at: s.start,
      kind: 'revoke',
      min: r.min,
      ref: r.id,
      note: 'gộp hai máy: phiên chồng giờ bị cắt',
      device: 'merge',
    });
  }
  return out.sort((x, y) => (x.id < y.id ? -1 : 1));
}

/**
 * Trần chống tràn sổ: mỗi lần ghi dòng thu hồi chỉ ghi tối đa chừng này dòng; phần còn lại vẫn được `walletView` suy ra
 * và ghi ở lần gộp sau. 200: một phiên tối đa 480 phút = 16 khối, nên đủ cho hơn 12 phiên bị cắt trọn một lần gộp.
 */
export const REVOKE_WRITE_MAX = 200;

/** Tạo một dòng sổ `put` vào bảng `ledger` cho máy đang chạy (nơi gọi lo HLC + op_id; lõi không đọc đồng hồ). */
export type MakeLedgerOp = (rowId: string, payload: JsonObject) => Op;

/**
 * KHÁC đặc tả gốc: sau khi gộp, GHI các dòng thu hồi suy ra vào sổ (bảng `ledger`, chỉ thêm) thay vì chỉ suy ra lúc xem.
 * Mã `r:<dòng bị thu hồi>` và nội dung xác định (`at` = giờ bắt đầu phiên bị cắt, `device = 'merge'`) nên hai máy cùng ghi
 * ra CÙNG một dòng; `balance` tính mỗi dòng bị trỏ một lần nên không trừ đôi.
 * An toàn khi ghi sớm: thêm phiên chỉ làm phần chồng TĂNG → số khối còn lại chỉ giảm → dòng đã ghi không bao giờ sai.
 * Ghi tối đa `max` dòng, theo thứ tự id. Áp luôn vào `state` và trả các dòng sổ mới để gửi đi.
 */
export function writeRevokes(state: SyncState, blocksOf: BlocksOf, makeOp: MakeLedgerOp, max = REVOKE_WRITE_MAX): Op[] {
  const sessions = cutOverlaps(
    liveRows(state, 'sessions').map((r) => asSession(r.id, r.data)),
    blocksOf,
  );
  const base = liveRows(state, 'ledger').map((r) => asLedger(r.id, r.data));
  const out: Op[] = [];
  // derivedRevokes đã bỏ dòng có revoke trong sổ (kể cả dòng ghi ở lần trước) → gọi lại không ghi đôi.
  for (const r of derivedRevokes(sessions, base)) {
    if (out.length >= max) break;
    const op = makeOp(r.id, { at: r.at, kind: r.kind, min: r.min, ref: r.ref, note: r.note, device: r.device });
    applyOp(state, op);
    out.push(op);
  }
  return out;
}

/** Phút có dấu của một dòng sổ (không tính revoke). */
export function signedMin(r: LedgerRow): number {
  if (r.kind === 'focus' || r.kind === 'deadline') return r.min;
  if (r.kind === 'fun') return -r.min;
  return 0;
}

/** Số dư = tổng sổ cái. Revoke trừ đúng giá trị dòng nó trỏ tới, mỗi dòng bị trỏ chỉ tính một lần;
 *  revoke trỏ tới dòng không có (chưa đồng bộ tới) thì chưa tính. Số dư được phép âm. */
export function balance(ledger: LedgerRow[]): number {
  const byId = new Map(ledger.map((r) => [r.id, r] as const));
  const done = new Set<string>();
  let sum = 0;
  for (const r of ledger) {
    if (r.kind !== 'revoke') sum += signedMin(r);
    else if (r.ref !== null && !done.has(r.ref)) {
      const target = byId.get(r.ref);
      if (target !== undefined && target.kind !== 'revoke') {
        done.add(r.ref);
        sum -= signedMin(target);
      }
    }
  }
  return sum;
}

/** Số dư âm thì không mở giải trí mới (cửa giải trí đầy đủ là wallet.fun_gate). */
export function funBlockedByBalance(bal: number): boolean {
  return bal < 0;
}

export interface WalletView {
  sessions: SessionRow[];
  ledger: LedgerRow[]; // gồm cả revoke suy ra, sắp theo id
  balance: number;
}

export function walletView(state: SyncState, blocksOf: BlocksOf): WalletView {
  const sessions = cutOverlaps(
    liveRows(state, 'sessions').map((r) => asSession(r.id, r.data)),
    blocksOf,
  );
  const base = liveRows(state, 'ledger').map((r) => asLedger(r.id, r.data));
  const ledger = [...base, ...derivedRevokes(sessions, base)].sort((x, y) => (x.id < y.id ? -1 : 1));
  return { sessions, ledger, balance: balance(ledger) };
}

/** Máy khác đang có phiên chạy (bảng `session_state`, mỗi máy một dòng). */
export function otherActiveDevices(state: SyncState, myDevice: string): string[] {
  return liveRows(state, 'session_state')
    .filter((r) => r.id !== myDevice && r.data['active'] !== null && r.data['active'] !== undefined)
    .map((r) => r.id);
}

/** Còn kết nối thì không cho bắt đầu phiên thứ hai khi máy kia đang tập trung; mất kết nối thì cho
 *  (rồi gộp bằng cutOverlaps). */
export function mayStartFocus(state: SyncState, myDevice: string, connected: boolean): boolean {
  return !connected || otherActiveDevices(state, myDevice).length === 0;
}
