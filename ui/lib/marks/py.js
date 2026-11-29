import { TZ_OFFSET_MIN } from "../time/clock.js";
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?(Z|[+-]\d{2}:\d{2})?$/;
export function parseIso(s) {
    if (typeof s !== 'string')
        return Number.NaN;
    const m = ISO_RE.exec(s);
    if (!m)
        return Number.NaN;
    const [, y, mo, d, h = '00', mi = '00', se = '00', fr = '', tz] = m;
    const base = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se, Number((fr + '000').slice(0, 3)));
    const chk = new Date(base);
    if (chk.getUTCMonth() !== +mo - 1 || chk.getUTCDate() !== +d || +h > 23 || +mi > 59 || +se > 59)
        return Number.NaN;
    let off = TZ_OFFSET_MIN;
    if (tz === 'Z')
        off = 0;
    else if (tz)
        off = (tz[0] === '-' ? -1 : 1) * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(4, 6)));
    return base - off * 60000;
}
export function pyRound(x) {
    if (Math.abs(x % 1) === 0.5)
        return 2 * Math.round(x / 2);
    return Math.round(x);
}
export function pyG(x) {
    if (!Number.isFinite(x))
        return String(x);
    if (x === 0)
        return '0';
    const strip = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
    const [mant, ex] = x.toExponential(5).split('e');
    const e = Number(ex);
    if (e < -4 || e >= 6)
        return `${strip(mant)}e${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
    return strip(x.toFixed(Math.max(0, 5 - e)));
}
export function local7(ms) {
    const d = new Date(ms + TZ_OFFSET_MIN * 60000);
    return { h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), day: d.getUTCDate(), month: d.getUTCMonth() + 1 };
}
export function pyFalsy(x) {
    if (x === null || x === undefined || x === false || x === 0 || x === '')
        return true;
    if (Array.isArray(x))
        return x.length === 0;
    if (typeof x === 'object')
        return Object.keys(x).length === 0;
    return false;
}
