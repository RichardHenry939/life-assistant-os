import { addDays, dayOfInstant, hmToMin, minuteOfDay, toDay } from "./clock.js";
export const DEFAULT_QUIET = { sleep: '22:00', wake: '06:00', periods: [] };
function inRange(d, r) {
    return r !== undefined && r.from <= d && d <= r.to;
}
export function nightStart(x, cfg = DEFAULT_QUIET) {
    const d = toDay(x);
    for (const p of cfg.periods)
        if (p.sleep !== undefined && inRange(d, p.evening))
            return p.sleep;
    return cfg.sleep;
}
export function nightEnd(x, cfg = DEFAULT_QUIET) {
    const d = toDay(x);
    for (const p of cfg.periods)
        if (p.wake !== undefined && inRange(d, p.morning))
            return p.wake;
    return cfg.wake;
}
export function noGray(x, cfg = DEFAULT_QUIET) {
    const d = toDay(x);
    return cfg.periods.some((p) => inRange(d, p.noGray));
}
export function spans(x, cfg = DEFAULT_QUIET) {
    return [
        ['00:00', nightEnd(x, cfg)],
        [nightStart(x, cfg), '24:00'],
    ];
}
export function view(x, cfg = DEFAULT_QUIET) {
    const d = toDay(x);
    return { date: d, no_gray: noGray(d, cfg), sleep: nightStart(d, cfg), wake: nightEnd(d, cfg) };
}
export function isNight(at, cfg = DEFAULT_QUIET) {
    const d = dayOfInstant(at);
    const m = minuteOfDay(at);
    return m < hmToMin(nightEnd(d, cfg)) || m >= hmToMin(nightStart(d, cfg));
}
export function label(at, cfg = DEFAULT_QUIET) {
    const today = dayOfInstant(at);
    const night = minuteOfDay(at) < hmToMin(nightEnd(today, cfg)) ? addDays(today, -1) : today;
    return `${nightStart(night, cfg)}–${nightEnd(addDays(night, 1), cfg)}`;
}
