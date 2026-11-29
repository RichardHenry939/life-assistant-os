import { dayOfInstant, hmToMin, minToHm, minuteOfDay } from "../time/clock.js";
import { DEFAULT_QUIET, nightEnd, nightStart, spans } from "../time/quiet.js";
import { endFocus, endHeld, iso } from "../wallet/wallet.js";
export const STUDY = [
    ['07:30', '11:30'],
    ['14:30', '17:30'],
    ['20:00', '21:30'],
];
export const FUN = [
    ['17:30', '19:00'],
    ['21:30', '22:00'],
];
export const MIN_SLICE = 5;
export const MIN_LEFT = 10;
export const CUT = 'hết khung ngày tập trung';
const m = hmToMin;
export function subtract(wins, cuts) {
    const out = [];
    for (const [ws, we] of wins) {
        let segs = [[m(ws), m(we)]];
        for (const [cs, ce] of cuts) {
            const c = m(cs);
            const d = m(ce);
            segs = segs.flatMap(([a, b]) => {
                if (!(a < d && c < b))
                    return [[a, b]];
                const r = [];
                if (a < c)
                    r.push([a, c]);
                if (d < b)
                    r.push([d, b]);
                return r;
            });
        }
        for (const [a, b] of segs)
            if (b - a >= MIN_SLICE)
                out.push([minToHm(a), minToHm(b)]);
    }
    return out;
}
export function plan(today, busy, cfg = DEFAULT_QUIET) {
    const cuts = [...busy, ...spans(today, cfg)];
    return { study: subtract(STUDY, cuts), fun: subtract(FUN, cuts) };
}
function dayTag(a) {
    return a && typeof a === 'object' ? a.day : undefined;
}
export function enforce(st, fd, ctx) {
    const today = dayOfInstant(ctx.now);
    const hm = minuteOfDay(ctx.now);
    const on = fd !== null && fd.date === today && !fd.off;
    const inWin = on && fd.study.some(([a, b]) => m(a) <= hm && hm < m(b));
    const keep = (tag) => tag === today && inWin;
    const a = st.active;
    if (a && a.type === 'focus' && dayTag(a)) {
        const tag = dayTag(a);
        if (keep(tag))
            return null;
        return endFocus(st, ctx, iso(ctx.now.getTime()), CUT);
    }
    const h = st.held;
    if (h && dayTag(h)) {
        const tag = dayTag(h);
        if (keep(tag))
            return null;
        return endHeld(st, ctx, iso(ctx.now.getTime()), CUT);
    }
    return null;
}
const REGISTERED = 'Đã đăng ký';
const text = (v) => (typeof v === 'string' ? v : '');
const onDay = (s, d) => typeof s === 'string' && s.slice(0, 10) === d;
export function eligible(x) {
    const cfg = x.quiet ?? DEFAULT_QUIET;
    const today = dayOfInstant(x.now);
    const hm = minuteOfDay(x.now);
    const wake = nightEnd(today, cfg);
    const sleep = nightStart(today, cfg);
    if (hm < m(wake) || hm >= m(sleep))
        return [false, `Chỉ bật được từ ${wake} đến trước ${sleep}.`];
    const fd = x.focusDay;
    if (fd && fd.date === today) {
        return [false, fd.off ? 'Hôm nay ngày tập trung đã dừng, không bật lại.' : 'Hôm nay đang là ngày tập trung.'];
    }
    const cls = x.events
        .filter((e) => (e.kind === 'Class' || e.kind === 'Exam') && text(e.start).includes('T') && onDay(e.start, today))
        .filter((e) => !text(e.title).includes('NGHỈ'))
        .sort((a, b) => (text(a.start) < text(b.start) ? -1 : text(a.start) > text(b.start) ? 1 : 0));
    const c0 = cls[0];
    if (c0) {
        return [false, `Hôm nay có lịch: ${text(c0.title)} lúc ${text(c0.start).slice(11, 16)}. Chỉ ngày trống hẳn mới bấm tay được.`];
    }
    const counts = x.countsExam ?? (() => true);
    if (x.exams.some((e) => onDay(e.start, today) && counts(e)))
        return [false, 'Hôm nay có thi.'];
    const ex = (x.extracurricular?.items ?? []).find((i) => onDay(i.start, today) && (i.loai === REGISTERED || i.status === REGISTERED));
    if (ex)
        return [false, `Hôm nay có ngoại khoá đã đăng ký: ${ex.name ?? ''}.`];
    const left = STUDY.reduce((n, [a, b]) => n + Math.max(0, m(b) - Math.max(m(a), hm)), 0);
    if (left < MIN_LEFT)
        return [false, 'Hôm nay không còn khung học nào.'];
    return [true, ''];
}
