import { type Day, dayOfInstant, hmToMin } from '../time/clock.ts';
import { type QuietConfig, DEFAULT_QUIET, isNight, nightStart } from '../time/quiet.ts';
import { iso, type Iso } from '../wallet/wallet.ts';
import { local7, parseIso } from '../time/py.ts';
import { instantOf } from '../time/instant.ts';

export type DeadlineKind = 'Tự luyện' | 'Tự luyện cốt lõi' | 'Môn học';
export const DEFAULT_KIND: DeadlineKind = 'Môn học';

const MARKS_ALL = [72 * 60, 48 * 60, 36 * 60, 24 * 60] as const;

export const MARKS: Readonly<Record<DeadlineKind, readonly number[]>> = {
  'Tự luyện': [...MARKS_ALL],
  'Tự luyện cốt lõi': [...MARKS_ALL, 420, 300, 180, 60, 30, 20, 10],
  'Môn học': [...MARKS_ALL, 600, 300, 180, 60, 30, 20, 10, 5, 2, 1],
};

export const GRACE = 10;

export const CLASS_SLOTS = [30, 15] as const;

export const NIGHT_AT: readonly (readonly [number, number])[] = [[8, 0], [14, 0], [20, 0]];
export const NIGHT_LAST_BEFORE_MIN = 30;
export const AWAKE_DAY_SHIFT_H = 6;

export function markAt(marks: readonly number[], left: number, grace: number = GRACE): number | null {
  for (const m of [...marks].sort((a, b) => a - b)) if (m - grace <= left && left <= m) return m;
  return null;
}

export interface DeadlineRow {
  due: string;
  kind?: string | null;
}

function instant(s: string): number {
  const t = parseIso(s);
  if (Number.isNaN(t)) throw new Error(`thời điểm không hợp lệ: ${s}`);
  return t;
}

export function markDue(x: DeadlineRow, now: Date): [number | null, number] {
  const left = (instant(x.due) - now.getTime()) / 60000;
  if (left <= 0) return [null, left];
  const marks = (x.kind && (MARKS as Record<string, readonly number[]>)[x.kind]) || MARKS[DEFAULT_KIND];
  return [markAt(marks, left), left];
}

export function nightAt(day: Day, cfg: QuietConfig = DEFAULT_QUIET): [number, number][] {
  const last = hmToMin(nightStart(day, cfg)) - NIGHT_LAST_BEFORE_MIN;
  return [...NIGHT_AT.map(([h, m]) => [h, m] as [number, number]), [Math.floor(last / 60), last % 60]];
}

export function nightSlots(w: Date, marks: readonly number[] = [], cfg: QuietConfig = DEFAULT_QUIET): Iso[] {
  if (!isNight(w, cfg)) return [];
  const wt = w.getTime();
  const day = dayOfInstant(new Date(wt - AWAKE_DAY_SHIFT_H * 3600000));
  const d0 = instantOf(`${day}T00:00:00+07:00`);
  return nightAt(day, cfg)
    .map(([h, m]) => d0 + (h * 60 + m) * 60000)
    .filter((t) => !marks.some((mk) => Math.abs((wt - t) / 60000 - mk) < 1))
    .map(iso);
}

export function leftText(w: Date, now: Date): string {
  const s = (w.getTime() - now.getTime()) / 1000;
  if (s <= 0) return s > -3 * 3600 ? 'đang diễn ra' : 'đã qua';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h >= 48) return `còn ${Math.floor(h / 24)} ngày ${h % 24} giờ`;
  return h ? `còn ${h} giờ ${String(m).padStart(2, '0')} phút` : `còn ${m} phút`;
}

export function head(name: string, w: Date, what = 'hạn'): string {
  const t = local7(w.getTime());
  return `${name} — ${what} ${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')} ${t.day}/${t.month}`;
}
