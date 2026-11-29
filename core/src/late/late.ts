import { type Day, DAY_MIN, TZ_OFFSET_MIN, addDays, dayOfInstant, hmToMin, minToHm } from '../time/clock.ts';
import { type QuietConfig, DEFAULT_QUIET, nightEnd } from '../time/quiet.ts';
import { instantOf } from '../time/instant.ts';

export const PREP_MIN = 15;
export const EARLY_BEFORE = '08:00';

export interface LateEvent {
  id?: string;
  kind?: string;
  start?: string;
  end?: string;
  title?: unknown;
  location?: unknown;
  attend?: unknown;
}

export type IsoMin = string;
export type PrepSpan = [IsoMin, IsoMin];

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

export function isOnline(c: LateEvent): boolean {
  if (c.attend === 'online') return true;
  if (c.attend === 'truc_tiep') return false;
  const title = text(c.title).toLowerCase();
  const loc = text(c.location).toLowerCase();
  return title.includes('online') || loc.includes('online') || loc.includes('teams');
}

export function offlineClasses(day: Day, events: readonly LateEvent[]): LateEvent[] {
  return events
    .filter((e) => {
      const s = typeof e.start === 'string' ? e.start : '';
      return (
        e.kind === 'Class' &&
        s.includes('T') &&
        dayOfInstant(new Date(instant(s))) === day &&
        !text(e.title).includes('NGHỈ') &&
        !isOnline(e)
      );
    })
    .sort((a, b) => instant(a.start as string) - instant(b.start as string));
}

function instant(s: string): number {
  const t = instantOf(s);
  if (Number.isNaN(t)) throw new Error(`thời điểm không hợp lệ: ${s}`);
  return t;
}

function isoMin(day: Day, m: number): IsoMin {
  const shift = Math.floor(m / DAY_MIN);
  return `${addDays(day, shift)}T${minToHm(m - shift * DAY_MIN)}+07:00`;
}

function minuteFrom(day: Day, s: string): number {
  const local = Math.floor(instant(s) / 60000) + TZ_OFFSET_MIN;
  const dayStart = instantOf(`${day}T00:00:00Z`) / 60000;
  return local - dayStart;
}

export function prepSpans(day: Day, events: readonly LateEvent[], cfg: QuietConfig = DEFAULT_QUIET): PrepSpan[] {
  const wake = hmToMin(nightEnd(day, cfg));
  const spans: [number, number][] = offlineClasses(day, events).map((c, i) => {
    const s = minuteFrom(day, c.start as string);
    let from = s - PREP_MIN;
    if (i === 0 && s < hmToMin(EARLY_BEFORE)) from = Math.min(from, wake);
    return [from, s];
  });
  const merged: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1];
    if (last && a < last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged.map(([a, b]) => [isoMin(day, a), isoMin(day, b)]);
}
