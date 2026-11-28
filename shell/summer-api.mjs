// Chọn kỳ hè (sau S2/S4/S6): lưu data/hoc-he.json, luật kiểm ở lõi study.summerCheck. Máy tính và điện thoại dùng chung; cần confirm:true.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const S = await import(pathToFileURL(join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib', 'study', 'index.js')).href);
const FILE = 'hoc-he';
// Trần tín học hè theo bản cũ; quy định thật thuộc gói trường.
export const SUMMER_MAX_CR = 8;
export const KY = Object.freeze([2, 4, 6]);
const CHOICES = ['Study Summer', 'Relax', 'Internship'];
const KEEP = { Internship: ['company', 'position', 'hours'], 'Study Summer': ['credits', 'courses'], Relax: [] };

export function openSummer({ store, now = () => new Date() }) {
  const read = () => { try { const v = store.readJson(FILE); return Array.isArray(v?.items) ? v.items : []; } catch { return []; } };
  return {
    get: () => [200, { at: now().toISOString(), items: read(), max_tin: SUMMER_MAX_CR }],
    /** {k: 2|4|6, choice, notes?, company?, position?, hours?, credits?, courses?, confirm:true}. */
    set(b) {
      if (b?.confirm !== true) return [400, { ok: false, error: 'can confirm: true' }];
      if (!KY.includes(b?.k)) return [400, { ok: false, error: `k phải là ${KY.join(' | ')}` }];
      if (!CHOICES.includes(b?.choice)) return [400, { ok: false, error: `choice phải là ${CHOICES.join(' | ')}` }];
      const d = { choice: b.choice };
      for (const f of [...KEEP[b.choice], 'notes']) if (b[f] != null) d[f] = String(b[f]).slice(0, 200);
      const [ok, why] = S.summerCheck(d, SUMMER_MAX_CR);
      if (!ok) return [400, { ok: false, error: why }];
      const rec = { k: b.k, ...d, luc: now().toISOString() };
      store.writeJson(FILE, { v: 1, items: [...read().filter(x => x.k !== b.k), rec].sort((x, y) => x.k - y.k) });
      return [200, { ok: true, item: rec }];
    },
  };
}

export const PATHS = Object.freeze(['/api/study/summer', '/api/phone/summer']);

export function register({ store, now } = {}) {
  const H = openSummer({ store, now });
  return async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (!PATHS.includes(p)) return false;
    if (remote && p !== '/api/phone/summer') { send(res, 404, { error: 'khong co api' }); return true; }
    if (req.method === 'GET' && p === '/api/study/summer') { const [c, r] = H.get(); send(res, c, r); return true; }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi POST' }); return true; }
    if (!remote) { const why = allowWrite(req); if (why) { send(res, 403, { error: why }); return true; } }
    let body;
    try { body = JSON.parse((await readBody(req, 4096)) || '{}'); } catch { send(res, 400, { error: 'than JSON' }); return true; }
    const [c, r] = H.set(body); send(res, c, r); return true;
  };
}
