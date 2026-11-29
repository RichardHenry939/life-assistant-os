export const USER = 'me';
export const LIMITS = { maxTurns: 6, maxPerSeat: 2, maxSeatsFirst: 4, maxText: 4000, ctxChars: 6000, ctxMessages: 24 };
const ALL = new Set(['tatca', 'all', 'moinguoi', 'ca-phong']);
export function fold(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}
export function handleOf(s) {
    const base = s.includes('/') ? s.slice(s.lastIndexOf('/') + 1) : s;
    return fold(base).replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40) || 'ghe';
}
export function rawMentions(text) {
    const out = [];
    for (const m of fold(text).matchAll(/(^|[^a-z0-9._-])@([a-z0-9][a-z0-9._-]*)/g)) {
        const h = (m[2] ?? '').replace(/[.]+$/, '');
        if (h && !out.includes(h))
            out.push(h);
    }
    return out;
}
export function mentions(text, seats, allowAll = true) {
    const r = { ids: [], all: false, disabled: [], unknown: [] };
    for (const h of rawMentions(text)) {
        if (ALL.has(h)) {
            if (allowAll)
                r.all = true;
            continue;
        }
        const s = seats.find(x => x.handle === h);
        if (!s) {
            r.unknown.push(h);
            continue;
        }
        if (!s.enabled) {
            if (!r.disabled.includes(s.id))
                r.disabled.push(s.id);
            continue;
        }
        if (!r.ids.includes(s.id))
            r.ids.push(s.id);
    }
    if (r.all)
        for (const s of seats)
            if (s.enabled && !r.ids.includes(s.id))
                r.ids.push(s.id);
    return r;
}
export function checkText(text, limits = LIMITS) {
    if (typeof text !== 'string')
        return { ok: false, reason: 'Thiếu nội dung.' };
    const t = text.trim();
    if (!t)
        return { ok: false, reason: 'Câu trống.' };
    if (t.length > limits.maxText)
        return { ok: false, reason: `Câu dài quá ${limits.maxText} ký tự.` };
    return { ok: true, text: t };
}
export function startTurns(question, seats, limits = LIMITS) {
    const m = mentions(question.text, seats, true);
    const named = m.ids.length > 0 || m.all || m.disabled.length > 0;
    const queue = named ? m.ids : seats.filter(s => s.enabled).map(s => s.id).slice(0, limits.maxSeatsFirst);
    return { q: question.id, queue: [...queue], turns: 0, perSeat: {}, stopped: queue.length ? null : 'khong_ai', skipped: m.disabled };
}
export function peek(st, limits = LIMITS) {
    if (st.stopped)
        return null;
    if (st.turns >= limits.maxTurns)
        return null;
    return st.queue[0] ?? null;
}
export function afterReply(st, reply, seats, limits = LIMITS) {
    const queue = st.queue.filter((x, i) => !(i === 0 && x === reply.from));
    const perSeat = { ...st.perSeat, [reply.from]: (st.perSeat[reply.from] ?? 0) + 1 };
    const turns = st.turns + 1;
    if (!reply.error) {
        for (const id of mentions(reply.text, seats, false).ids) {
            if (id === reply.from || queue.includes(id))
                continue;
            if ((perSeat[id] ?? 0) >= limits.maxPerSeat)
                continue;
            queue.push(id);
        }
    }
    let stopped = null;
    if (turns >= limits.maxTurns && queue.length)
        stopped = 'het_luot';
    else if (!queue.length)
        stopped = 'xong';
    return { ...st, queue: stopped === 'het_luot' ? [] : queue, turns, perSeat, stopped };
}
export function systemPrompt(seat, seats) {
    const others = seats.filter(s => s.id !== seat.id && s.enabled).map(s => '@' + s.handle);
    return [
        `Bạn là ${seat.name} (@${seat.handle}), một ghế trong Phòng họp AI của University Copilot.`,
        'Người hỏi là chủ (sinh viên). Trả lời ngắn gọn, bằng tiếng Việt, đúng câu hỏi; không bịa dữ liệu bạn không có.',
        others.length ? `Ghế khác trong phòng: ${others.join(', ')}. Chỉ gọi @tên khi thật cần ghế đó trả lời thêm.` : 'Hiện chỉ có bạn trong phòng.',
        'Không làm bài tập, bài kiểm tra hay việc có tính điểm thay chủ.',
    ].join('\n');
}
const labelOf = (from, seats) => from === USER ? 'Chủ' : (seats.find(s => s.id === from)?.name ?? from);
export function buildContext(history, seat, seats, limits = LIMITS) {
    const usable = history.filter(m => !m.error);
    const picked = [];
    let chars = 0;
    for (let i = usable.length - 1; i >= 0 && picked.length < limits.ctxMessages; i--) {
        const m = usable[i];
        const len = m.text.length + 20;
        if (picked.length && chars + len > limits.ctxChars)
            break;
        picked.unshift(m);
        chars += len;
    }
    const out = [{ role: 'system', content: systemPrompt(seat, seats) }];
    for (const m of picked) {
        const role = m.from === seat.id ? 'assistant' : 'user';
        let content = role === 'assistant' ? m.text : `[${labelOf(m.from, seats)}]: ${m.text}`;
        if (content.length > limits.ctxChars)
            content = content.slice(content.length - limits.ctxChars);
        const last = out[out.length - 1];
        if (last.role === role)
            last.content += '\n\n' + content;
        else
            out.push({ role, content });
    }
    if (out[out.length - 1].role !== 'user')
        out.push({ role: 'user', content: '[Chủ]: (tiếp tục)' });
    return out;
}
export function clipReply(text, max = 4000) {
    const t = text.trim();
    return t.length > max ? t.slice(0, max) + ' …' : t;
}
