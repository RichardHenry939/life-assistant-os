import { type Day, type HM, hmToMin, minToHm } from '../time/clock.ts';
import { type MealConfig, DEFAULT_MEALS, mealsOf } from '../time/meals.ts';
import { type HMSpan } from '../time/quiet.ts';

export const NAP_START: HM = '13:00';
export const NAP_END: HM = '15:00';
export const NAP_LEN = 120;
export const NAP_STEP = 15;
export const SHIFT_FROM: HM = '08:00';
export const SHIFT_TO: HM = '18:00';
export const WAKE_AFTER_MIN = 90;
export const ENCROACH_MAX = 15;

export interface NapEvent {
  kind?: string;
  start?: string;
  end?: string;
  title?: unknown;
}

export interface NapChoice {
  date: Day;
  start: HM;
  end: HM;
}

export interface NapWake {
  date: Day;
  at: HM;
}

export interface NapInput {
  today: Day;
  events: readonly NapEvent[];
  camp: boolean;
  choice?: NapChoice | null;
  wake?: NapWake | null;
  meals?: MealConfig;
}

export type Blue = [HM, HM, string];
export type NapOptions = [HMSpan[], Blue[]];
export type NapWindow = [HM | null, HM | null, string];

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const m = hmToMin;

export function blueOf(today: Day, events: readonly NapEvent[]): Blue[] {
  const out: Blue[] = [];
  for (const e of events) {
    const s = typeof e.start === 'string' ? e.start : '';
    if ((e.kind !== 'Class' && e.kind !== 'Exam') || !s.includes('T') || s.slice(0, 10) !== today) continue;
    const title = text(e.title);
    if (title.includes('NGHỈ')) continue;
    const en = typeof e.end === 'string' && e.end.includes('T') ? e.end : s;
    const eh = en.slice(0, 10) !== today ? '24:00' : en.slice(11, 16);
    out.push([s.slice(11, 16), eh, title]);
  }
  return out.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]) || cmp(a[2], b[2]));
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const overlaps = (a: number, b: number, c: number, d: number): boolean => a < d && c < b;

function covered(a: number, b: number, cuts: readonly [number, number][]): number {
  let n = 0;
  for (let t = a; t < b; t++) if (cuts.some(([c, d]) => c <= t && t < d)) n++;
  return n;
}

function minus(a: number, b: number, cuts: readonly [number, number][]): [number, number][] {
  let segs: [number, number][] = [[a, b]];
  for (const [c, d] of cuts) {
    const next: [number, number][] = [];
    for (const [x, y] of segs) {
      if (!overlaps(x, y, c, d)) {
        next.push([x, y]);
        continue;
      }
      if (x < c) next.push([x, c]);
      if (d < y) next.push([d, y]);
    }
    segs = next;
  }
  return segs;
}

const span = (a: number, b: number): HMSpan => [minToHm(a), minToHm(b)];

export function napOptions(x: NapInput): NapOptions {
  const blue = blueOf(x.today, x.events);
  const clash = blue.filter(([s, e]) => m(s) < m(NAP_END) && m(e) > m(NAP_START));
  if (clash.length === 0) return [[], []];
  const busy = blue.map(([s, e]): [number, number] => [m(s), m(e)]);
  const s0 = Math.min(...clash.map(([s]) => m(s)));
  const e1 = Math.max(...clash.map(([, e]) => m(e)));
  const lo = m(SHIFT_FROM);
  const hi = m(SHIFT_TO);
  const before = Math.floor(s0 / NAP_STEP) * NAP_STEP;
  const after = Math.ceil(e1 / NAP_STEP) * NAP_STEP;
  const adj = [
    [before - NAP_LEN, before],
    [after, after + NAP_LEN],
  ].filter(([a, b]) => a! >= lo && b! <= hi && !busy.some(([c, d]) => overlaps(a!, b!, c, d))) as [number, number][];
  if (adj.length > 0) return [adj.map(([a, b]) => span(a, b)), clash];

  const meals = mealsOf(x.today, x.camp ? 'camp' : 'normal', x.meals ?? DEFAULT_MEALS).map(
    (s): [number, number] => [m(s.start), m(s.end)],
  );
  const grid: number[] = [];
  for (let t = lo; t + NAP_LEN <= hi; t += NAP_STEP) grid.push(t);
  const noMeal = (t: number) => !meals.some(([c, d]) => overlaps(t, t + NAP_LEN, c, d));
  const nearest = (ts: number[]): number | undefined =>
    [...ts].sort((a, b) => Math.abs(a - m(NAP_START)) - Math.abs(b - m(NAP_START)) || a - b)[0];
  const free = grid.filter((t) => noMeal(t) && covered(t, t + NAP_LEN, busy) === 0);
  const pick = nearest(free) ?? nearest(grid.filter((t) => noMeal(t) && covered(t, t + NAP_LEN, busy) < ENCROACH_MAX));
  return [pick === undefined ? [] : [span(pick, pick + NAP_LEN)], clash];
}

const why = (bs: readonly Blue[]): string => bs.map(([s, e, t]) => `${t} ${s}–${e}`).join('; ');

export function napWindow(x: NapInput): NapWindow {
  const ch = x.choice;
  if (ch && ch.date === x.today) return [ch.start, ch.end, `Ngủ trưa bạn chọn: ${ch.start}–${ch.end}`];
  const [cands, clash] = napOptions(x);
  if (clash.length === 0) return [NAP_START, NAP_END, ''];
  const [c0, c1] = cands;
  if (c0 && c1) return [null, null, `Chờ bạn chọn ngủ trưa ${c0[0]}–${c0[1]} hay ${c1[0]}–${c1[1]} (vì ${why(clash)})`];
  if (c0) return [c0[0], c0[1], `Dời ngủ trưa sang ${c0[0]}–${c0[1]} vì ${why(clash)}`];
  return [NAP_START, NAP_END, ''];
}

export function napSpans(x: NapInput, base: readonly HMSpan[] | null = null): [HMSpan[], string[]] {
  const [ws, we, reason] = napWindow(x);
  const reasons = reason ? [reason] : [];
  let nap: HMSpan[] = [];
  if (ws !== null && we !== null) {
    const a = m(ws);
    const b = m(we);
    const blue = blueOf(x.today, x.events);
    const hit = blue.filter(([s, e]) => overlaps(a, b, m(s), m(e)));
    for (const [s, e, t] of hit) reasons.push(`${t} ${s}–${e}`);
    let segs = minus(a, b, hit.map(([s, e]): [number, number] => [m(s), m(e)]));
    const w = x.wake;
    if (w && w.date === x.today) {
      const cut = m(w.at);
      segs = segs.map(([s, e]): [number, number] => [s, Math.min(e, cut)]).filter(([s, e]) => s < e);
    }
    nap = segs.map(([s, e]) => span(s, e));
  }
  if (base === null) return [nap, reasons];
  const rest = base.flatMap(([s, e]) => minus(m(s), m(e), [[m(NAP_START), m(NAP_END)]]).map(([p, q]) => span(p, q)));
  return [[...rest, ...nap].sort((p, q) => m(p[0]) - m(q[0])), reasons];
}

export function wakeMin(x: NapInput): HM | null {
  const [ws] = napWindow(x);
  return ws === null ? null : minToHm(m(ws) + WAKE_AFTER_MIN);
}

export function canWake(hm: HM, napFree: readonly HMSpan[], earliest: HM | null = null): boolean {
  const t = m(hm);
  const from = m(earliest ?? minToHm(m(NAP_START) + WAKE_AFTER_MIN));
  return t >= from && napFree.some(([s, e]) => m(s) <= t && t < m(e));
}
