export const TASKS = ['reader', 'chat', 'lecture', 'night'];
export const TASK_LABEL = {
    reader: 'Đọc việc', chat: 'Ghế chat', lecture: 'Dịch thuật viên ghi bài giảng', night: 'Xử lý đêm',
};
export const DAY_TASKS = ['reader', 'chat', 'lecture'];
export const NIGHT_TASKS = ['night'];
export const DEFAULT_ASSIGNMENT = {
    reader: 'liquid/lfm2.5-1.2b', chat: 'qwen3-8b', lecture: 'qwen3-8b', night: 'qwen3-14b',
};
export const GB = 1e9;
export const CTX_TOKENS = 8192;
export const BASE_GB = 2;
export const MAX_ROTATING = 2;
export const CEIL = {
    noAi: 2,
    normal: 3.5,
    day1: 10,
    day2: 16.5,
    night: 13,
};
export const KV_COEF = 0.21;
export const KV_EXP = 0.8;
export function estimateRamGB(m, ctx = CTX_TOKENS) {
    const kv = KV_COEF * Math.pow(Math.max(m.paramsB, 0), KV_EXP) * (ctx / CTX_TOKENS);
    return round2(m.sizeBytes / GB + kv);
}
const round2 = (x) => Math.round(x * 100) / 100;
export const find = (cat, id) => (id ? cat.find((m) => m.id === id) : undefined);
export function ceilingGB(frame, hasReader, rotating) {
    if (frame === 'night')
        return rotating === 0 ? CEIL.noAi : CEIL.night;
    if (rotating === 0)
        return hasReader ? CEIL.normal : CEIL.noAi;
    return rotating === 1 ? CEIL.day1 : CEIL.day2;
}
const fmt = (x) => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
export function canLoad(cat, frame, loaded, want, readerId = null) {
    const m = find(cat, want);
    if (!m)
        return { ok: false, reason: `Không có mô hình "${want}" trong kho.` };
    if (m.kind !== 'llm')
        return { ok: false, reason: `${m.id} là mô hình nhúng (embedding), không sinh chữ — không gắn được nhiệm vụ.` };
    const set = [...new Set([...loaded, want])];
    for (const id of set)
        if (!find(cat, id))
            return { ok: false, reason: `Không có mô hình "${id}" trong kho.` };
    if (frame === 'night' && set.length > 1)
        return { ok: false, reason: 'Đêm chỉ nạp 1 mô hình (đã gỡ đọc việc); gỡ mô hình đang nạp trước.' };
    const hasReader = frame === 'day' && !!readerId && set.includes(readerId);
    const rotating = set.filter((id) => !(frame === 'day' && id === readerId)).length;
    if (frame === 'day' && rotating > MAX_ROTATING)
        return { ok: false, reason: `Ngày tối đa ${MAX_ROTATING} slot thay phiên ngoài Đọc việc.` };
    const total = round2(BASE_GB + set.reduce((s, id) => s + estimateRamGB(find(cat, id)), 0));
    const ceil = ceilingGB(frame, hasReader, rotating);
    if (total > ceil) {
        const what = frame === 'night' ? 'trần đêm' : rotating === 0 ? 'trần lúc thường' : `trần ngày khi nạp ${rotating} mô hình thay phiên`;
        return { ok: false, totalGB: total, ceilingGB: ceil,
            reason: `Ước ${fmt(total)} GB vượt ${what} ${fmt(ceil)} GB (gồm UC ${fmt(BASE_GB)} GB; ${m.id} ≈ ${fmt(estimateRamGB(m))} GB).` };
    }
    return { ok: true, totalGB: total, ceilingGB: ceil };
}
export function planFrame(cat, frame, a) {
    const tasks = frame === 'day' ? DAY_TASKS : NIGHT_TASKS;
    const slots = [];
    const unassigned = [];
    let reason;
    const loaded = [];
    const readerId = frame === 'day' ? a.reader : null;
    for (const t of tasks) {
        const id = a[t];
        if (!id) {
            unassigned.push(t);
            continue;
        }
        const s = slots.find((x) => x.model === id);
        if (s) {
            s.tasks.push(t);
            continue;
        }
        const v = canLoad(cat, frame, loaded, id, readerId);
        if (!v.ok) {
            reason ??= `${TASK_LABEL[t]}: ${v.reason}`;
        }
        const m = find(cat, id);
        slots.push({ model: id, tasks: [t], ramGB: m ? estimateRamGB(m) : 0 });
        loaded.push(id);
    }
    const hasReader = frame === 'day' && !!readerId && loaded.includes(readerId);
    const rotating = loaded.filter((id) => !(frame === 'day' && id === readerId)).length;
    const totalGB = round2(BASE_GB + slots.reduce((s, x) => s + x.ramGB, 0));
    const plan = { frame, slots, unassigned, totalGB, ceilingGB: ceilingGB(frame, hasReader, Math.min(rotating, MAX_ROTATING)), ok: !reason };
    if (reason)
        plan.reason = reason;
    return plan;
}
export function tryAssign(cat, a, task, model) {
    const next = { ...a, [task]: model };
    for (const f of ['day', 'night']) {
        const tasks = f === 'day' ? DAY_TASKS : NIGHT_TASKS;
        if (!tasks.includes(task))
            continue;
        const p = planFrame(cat, f, next);
        if (!p.ok)
            return { ok: false, reason: p.reason ?? 'Vượt trần.' };
    }
    return { ok: true, next };
}
export const NIGHT_DEFAULT = { start: 22 * 60, end: 6 * 60 };
export function frameAt(minute, nightStart, nightEnd) {
    const inNight = nightStart > nightEnd ? (minute >= nightStart || minute < nightEnd) : (minute >= nightStart && minute < nightEnd);
    return inNight ? 'night' : 'day';
}
export function transition(loaded, target) {
    const want = target.slots.map((s) => s.model);
    return { unload: loaded.filter((id) => !want.includes(id)), load: want.filter((id) => !loaded.includes(id)) };
}
export function tasksOf(a, model) {
    return TASKS.filter((t) => a[t] === model);
}
