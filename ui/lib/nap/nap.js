// Ngủ trưa. Mọi thời điểm là tham số; lõi không đọc đồng hồ, không đọc tệp.
// "Đã chọn khung" và "đã dậy" là dữ liệu người dùng truyền vào.
import { hmToMin, minToHm } from "../time/clock.js";
import { DEFAULT_MEALS, mealsOf } from "../time/meals.js";
import {} from "../time/quiet.js";
export const NAP_START = '13:00';
export const NAP_END = '15:00';
/** Độ dài khung ngủ trưa (phút). */
export const NAP_LEN = 120;
/** Lưới làm tròn giờ khi dời khung (phút). */
export const NAP_STEP = 15;
/** Chỉ dời khung trong khoảng này. */
export const SHIFT_FROM = '08:00';
export const SHIFT_TO = '18:00';
/** "Tôi đã dậy" chỉ nhận từ giờ bắt đầu khung + chừng này phút. */
export const WAKE_AFTER_MIN = 90;
/** Nhánh dự phòng cuối: cho buổi học lấn khung DƯỚI chừng này phút. */
export const ENCROACH_MAX = 15;
const text = (v) => (typeof v === 'string' ? v : '');
const m = hmToMin;
/** Buổi xanh biển của hôm nay, theo (giờ vào, giờ tan, tiêu đề). Giờ đọc thẳng từ chuỗi (như bản cũ). */
export function blueOf(today, events) {
    const out = [];
    for (const e of events) {
        const s = typeof e.start === 'string' ? e.start : '';
        if ((e.kind !== 'Class' && e.kind !== 'Exam') || !s.includes('T') || s.slice(0, 10) !== today)
            continue;
        const title = text(e.title);
        if (title.includes('NGHỈ'))
            continue;
        const en = typeof e.end === 'string' && e.end.includes('T') ? e.end : s;
        const eh = en.slice(0, 10) !== today ? '24:00' : en.slice(11, 16);
        out.push([s.slice(11, 16), eh, title]);
    }
    return out.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]) || cmp(a[2], b[2]));
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const overlaps = (a, b, c, d) => a < d && c < b;
/** Số phút của [a, b) bị các đoạn `cuts` phủ (tính hợp, không đếm trùng). */
function covered(a, b, cuts) {
    let n = 0;
    for (let t = a; t < b; t++)
        if (cuts.some(([c, d]) => c <= t && t < d))
            n++;
    return n;
}
/** Bớt các đoạn `cuts` khỏi [a, b). */
function minus(a, b, cuts) {
    let segs = [[a, b]];
    for (const [c, d] of cuts) {
        const next = [];
        for (const [x, y] of segs) {
            if (!overlaps(x, y, c, d)) {
                next.push([x, y]);
                continue;
            }
            if (x < c)
                next.push([x, c]);
            if (d < y)
                next.push([d, y]);
        }
        segs = next;
    }
    return segs;
}
const span = (a, b) => [minToHm(a), minToHm(b)];
/**
 * Các khung ngủ trưa đề xuất khi có buổi học/thi chen vào 13:00–15:00.
 * 1) Hai khung 120 phút sát TRƯỚC giờ vào sớm nhất (làm tròn xuống 15) và sát SAU giờ tan muộn nhất (tròn lên),
 *    trong 08:00–18:00, không chồng buổi xanh biển nào (KHÔNG xét giờ ăn — giống bản cũ).
 * 2) Không cái nào được: khung trên lưới 15 phút gần 13:00 nhất, không chồng học/thi/giờ ăn.
 * 3) Vẫn không: như 2 nhưng cho học/thi lấn dưới 15 phút (giờ ăn vẫn không được chồng).
 * 4) Vẫn không: không đề xuất (giữ 13–15, phần bị chiếm bị cắt ở `napSpans`).
 */
export function napOptions(x) {
    const blue = blueOf(x.today, x.events);
    const clash = blue.filter(([s, e]) => m(s) < m(NAP_END) && m(e) > m(NAP_START));
    if (clash.length === 0)
        return [[], []];
    // Buổi chen tan sang ngày sau ('24:00') tính giờ tan = 1440 (bản cũ ném TypeError).
    const busy = blue.map(([s, e]) => [m(s), m(e)]);
    const s0 = Math.min(...clash.map(([s]) => m(s)));
    const e1 = Math.max(...clash.map(([, e]) => m(e)));
    const lo = m(SHIFT_FROM);
    const hi = m(SHIFT_TO);
    const before = Math.floor(s0 / NAP_STEP) * NAP_STEP;
    const after = Math.ceil(e1 / NAP_STEP) * NAP_STEP;
    const adj = [
        [before - NAP_LEN, before],
        [after, after + NAP_LEN],
    ].filter(([a, b]) => a >= lo && b <= hi && !busy.some(([c, d]) => overlaps(a, b, c, d)));
    if (adj.length > 0)
        return [adj.map(([a, b]) => span(a, b)), clash];
    const meals = mealsOf(x.today, x.camp ? 'camp' : 'normal', x.meals ?? DEFAULT_MEALS).map((s) => [m(s.start), m(s.end)]);
    const grid = [];
    for (let t = lo; t + NAP_LEN <= hi; t += NAP_STEP)
        grid.push(t);
    const noMeal = (t) => !meals.some(([c, d]) => overlaps(t, t + NAP_LEN, c, d));
    // Đi tắt: "gần 13:00 nhất" đo bằng |giờ bắt đầu − 13:00|, hoà thì lấy khung sớm hơn. Bộ ví dụ không có ca hoà;
    // nếu bản cũ đo khác (vd giữa khung) thì sửa ở đây.
    const nearest = (ts) => [...ts].sort((a, b) => Math.abs(a - m(NAP_START)) - Math.abs(b - m(NAP_START)) || a - b)[0];
    const free = grid.filter((t) => noMeal(t) && covered(t, t + NAP_LEN, busy) === 0);
    const pick = nearest(free) ?? nearest(grid.filter((t) => noMeal(t) && covered(t, t + NAP_LEN, busy) < ENCROACH_MAX));
    return [pick === undefined ? [] : [span(pick, pick + NAP_LEN)], clash];
}
const why = (bs) => bs.map(([s, e, t]) => `${t} ${s}–${e}`).join('; ');
/**
 * Khung ngủ trưa hôm nay. Có khung người dùng đã chọn (đúng ngày) thì theo nó, kể cả khi khác đề xuất
 * VÀ kể cả khi hôm nay không còn buổi chen 13:00–15:00 (như bản cũ: đã chọn thì tôn trọng dù lịch đổi).
 */
export function napWindow(x) {
    const ch = x.choice;
    if (ch && ch.date === x.today)
        return [ch.start, ch.end, `Ngủ trưa bạn chọn: ${ch.start}–${ch.end}`];
    const [cands, clash] = napOptions(x);
    if (clash.length === 0)
        return [NAP_START, NAP_END, ''];
    const [c0, c1] = cands;
    if (c0 && c1)
        return [null, null, `Chờ bạn chọn ngủ trưa ${c0[0]}–${c0[1]} hay ${c1[0]}–${c1[1]} (vì ${why(clash)})`];
    if (c0)
        return [c0[0], c0[1], `Dời ngủ trưa sang ${c0[0]}–${c0[1]} vì ${why(clash)}`];
    return [NAP_START, NAP_END, ''];
}
/**
 * Phần vàng (ngủ trưa còn lại) hôm nay + các dòng lý do.
 * Khung trừ đi buổi xanh biển (chỉ xanh biển đè được vàng), cắt tại giờ "đã dậy" nếu đúng hôm nay.
 * `base` (tuỳ chọn) = các đoạn vàng khác của ngày (giờ đêm...) kèm khung mặc định 13:00–15:00: khung mặc định được
 * thay bằng khung thật. Đi tắt: bỏ khỏi `base` mọi phần nằm trong 13:00–15:00, không gộp đoạn kề nhau —
 * bộ ví dụ chỉ có một kiểu `base` (đêm + 13–15).
 */
export function napSpans(x, base = null) {
    const [ws, we, reason] = napWindow(x);
    const reasons = reason ? [reason] : [];
    let nap = [];
    if (ws !== null && we !== null) {
        const a = m(ws);
        const b = m(we);
        const blue = blueOf(x.today, x.events);
        const hit = blue.filter(([s, e]) => overlaps(a, b, m(s), m(e)));
        for (const [s, e, t] of hit)
            reasons.push(`${t} ${s}–${e}`);
        let segs = minus(a, b, hit.map(([s, e]) => [m(s), m(e)]));
        const w = x.wake;
        if (w && w.date === x.today) {
            const cut = m(w.at);
            segs = segs.map(([s, e]) => [s, Math.min(e, cut)]).filter(([s, e]) => s < e);
        }
        nap = segs.map(([s, e]) => span(s, e));
    }
    if (base === null)
        return [nap, reasons];
    const rest = base.flatMap(([s, e]) => minus(m(s), m(e), [[m(NAP_START), m(NAP_END)]]).map(([p, q]) => span(p, q)));
    return [[...rest, ...nap].sort((p, q) => m(p[0]) - m(q[0])), reasons];
}
/** Giờ sớm nhất được bấm "Tôi đã dậy" = bắt đầu khung + 90 phút; đang chờ chọn khung thì null. */
export function wakeMin(x) {
    const [ws] = napWindow(x);
    return ws === null ? null : minToHm(m(ws) + WAKE_AFTER_MIN);
}
/**
 * Bấm "Tôi đã dậy" lúc `hm` có được nhận không: từ `earliest` (mặc định 13:00 + 90 = 14:30) trở đi
 * VÀ đang trong phần vàng ngủ trưa còn lại `napFree` (đoạn nửa mở).
 */
export function canWake(hm, napFree, earliest = null) {
    const t = m(hm);
    const from = m(earliest ?? minToHm(m(NAP_START) + WAKE_AFTER_MIN));
    return t >= from && napFree.some(([s, e]) => m(s) <= t && t < m(e));
}
