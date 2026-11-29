import { TZ_OFFSET_MIN, dayOfInstant, hmToMin } from '../time/clock.ts';
import { type QuietConfig, DEFAULT_QUIET, nightStart } from '../time/quiet.ts';
import { parseIso, pyFalsy, pyRound } from '../time/py.ts';
import { instantOf } from '../time/instant.ts';

export const NUDGE_FROM = '08:00';
export const NUDGE_TO = '21:30';
export const EVERY_MIN = 60;
export const TASK_MAX = 80;

export interface NudgeEvent {
  kind?: string;
  start?: string | null;
  end?: string | null;
  cancelled?: unknown;
}

export function inClass(classes: readonly NudgeEvent[] | null | undefined, now: Date): boolean {
  const t = now.getTime();
  for (const e of classes ?? []) {
    if ((e.kind !== 'Class' && e.kind !== 'Exam') || !(e.start ?? '').includes('T') || e.cancelled) continue;
    const a = parseIso(e.start);
    const b = parseIso(e.end || e.start);
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    if (a <= t && t <= b) return true;
  }
  return false;
}

function secOfDay(now: Date): number {
  const s = (now.getTime() / 1000 + TZ_OFFSET_MIN * 60) % 86400;
  return s < 0 ? s + 86400 : s;
}

export function quietNow(now: Date, busy: boolean, inCls: boolean, last: Date | null): boolean {
  const s = secOfDay(now);
  if (!(hmToMin(NUDGE_FROM) * 60 <= s && s < hmToMin(NUDGE_TO) * 60) || busy || inCls) return true;
  return last !== null && now.getTime() - last.getTime() < EVERY_MIN * 60000;
}

export interface DayItem {
  task?: string | null;
  status?: string | null;
  est?: number | string | null;
}

export interface DayView {
  items?: readonly DayItem[] | null;
  planHours?: number | string | null;
  mode?: string | null;
}

export interface NudgeTask {
  name: string | null;
  est_h: number | null;
}

export interface Nudge {
  tasks: NudgeTask[];
  focus_min: number;
  target_min: number;
  bed: string;
  bed_at: string;
  left_min: number;
}

const num = (x: unknown): number => (pyFalsy(x) ? 0 : Number(x));

export function decide(
  now: Date,
  day: DayView | null | undefined,
  focusMin: number,
  busy: boolean,
  inCls: boolean,
  last: Date | null,
  cfg: QuietConfig = DEFAULT_QUIET,
): Nudge | null {
  if (quietNow(now, busy, inCls, last) || !day || pyFalsy(day) || day.mode === 'Rest') return null;
  const open = (day.items ?? []).filter((x) => x.status !== 'Done');
  const target = pyRound(num(day.planHours) * 60);
  if (open.length === 0 || focusMin >= target) return null;
  const today = dayOfInstant(now);
  const sl = nightStart(today, cfg);
  const bedAt = `${today}T${sl}:00+07:00`;
  return {
    tasks: open.map((x) => ({
      name: x.task ? Array.from(x.task).slice(0, TASK_MAX).join('') : null,
      est_h: num(x.est) || null,
    })),
    focus_min: focusMin,
    target_min: target,
    bed: sl,
    bed_at: bedAt,
    left_min: Math.floor((instantOf(bedAt) - now.getTime()) / 60000),
  };
}
