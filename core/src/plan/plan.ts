import { type Day, DAY_MIN, TZ_OFFSET_MIN, toDay } from '../time/clock.ts';
import { instantOf } from '../time/instant.ts';
import { iso } from '../wallet/wallet.ts';
import { type Color, type ColorInput, colorNow } from '../colors/colors.ts';

export type BlockLevel = 'none' | 'remind' | 'friction' | 'commit';

export const DEFAULT_BLOCK_LEVEL: Readonly<Record<Color, BlockLevel>> = {
  white: 'none',
  blue: 'none',
  yellow: 'commit',
  red: 'friction',
  purple: 'remind',
};

export interface PlanSpan {
  start: string;
  end: string;
  color: Color;
  block_level: BlockLevel;
  reason: string;
}

export function dayPlan(day: Day, inp: ColorInput, levels: Readonly<Record<Color, BlockLevel>> = DEFAULT_BLOCK_LEVEL): PlanSpan[] {
  const d = toDay(day);
  const t0 = instantOf(`${d}T00:00:00Z`) - TZ_OFFSET_MIN * 60000;
  const out: PlanSpan[] = [];
  let cur: { s: number; color: Color; reason: string } | null = null;
  for (let m = 0; m <= DAY_MIN; m++) {
    const t = t0 + m * 60000;
    const c: [Color, string] | null = m < DAY_MIN ? colorNow(new Date(t), inp) : null;
    if (cur && (!c || c[0] !== cur.color || c[1] !== cur.reason)) {
      out.push({ start: iso(cur.s), end: iso(t), color: cur.color, block_level: levels[cur.color], reason: cur.reason });
      cur = null;
    }
    if (c && !cur) cur = { s: t, color: c[0], reason: c[1] };
  }
  return out;
}
