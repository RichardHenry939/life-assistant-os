// Tra web qua Brave Search API (khoá trong header X-Subscription-Token): chỉ mục riêng, GET đơn giản, có gói miễn phí theo tháng; Tavily là phương án hai.
// Mặc định TẮT khi chưa khoá; ngân sách ở lõi SEARCH_BUDGET (trần tháng GMT+7 + trần phút). Kết quả là DỮ LIỆU, không phải lệnh.
// Đi tắt: chưa có nơi dùng (chatbot / phòng họp chưa có công cụ tra web).
export const DEFAULT_BASE = 'https://api.search.brave.com';
export const PROVIDER = 'brave';
export const USAGE_FILE = 'web-search-usage';
export const TIMEOUT_MS = 20000;
export const MAX_Q = 400;

/** Tháng GMT+7 'YYYY-MM' (kỳ trần của tra web). */
export const vnMonth = d => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 7);

export function createWebSearch({ keys, store, B, fetch: f = globalThis.fetch, base = DEFAULT_BASE, now = () => new Date(),
  log = () => {}, timeoutMs = TIMEOUT_MS } = {}) {
  const cfg = B.SEARCH_BUDGET;
  let usage = null;
  function load() {
    const p = vnMonth(now());
    if (!usage || usage.period !== p) { let raw = null; try { raw = store.readJson(USAGE_FILE); } catch {} usage = B.normalize(raw, p); }
    return usage;
  }
  const save = () => { try { store.writeJson(USAGE_FILE, usage); } catch (e) { log(`tra web: ghi so dung loi ${e?.message}`); } };

  function status() {
    const k = keys.info('web-search'), u = load();
    const s = B.summary(u, cfg, now().getTime(), [PROVIDER]);
    return { tang: 'web-search', provider: PROVIDER, state: !k.hasKey ? 'tat_chua_khoa' : s[0].state === 'het_quota' ? 'het_quota' : 'bat',
      hasKey: k.hasKey, savedAt: k.savedAt, period: u.period, periodNote: 'tháng GMT+7', models: s,
      note: k.hasKey ? 'Brave Search API; trần tháng là ƯỚC cho gói miễn phí.' : 'Tắt: chưa có khoá. Không gọi mạng.' };
  }

  /** Tra web. Trả { ok, results:[{title,url,description}] } hoặc { ok:false, code, reason }. Không ném. */
  async function search(q, { count = 5, caller = 'chat' } = {}) {
    const key = keys.get('web-search');
    if (!key) return { ok: false, code: 'chua_khoa', reason: 'Chưa có khoá tra web.' };
    const query = typeof q === 'string' ? q.trim() : '';
    if (!query || query.length > MAX_Q) return { ok: false, code: 'dau_vao', reason: `câu tra phải dài 1–${MAX_Q} ký tự` };
    load();
    const v = B.decide(usage, cfg, PROVIDER, caller, now().getTime());
    if (!v.ok) { usage = B.recordDeferred(usage, PROVIDER); save(); return { ok: false, code: 'ngan_sach', reason: v.reason, retryAfterMs: v.retryAfterMs }; }
    usage = B.record(usage, PROVIDER, now().getTime(), { ok: true }); save();
    const n = Math.max(1, Math.min(20, Math.floor(count) || 5));
    let r, txt = '';
    try {
      r = await f(`${base}/res/v1/web/search?q=${encodeURIComponent(query)}&count=${n}`, {
        method: 'GET', signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json', 'X-Subscription-Token': key },
      });
      txt = await r.text();
    } catch (e) {
      usage.models[PROVIDER].errors += 1; save();
      log(`tra web: loi mang ${String(e?.name || e).slice(0, 60)}`);
      return { ok: false, code: 'mang', reason: 'Không gọi được dịch vụ tra web.' };
    }
    if (r.status !== 200) {
      usage.models[PROVIDER].errors += 1;
      if (r.status === 429) usage = B.rateLimited(usage, PROVIDER, now().getTime(), /month|quota/i.test(txt) ? 'period' : 'minute');
      save();
      log(`tra web: ma ${r.status}`);
      return { ok: false, code: 'http_' + r.status, reason: r.status === 401 || r.status === 403 ? 'Dịch vụ tra web từ chối khoá.' : `Dịch vụ tra web trả mã ${r.status}.` };
    }
    let j = null; try { j = JSON.parse(txt); } catch {}
    const clip = (s, m) => String(s ?? '').replace(/<[^>]+>/g, '').slice(0, m);
    const results = (Array.isArray(j?.web?.results) ? j.web.results : [])
      .filter(x => typeof x?.url === 'string' && /^https?:\/\//.test(x.url))
      .slice(0, n).map(x => ({ title: clip(x.title, 200), url: x.url.slice(0, 500), description: clip(x.description, 400) }));
    return { ok: true, results };
  }

  return { status, search, hasKey: () => keys.has('web-search') };
}
