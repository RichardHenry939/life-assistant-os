import { type Day, type DayInput, type HM, addDays, dayOfInstant, hmToMin, minuteOfDay, toDay } from './clock.ts';

export interface DayRange {
  from: Day;
  to: Day;
}

export interface QuietPeriod {
  evening?: DayRange;
  morning?: DayRange;
  sleep?: HM;
  wake?: HM;
  noGray?: DayRange;
}

export interface QuietConfig {
  sleep: HM;
  wake: HM;
  periods: readonly QuietPeriod[];
}

export const DEFAULT_QUIET: QuietConfig = { sleep: '22:00', wake: '06:00', periods: [] };

export type HMSpan = [HM, HM];

export interface QuietView {
  date: Day;
  no_gray: boolean;
  sleep: HM;
  wake: HM;
}

function inRange(d: Day, r: DayRange | undefined): boolean {
  return r !== undefined && r.from <= d && d <= r.to;
}

export function nightStart(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): HM {
  const d = toDay(x);
  for (const p of cfg.periods) if (p.sleep !== undefined && inRange(d, p.evening)) return p.sleep;
  return cfg.sleep;
}

export function nightEnd(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): HM {
  const d = toDay(x);
  for (const p of cfg.periods) if (p.wake !== undefined && inRange(d, p.morning)) return p.wake;
  return cfg.wake;
}

export function noGray(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): boolean {
  const d = toDay(x);
  return cfg.periods.some((p) => inRange(d, p.noGray));
}

export function spans(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): [HMSpan, HMSpan] {
  return [
    ['00:00', nightEnd(x, cfg)],
    [nightStart(x, cfg), '24:00'],
  ];
}

export function view(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): QuietView {
  const d = toDay(x);
  return { date: d, no_gray: noGray(d, cfg), sleep: nightStart(d, cfg), wake: nightEnd(d, cfg) };
}

export function isNight(at: Date, cfg: QuietConfig = DEFAULT_QUIET): boolean {
  const d = dayOfInstant(at);
  const m = minuteOfDay(at);
  return m < hmToMin(nightEnd(d, cfg)) || m >= hmToMin(nightStart(d, cfg));
}

export function label(at: Date, cfg: QuietConfig = DEFAULT_QUIET): string {
  const today = dayOfInstant(at);
  const night = minuteOfDay(at) < hmToMin(nightEnd(today, cfg)) ? addDays(today, -1) : today;
  return `${nightStart(night, cfg)}–${nightEnd(addDays(night, 1), cfg)}`;
}
