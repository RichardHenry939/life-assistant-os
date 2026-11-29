import { dayOfInstant, hmToMin } from "../time/clock.js";
import { DEFAULT_QUIET, isNight, nightStart } from "../time/quiet.js";
import { iso } from "../wallet/wallet.js";
import { local7, parseIso } from "../time/py.js";
import { instantOf } from "../time/instant.js";
export const DEFAULT_KIND = 'Môn học';
const MARKS_ALL = [72 * 60, 48 * 60, 36 * 60, 24 * 60];
export const MARKS = {
    'Tự luyện': [...MARKS_ALL],
    'Tự luyện cốt lõi': [...MARKS_ALL, 420, 300, 180, 60, 30, 20, 10],
    'Môn học': [...MARKS_ALL, 600, 300, 180, 60, 30, 20, 10, 5, 2, 1],
};
export const GRACE = 10;
export const CLASS_SLOTS = [30, 15];
export const NIGHT_AT = [[8, 0], [14, 0], [20, 0]];
export const NIGHT_LAST_BEFORE_MIN = 30;
export const AWAKE_DAY_SHIFT_H = 6;
export function markAt(marks, left, grace = GRACE) {
    for (const m of [...marks].sort((a, b) => a - b))
        if (m - grace <= left && left <= m)
            return m;
    return null;
}
function instant(s) {
    const t = parseIso(s);
    if (Number.isNaN(t))
        throw new Error(`thời điểm không hợp lệ: ${s}`);
    return t;
}
export function markDue(x, now) {
    const left = (instant(x.due) - now.getTime()) / 60000;
    if (left <= 0)
        return [null, left];
    const marks = (x.kind && MARKS[x.kind]) || MARKS[DEFAULT_KIND];
    return [markAt(marks, left), left];
}
export function nightAt(day, cfg = DEFAULT_QUIET) {
    const last = hmToMin(nightStart(day, cfg)) - NIGHT_LAST_BEFORE_MIN;
    return [...NIGHT_AT.map(([h, m]) => [h, m]), [Math.floor(last / 60), last % 60]];
}
export function nightSlots(w, marks = [], cfg = DEFAULT_QUIET) {
    if (!isNight(w, cfg))
        return [];
    const wt = w.getTime();
    const day = dayOfInstant(new Date(wt - AWAKE_DAY_SHIFT_H * 3600000));
    const d0 = instantOf(`${day}T00:00:00+07:00`);
    return nightAt(day, cfg)
        .map(([h, m]) => d0 + (h * 60 + m) * 60000)
        .filter((t) => !marks.some((mk) => Math.abs((wt - t) / 60000 - mk) < 1))
        .map(iso);
}
export function leftText(w, now) {
    const s = (w.getTime() - now.getTime()) / 1000;
    if (s <= 0)
        return s > -3 * 3600 ? 'đang diễn ra' : 'đã qua';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h >= 48)
        return `còn ${Math.floor(h / 24)} ngày ${h % 24} giờ`;
    return h ? `còn ${h} giờ ${String(m).padStart(2, '0')} phút` : `còn ${m} phút`;
}
export function head(name, w, what = 'hạn') {
    const t = local7(w.getTime());
    return `${name} — ${what} ${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')} ${t.day}/${t.month}`;
}
