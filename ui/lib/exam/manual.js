// Lịch thi nhập tay cho môn chỉ thông báo miệng; ra `ExamEvent` (mã môn đầu `notes`) để dùng chung upcoming / subject / review.
// Chưa rõ ngày: không bịa ngày, chỉ hiện "dự kiến"; ngày đã qua → "đã thi"; còn tới → đi đường lịch thi thường.
// Gộp với nguồn số: nguồn số đã có đúng môn + ngày thì giữ nguồn số, bỏ mục nhập tay.
import {} from "../time/clock.js";
import { instantOf } from "../time/instant.js";
import { ExamError } from "./exam.js";
export const DEFAULT_SOURCE = 'lời chủ';
const KIND_VN = { GK: 'giữa kỳ', CK: 'cuối kỳ' };
const s = (v) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim());
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Kiểm một mục trước khi lưu; sai thì ném `ExamError`. Ngày trống được phép (chưa rõ ngày). */
export function checkManual(e) {
    if (!e || s(e.id) === '')
        throw new ExamError('thiếu id');
    if (s(e.code) === '')
        throw new ExamError('thiếu mã học phần');
    const d = s(e.date);
    if (d !== '' && (!DAY_RE.test(d) || Number.isNaN(instantOf(`${d}T00:00+07:00`))))
        throw new ExamError(`ngày không hợp lệ: ${d}`);
    return e;
}
/** Mục nhập tay kèm nguồn mặc định "lời chủ". */
export function withSource(items) {
    return items.map((e) => ({ ...e, source: s(e.source) || DEFAULT_SOURCE }));
}
/**
 * Gộp nguồn số với nhập tay. `digital` là các kỳ thi đã có (khoá = mã + ngày, đọc qua `keyOf`).
 * Mục nhập tay có ngày trùng khoá nguồn số → bỏ (giữ nguồn số); còn lại → thêm vào cuối.
 */
export function mergeManual(digital, manual, keyOf) {
    const known = new Set(digital.map((x) => keyOf(x).join('|')));
    const out = [...digital];
    for (const e of withSource(manual)) {
        const k = `${s(e.code)}|${s(e.date)}`;
        if (s(e.date) !== '' && known.has(k))
            continue;
        out.push(e);
        known.add(k);
    }
    return out;
}
const pad = (n) => n.padStart(2, '0');
/** Mục lịch kiểu `ExamEvent` của các mục nhập tay CÓ ngày. Kíp "8h10-9h40" → giờ bắt đầu / kết thúc; không đọc được → cả ngày. */
export function manualEvents(items, today = null) {
    const out = [];
    for (const e of withSource(items)) {
        const day = s(e.date);
        if (!DAY_RE.test(day))
            continue; // chưa rõ ngày: không bịa
        const hm = [...s(e.slot).matchAll(/(\d{1,2})h(\d{2})/g)].map((m) => `${pad(m[1])}:${m[2]}`);
        const iso = (t) => `${day}T${t}:00+07:00`;
        const start = hm.length ? iso(hm[0]) : day;
        const end = hm.length >= 2 ? iso(hm[hm.length - 1]) : start;
        const done = today !== null && day < today;
        const extra = [hm.length ? '' : s(e.slot), s(e.format), s(e.score) ? `điểm ${s(e.score)}` : '', done ? 'đã thi' : '', `nguồn: ${s(e.source)}`].filter(Boolean);
        const kind = s(e.kind) || 'GK';
        const tag = kind === 'GK' ? ' GK' : kind === 'CK' ? ' CK' : '';
        out.push({
            kind: 'Exam',
            title: `Thi${tag}: ${s(e.name) || s(e.code)}`,
            start,
            end,
            location: s(e.room),
            notes: `${s(e.code)} · ${kind}` + extra.map((x) => ` · ${x}`).join(''),
            source: 'manual',
        });
    }
    return out;
}
/** Trạng thái một mục nhập tay hôm nay: chưa rõ ngày → 'du_kien'; đã qua → 'da_thi'; còn tới → null (đi đường lịch thi thường). */
export function manualStatusOf(e, today) {
    const d = s(e.date);
    if (d === '')
        return 'du_kien';
    return d < today ? 'da_thi' : null;
}
/** Dòng bảng trạng thái cho các mục nhập tay chưa rõ ngày hoặc đã thi, xếp: dự kiến trước, rồi ngày, rồi mã. */
export function manualStatus(items, today) {
    const rows = [];
    for (const e of withSource(items)) {
        const st = manualStatusOf(e, today);
        if (st === null)
            continue;
        const kind = s(e.kind) || null;
        const lbl = kind ? KIND_VN[kind] ?? kind : '';
        const name = s(e.name) || s(e.code);
        rows.push({
            code: s(e.code),
            name: lbl ? `${name} (${lbl})` : name,
            kind,
            status: st,
            date: s(e.date) || null,
            slot: s(e.slot) || null,
            room: s(e.room) || null,
            format: s(e.format) || null,
            score: s(e.score) || null,
            note: [s(e.expected), s(e.slot), s(e.room), s(e.format), s(e.score) ? `điểm ${s(e.score)}` : ''].filter(Boolean).join('; '),
            source: s(e.source),
        });
    }
    const ord = { du_kien: 0, da_thi: 1 };
    const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0); // so theo mã ký tự (tất định, không theo locale máy)
    return rows.sort((a, b) => ord[a.status] - ord[b.status] || cmp(a.date ?? '', b.date ?? '') || cmp(a.code, b.code));
}
