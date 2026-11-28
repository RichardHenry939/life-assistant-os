// Phòng họp: luật thuần cho tin, ghế, lượt nói, cắt lịch sử theo ngữ cảnh; giờ (`at`) và mã tin (`id`) do vỏ truyền.
// Chống vòng lặp giữa các ghế: mỗi câu của chủ tổng lượt AI ≤ `maxTurns`, mỗi ghế ≤ `maxPerSeat`; ghế AI không được dùng @tatca.
// Chủ gọi @tên → chỉ ghế đó; không gọi ai → mọi ghế bật lần lượt (≤ `maxSeatsFirst`); ghế nhắc @ghế khác → thêm vào hàng chờ.

export const USER = 'me';
export type SeatKind = 'local' | 'api' | 'claude';

export interface Seat {
  id: string;          // khoá ổn định (vd 'local:qwen3-8b', 'api:free', 'claude')
  handle: string;      // tên gọi sau @, đã chuẩn hoá (handleOf)
  name: string;        // tên hiện
  kind: SeatKind;
  enabled: boolean;
  note?: string;       // lý do tắt / trạng thái ("chưa có khoá", "chưa nạp"…)
}

export interface Msg {
  id: string;
  at: string;          // ISO, vỏ truyền
  from: string;        // USER hoặc seat.id
  text: string;
  q?: string;          // id câu hỏi gốc của chủ (tin AI)
  error?: boolean;     // ghế lỗi / quá giờ — không đưa vào ngữ cảnh
}

export interface Limits {
  maxTurns: number;
  maxPerSeat: number;
  maxSeatsFirst: number;
  maxText: number;      // ký tự tối đa của một câu chủ gửi
  ctxChars: number;     // ngân sách ký tự lịch sử đưa vào ngữ cảnh mô hình
  ctxMessages: number;
}

// Đi tắt: ngân sách ngữ cảnh tính theo KÝ TỰ, không đếm token. 6000 ký tự ≈ 2–3k token tiếng Việt, vừa ngữ cảnh 8k
// cùng phần trả lời. Có bộ đếm token của mô hình thì thay.
export const LIMITS: Limits = { maxTurns: 6, maxPerSeat: 2, maxSeatsFirst: 4, maxText: 4000, ctxChars: 6000, ctxMessages: 24 };

const ALL = new Set(['tatca', 'all', 'moinguoi', 'ca-phong']);

/** Bỏ dấu tiếng Việt, chữ thường. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}

/** Tên gọi @ từ mã mô hình / tên: bỏ tiền tố "tổ-chức/", bỏ dấu, chỉ giữ a-z 0-9 . _ - */
export function handleOf(s: string): string {
  const base = s.includes('/') ? s.slice(s.lastIndexOf('/') + 1) : s;
  return fold(base).replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40) || 'ghe';
}

/** Lấy các @tên trong câu (đã chuẩn hoá), theo thứ tự, không lặp. Dấu chấm / phẩy cuối không tính vào tên. */
export function rawMentions(text: string): string[] {
  const out: string[] = [];
  for (const m of fold(text).matchAll(/(^|[^a-z0-9._-])@([a-z0-9][a-z0-9._-]*)/g)) {
    const h = (m[2] ?? '').replace(/[.]+$/, '');
    if (h && !out.includes(h)) out.push(h);
  }
  return out;
}

export interface MentionResult { ids: string[]; all: boolean; disabled: string[]; unknown: string[] }

/** Ghế được gọi trong câu. `allowAll` = cho phép @tatca (chỉ câu của chủ). */
export function mentions(text: string, seats: readonly Seat[], allowAll = true): MentionResult {
  const r: MentionResult = { ids: [], all: false, disabled: [], unknown: [] };
  for (const h of rawMentions(text)) {
    if (ALL.has(h)) { if (allowAll) r.all = true; continue; }
    const s = seats.find(x => x.handle === h);
    if (!s) { r.unknown.push(h); continue; }
    if (!s.enabled) { if (!r.disabled.includes(s.id)) r.disabled.push(s.id); continue; }
    if (!r.ids.includes(s.id)) r.ids.push(s.id);
  }
  if (r.all) for (const s of seats) if (s.enabled && !r.ids.includes(s.id)) r.ids.push(s.id);
  return r;
}

export type CheckText = { ok: true; text: string } | { ok: false; reason: string };
export function checkText(text: unknown, limits: Limits = LIMITS): CheckText {
  if (typeof text !== 'string') return { ok: false, reason: 'Thiếu nội dung.' };
  const t = text.trim();
  if (!t) return { ok: false, reason: 'Câu trống.' };
  if (t.length > limits.maxText) return { ok: false, reason: `Câu dài quá ${limits.maxText} ký tự.` };
  return { ok: true, text: t };
}

// ---------- vòng lượt ----------
export interface TurnState {
  q: string;                         // id câu hỏi của chủ
  queue: string[];                   // ghế chờ nói
  turns: number;                     // số lượt AI đã nói
  perSeat: Record<string, number>;
  stopped: null | 'het_luot' | 'xong' | 'khong_ai';
  skipped: string[];                 // ghế được gọi nhưng đang tắt (để vỏ báo)
}

/** Bắt đầu một câu hỏi của chủ. */
export function startTurns(question: Msg, seats: readonly Seat[], limits: Limits = LIMITS): TurnState {
  const m = mentions(question.text, seats, true);
  // Gọi đích danh (kể cả gọi ghế đang tắt) → chỉ ghế được gọi; ghế tắt thì không ai nói (không tự chuyển cho ghế khác).
  const named = m.ids.length > 0 || m.all || m.disabled.length > 0;
  const queue = named ? m.ids : seats.filter(s => s.enabled).map(s => s.id).slice(0, limits.maxSeatsFirst);
  return { q: question.id, queue: [...queue], turns: 0, perSeat: {}, stopped: queue.length ? null : 'khong_ai', skipped: m.disabled };
}

/** Lấy ghế nói kế tiếp (không đổi state). null = dừng. */
export function peek(st: TurnState, limits: Limits = LIMITS): string | null {
  if (st.stopped) return null;
  if (st.turns >= limits.maxTurns) return null;
  return st.queue[0] ?? null;
}

/** Cập nhật sau khi một ghế đã nói (hoặc lỗi). Trả state mới. */
export function afterReply(st: TurnState, reply: Msg, seats: readonly Seat[], limits: Limits = LIMITS): TurnState {
  const queue = st.queue.filter((x, i) => !(i === 0 && x === reply.from));
  const perSeat = { ...st.perSeat, [reply.from]: (st.perSeat[reply.from] ?? 0) + 1 };
  const turns = st.turns + 1;
  if (!reply.error) {
    for (const id of mentions(reply.text, seats, false).ids) {
      if (id === reply.from || queue.includes(id)) continue;
      if ((perSeat[id] ?? 0) >= limits.maxPerSeat) continue;
      queue.push(id);
    }
  }
  let stopped: TurnState['stopped'] = null;
  if (turns >= limits.maxTurns && queue.length) stopped = 'het_luot';
  else if (!queue.length) stopped = 'xong';
  return { ...st, queue: stopped === 'het_luot' ? [] : queue, turns, perSeat, stopped };
}

// ---------- ngữ cảnh cho mô hình ----------
export interface ChatMsg { role: 'system' | 'user' | 'assistant'; content: string }

export function systemPrompt(seat: Seat, seats: readonly Seat[]): string {
  const others = seats.filter(s => s.id !== seat.id && s.enabled).map(s => '@' + s.handle);
  return [
    `Bạn là ${seat.name} (@${seat.handle}), một ghế trong Phòng họp AI của University Copilot.`,
    'Người hỏi là chủ (sinh viên). Trả lời ngắn gọn, bằng tiếng Việt, đúng câu hỏi; không bịa dữ liệu bạn không có.',
    others.length ? `Ghế khác trong phòng: ${others.join(', ')}. Chỉ gọi @tên khi thật cần ghế đó trả lời thêm.` : 'Hiện chỉ có bạn trong phòng.',
    'Không làm bài tập, bài kiểm tra hay việc có tính điểm thay chủ.',
  ].join('\n');
}

const labelOf = (from: string, seats: readonly Seat[]) => from === USER ? 'Chủ' : (seats.find(s => s.id === from)?.name ?? from);

/**
 * Ngữ cảnh OpenAI-style cho một ghế: system + lịch sử gần nhất vừa ngân sách (ký tự + số tin).
 * Tin của chính ghế → assistant; tin chủ / ghế khác → user, có nhãn "[tên]: ". Tin lỗi bỏ qua.
 * Hai tin liền cùng vai được gộp (vài khuôn chat đòi xen kẽ user/assistant). Tin cuối luôn có (cắt nếu quá dài).
 */
export function buildContext(history: readonly Msg[], seat: Seat, seats: readonly Seat[], limits: Limits = LIMITS): ChatMsg[] {
  const usable = history.filter(m => !m.error);
  const picked: Msg[] = [];
  let chars = 0;
  for (let i = usable.length - 1; i >= 0 && picked.length < limits.ctxMessages; i--) {
    const m = usable[i]!;
    const len = m.text.length + 20;
    if (picked.length && chars + len > limits.ctxChars) break;
    picked.unshift(m); chars += len;
  }
  const out: ChatMsg[] = [{ role: 'system', content: systemPrompt(seat, seats) }];
  for (const m of picked) {
    const role = m.from === seat.id ? 'assistant' : 'user';
    let content = role === 'assistant' ? m.text : `[${labelOf(m.from, seats)}]: ${m.text}`;
    if (content.length > limits.ctxChars) content = content.slice(content.length - limits.ctxChars);
    const last = out[out.length - 1]!;
    if (last.role === role) last.content += '\n\n' + content;
    else out.push({ role, content });
  }
  // Khuôn chat cần lượt cuối là user: nếu tin cuối là của chính ghế (hiếm) thì thêm nhắc.
  if (out[out.length - 1]!.role !== 'user') out.push({ role: 'user', content: '[Chủ]: (tiếp tục)' });
  return out;
}

/** Cắt phần trả lời quá dài của mô hình (giữ đầu). */
export function clipReply(text: string, max = 4000): string {
  const t = text.trim();
  return t.length > max ? t.slice(0, max) + ' …' : t;
}
