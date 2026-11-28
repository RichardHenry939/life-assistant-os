// Phòng họp: luật thuần cho tin, ghế, lượt nói, cắt lịch sử theo ngữ cảnh; giờ (`at`) và mã tin (`id`) do vỏ truyền.
// Chống vòng lặp giữa các ghế: mỗi câu của chủ tổng lượt AI ≤ `maxTurns`, mỗi ghế ≤ `maxPerSeat`; ghế AI không được dùng @tatca.
// Chủ gọi @tên → chỉ ghế đó; không gọi ai → mọi ghế bật lần lượt (≤ `maxSeatsFirst`); ghế nhắc @ghế khác → thêm vào hàng chờ.
export const USER = 'me';
// Đi tắt: ngân sách ngữ cảnh tính theo KÝ TỰ, không đếm token. 6000 ký tự ≈ 2–3k token tiếng Việt, vừa ngữ cảnh 8k
// cùng phần trả lời. Có bộ đếm token của mô hình thì thay.
export const LIMITS = { maxTurns: 6, maxPerSeat: 2, maxSeatsFirst: 4, maxText: 4000, ctxChars: 6000, ctxMessages: 24 };
const ALL = new Set(['tatca', 'all', 'moinguoi', 'ca-phong']);
/** Bỏ dấu tiếng Việt, chữ thường. */
export function fold(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}
/** Tên gọi @ từ mã mô hình / tên: bỏ tiền tố "tổ-chức/", bỏ dấu, chỉ giữ a-z 0-9 . _ - */
export function handleOf(s) {
    const base = s.includes('/') ? s.slice(s.lastIndexOf('/') + 1) : s;
    return fold(base).replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40) || 'ghe';
}
/** Lấy các @tên trong câu (đã chuẩn hoá), theo thứ tự, không lặp. Dấu chấm / phẩy cuối không tính vào tên. */
export function rawMentions(text) {
    const out = [];
    for (const m of fold(text).matchAll(/(^|[^a-z0-9._-])@([a-z0-9][a-z0-9._-]*)/g)) {
        const h = (m[2] ?? '').replace(/[.]+$/, '');
        if (h && !out.includes(h))
            out.push(h);
    }
    return out;
}
/** Ghế được gọi trong câu. `allowAll` = cho phép @tatca (chỉ câu của chủ). */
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
/** Bắt đầu một câu hỏi của chủ. */
export function startTurns(question, seats, limits = LIMITS) {
    const m = mentions(question.text, seats, true);
    // Gọi đích danh (kể cả gọi ghế đang tắt) → chỉ ghế được gọi; ghế tắt thì không ai nói (không tự chuyển cho ghế khác).
    const named = m.ids.length > 0 || m.all || m.disabled.length > 0;
    const queue = named ? m.ids : seats.filter(s => s.enabled).map(s => s.id).slice(0, limits.maxSeatsFirst);
    return { q: question.id, queue: [...queue], turns: 0, perSeat: {}, stopped: queue.length ? null : 'khong_ai', skipped: m.disabled };
}
/** Lấy ghế nói kế tiếp (không đổi state). null = dừng. */
export function peek(st, limits = LIMITS) {
    if (st.stopped)
        return null;
    if (st.turns >= limits.maxTurns)
        return null;
    return st.queue[0] ?? null;
}
/** Cập nhật sau khi một ghế đã nói (hoặc lỗi). Trả state mới. */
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
/**
 * Ngữ cảnh OpenAI-style cho một ghế: system + lịch sử gần nhất vừa ngân sách (ký tự + số tin).
 * Tin của chính ghế → assistant; tin chủ / ghế khác → user, có nhãn "[tên]: ". Tin lỗi bỏ qua.
 * Hai tin liền cùng vai được gộp (vài khuôn chat đòi xen kẽ user/assistant). Tin cuối luôn có (cắt nếu quá dài).
 */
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
    // Khuôn chat cần lượt cuối là user: nếu tin cuối là của chính ghế (hiếm) thì thêm nhắc.
    if (out[out.length - 1].role !== 'user')
        out.push({ role: 'user', content: '[Chủ]: (tiếp tục)' });
    return out;
}
/** Cắt phần trả lời quá dài của mô hình (giữ đầu). */
export function clipReply(text, max = 4000) {
    const t = text.trim();
    return t.length > max ? t.slice(0, max) + ' …' : t;
}
