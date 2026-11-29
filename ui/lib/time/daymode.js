import { addDays, toDay } from "./clock.js";
export const CAMP_HOURS_MIN = 1;
export const CAMP_HOURS_MAX = 14;
export const CAMP_HOURS_DEFAULT = 6;
export const DAY_MODE_BACK_DAYS = 7;
export function modeOf(x, rows) {
    const d = toDay(x);
    const r = rows.find((row) => row.date === d);
    if (r === undefined)
        return { mode: 'normal', hours: null };
    return { mode: r.mode, hours: r.mode === 'camp' ? (r.hours ?? CAMP_HOURS_DEFAULT) : null };
}
export function isCamp(x, rows) {
    return modeOf(x, rows).mode === 'camp';
}
export function isRest(x, rows) {
    return modeOf(x, rows).mode === 'rest';
}
export function checkDayMode(input, today) {
    const date = toDay(input.date);
    const earliest = addDays(toDay(today), -DAY_MODE_BACK_DAYS);
    if (date < earliest)
        throw new Error(`chỉ đặt chế độ ngày từ ${earliest} trở đi`);
    if (input.mode !== 'normal' && input.mode !== 'camp' && input.mode !== 'rest') {
        throw new Error(`chế độ ngày không hợp lệ: ${String(input.mode)}`);
    }
    let hours = null;
    if (input.mode === 'camp') {
        hours = input.hours ?? CAMP_HOURS_DEFAULT;
        if (!Number.isInteger(hours) || hours < CAMP_HOURS_MIN || hours > CAMP_HOURS_MAX) {
            throw new Error(`số giờ Camp phải là số nguyên ${CAMP_HOURS_MIN}–${CAMP_HOURS_MAX}`);
        }
    }
    const row = { date, mode: input.mode, hours };
    if (input.note !== undefined)
        row.note = input.note;
    return row;
}
