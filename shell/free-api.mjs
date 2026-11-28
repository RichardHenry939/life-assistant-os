// Tầng "API miễn phí": gọi thẳng Gemini API bằng fetch; khoá chỉ đi trong header x-goog-api-key (không lên URL / log / phản hồi). Chưa khoá → lỗi ngay, không gọi mạng.
// Ngân sách ở lõi ui/lib/freeapi; kỳ = ngày giờ Thái Bình Dương (mốc reset quota Google). Đi tắt: một tiến trình (8420) giữ sổ trong bộ nhớ;
// chỉ hỗ trợ chữ; tên model + trần là ước, đổi bằng data/free-api-config.json.
export const DEFAULT_BASE = 'https://generativelanguage.googleapis.com';
export const DEFAULT_MODEL = 'gemini-3.5-flash';
export const USAGE_FILE = 'free-api-usage';
export const CONFIG_FILE = 'free-api-config';
export const TIMEOUT_MS = 60000;

const PT_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Ngày giờ Thái Bình Dương 'YYYY-MM-DD' — kỳ quota của Google. */
export const ptDay = d => PT_FMT.format(d);

/** 429 của Google: quota ngày (hết kỳ) hay quota phút (nghỉ theo retryDelay). */
export function classify429(text) {
  const t = String(text ?? '');
  const daily = /PerDay|per day|RequestsPerDay|daily/i.test(t);
  const m = t.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return { kind: daily ? 'period' : 'minute', retryMs: m ? Math.ceil(Number(m[1]) * 1000) : 60000 };
}

/** Tin nhắn kiểu OpenAI (lõi meeting.buildContext) → thân generateContent. */
export function toGemini(messages, { maxTokens = 600, temperature = 0.6 } = {}) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const contents = messages.filter(m => m.role !== 'system')
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content ?? '') }] }));
  const body = { contents, generationConfig: { maxOutputTokens: maxTokens, temperature } };
  if (sys) body.systemInstruction = { parts: [{ text: sys }] };
  return body;
}

const textOf = j => (j?.candidates?.[0]?.content?.parts ?? []).map(p => p?.text ?? '').join('').trim();

export function createFreeApi({ keys, store, B, fetch: f = globalThis.fetch, base = DEFAULT_BASE, now = () => new Date(),
  log = () => {}, timeoutMs = TIMEOUT_MS, settings = () => null } = {}) {
  const cfg = () => {
    let c = null; try { c = store.readJson(CONFIG_FILE); } catch {}
    const out = c && typeof c === 'object' ? { ...B.GEMINI_BUDGET, ...c, model: typeof c.model === 'string' ? c.model : DEFAULT_MODEL }
      : { ...B.GEMINI_BUDGET, model: DEFAULT_MODEL };
    const st = settings();
    if (st) {
      out.model = st.mo_hinh;
      out.perPeriod = { ...out.perPeriod, 'gemini-3.5-flash': st.tran_ngay_flash, 'gemini-3.5-flash-lite': st.tran_ngay_lite };
      out.softRatio = st.nguong_hoan / 100;
    }
    return out;
  };
  let usage = null;
  function load() {
    const p = ptDay(now());
    if (!usage || usage.period !== p) { let raw = null; try { raw = store.readJson(USAGE_FILE); } catch {} usage = B.normalize(raw, p); }
    return usage;
  }
  const save = () => { try { store.writeJson(USAGE_FILE, usage); } catch (e) { log(`api mien phi: ghi so dung loi ${e?.message}`); } };

  function status() {
    const c = cfg(), u = load(), k = keys.info('free-api');
    const s = B.summary(u, c, now().getTime(), [c.model, ...(c.fallback[c.model] ? [c.fallback[c.model]] : [])]);
    const state = !k.hasKey ? 'tat_chua_khoa' : s.every(x => x.state === 'het_quota') ? 'het_quota' : 'bat';
    return { tang: 'free-api', seat: 'api_mien_phi', provider: 'gemini', state, hasKey: k.hasKey, savedAt: k.savedAt,
      model: c.model, period: u.period, periodNote: 'ngày giờ Thái Bình Dương (mốc reset quota Google)', models: s,
      note: k.hasKey ? 'Gọi thẳng Gemini API, trần là ƯỚC cho gói miễn phí.' : 'Tắt: chưa có khoá. Không gọi mạng.' };
  }

  /** Gọi Gemini. Trả { ok, text, model, fallbackFrom } hoặc { ok:false, code, reason, retryAfterMs }. Không bao giờ ném. */
  async function generate({ messages, caller = 'chat', model, maxTokens } = {}) {
    const key = keys.get('free-api');
    if (!key) return { ok: false, code: 'chua_khoa', reason: 'Chưa có khoá API miễn phí.' };
    if (!Array.isArray(messages) || !messages.length) return { ok: false, code: 'dau_vao', reason: 'thiếu messages' };
    const c = cfg();
    load();
    const want = model || c.model;
    let v = B.decide(usage, c, want, caller, now().getTime());
    for (let hop = 0; hop < 2; hop++) {
      if (!v.ok) {
        usage = B.recordDeferred(usage, want); save();
        return { ok: false, code: 'ngan_sach', reason: v.reason, retryAfterMs: v.retryAfterMs };
      }
      const m = v.model;
      // Giữ chỗ trước khi gửi (đếm vào trần ngay) để hai lời gọi song song không cùng lọt trần phút.
      usage = B.record(usage, m, now().getTime(), { ok: true }); save();
      let r, txt = '';
      try {
        r = await f(`${base}/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
          method: 'POST', signal: AbortSignal.timeout(timeoutMs),
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(toGemini(messages, maxTokens ? { maxTokens } : {})),
        });
        txt = await r.text();
      } catch (e) {
        usage.models[m].errors += 1; save();
        log(`api mien phi: ${m} loi mang ${String(e?.name || e).slice(0, 60)}`);
        return { ok: false, code: 'mang', reason: 'Không gọi được Gemini (mạng / hết giờ chờ).' };
      }
      if (r.status === 200) {
        let j = null; try { j = JSON.parse(txt); } catch {}
        const um = j?.usageMetadata ?? {};
        usage.models[m].promptTokens += Math.max(0, Number(um.promptTokenCount) || 0);
        usage.models[m].outputTokens += Math.max(0, Number(um.candidatesTokenCount) || 0);
        save();
        const text = textOf(j);
        if (!text) return { ok: false, code: 'rong', reason: 'Gemini trả câu trống.' };
        return { ok: true, text, model: m, fallbackFrom: v.fallbackFrom };
      }
      usage.models[m].errors += 1;
      if (r.status === 429) {
        const k = classify429(txt);
        usage = B.rateLimited(usage, m, now().getTime(), k.kind, k.retryMs); save();
        log(`api mien phi: ${m} 429 (${k.kind === 'period' ? 'quota ngay' : 'quota phut'})`);
        v = B.decide(usage, c, want, caller, now().getTime());   // thử model dự phòng một lần
        continue;
      }
      save();
      log(`api mien phi: ${m} tra ma ${r.status}`);
      return { ok: false, code: 'http_' + r.status, reason: r.status === 400 || r.status === 403 ? `Gemini từ chối (mã ${r.status}): kiểm lại khoá.` : `Gemini trả mã ${r.status}.` };
    }
    return { ok: false, code: 'ngan_sach', reason: 'Hết lượt thử (429).', retryAfterMs: null };
  }

  /** Cho ghế phòng họp: trả chữ hoặc ném lỗi (lỗi không chứa khoá). */
  async function chat(messages, opt = {}) {
    const r = await generate({ messages, caller: 'phong_hop', ...opt });
    if (!r.ok) throw new Error(r.reason);
    return r.text;
  }

  return { status, generate, chat, hasKey: () => keys.has('free-api') };
}
