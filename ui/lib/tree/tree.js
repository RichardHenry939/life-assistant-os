// Cái cây: tiến theo phút tập trung, ra hoa / sống / héo; khớp `treeCalc` bản cũ (nhánh mặc định).
// Mọi thời điểm là tham số (ms); lõi không đọc đồng hồ.
import { hmToMin } from "../time/clock.js";
import { instantOf } from "../time/instant.js";
import { DEFAULT_QUIET } from "../time/quiet.js";
/** Tiến mỗi phút tập trung: 180 phút ròng thì ra hoa (ngày Camp: 360). */
export const TREE_GREEN = 1 / 180;
/** Lùi mỗi phút xám. */
export const TREE_GRAY = 1 / 360;
/** Dung sai so sánh số thực (như bản cũ). */
const EPS = 1e-9;
const GOAL = 1;
const H = 3600000;
const hours = (hm) => hmToMin(hm) / 60;
function inn(sp, t) {
    return (sp ?? []).some((x) => t >= x[0] && t < x[1]);
}
/**
 * Tính cây từ giờ dậy tới min(bây giờ, giờ ngủ), từng phút (xét giữa phút: t + 30 giây).
 * Đỏ / ngủ trưa / tím → đứng yên; tập trung → +1/180 (Camp 1/360); xanh biển không tập trung hoặc ngày bỏ giờ xám → đứng yên;
 * còn lại (xám) → −1/360, không dưới −1. Ra hoa thì khoá tới hết ngày.
 */
export function treeCalc(today, nowMs, L, camp) {
    const day0 = instantOf(`${today}T00:00:00+07:00`);
    const sleepH = L.sleepH || hours(DEFAULT_QUIET.sleep);
    const wakeH = L.wakeH || hours(DEFAULT_QUIET.wake);
    const noGray = !!L.noGray;
    const g = camp ? TREE_GREEN / 2 : TREE_GREEN;
    const end = Math.min(nowMs, day0 + sleepH * H);
    let p = 0;
    let green = 0;
    let won = false;
    let last = 0;
    let stage = 0;
    for (let t = day0 + wakeH * H + 30e3; t < end; t += 60e3) {
        const c = inn(L.red, t) || inn(L.nap, t) || inn(L.life, t) ? 0 : inn(L.fz, t) ? 1 : inn(L.cls, t) || noGray ? 0 : -1;
        last = c;
        if (won)
            continue;
        if (c > 0) {
            green++;
            p = Math.min(GOAL, p + g);
            if (stage < 1 && p >= GOAL - EPS)
                stage = 1;
            won = stage === 1;
        }
        else if (c < 0)
            p = Math.max(-1, p - TREE_GRAY);
    }
    const over = nowMs >= day0 + sleepH * H;
    return { p, green, won, lost: null, last, camp, stage, over, noGray, need: won ? 0 : Math.max(0, Math.ceil((GOAL - p) / g - EPS)) };
}
/**
 * Số phận cây (luật mới, không có trong bản cũ): ra hoa → 'bloom'; chưa hết ngày → 'growing';
 * hết ngày mà 0 phút tập trung hoặc p = −1 → 'wilted', trừ ngày bỏ giờ xám; còn lại → 'alive'.
 * Đi tắt: "p đã chạm −1" hiểu là p CUỐI ngày = −1.
 */
export function treeFate(r) {
    if (r.won)
        return 'bloom';
    if (!r.over)
        return 'growing';
    if (r.noGray)
        return 'alive';
    return r.green === 0 || r.p <= -1 ? 'wilted' : 'alive';
}
