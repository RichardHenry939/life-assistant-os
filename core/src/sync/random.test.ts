// Sinh ngẫu nhiên hai chuỗi thao tác trên hai máy (đồng bộ một phần, mất mạng, đồng hồ lệch), gộp theo mọi thứ tự:
// kết quả phải bằng nhau từng byte; số dư ví bằng tổng sổ cái (tính độc lập bằng lưới phút). 1.000 lượt, hạt giống 1..1000.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from './hlc.ts';
import {
  applicable,
  applyOp,
  emptyState,
  fromOps,
  liveRows,
  mergeStates,
  missingOps,
  serialize,
  stableStringify,
  type Json,
  type Op,
  type SyncState,
} from './merge.ts';
import { mergeKind, sourceRowId } from './tables.ts';
import { signedMin, walletView, writeRevokes, type LedgerRow } from './reconcile.ts';
import { Device, MIN, T0, fakeBlocks, iso, rng } from './testkit.test-util.ts';

const RUNS = 1000;

interface Node {
  dev: Device;
  state: SyncState;
  skew: number; // đồng hồ thực của máy lệch bao nhiêu ms
  nextFree: number; // phiên tiếp theo của máy này bắt đầu sau mốc này (một máy không tự chồng phiên)
  sess: number;
  fun: number;
  ack: number;
}

function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)]!;
}

function shuffle<T>(r: () => number, xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const DEADLINES = [sourceRowId('pack-demo', 'hw-1'), sourceRowId('pack-demo', 'hw-2'), 'MANUALDL1'];

function runOnce(seed: number): { ops: number; sessions: number; cuts: number } {
  const r = rng(seed);
  const mk = (id: string): Node => ({
    dev: new Device(id),
    state: emptyState(),
    skew: Math.round((r() - 0.5) * 6 * MIN), // tới ±3 phút
    nextFree: T0,
    sess: 0,
    fun: 0,
    ack: 0,
  });
  const nodes = [mk('A'), mk('B')];
  let t = T0;
  const emit = (n: Node, op: Op) => applyOp(n.state, op);

  const steps = 20 + Math.floor(r() * 50);
  for (let step = 0; step < steps; step++) {
    t += Math.floor(r() * 20) * MIN + Math.floor(r() * 1000);
    const n = pick(r, nodes);
    const now = t + n.skew;
    const a = r();
    if (a < 0.1) {
      emit(n, n.dev.put(now, 'settings', pick(r, ['sleep', 'wake', 'level']), { value: Math.floor(r() * 100) }));
    } else if (a < 0.18) {
      const d = pick(r, ['2026-11-14', '2026-11-15', '2026-11-16']);
      emit(n, r() < 0.3 ? n.dev.del(now, 'day_modes', d) : n.dev.put(now, 'day_modes', d, { mode: pick(r, ['camp', 'rest', 'normal']), hours: Math.floor(r() * 8), note: '' }));
    } else if (a < 0.28) {
      const fromSource = r() < 0.6;
      const id = fromSource ? sourceRowId('pack-demo', pick(r, ['e1', 'e2', 'e3'])) : pick(r, ['ME1', 'ME2']);
      // 10%: ghi sai nguồn (nguồn đè dòng tự nhập hoặc nguồn khác đè nguồn) → phải bị bỏ.
      const src = r() < 0.1 ? 'pack-khac' : fromSource ? 'pack-demo' : 'manual';
      emit(n, r() < 0.15 ? n.dev.del(now, 'events', id) : n.dev.put(now, 'events', id, { kind: 'class', title: `T${Math.floor(r() * 9)}`, start: iso(T0), end: iso(T0 + 90 * MIN), source: src, status: 'active' }));
    } else if (a < 0.42) {
      // Bấm / bỏ hoàn tất hạn theo những gì máy này đang thấy.
      const dl = pick(r, DEADLINES);
      const src = dl.startsWith('src:') ? 'pack-demo' : 'manual';
      const row = liveRows(n.state, 'deadlines').find((x) => x.id === dl);
      const ledger = liveRows(n.state, 'ledger');
      const credits = ledger.filter((x) => x.id.startsWith(`d:${dl}:`)).map((x) => x.id);
      const revoked = new Set(ledger.filter((x) => x.data['kind'] === 'revoke').map((x) => x.data['ref']));
      if (row?.data['status'] === 'done') {
        emit(n, n.dev.put(now, 'deadlines', dl, { name: 'Hạn mẫu', status: 'open', source: src }));
        const live = credits.filter((c) => !revoked.has(c)).sort();
        const last = live[live.length - 1];
        if (last !== undefined) emit(n, n.dev.put(now, 'ledger', `r:${last}`, { at: iso(now), kind: 'revoke', min: 15, ref: last, note: '', device: n.dev.id }));
      } else {
        emit(n, n.dev.put(now, 'deadlines', dl, { name: 'Hạn mẫu', status: 'done', source: src }));
        emit(n, n.dev.put(now, 'ledger', `d:${dl}:${credits.length + 1}`, { at: iso(now), kind: 'deadline', min: 15, ref: dl, note: '', device: n.dev.id }));
      }
    } else if (a < 0.62) {
      // Một phiên tập trung (giờ tròn phút để lưới phút kiểm độc lập được).
      const start = Math.max(n.nextFree, T0 + Math.floor((t - T0) / MIN - r() * 120) * MIN);
      const dur = (5 + Math.floor(r() * 30)) * 5 * MIN; // 25..170 phút
      const end = start + dur;
      n.nextFree = end;
      const sid = `${n.dev.id}-s${++n.sess}`;
      const fm = dur / MIN;
      const blocks = Math.floor(fm / 30);
      emit(n, n.dev.put(now, 'sessions', sid, {
        type: 'focus', start: iso(start), end: iso(end), total: fm, subject: '', focus_min: fm, blocks,
        pauses: [], cut: 0, day_flag: false, device: n.dev.id, clock_suspect: Math.abs(n.skew) > 2 * MIN,
      }));
      for (let k = 1; k <= blocks; k++) {
        emit(n, n.dev.put(now, 'ledger', `f:${sid}:${k}`, { at: iso(start + k * 30 * MIN), kind: 'focus', min: 5, ref: sid, note: '', device: n.dev.id }));
      }
    } else if (a < 0.7) {
      const fid = `${n.dev.id}-fun${++n.fun}`;
      const m = 5 + Math.floor(r() * 4) * 5;
      emit(n, n.dev.put(now, 'sessions', fid, { type: 'fun', start: iso(t), end: iso(t + m * MIN), total: m, subject: '', focus_min: 0, blocks: 0, pauses: [], cut: 0, day_flag: false, device: n.dev.id, clock_suspect: false }));
      emit(n, n.dev.put(now, 'ledger', fid, { at: iso(t), kind: 'fun', min: m, ref: fid, note: '', device: n.dev.id }));
    } else if (a < 0.78) {
      const other = r() < 0.15; // máy này thử ghi dòng của máy kia → phải bị bỏ
      const rowId = other ? nodes.find((x) => x !== n)!.dev.id : n.dev.id;
      emit(n, n.dev.put(now, 'session_state', rowId, { active: r() < 0.5 ? null : { start: iso(t) }, held: null }));
    } else if (a < 0.83) {
      const id = `${n.dev.id}-ack${++n.ack}`;
      emit(n, n.dev.put(now, 'acks', id, { target: 'x', choice: 'Đã biết', level: 1, at: iso(t) }));
      if (r() < 0.3) emit(n, n.dev.del(now, 'acks', id)); // bảng chỉ thêm: phải bị bỏ
    } else if (a < 0.87) {
      emit(n, n.dev.put(now, 'plan_cache', '2026-11-14', { spans: [] })); // bảng không đồng bộ
    } else {
      // Đồng bộ MỘT PHẦN một chiều (mạng chập chờn): gửi một tập con ngẫu nhiên phần còn thiếu.
      const src = n;
      const dst = nodes.find((x) => x !== n)!;
      const missing = missingOps(src.state, new Set(dst.state.ops.keys())).filter(() => r() < 0.7);
      for (const op of missing) {
        dst.dev.see(decode(op.hlc), t + dst.skew);
        applyOp(dst.state, op);
      }
      // Gửi lại một dòng đã có (trùng) — phải không đổi gì.
      const again = missing[0];
      if (again !== undefined) applyOp(dst.state, again);
    }
  }

  const [A, B] = nodes as [Node, Node];
  const ab = mergeStates(A.state, B.state);
  const ba = mergeStates(B.state, A.state);
  const all = [...A.state.ops.values(), ...B.state.ops.values()];
  const shuffled = fromOps(shuffle(r, all));
  const sAB = serialize(ab);
  assert.equal(serialize(ba), sAB, `seed ${seed}: gộp A+B khác B+A`);
  assert.equal(serialize(shuffled), sAB, `seed ${seed}: áp xáo trộn khác gộp`);
  // Gộp tiếp vào chính nó không đổi gì (luỹ đẳng).
  assert.equal(serialize(mergeStates(ab, ab)), sAB, `seed ${seed}: gộp không luỹ đẳng`);

  // Kiểm độc lập luật "HLC lớn hơn thắng theo từng dòng" bằng vét cạn.
  const uniq = new Map(all.map((o) => [o.op_id, o] as const));
  const best = new Map<string, Op>();
  for (const o of uniq.values()) {
    if (!applicable(o) || mergeKind(o.table) === 'append') continue;
    const key = `${o.table}\u0000${o.row_id}`;
    const cur = best.get(key);
    if (cur === undefined || o.hlc > cur.hlc || (o.hlc === cur.hlc && o.op_id > cur.op_id)) best.set(key, o);
  }
  for (const [key, o] of best) {
    const [table, row] = key.split('\u0000') as [string, string];
    const got = ab.tables.get(table)!.get(row)!;
    assert.equal(got.op_id, o.op_id, `seed ${seed}: dòng ${key} chọn sai người thắng`);
    assert.equal(got.deleted, o.op === 'del');
  }

  const v1 = walletView(ab, fakeBlocks);
  const v2 = walletView(ba, fakeBlocks);
  const v3 = walletView(shuffled, fakeBlocks);
  assert.equal(stableStringify(v2 as unknown as Json), stableStringify(v1 as unknown as Json), `seed ${seed}: ví A+B khác B+A`);
  assert.equal(stableStringify(v3 as unknown as Json), stableStringify(v1 as unknown as Json), `seed ${seed}: ví xáo trộn khác`);

  // Số dư = tổng sổ cái, tính độc lập: phút chồng giờ bằng lưới phút, revoke theo tập ref.
  const ledgerById = new Map<string, LedgerRow>();
  for (const o of uniq.values()) {
    if (o.table !== 'ledger' || o.op !== 'put') continue;
    const d = o.payload!;
    ledgerById.set(o.row_id, { id: o.row_id, at: String(d['at']), kind: d['kind'] as LedgerRow['kind'], min: Number(d['min']), ref: (d['ref'] as string | null) ?? null, note: '', device: String(d['device']) });
  }
  const sessions = [...new Map([...uniq.values()].filter((o) => o.table === 'sessions' && o.op === 'put').map((o) => [o.row_id, o.payload!] as const))]
    .filter(([, d]) => d['type'] === 'focus')
    .map(([id, d]) => ({ id, s: Date.parse(String(d['start'])) / MIN, e: Date.parse(String(d['end'])) / MIN, fm: Number(d['focus_min']), blocks: Number(d['blocks']) }))
    .sort((x, y) => x.s - y.s || (x.id < y.id ? -1 : 1));
  const covered = new Set<number>();
  const revokedRefs = new Set<string>();
  let cuts = 0;
  for (const s of sessions) {
    let ov = 0;
    for (let m = s.s; m < s.e; m++) if (covered.has(m)) ov++;
    for (let m = s.s; m < s.e; m++) covered.add(m);
    if (ov > 0) cuts++;
    const left = Math.min(s.blocks, Math.floor(Math.max(0, s.fm - ov) / 30));
    for (let k = left + 1; k <= s.blocks; k++) revokedRefs.add(`f:${s.id}:${k}`);
    const vs = v1.sessions.find((x) => x.id === s.id)!;
    assert.equal(vs.cut, ov, `seed ${seed}: phiên ${s.id} cắt sai`);
    assert.equal(vs.blocks, left);
  }
  for (const row of ledgerById.values()) if (row.kind === 'revoke' && row.ref !== null && ledgerById.has(row.ref)) revokedRefs.add(row.ref);
  let expected = 0;
  for (const row of ledgerById.values()) if (row.kind !== 'revoke') expected += signedMin(row);
  for (const ref of revokedRefs) expected -= signedMin(ledgerById.get(ref)!);
  assert.equal(v1.balance, expected, `seed ${seed}: số dư khác tổng sổ cái`);

  // Hai máy cùng GHI dòng thu hồi vào sổ (mỗi máy một bản), gộp lại vẫn hội tụ, số dư không đổi.
  const wA = new Device('WA');
  const wB = new Device('WB');
  const t9 = T0 + 10_000 * MIN;
  const ra = fromOps(ab.ops.values());
  const rb = fromOps(ba.ops.values());
  writeRevokes(ra, fakeBlocks, (id, p) => wA.put(t9, 'ledger', id, p));
  writeRevokes(rb, fakeBlocks, (id, p) => wB.put(t9, 'ledger', id, p));
  assert.equal(writeRevokes(ra, fakeBlocks, (id, p) => wA.put(t9, 'ledger', id, p)).length, 0, `seed ${seed}: ghi thu hồi lần hai còn dòng`);
  const rab = mergeStates(ra, rb);
  assert.equal(serialize(rab), serialize(mergeStates(rb, ra)), `seed ${seed}: sau khi ghi thu hồi, A+B khác B+A`);
  assert.equal(walletView(rab, fakeBlocks).balance, v1.balance, `seed ${seed}: ghi thu hồi làm đổi số dư`);

  // Không cộng đôi: mỗi (hạn, lần) đúng một dòng.
  const credits = v1.ledger.filter((x) => x.kind === 'deadline').map((x) => x.id);
  assert.equal(new Set(credits).size, credits.length);

  return { ops: uniq.size, sessions: sessions.length, cuts };
}

test(`A4: ${RUNS} lượt ngẫu nhiên hai máy — gộp hai thứ tự bằng nhau từng byte, số dư = tổng sổ cái`, () => {
  let ops = 0;
  let sessions = 0;
  let cuts = 0;
  for (let seed = 1; seed <= RUNS; seed++) {
    const x = runOnce(seed);
    ops += x.ops;
    sessions += x.sessions;
    cuts += x.cuts;
  }
  // Bảo đảm bài kiểm thật sự chạm ca khó, không chỉ chạy rỗng.
  assert.ok(cuts > 100, `quá ít phiên chồng giờ: ${cuts}`);
  console.log(`sync random: ${RUNS} lượt, ${ops} dòng sổ, ${sessions} phiên tập trung, ${cuts} phiên bị cắt vì chồng giờ`);
});
