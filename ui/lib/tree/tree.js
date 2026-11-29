import { hmToMin } from "../time/clock.js";
import { instantOf } from "../time/instant.js";
import { DEFAULT_QUIET } from "../time/quiet.js";
export const TREE_GREEN = 1 / 180;
export const TREE_GRAY = 1 / 360;
const EPS = 1e-9;
const GOAL = 1;
const H = 3600000;
const hours = (hm) => hmToMin(hm) / 60;
function inn(sp, t) {
    return (sp ?? []).some((x) => t >= x[0] && t < x[1]);
}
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
export function treeFate(r) {
    if (r.won)
        return 'bloom';
    if (!r.over)
        return 'growing';
    if (r.noGray)
        return 'alive';
    return r.green === 0 || r.p <= -1 ? 'wilted' : 'alive';
}
