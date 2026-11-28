// Chạy một dòng của `vectors/wallet.jsonl` qua lõi (dùng chung cho wallet.test.ts và vectors/tools/regen_p1s.ts).
import { readFileSync } from 'node:fs';
import { type QuietConfig } from '../time/quiet.ts';
import {
  type Signal,
  type WalletCtx,
  type WalletState,
  WalletError,
  creditBlocks,
  creditDeadline,
  dayCut,
  endFocus,
  endFun,
  endHeld,
  funGate,
  mergePhone,
  pause,
  plan,
  progress,
  resume,
  revokeDeadline,
  spansToday,
  startFocus,
  startFun,
  stats,
} from './wallet.ts';


// Giờ đêm lúc sinh ví dụ = cấu hình bản cũ (có đợt quân sự 21:30–05:00), không phải mặc định của lõi.
// Đi tắt: chép y như quiet.test.ts (tệp test tự chạy test khi nạp nên không import được); nên chuyển sang oldcfg.test-util.ts.
export const OLD_CFG: QuietConfig = {
  sleep: '22:00',
  wake: '06:00',
  periods: [
    {
      evening: { from: '2026-11-09', to: '2026-11-26' },
      morning: { from: '2026-11-10', to: '2026-11-27' },
      sleep: '21:30',
      wake: '05:00',
      noGray: { from: '2026-11-08', to: '2026-11-27' },
    },
  ],
};

export interface Row {
  fn: string;
  in: Record<string, unknown>;
  state_in: WalletState | null;
  now: string | null;
  out: { ret?: unknown; raise?: string; msg?: string; signals: Signal[] };
  state_out: WalletState | null;
  note: string;
}

export const rows: Row[] = readFileSync(new URL('../../vectors/wallet.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

/** Bộ sinh id tất định giống lúc sinh ví dụ: x000000001, x000000002, ... */
export function ids(): () => string {
  let n = 0;
  return () => `x${String(++n).padStart(9, '0')}`;
}

const str = (v: unknown): string | null => (v === undefined || v === null ? null : (v as string));

export function run(r: Row, st: WalletState, ctx: WalletCtx): unknown {
  const i = r.in;
  switch (r.fn) {
    case 'progress': return progress(st, ctx);
    case 'start_focus': return startFocus(st, i.total_min as number, str(i.subject), ctx);
    case 'pause': return pause(st, ctx, str(i.forced), (i.by as 'user' | 'uc' | undefined) ?? 'user');
    case 'resume': return resume(st, ctx);
    case 'end_focus': return endFocus(st, ctx, str(i.at), (i.cut as string | undefined) ?? 'hết ngày');
    case 'end_held': return endHeld(st, ctx, str(i.at), (i.cut as string | undefined) ?? 'hết ngày');
    case 'credit_blocks': return creditBlocks(st, ctx);
    case 'fun_gate': return funGate(st, ctx);
    case 'start_fun': return startFun(st, ctx);
    case 'end_fun': return endFun(st, ctx);
    case 'credit_deadline': return creditDeadline(st, str(i.dl_id), str(i.name), ctx);
    case 'revoke_deadline': return revokeDeadline(st, str(i.dl_id), ctx);
    case 'day_cut': return dayCut(st, ctx);
    case 'spans_today': return spansToday(st, ctx);
    case 'stats': return stats(st, ctx);
    case 'merge_phone': return mergePhone(st, i.rows as never, ctx);
    default: throw new Error(`hàm lạ trong wallet.jsonl: ${r.fn}`);
  }
}

/** Bỏ khoá `undefined` để so như JSON. */
export const plain = (x: unknown): unknown => (x === undefined ? null : JSON.parse(JSON.stringify(x)));


/** Kết quả lõi cho một dòng, cùng dạng với `out` / `state_out` của tệp. */
export function compute(r: Row): { out: unknown; state_out: unknown } {
  if (r.fn === 'plan') return { out: { ret: plain(plan(r.in.total_min as number)), signals: r.out.signals }, state_out: r.state_out };
  if (r.state_in === null || r.now === null) throw new Error(`${r.fn} (${r.note}): thiếu state_in/now`);
  const st = structuredClone(r.state_in);
  const signals: Signal[] = [];
  const ctx: WalletCtx = { now: new Date(r.now), newId: ids(), signals, quiet: OLD_CFG };
  const got: Record<string, unknown> = {};
  try {
    got.ret = plain(run(r, st, ctx));
  } catch (e) {
    if (!(e instanceof WalletError)) throw e;
    got.raise = 'ValueError';
    got.msg = e.message;
  }
  got.signals = plain(signals);
  return { out: got, state_out: plain(st) };
}
