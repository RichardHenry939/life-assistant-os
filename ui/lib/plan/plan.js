import { DAY_MIN, TZ_OFFSET_MIN, toDay } from "../time/clock.js";
import { instantOf } from "../time/instant.js";
import { iso } from "../wallet/wallet.js";
import { colorNow } from "../colors/colors.js";
export const DEFAULT_BLOCK_LEVEL = {
    white: 'none',
    blue: 'none',
    yellow: 'commit',
    red: 'friction',
    purple: 'remind',
};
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
