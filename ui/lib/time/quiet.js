// Giờ đêm. Bản cũ ghi cứng một đợt; bản mới: giờ ngủ/dậy và danh sách đợt là DỮ LIỆU người dùng (`QuietConfig`).
import { addDays, dayOfInstant, hmToMin, minuteOfDay, toDay } from "./clock.js";
/** Mặc định: ngủ 22:00, dậy 06:00, không có đợt nào. Người dùng đổi trong cài đặt. */
export const DEFAULT_QUIET = { sleep: '22:00', wake: '06:00', periods: [] };
function inRange(d, r) {
    return r !== undefined && r.from <= d && d <= r.to;
}
/** Giờ ngủ (bắt đầu đêm) của tối ngày `x`. Đợt đầu tiên khớp thắng. */
export function nightStart(x, cfg = DEFAULT_QUIET) {
    const d = toDay(x);
    for (const p of cfg.periods)
        if (p.sleep !== undefined && inRange(d, p.evening))
            return p.sleep;
    return cfg.sleep;
}
/** Giờ dậy (hết đêm) của sáng ngày `x`. */
export function nightEnd(x, cfg = DEFAULT_QUIET) {
    const d = toDay(x);
    for (const p of cfg.periods)
        if (p.wake !== undefined && inRange(d, p.morning))
            return p.wake;
    return cfg.wake;
}
/** Ngày `x` có bỏ giờ xám không. */
export function noGray(x, cfg = DEFAULT_QUIET) {
    const d = toDay(x);
    return cfg.periods.some((p) => inRange(d, p.noGray));
}
/** Hai đoạn đêm trong ngày `x`: [00:00, dậy] và [ngủ, 24:00]. */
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
/** Thời điểm `at` có trong giờ đêm không (so theo phút, bỏ giây). */
export function isNight(at, cfg = DEFAULT_QUIET) {
    const d = dayOfInstant(at);
    const m = minuteOfDay(at);
    return m < hmToMin(nightEnd(d, cfg)) || m >= hmToMin(nightStart(d, cfg));
}
/**
 * Nhãn của đêm gần nhất tính theo `at`, dạng 'ngủ–dậy' (gạch ngang dài, như bản cũ).
 * Trước giờ dậy hôm nay → đêm hôm qua; từ giờ dậy trở đi → đêm hôm nay.
 */
export function label(at, cfg = DEFAULT_QUIET) {
    const today = dayOfInstant(at);
    const night = minuteOfDay(at) < hmToMin(nightEnd(today, cfg)) ? addDays(today, -1) : today;
    return `${nightStart(night, cfg)}–${nightEnd(addDays(night, 1), cfg)}`;
}
