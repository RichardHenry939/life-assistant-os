// Chạy một dòng của `vectors/tick.jsonl` qua lõi (dùng chung cho tick.test.ts và vectors/tools/regen_p1s.ts).
import { readFileSync } from 'node:fs';
import { type Signal, type WalletState, empty } from '../wallet/wallet.ts';
import { type Color } from '../colors/colors.ts';
import { type Notice, type TickCtx, phaseSync, tick } from './tick.ts';

export interface Row {
  fn: '_tick' | '_phase_sync';
  now: string;
  in: { color?: Color; why?: string };
  state_in: WalletState | null;
  state_out: WalletState;
  out: { notify?: Notice[]; ret: unknown; signals: Signal[]; saved?: WalletState | null };
  note: string;
}

export const rows: Row[] = readFileSync(new URL('../../vectors/tick.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

/** Bộ sinh id tất định giống lúc sinh ví dụ: x000000001, x000000002, ... */
export function ids(): () => string {
  let n = 0;
  return () => `x${String(++n).padStart(9, '0')}`;
}

/** Bỏ khoá `undefined` để so như JSON. */
export const plain = (x: unknown): unknown => (x === undefined ? null : JSON.parse(JSON.stringify(x)));


/** Kết quả lõi cho một dòng, cùng dạng với `out` / `state_out` của tệp. */
export function compute(r: Row): { out: unknown; state_out: unknown } {
  // Không có tệp ví (state_in null) = ví trống, như `wallet.load()` bản cũ.
  const st: WalletState = r.state_in === null ? empty() : structuredClone(r.state_in);
  const signals: Signal[] = [];
  const notices: Notice[] = [];
  const ctx: TickCtx = { now: new Date(r.now), newId: ids(), signals, notices };
  const got: Record<string, unknown> = {};
  if (r.fn === '_tick') {
    const ret = tick(st, r.in.color as Color, r.in.why ?? '', ctx);
    got.notify = plain(notices);
    got.ret = ret === 'idle' ? 'focus_day.tick' : plain(ret);
    got.signals = plain(signals);
  } else if (r.fn === '_phase_sync') {
    const { notice, changed } = phaseSync(st, ctx);
    got.ret = plain(notice);
    got.saved = changed ? plain(st) : null;
    got.signals = plain(signals);
  } else {
    throw new Error(`hàm lạ trong tick.jsonl: ${String(r.fn)}`);
  }
  return { out: got, state_out: plain(st) };
}
