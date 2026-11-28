// API "Mô hình AI": GET /api/models (kho, nhân, gắn nhiệm vụ, kế hoạch ngày/đêm, mô hình đang nạp + RAM); POST /api/models/load|unload chỉ 127.0.0.1. Luật ở lõi.
// Đi tắt: gắn nhiệm vụ = DEFAULT_ASSIGNMENT + data/models-assign.json (chưa có API ghi gắn).
const CACHE_MS = 5 * 60 * 1000;
const LOOP = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Chỉ nhận ghi từ chính máy: địa chỉ vòng lặp, Origin (nếu có) là trang UC mới, thân JSON. */
export function allowWrite(req, port = 8420) {
  if (!LOOP.has(req.socket?.remoteAddress)) return 'chi 127.0.0.1';
  const o = req.headers?.origin;
  if (o && o !== `http://127.0.0.1:${port}` && o !== `http://localhost:${port}`) return 'origin';
  if (!/^application\/json\b/i.test(String(req.headers?.['content-type'] ?? ''))) return 'can JSON';
  return null;
}

export function createModelsApi({ models: M, readCatalog, lmsLoaded, runner, engine, store, free, now = () => new Date(), night = () => M.NIGHT_DEFAULT }) {
  let cache = null;
  async function catalog(refresh = false) {
    if (!refresh && cache && Date.now() - cache.at < CACHE_MS) return cache.c;
    const c = await readCatalog();
    cache = { at: Date.now(), c };
    return c;
  }
  const cat = () => cache?.c?.models ?? [];

  function assignment() {
    const a = { ...M.DEFAULT_ASSIGNMENT };
    let s = null; try { s = store?.readJson('models-assign'); } catch {}
    if (s && typeof s === 'object') for (const t of M.TASKS) if (s[t] === null || typeof s[t] === 'string') a[t] = s[t];
    return a;
  }
  const frameNow = () => { const d = now(), n = night(); return M.frameAt(d.getHours() * 60 + d.getMinutes(), n.start, n.end); };

  async function get({ refresh = false } = {}) {
    const c = await catalog(refresh);
    const a = assignment();
    const [loaded, lm, g] = await Promise.all([runner.status(), lmsLoaded(), free()]);
    return {
      at: now().toISOString(),
      engine: engine ? { kind: 'llama-server', name: engine.name, version: engine.version, rieng: true }
        : { kind: 'khong_co', note: 'Không có nhân độc lập — UC không nạp; LM Studio :1234 chỉ được đọc.' },
      source: c.source, error: c.error ?? null, count: c.models.length,
      catalog: c.models.map(({ file, ...m }) => ({ ...m, fileName: file ? file.split(/[\\/]/).pop() : null, hasFile: !!file })),
      assignment: a, frame: frameNow(),
      plans: { day: M.planFrame(c.models, 'day', a), night: M.planFrame(c.models, 'night', a) },
      loaded, lmstudio: { loaded: lm }, freeGB: g,
    };
  }

  async function post(action, body) {
    const id = typeof body?.model === 'string' ? body.model : null;
    if (!id) return [400, { ok: false, reason: 'thiếu model' }];
    await catalog();
    if (action === 'load') {
      const a = assignment();
      const frame = frameNow();
      const r = await runner.load(id, { frame, readerId: frame === 'day' ? a.reader : null });
      return [r.ok ? 200 : 409, r];
    }
    if (action === 'unload') { const r = await runner.unload(id); return [r.ok ? 200 : 404, r]; }
    return [404, { ok: false, reason: 'khong co api' }];
  }

  return { get, post, catalog: cat, refresh: () => catalog(true), assignment };   // assignment: phòng họp đọc Ghế chat
}
