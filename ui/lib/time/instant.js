// Đọc chuỗi thời điểm ISO 8601 — MỘT nơi cho cả lõi. Lý do: `Date.parse` hiểu chuỗi thiếu múi giờ theo múi CỦA MÁY
// (không tất định) và nhận cả dạng không phải ISO. Lõi chỉ nhận ISO có múi giờ; thiếu thì báo lỗi, không ngầm coi GMT+7.
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?(Z|[+-]\d{2}:\d{2})?$/;
/** Thời điểm thiếu múi giờ: lõi báo lỗi, không ngầm coi là GMT+7. */
export class TzError extends Error {
    name = 'TzError';
}
/**
 * Thời điểm (ms tính từ 1970 UTC) của chuỗi ISO 8601 `YYYY-MM-DD[THH:MM[:SS[.ffffff]]](Z|±HH:MM)`.
 * - Đúng dạng nhưng KHÔNG có múi giờ (kể cả chỉ có ngày) → ném `TzError`.
 * - Sai dạng, ngày/giờ ngoài khoảng (vd 30/02, 24:00) → `NaN`; nơi gọi tự ném lỗi riêng của mình.
 * Giới hạn: không nhận dạng ISO rút gọn khác (tuần, ngày-trong-năm, múi `+0700` không dấu hai chấm);
 * khi nguồn nào cần thì mở rộng ở đây, không đọc lại bằng `Date.parse`.
 */
export function instantOf(s) {
    const m = ISO_RE.exec(s);
    if (!m)
        return Number.NaN;
    const [, y, mo, d, h = '00', mi = '00', se = '00', fr = '', tz] = m;
    const base = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se, Number((fr + '000').slice(0, 3)));
    const chk = new Date(base);
    if (chk.getUTCMonth() !== +mo - 1 || chk.getUTCDate() !== +d || +h > 23 || +mi > 59 || +se > 59)
        return Number.NaN;
    if (!tz)
        throw new TzError(`thời điểm thiếu múi giờ: '${s}'`);
    const off = tz === 'Z' ? 0 : (tz[0] === '-' ? -1 : 1) * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(4, 6)));
    return base - off * 60000;
}
