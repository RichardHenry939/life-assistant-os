// Đổi thời điểm / ngày sang lịch GMT+7. Không đọc đồng hồ hệ thống: mọi thời điểm là tham số.
// Đi tắt: múi giờ cố định GMT+7, không giờ mùa hè; có người dùng ngoài Việt Nam thì chuyển thành cài đặt và làm lại.
export const TZ_OFFSET_MIN = 7 * 60;
export const DAY_MIN = 24 * 60;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^(\d{2}):(\d{2})$/;
function pad2(n) {
    return String(n).padStart(2, '0');
}
/** Số phút kể từ 1970-01-01 00:00 theo GMT+7 (làm tròn xuống, bỏ giây). */
export function localMinutes(at) {
    const ms = at.getTime();
    if (Number.isNaN(ms))
        throw new Error('thời điểm không hợp lệ');
    return Math.floor(ms / 60000) + TZ_OFFSET_MIN;
}
/** Ngày GMT+7 chứa thời điểm `at`. */
export function dayOfInstant(at) {
    const days = Math.floor(localMinutes(at) / DAY_MIN);
    return new Date(days * DAY_MIN * 60000).toISOString().slice(0, 10);
}
/** Phút trong ngày GMT+7 (0–1439) của thời điểm `at`. */
export function minuteOfDay(at) {
    const m = localMinutes(at) % DAY_MIN;
    return m < 0 ? m + DAY_MIN : m;
}
export function toDay(x) {
    if (x instanceof Date)
        return dayOfInstant(x);
    const d = x.slice(0, 10);
    if (!DAY_RE.test(d))
        throw new Error(`ngày không hợp lệ: ${x}`);
    return d;
}
/** Cộng `n` ngày (n âm = lùi). */
export function addDays(d, n) {
    const t = Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)) + n);
    return new Date(t).toISOString().slice(0, 10);
}
/** Thứ trong tuần theo kiểu Python `weekday()`: thứ Hai = 0 … Chủ nhật = 6. */
export function weekday(d) {
    const js = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))).getUTCDay(); // CN = 0
    return (js + 6) % 7;
}
export function hmToMin(hm) {
    const m = HM_RE.exec(hm);
    if (!m)
        throw new Error(`giờ không hợp lệ: ${hm}`);
    const v = Number(m[1]) * 60 + Number(m[2]);
    if (Number(m[2]) > 59 || v > DAY_MIN)
        throw new Error(`giờ không hợp lệ: ${hm}`);
    return v;
}
export function minToHm(min) {
    return `${pad2(Math.floor(min / 60))}:${pad2(min % 60)}`;
}
