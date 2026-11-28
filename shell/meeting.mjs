// Phòng họp AI (vỏ): luật lượt nói / ngữ cảnh ở lõi ui/lib/meeting; lịch sử data/meeting.jsonl. Ghế: local:<mô hình đang nạp>, api:free (khi có khoá), claude (tắt).
// Đi tắt: không tự nạp mô hình (tránh nạp RAM bất ngờ); POST chờ hết lượt, không stream (CPU 8b ~1 phút/ghế) — làm lại bằng SSE khi cần;
// một phòng duy nhất, không xoá / sửa tin.
import { randomBytes } from 'node:crypto';

export const HOST = '127.0.0.1';
export const HISTORY_FILE = 'meeting';
export const CALL_TIMEOUT_MS = 180000;
export const MAX_TOKENS = 400;

const stripThink = s => String(s ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*?<\/think>/, '').trim();

/** Gọi một mô hình local (llama-server, API kiểu OpenAI) trên 127.0.0.1. Trả chuỗi trả lời. */
export async function callLocal(port, messages, { fetch: f = fetch, timeoutMs = CALL_TIMEOUT_MS, maxTokens = MAX_TOKENS } = {}) {
  const r = await f(`http://${HOST}:${Number(port)}/v1/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ messages, max_tokens: maxTokens, temperature: 0.6, stream: false }),
  });
  if (r.status !== 200) throw new Error(`nhân trả mã ${r.status}`);
  const j = await r.json();
  const t = stripThink(j?.choices?.[0]?.message?.content);
  if (!t) throw new Error('mô hình trả câu trống');
  return t;
}

// LM Studio (:1234): chỉ đọc danh sách + trạng thái nạp; không tự nạp trừ mô hình chủ chọn ở Cài đặt › Phòng họp (JIT của LM Studio).
export const LMS_PORT = 1234;
export async function lmStudioState({ fetch: f = fetch, port = LMS_PORT, timeoutMs = 2000 } = {}) {
  try {
    const r = await f(`http://${HOST}:${port}/api/v0/models`, { signal: AbortSignal.timeout(timeoutMs) });
    if (r.status !== 200) return { up: false, loi: `LM Studio trả mã ${r.status}` };
    const j = await r.json(), chat = (j?.data ?? []).filter(x => x && (x.type === 'llm' || x.type === 'vlm'));
    return { up: true, loaded: chat.filter(x => x.state === 'loaded').map(x => String(x.id)), all: chat.map(x => String(x.id)) };
  } catch (e) { return { up: false, loi: `LM Studio (:${port}) không trả lời` }; }
}

/** Gọi một mô hình qua LM Studio (API kiểu OpenAI, có trường model). */
export async function callLms(model, messages, { fetch: f = fetch, port = LMS_PORT, timeoutMs = CALL_TIMEOUT_MS, maxTokens = MAX_TOKENS } = {}) {
  const r = await f(`http://${HOST}:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.6, stream: false }),
  });
  if (r.status !== 200) throw new Error(`LM Studio trả mã ${r.status}`);
  const t = stripThink((await r.json())?.choices?.[0]?.message?.content);
  if (!t) throw new Error('mô hình trả câu trống');
  return t;
}

/**
 * Ghế từ trạng thái bộ nạp. loaded = runner.status() [{ model, port }]; chatModel = mô hình gắn "Ghế chat"; hasApiKey().
 * Trả [{ ...Seat, port? }].
 */
export function seatsFrom({ Mt, loaded = [], chatModel = null, hasApiKey = () => false, lm = null, lmAuto = '' }) {
  const seats = [];
  // Ghế LM Studio: mô hình đang nạp → sẵn sàng; không có thì chỉ mở ghế "nạp khi gọi" cho mô hình chủ chọn, và chỉ khi máy chưa nạp mô hình nào khác.
  if (lm?.up) {
    for (const id of lm.loaded) seats.push({ id: 'lms:' + id, name: id, handle: Mt.handleOf(id), kind: 'lms', model: id, enabled: true, nguon: 'LM Studio (:1234)', note: 'LM Studio · đang nạp' });
    if (!lm.loaded.length) {
      const ok = lmAuto && lm.all.includes(lmAuto) && !loaded.length;
      seats.push({ id: 'lms:' + (lmAuto || 'chua-nap'), name: lmAuto || 'LM Studio', handle: Mt.handleOf(lmAuto || 'lmstudio'), kind: 'lms', model: lmAuto || null,
        enabled: !!ok, nguon: 'LM Studio (:1234)',
        note: ok ? 'LM Studio · nạp khi gọi (tự gỡ khi rảnh)' : !lmAuto ? 'LM Studio chưa nạp mô hình nào; chưa chọn mô hình được tự nạp (Cài đặt › Phòng họp)'
          : !lm.all.includes(lmAuto) ? `LM Studio không có mô hình ${lmAuto}` : 'Máy đang nạp một mô hình khác ở bộ nạp LifeAOS: không nạp thêm' });
    }
  } else if (lm) seats.push({ id: 'lms:off', name: 'LM Studio', handle: 'lmstudio', kind: 'lms', enabled: false, nguon: 'LM Studio (:1234)', note: lm.loi ?? 'LM Studio không chạy' });
  for (const x of loaded) seats.push({ id: 'local:' + x.model, name: x.model, handle: Mt.handleOf(x.model), kind: 'local', enabled: true,
    note: 'Mô hình trên máy · đang nạp', port: x.port });
  if (chatModel && !loaded.some(x => x.model === chatModel)) seats.push({ id: 'local:' + chatModel, name: chatModel, handle: Mt.handleOf(chatModel),
    kind: 'local', enabled: false, note: 'Ghế chat · chưa nạp (nạp ở bộ nạp Mô hình AI)' });
  const key = !!hasApiKey();
  seats.push({ id: 'api:free', name: 'API miễn phí', handle: 'api', kind: 'api', enabled: key, nguon: 'API miễn phí (tầng 2)',
    note: key ? 'Gemini · gói miễn phí (có trần ngày)' : 'Chưa có khoá (nhập ở mục Mô hình AI)' });
  seats.push({ id: 'claude', name: 'Claude', handle: 'claude', kind: 'claude', enabled: false, nguon: 'Claude (tác vụ hẹn giờ)',
    note: 'Chỉ đặc tả: đi qua hàng đợi + tác vụ hẹn giờ, chưa bật' });
  for (const s of seats) s.nguon ??= s.kind === 'local' ? 'Bộ nạp LifeAOS (llama-server)' : s.kind;
  // Hai mô hình khác nhau mà trùng handle (hiếm): thêm hậu tố để @ gọi được từng ghế.
  const seen = new Map();
  for (const s of seats) { const k = seen.get(s.handle) ?? 0; seen.set(s.handle, k + 1); if (k) s.handle += '-' + (k + 1); }
  return seats;
}

/**
 * Phòng họp. Phụ thuộc tiêm được (test dùng ghế giả):
 *  Mt: lõi meeting; store: openStore(); seats(): Promise<Seat[]>; call(seat, messages): Promise<string>.
 */
export function createMeeting({ Mt, store, seats, call, now = () => new Date(), newId = () => randomBytes(6).toString('hex'), log = () => {},
  limits = Mt.LIMITS } = {}) {
  let busy = false, speaking = null;
  const iso = () => now().toISOString();
  const history = () => store.readJsonl(HISTORY_FILE);
  // trang_thai: san_sang | dang_noi | chua_goi_duoc (+ ly_do) — app / giao diện hiện thẳng.
  const publicSeat = ({ port, ...s }) => ({ ...s, trang_thai: s.id === speaking ? 'dang_noi' : s.enabled ? 'san_sang' : 'chua_goi_duoc', ly_do: s.enabled ? null : s.note ?? null });

  async function get({ limit = 100 } = {}) {
    const h = history();
    return { seats: (await seats()).map(publicSeat), history: h.slice(-limit), total: h.length, busy, limits };
  }

  async function post(body) {
    const c = Mt.checkText(body?.text, limits);
    if (!c.ok) return [400, { ok: false, reason: c.reason }];
    if (busy) return [409, { ok: false, reason: 'Phòng họp đang chờ các ghế trả lời câu trước.' }];
    busy = true;
    try {
      const ss = await seats();
      const q = { id: newId(), at: iso(), from: Mt.USER, text: c.text };
      store.appendJsonl(HISTORY_FILE, q);
      let st = Mt.startTurns(q, ss, limits);
      const replies = [];
      for (let who = Mt.peek(st, limits); who; who = Mt.peek(st, limits)) {
        const seat = ss.find(s => s.id === who);
        let m;
        try {
          const ctx = Mt.buildContext(history(), seat, ss, limits);
          const t0 = Date.now();
          speaking = seat.id;
          const text = Mt.clipReply(await call(seat, ctx));
          m = { id: newId(), at: iso(), from: seat.id, text, q: q.id, ms: Date.now() - t0 };
        } catch (e) {
          m = { id: newId(), at: iso(), from: seat.id, text: 'Ghế lỗi: ' + String(e?.message || e).slice(0, 200), q: q.id, error: true };
          log(`phong hop: ghe ${seat.id} loi ${String(e?.message || e).slice(0, 120)}`);
        }
        speaking = null;
        store.appendJsonl(HISTORY_FILE, m);
        replies.push(m);
        st = Mt.afterReply(st, m, ss, limits);
      }
      return [200, { ok: true, question: q, replies, stopped: st.stopped, skipped: st.skipped }];
    } finally { busy = false; speaking = null; }
  }

  // Trò chuyện nhanh (trang chủ): một ghế sẵn sàng đầu tiên trả lời một câu; không ghi vào lịch sử phòng họp.
  const QUICK_ORDER = ['lms', 'local', 'api'];
  async function quick(body) {
    const c = Mt.checkText(body?.text, limits);
    if (!c.ok) return [400, { ok: false, reason: c.reason }];
    const ss = (await seats()).filter(s => s.enabled && QUICK_ORDER.includes(s.kind)).sort((a, b) => QUICK_ORDER.indexOf(a.kind) - QUICK_ORDER.indexOf(b.kind));
    if (!ss.length) return [503, { ok: false, reason: 'Chưa có ghế AI nào gọi được (xem Phòng họp).' }];
    const seat = ss[0], t0 = Date.now();
    const sys = { role: 'system', content: 'Bạn là trợ lý LifeAOS (Life Assistant OS) của người dùng, trả lời ngắn gọn. Trả lời tiếng Việt, tối đa vài câu.' };
    try {
      const text = Mt.clipReply(await call(seat, [sys, { role: 'user', content: c.text }]));
      return [200, { ok: true, from: seat.id, name: seat.name, text, ms: Date.now() - t0 }];
    } catch (e) { return [502, { ok: false, from: seat.id, reason: 'Ghế lỗi: ' + String(e?.message || e).slice(0, 200) }]; }
  }

  return { get, post, quick, isBusy: () => busy };
}
