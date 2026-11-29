import { type Day, type HM, addDays, hmToMin, minToHm } from '../time/clock.ts';
import { type MealConfig, DEFAULT_MEALS, mealsOf } from '../time/meals.ts';

export interface StudyCourse {
  code: string;
  name: string;
  hoursPerWeek: number;
  info?: string;
}

export interface WeeklyBusy {
  weekday: number;
  start: HM;
  end: HM;
}

export interface StudyConfig {
  dayStart: HM;
  dayEnd: HM;
  blockMin: number;
  gapMin: number;
  days: readonly number[];
  meals: MealConfig;
}

export const DEFAULT_STUDY: StudyConfig = {
  dayStart: '07:30',
  dayEnd: '21:30',
  blockMin: 60,
  gapMin: 10,
  days: [0, 1, 2, 3, 4, 5, 6],
  meals: DEFAULT_MEALS,
};

export interface StudyBlock {
  weekday: number;
  start: HM;
  end: HM;
  code: string;
  name: string;
}

export interface StudySummary {
  code: string;
  name: string;
  info: string;
  requiredMin: number;
  targetMin: number;
  placedMin: number;
}

export interface StudyPlan {
  blocks: StudyBlock[];
  summary: StudySummary[];
  missing: { code: string; minutes: number }[];
}

export class StudyError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'StudyError';
  }
}

export function targetMinutes(hoursPerWeek: number, pct: number): number {
  if (!Number.isFinite(hoursPerWeek) || hoursPerWeek < 0) throw new StudyError(`giờ tự học không hợp lệ: ${hoursPerWeek}`);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new StudyError(`pct không hợp lệ: ${pct}`);
  return Math.round((hoursPerWeek * 60 * pct) / 100 / 30) * 30;
}

type Gap = [number, number];

export function freeGaps(day: Day, weekday: number, busy: readonly WeeklyBusy[], cfg: StudyConfig = DEFAULT_STUDY): Gap[] {
  const cut: Gap[] = [];
  for (const b of busy) if (b.weekday === weekday) cut.push([hmToMin(b.start) - cfg.gapMin, hmToMin(b.end) + cfg.gapMin]);
  for (const m of mealsOf(day, 'normal', cfg.meals)) cut.push([hmToMin(m.start), hmToMin(m.end)]);
  cut.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Gap[] = [];
  let t = hmToMin(cfg.dayStart);
  const end = hmToMin(cfg.dayEnd);
  for (const [a, b] of cut) {
    if (b <= t) continue;
    if (a >= end) break;
    if (a > t) out.push([t, a]);
    t = Math.max(t, b);
  }
  if (t < end) out.push([t, end]);
  return out;
}

export function planStudy(
  courses: readonly StudyCourse[],
  busy: readonly WeeklyBusy[],
  weekStart: Day,
  pct: number,
  cfg: StudyConfig = DEFAULT_STUDY,
): StudyPlan {
  const gaps = new Map<number, Gap[]>();
  for (const w of cfg.days) gaps.set(w, freeGaps(addDays(weekStart, w), w, busy, cfg));
  const load = new Map<number, number>(cfg.days.map((w) => [w, 0]));
  const has = new Map<number, Set<string>>(cfg.days.map((w) => [w, new Set<string>()]));
  const left = courses.map((c) => targetMinutes(c.hoursPerWeek, pct));
  const stuck = courses.map(() => false);
  const blocks: StudyBlock[] = [];
  let moved = true;
  while (moved) {
    moved = false;
    courses.forEach((c, i) => {
      if (stuck[i] || left[i]! <= 0) return;
      const len = Math.min(cfg.blockMin, left[i]!);
      const order = [...cfg.days].sort((a, b) =>
        Number(has.get(a)!.has(c.code)) - Number(has.get(b)!.has(c.code)) || load.get(a)! - load.get(b)! || a - b);
      for (const w of order) {
        const gs = gaps.get(w)!;
        const k = gs.findIndex(([a, b]) => b - a >= len);
        if (k < 0) continue;
        const a = gs[k]![0];
        blocks.push({ weekday: w, start: minToHm(a), end: minToHm(a + len), code: c.code, name: c.name });
        gs[k]![0] = a + len + cfg.gapMin;
        if (gs[k]![0] >= gs[k]![1]) gs.splice(k, 1);
        load.set(w, load.get(w)! + len);
        has.get(w)!.add(c.code);
        left[i] = left[i]! - len;
        moved = true;
        return;
      }
      stuck[i] = true;
    });
  }
  blocks.sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  const summary = courses.map((c, i) => {
    const targetMin = targetMinutes(c.hoursPerWeek, pct);
    return { code: c.code, name: c.name, info: c.info ?? '', requiredMin: Math.round(c.hoursPerWeek * 60), targetMin, placedMin: targetMin - left[i]! };
  });
  const missing = courses.map((c, i) => ({ code: c.code, minutes: left[i]! })).filter((x) => x.minutes > 0);
  return { blocks, summary, missing };
}


export interface IcsOptions {
  weekStart: Day;
  weeks: number;
  stamp: Date;
  calName?: string;
}

const icsText = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const local = (d: Day, hm: HM): string => `${d.replace(/-/g, '')}T${hm.replace(':', '')}00`;
const utc = (t: Date): string => t.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function foldLine(line: string): string {
  const parts: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const cp = ch.codePointAt(0)!;
    const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    const max = parts.length === 0 ? 75 : 74;
    if (bytes + n > max) {
      parts.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

export function toIcs(plan: StudyPlan, o: IcsOptions): string {
  if (!Number.isInteger(o.weeks) || o.weeks < 1) throw new StudyError(`số tuần không hợp lệ: ${o.weeks}`);
  const L: string[] = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UC//Ke hoach tu hoc//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(o.calName ?? 'UC · Tự học')}`, 'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Ho_Chi_Minh', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0700', 'TZOFFSETTO:+0700', 'TZNAME:+07', 'END:STANDARD', 'END:VTIMEZONE',
  ];
  for (const b of plan.blocks) {
    const d = addDays(o.weekStart, b.weekday);
    L.push(
      'BEGIN:VEVENT',
      `UID:uc-tu-hoc-${o.weekStart}-${b.code}-${b.weekday}-${b.start.replace(':', '')}@uc.local`,
      `DTSTAMP:${utc(o.stamp)}`,
      `DTSTART;TZID=Asia/Ho_Chi_Minh:${local(d, b.start)}`,
      `DTEND;TZID=Asia/Ho_Chi_Minh:${local(d, b.end)}`,
      `RRULE:FREQ=WEEKLY;COUNT=${o.weeks}`,
      `SUMMARY:${icsText(`Tự học: ${b.code} ${b.name}`)}`,
      'CATEGORIES:Tự học',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  L.push('END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}
