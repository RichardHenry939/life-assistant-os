import { TZ_OFFSET_MIN, dayOfInstant, hmToMin } from "../time/clock.js";
import { DEFAULT_QUIET, nightStart } from "../time/quiet.js";
import { parseIso, pyFalsy, pyRound } from "../time/py.js";
import { instantOf } from "../time/instant.js";
export const NUDGE_FROM = '08:00';
export const NUDGE_TO = '21:30';
export const EVERY_MIN = 60;
export const TASK_MAX = 80;
export function inClass(classes, now) {
    const t = now.getTime();
    for (const e of classes ?? []) {
        if ((e.kind !== 'Class' && e.kind !== 'Exam') || !(e.start ?? '').includes('T') || e.cancelled)
            continue;
        const a = parseIso(e.start);
        const b = parseIso(e.end || e.start);
        if (Number.isNaN(a) || Number.isNaN(b))
            continue;
        if (a <= t && t <= b)
            return true;
    }
    return false;
}
function secOfDay(now) {
    const s = (now.getTime() / 1000 + TZ_OFFSET_MIN * 60) % 86400;
    return s < 0 ? s + 86400 : s;
}
export function quietNow(now, busy, inCls, last) {
    const s = secOfDay(now);
    if (!(hmToMin(NUDGE_FROM) * 60 <= s && s < hmToMin(NUDGE_TO) * 60) || busy || inCls)
        return true;
    return last !== null && now.getTime() - last.getTime() < EVERY_MIN * 60000;
}
const num = (x) => (pyFalsy(x) ? 0 : Number(x));
export function decide(now, day, focusMin, busy, inCls, last, cfg = DEFAULT_QUIET) {
    if (quietNow(now, busy, inCls, last) || !day || pyFalsy(day) || day.mode === 'Rest')
        return null;
    const open = (day.items ?? []).filter((x) => x.status !== 'Done');
    const target = pyRound(num(day.planHours) * 60);
    if (open.length === 0 || focusMin >= target)
        return null;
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
