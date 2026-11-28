// Lớp màu của một thời điểm; thứ tự thắng: xanh biển > vàng > đỏ > tím > trắng. Xanh lá / xám là lớp phủ, không ở đây.
// Mọi nguồn là dữ liệu nơi gọi truyền vào: lõi không đọc tệp, không gọi mạng, không đọc đồng hồ.
// Đi tắt (khớp bản cũ): so giờ bằng 'HH:MM' cắt từ ISO, không quy múi — nguồn khác +07:00 phải quy trước; buổi qua 00:00 không xanh sau nửa đêm.
import { dayOfInstant, minToHm, minuteOfDay } from "../time/clock.js";
import { instantOf } from "../time/instant.js";
import { DEFAULT_MEALS, mealsOf } from "../time/meals.js";
import { DEFAULT_QUIET, isNight, label } from "../time/quiet.js";
/** Thứ tự thắng, cái đầu thắng; `colorNow` duyệt đúng thứ tự này. */
export const COLOR_ORDER = ['blue', 'yellow', 'red', 'purple', 'white'];
const MEAL_LABEL = { breakfast: 'ăn sáng', lunch: 'ăn trưa', dinner: 'ăn tối' };
const hmOf = (s) => s.slice(11, 16);
/** Ngoại khoá đã đăng ký tô xanh biển như buổi học. */
const BLUE_KIND = { Class: 'học', Exam: 'thi', Activity: 'ngoại khoá' };
/** Lịch có thể chứa cả hoạt động chỉ đang mở đăng ký, nên `Activity` cần cờ `registered: true`. */
function blueEvent(events, today, hm) {
    for (const e of events) {
        const st = String(e.start ?? '');
        const en = String(e.end ?? e.start ?? '');
        const title = String(e.title ?? '');
        const what = BLUE_KIND[String(e.kind)];
        if (what === undefined)
            continue;
        if (e.kind === 'Activity' && e.registered !== true)
            continue;
        if (!st.includes('T') || st.slice(0, 10) !== today)
            continue;
        if (!(hmOf(st) <= hm && hm < hmOf(en)))
            continue;
        if (title.includes('NGHỈ'))
            continue;
        return ['blue', `giờ ${what}: ${title} (${hmOf(st)}–${hmOf(en)})`];
    }
    return null;
}
/** Giống bản cũ: "NGHỈ" phân biệt hoa thường; lượt đi bộ đang mở = đỏ bất kể đã bao lâu. */
export function colorNow(now, inp) {
    const quiet = inp.quiet ?? DEFAULT_QUIET;
    const today = dayOfInstant(now);
    const hm = minToHm(minuteOfDay(now));
    const blue = blueEvent(inp.events, today, hm);
    if (blue)
        return blue;
    if (isNight(now, quiet))
        return ['yellow', `giờ ngủ đêm (${label(now, quiet)})`];
    if (inp.sleepUntil && now.getTime() < instantOf(inp.sleepUntil))
        return ['yellow', 'ngủ bù tối nay'];
    for (const [a, b] of inp.napFree)
        if (a <= hm && hm < b)
            return ['yellow', `giờ ngủ trưa (${a}–${b})`];
    const act = inp.walkActive;
    if (act && act.start)
        return ['red', `đang đi bộ (iCTSV, từ ${hmOf(act.start)})`];
    const sl = inp.walk.slot;
    if (inp.walk.red && sl && sl.start && hmOf(sl.start) <= hm && hm < hmOf(sl.end)) {
        return ['red', `giờ thể dục (${hmOf(sl.start)}–${hmOf(sl.end)})`];
    }
    for (const [a, b] of inp.prep)
        if (hmOf(a) <= hm && hm < hmOf(b))
            return ['purple', `giờ đi học (${hmOf(a)}–${hmOf(b)})`];
    for (const m of mealsOf(today, inp.camp ? 'camp' : 'normal', inp.meals ?? DEFAULT_MEALS)) {
        if (m.start <= hm && hm < m.end)
            return ['purple', `giờ ${MEAL_LABEL[m.meal]} (${m.start}–${m.end})`];
    }
    return ['white', ''];
}
