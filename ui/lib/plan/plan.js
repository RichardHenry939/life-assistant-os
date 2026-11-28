// Bản kế hoạch ngày (`plan_cache`): đoạn `{start, end, color, block_level, reason}` phủ kín 24 giờ GMT+7; màu + lý do lấy đúng từ `colorNow`.
// Đi tắt: hỏi `colorNow` từng phút rồi gộp, mốc lẻ giây làm tròn theo phút; cần chính xác tới giây thì dựng theo mốc đổi màu.
// Lớp phủ xanh lá do vỏ đè thành `commit`. `walkActive` là trạng thái tức thời: dựng cả ngày thì truyền null, không thì cả ngày đỏ.
import { DAY_MIN, TZ_OFFSET_MIN, toDay } from "../time/clock.js";
import { instantOf } from "../time/instant.js";
import { iso } from "../wallet/wallet.js";
import { colorNow } from "../colors/colors.js";
/** Mức chặn theo màu: vàng = commit, đỏ = friction, tím = remind, xanh biển / trắng = none. */
export const DEFAULT_BLOCK_LEVEL = {
    white: 'none',
    blue: 'none',
    yellow: 'commit',
    red: 'friction',
    purple: 'remind',
};
/** Các đoạn màu của ngày `day` (đoạn [start, end), liền nhau, phủ kín 00:00–24:00). */
export function dayPlan(day, inp, levels = DEFAULT_BLOCK_LEVEL) {
    const d = toDay(day);
    const t0 = instantOf(`${d}T00:00:00Z`) - TZ_OFFSET_MIN * 60000;
    const out = [];
    let cur = null;
    for (let m = 0; m <= DAY_MIN; m++) {
        const t = t0 + m * 60000;
        const c = m < DAY_MIN ? colorNow(new Date(t), inp) : null;
        if (cur && (!c || c[0] !== cur.color || c[1] !== cur.reason)) {
            out.push({ start: iso(cur.s), end: iso(t), color: cur.color, block_level: levels[cur.color], reason: cur.reason });
            cur = null;
        }
        if (c && !cur)
            cur = { s: t, color: c[0], reason: c[1] };
    }
    return out;
}
