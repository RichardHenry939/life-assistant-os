// Xác nhận bằng chữ gõ tay: bắt đầu tập trung gõ lại một từ ngẫu nhiên; ngày tập trung gõ DD/MM/YY + từ hai lần;
// tự xoá khung đỏ cần lý do ≥ 60 chữ, mỗi ngày một lần. Ngày hôm nay và bộ sinh `rnd` là tham số.
// Từ viết không dấu để gõ được khi chưa bật bộ gõ tiếng Việt; đổi theo ngôn ngữ / gói trường thì truyền `words`.
import { toDay } from "../time/clock.js";
/** Số chữ (từ, không phải ký tự) tối thiểu của lý do tự xoá khung đỏ. */
export const REASON_MIN_WORDS = 60;
export const CONFIRM_WORDS = [
    'hoa', 'mai', 'cam', 'lan', 'nam', 'ban', 'cao', 'xanh', 'trang', 'sang',
    'thanh', 'minh', 'linh', 'canh', 'nhanh', 'manh', 'tranh', 'binh', 'an', 'hai',
];
/** Đếm chữ: mỗi cụm không có khoảng trắng chứa ít nhất một chữ cái hoặc chữ số là một chữ. */
export function wordCount(s) {
    return String(s ?? '')
        .normalize('NFC')
        .split(/\s+/u)
        .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
/** [được, lý do nếu không]; kiểm theo thứ tự: hôm nay đã xoá rồi → lý do đủ 60 chữ. */
export function canClearRed(today, reason, clears) {
    const d = toDay(today);
    if (clears.some((c) => c.date === d))
        return [false, 'Hôm nay bạn đã tự xoá khung thể dục một lần rồi.'];
    const n = wordCount(reason);
    if (n < REASON_MIN_WORDS)
        return [false, `Lý do cần ít nhất ${REASON_MIN_WORDS} chữ (mới có ${n}).`];
    return [true, ''];
}
/** Chọn một từ ngẫu nhiên; `rnd` trả số trong [0, 1). */
export function pickWord(rnd, words = CONFIRM_WORDS) {
    if (words.length === 0)
        throw new Error('Danh sách từ rỗng.');
    const i = Math.min(words.length - 1, Math.max(0, Math.floor(rnd() * words.length)));
    return words[i];
}
const norm = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase();
/** Chữ gõ lại khớp từ đã hiện (bỏ khoảng trắng hai đầu, không phân biệt hoa thường). */
export function checkWord(expected, typed) {
    return norm(expected) !== '' && norm(expected) === norm(typed);
}
/** 'YYYY-MM-DD' → 'DD/MM/YY'. */
export function ddmmyy(day) {
    const d = toDay(day);
    return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
}
/** Ngày hôm nay DD/MM/YY + từ đã hiện, gõ hai lần. */
export function checkFocusDay(today, dateTyped, word, typed1, typed2) {
    if (String(dateTyped ?? '').trim() !== ddmmyy(today))
        return [false, 'Ngày chưa đúng (gõ ngày hôm nay dạng DD/MM/YY).'];
    if (!checkWord(word, typed1))
        return [false, 'Từ xác nhận (lần 1) chưa đúng.'];
    if (!checkWord(word, typed2))
        return [false, 'Từ xác nhận (lần 2) chưa đúng.'];
    return [true, ''];
}
