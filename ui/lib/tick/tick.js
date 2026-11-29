import { byUser, endFocus, endFun, endHeld, holdSignal, iso, leftS, pause, progress, resume, settle, } from "../wallet/wallet.js";
import {} from "../colors/colors.js";
const MSG = {
    breakStart: (m) => ['UC · Đã bắt đầu nghỉ', `Nghỉ ${m} phút, đã gỡ chặn. Hết nghỉ UC tự chặn lại.`],
    focusStart: (m) => ['UC · Đã bắt đầu tập trung', `Khối ${m} phút, đã chặn lại.`],
    heldEnd: (why, blocks) => [
        'UC · đã kết thúc tập trung',
        `Đang là ${why}. Phiên tập trung đang giữ đã chốt (${blocks} khối).`,
    ],
    end: (why, blocks, reward) => [
        'UC · đã kết thúc tập trung',
        `Đang là ${why}. Phiên tập trung kết thúc (${blocks} khối, +${reward} phút ví). Đi ngủ thôi.`,
    ],
    funEnd: (why, spent) => [
        'UC · đã dừng giải trí',
        `Đang là ${why}. Phiên giải trí kết thúc, ví chỉ trừ ${spent} phút đã dùng. Đi tập thôi.`,
    ],
    funEndSleep: (why, spent) => [
        'UC · đã dừng giải trí',
        `Đang là ${why}. Phiên giải trí kết thúc, ví chỉ trừ ${spent} phút đã dùng. Đi ngủ thôi.`,
    ],
    pause: (why) => [
        'UC · đã tạm dừng tập trung',
        `Đang là ${why}. Phiên tập trung tạm dừng, đã gỡ chặn. Hết giờ này UC tự tiếp tục.`,
    ],
    hold: () => ['UC · hết khung thể dục', 'Phiên vẫn đang do bạn tự dừng, đã chặn lại.'],
    resume: (was) => [
        'UC · tập trung tiếp tục',
        `${was === 'purple' ? 'Hết giờ ăn / đi bộ' : 'Hết khung thể dục'}. Phiên tập trung tự chạy lại, đã chặn lại.`,
    ],
};
const notify = (ctx, n) => ctx.notices?.push(n);
const emit = (ctx, s) => ctx.signals?.push(s);
const isoS = (t) => iso(Math.floor(t / 1000) * 1000);
export function phaseSync(st, ctx) {
    const a = st.active;
    const p = progress(st, ctx);
    if (!a || !p || (p.phase !== 'focus' && p.phase !== 'break'))
        return { notice: null, changed: false };
    const key = `${p.phase}${p.index}`;
    const prev = a.phase_seen;
    a.phase_seen = key;
    if (prev === key)
        return { notice: null, changed: false };
    if (p.phase === 'break') {
        emit(ctx, [false, null]);
        return { notice: MSG.breakStart(p.phase_min), changed: true };
    }
    emit(ctx, [true, isoS(ctx.now.getTime() + leftS(st, ctx) * 1000)]);
    if (prev === undefined && p.index === 0)
        return { notice: null, changed: true };
    return { notice: MSG.focusStart(p.phase_min), changed: true };
}
function focusOf(st) {
    const a = st.active;
    return a && a.type === 'focus' ? a : null;
}
function markUser(a) {
    if (byUser(a))
        a.user_held = true;
}
export function tick(st, color, why, ctx, hooks = {}) {
    settle(st, ctx);
    hooks.enforce?.(st, ctx);
    const cur = st.active;
    if (!cur)
        return 'idle';
    if (byUser(cur))
        holdSignal(st, ctx);
    if (cur.type === 'focus' && !cur.paused_at) {
        const { notice } = phaseSync(st, ctx);
        if (notice)
            notify(ctx, notice);
    }
    if (color === 'yellow') {
        const a = st.active;
        if (a?.type === 'fun') {
            const r = endHeld(st, ctx, null, 'giờ ngủ');
            if (r)
                notify(ctx, MSG.heldEnd(why, r.blocks));
            const { spent } = endFun(st, ctx);
            notify(ctx, MSG.funEndSleep(why, spent));
            return ['fun_end', why];
        }
        if (!a)
            return null;
        const r = endFocus(st, ctx, iso(ctx.now.getTime()), 'giờ ngủ');
        notify(ctx, MSG.end(why, r.blocks, r.reward));
        return ['end', why];
    }
    if (color === 'red' || color === 'purple') {
        if (color === 'red' && st.active?.type === 'fun') {
            const { spent } = endFun(st, ctx);
            const back = focusOf(st);
            if (back) {
                markUser(back);
                pause(st, ctx, why, 'uc');
                back.auto = color;
            }
            notify(ctx, MSG.funEnd(why, spent));
            return ['fun_end', why];
        }
        const a = st.active;
        if (!a || a.type !== 'focus' || a.auto === color)
            return null;
        if (a.paused_at && byUser(a) && color === 'purple')
            return null;
        markUser(a);
        pause(st, ctx, why, 'uc');
        a.auto = color;
        notify(ctx, MSG.pause(why));
        return ['pause', why];
    }
    const a = st.active;
    if (a?.type === 'focus' && a.paused_at && (a.auto === 'red' || a.auto === 'purple') && !byUser(a)) {
        const was = a.auto;
        if (a.user_held) {
            delete a.user_held;
            delete a.auto;
            delete a.forced;
            a.paused_by = 'user';
            holdSignal(st, ctx);
            notify(ctx, MSG.hold());
            return ['hold', was];
        }
        resume(st, ctx);
        notify(ctx, MSG.resume(was));
        return ['resume', was];
    }
    if (a?.type === 'focus' && a.paused_at && !byUser(a))
        emit(ctx, [false, null]);
    return null;
}
