import { applyOp, liveRows } from "./merge.js";
import { instantOf } from "../time/instant.js";
function ms(iso) {
    const t = instantOf(iso);
    if (Number.isNaN(t))
        throw new RangeError(`thời điểm không hợp lệ: ${iso}`);
    return t;
}
function asSession(id, d) {
    return { ...d, id, cut: typeof d['cut'] === 'number' ? d['cut'] : 0 };
}
function asLedger(id, d) {
    return {
        id,
        at: String(d['at']),
        kind: d['kind'],
        min: Number(d['min']),
        ref: typeof d['ref'] === 'string' ? d['ref'] : null,
        note: typeof d['note'] === 'string' ? d['note'] : '',
        device: String(d['device']),
    };
}
function overlapMs(s, e, kept) {
    let total = 0;
    for (const [a, b] of kept) {
        const lo = Math.max(a, s);
        const hi = Math.min(b, e);
        if (hi > lo)
            total += hi - lo;
    }
    return total;
}
function addInterval(kept, s, e) {
    const all = [...kept, [s, e]].sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const iv of all) {
        const last = out[out.length - 1];
        if (last !== undefined && iv[0] <= last[1])
            last[1] = Math.max(last[1], iv[1]);
        else
            out.push([iv[0], iv[1]]);
    }
    return out;
}
export function cutOverlaps(sessions, blocksOf) {
    const focus = sessions
        .filter((s) => s.type === 'focus')
        .sort((x, y) => ms(x.start) - ms(y.start) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    let kept = [];
    const cutById = new Map();
    for (const s of focus) {
        const a = ms(s.start);
        const b = Math.max(a, ms(s.end));
        const ov = overlapMs(a, b, kept);
        if (ov > 0) {
            const cutMin = ov / 60000;
            const next = { ...s, cut: s.cut + cutMin, focus_min: Math.max(0, s.focus_min - cutMin) };
            next.blocks = Math.min(s.blocks, blocksOf(next));
            cutById.set(s.id, next);
        }
        kept = addInterval(kept, a, b);
    }
    return sessions.map((s) => cutById.get(s.id) ?? s);
}
const FOCUS_ROW = /^f:(.+):(\d+)$/;
export function derivedRevokes(sessions, ledger) {
    const blocks = new Map(sessions.map((s) => [s.id, s]));
    const revoked = new Set(ledger.filter((r) => r.kind === 'revoke' && r.ref !== null).map((r) => r.ref));
    const out = [];
    for (const r of ledger) {
        if (r.kind !== 'focus')
            continue;
        const m = FOCUS_ROW.exec(r.id);
        if (m === null)
            continue;
        const s = blocks.get(m[1]);
        if (s === undefined || Number(m[2]) <= s.blocks || revoked.has(r.id))
            continue;
        out.push({
            id: `r:${r.id}`,
            at: s.start,
            kind: 'revoke',
            min: r.min,
            ref: r.id,
            note: 'gộp hai máy: phiên chồng giờ bị cắt',
            device: 'merge',
        });
    }
    return out.sort((x, y) => (x.id < y.id ? -1 : 1));
}
export const REVOKE_WRITE_MAX = 200;
export function writeRevokes(state, blocksOf, makeOp, max = REVOKE_WRITE_MAX) {
    const sessions = cutOverlaps(liveRows(state, 'sessions').map((r) => asSession(r.id, r.data)), blocksOf);
    const base = liveRows(state, 'ledger').map((r) => asLedger(r.id, r.data));
    const out = [];
    for (const r of derivedRevokes(sessions, base)) {
        if (out.length >= max)
            break;
        const op = makeOp(r.id, { at: r.at, kind: r.kind, min: r.min, ref: r.ref, note: r.note, device: r.device });
        applyOp(state, op);
        out.push(op);
    }
    return out;
}
export function signedMin(r) {
    if (r.kind === 'focus' || r.kind === 'deadline')
        return r.min;
    if (r.kind === 'fun')
        return -r.min;
    return 0;
}
export function balance(ledger) {
    const byId = new Map(ledger.map((r) => [r.id, r]));
    const done = new Set();
    let sum = 0;
    for (const r of ledger) {
        if (r.kind !== 'revoke')
            sum += signedMin(r);
        else if (r.ref !== null && !done.has(r.ref)) {
            const target = byId.get(r.ref);
            if (target !== undefined && target.kind !== 'revoke') {
                done.add(r.ref);
                sum -= signedMin(target);
            }
        }
    }
    return sum;
}
export function funBlockedByBalance(bal) {
    return bal < 0;
}
export function walletView(state, blocksOf) {
    const sessions = cutOverlaps(liveRows(state, 'sessions').map((r) => asSession(r.id, r.data)), blocksOf);
    const base = liveRows(state, 'ledger').map((r) => asLedger(r.id, r.data));
    const ledger = [...base, ...derivedRevokes(sessions, base)].sort((x, y) => (x.id < y.id ? -1 : 1));
    return { sessions, ledger, balance: balance(ledger) };
}
export function otherActiveDevices(state, myDevice) {
    return liveRows(state, 'session_state')
        .filter((r) => r.id !== myDevice && r.data['active'] !== null && r.data['active'] !== undefined)
        .map((r) => r.id);
}
export function mayStartFocus(state, myDevice, connected) {
    return !connected || otherActiveDevices(state, myDevice).length === 0;
}
