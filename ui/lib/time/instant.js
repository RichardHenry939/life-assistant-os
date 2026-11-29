const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?(Z|[+-]\d{2}:\d{2})?$/;
export class TzError extends Error {
    name = 'TzError';
}
export function instantOf(s) {
    const m = ISO_RE.exec(s);
    if (!m)
        return Number.NaN;
    const [, y, mo, d, h = '00', mi = '00', se = '00', fr = '', tz] = m;
    const base = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se, Number((fr + '000').slice(0, 3)));
    const chk = new Date(base);
    if (chk.getUTCMonth() !== +mo - 1 || chk.getUTCDate() !== +d || +h > 23 || +mi > 59 || +se > 59)
        return Number.NaN;
    if (!tz)
        throw new TzError(`thời điểm thiếu múi giờ: '${s}'`);
    const off = tz === 'Z' ? 0 : (tz[0] === '-' ? -1 : 1) * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(4, 6)));
    return base - off * 60000;
}
