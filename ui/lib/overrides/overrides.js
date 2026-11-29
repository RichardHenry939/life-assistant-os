import {} from "../time/clock.js";
import { instantOf } from "../time/instant.js";
export const DEFAULT_MIN = 90;
export const NO_REASON = 'không ghi lý do';
export class OverrideError extends Error {
    name = 'OverrideError';
}
const str = (v) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export function checkOverride(o) {
    if (!o || typeof o.id !== 'string' || o.id.trim() === '')
        throw new OverrideError('thiếu id');
    if (!DAY_RE.test(str(o.date)) || Number.isNaN(instantOf(`${o.date}T00:00+07:00`)))
        throw new OverrideError(`ngày không hợp lệ: ${str(o.date)}`);
    if (o.hm && !HM_RE.test(o.hm))
        throw new OverrideError(`giờ không hợp lệ: ${o.hm}`);
    if (o.action !== 'nghi' && o.action !== 'doi')
        throw new OverrideError(`loại không hợp lệ: ${str(o.action)} (chỉ 'nghi' / 'doi')`);
    if (o.action === 'doi') {
        if (!o.newStart && !o.newLocation)
            throw new OverrideError('DỜI phải có giờ mới hoặc phòng mới');
        if (o.newEnd && !o.newStart)
            throw new OverrideError('DỜI có giờ kết thúc mới thì phải có giờ bắt đầu mới');
        const a = o.newStart ? instantOf(o.newStart) : 0;
        const b = o.newEnd ? instantOf(o.newEnd) : a;
        if (Number.isNaN(a) || Number.isNaN(b))
            throw new OverrideError('giờ dời không hợp lệ');
        if (b < a)
            throw new OverrideError('giờ kết thúc mới trước giờ bắt đầu mới');
    }
    return o;
}
export function classCode(e) {
    return str(e.title).split(' · ')[0].trim();
}
export function hit(e, o) {
    const st = str(e.start);
    if (e.kind !== 'Class' || !st.includes('T') || st.slice(0, 10) !== o.date)
        return false;
    if (o.code && classCode(e).toUpperCase() !== o.code.trim().toUpperCase())
        return false;
    if (o.hm && st.slice(11, 16) !== o.hm)
        return false;
    return true;
}
export function matches(events, date, code, hm) {
    return events.filter((e) => hit(e, { date, code: code ?? null, hm: hm ?? null }) && !e.overrideId);
}
export function addOverride(items, item) {
    checkOverride(item);
    return [...items.filter((x) => x.id !== item.id), item];
}
export function removeOverrides(items, by) {
    const ids = new Set(by.ids ?? []);
    const keep = [];
    const gone = [];
    for (const x of items) {
        const byDay = Boolean(by.date) && x.date === by.date && (!by.code || str(x.code).toUpperCase() === by.code.toUpperCase());
        (ids.has(x.id) || byDay ? gone : keep).push(x);
    }
    return [keep, gone];
}
function iso7(ms) {
    const d = new Date(ms + 7 * 3600000);
    return `${d.toISOString().slice(0, 16)}:00+07:00`;
}
export function applyOverrides(events, items) {
    if (items.length === 0)
        return [...events];
    return events.map((ev) => {
        if (ev.overrideId)
            return ev;
        const o = items.find((x) => hit(ev, x));
        if (!o)
            return ev;
        const why = str(o.reason).trim() || NO_REASON;
        const src = str(o.source).trim();
        const tail = (head) => head + (src ? ` — nguồn: ${src}` : '') + (ev.notes ? ` · ${ev.notes}` : '');
        const e = { ...ev, overrideId: o.id };
        if (o.action === 'doi') {
            const st = str(ev.start);
            const old = `${st.slice(8, 10)}/${st.slice(5, 7)} ${st.slice(11, 16)}`;
            if (o.newStart) {
                const ns = instantOf(o.newStart);
                let dur = DEFAULT_MIN * 60000;
                try {
                    const a = instantOf(st);
                    const b = ev.end ? instantOf(str(ev.end)) : Number.NaN;
                    if (!Number.isNaN(a) && !Number.isNaN(b) && b >= a)
                        dur = b - a;
                }
                catch {
                }
                const ne = o.newEnd ? instantOf(o.newEnd) : ns + dur;
                e.start = iso7(ns);
                e.end = iso7(ne);
            }
            if (o.newLocation)
                e.location = o.newLocation;
            e.moved = { from: ev.start ?? null, fromLocation: ev.location ?? null, reason: why, source: src };
            e.title = `${str(ev.title)} · ↪ DỜI (từ ${old})`;
            e.notes = tail(`Dời: ${why}`);
        }
        else {
            e.cancelled = { reason: why, source: src };
            e.title = `${str(ev.title)} · ❌ NGHỈ (${why})`;
            e.notes = tail(`NGHỈ: ${why}`);
        }
        return e;
    });
}
export function isCancelled(e) {
    return Boolean(e.cancelled) || str(e.title).includes('NGHỈ');
}
export function activeEvents(events) {
    return events.filter((e) => !isCancelled(e));
}
