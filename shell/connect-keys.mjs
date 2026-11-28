// Khoá API "Connect": người dùng tự dán khoá; lưu Credential Manager (DPAPI) qua cred-helper; API chỉ trả dạng che + đã đặt. Chỉ 127.0.0.1.
import { runHelper } from './school-cred.mjs';
import { KEY_TARGETS } from './travel.mjs';
import { checkKey, VAULT_TARGET } from './keys.mjs';

const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const unb64 = s => Buffer.from(String(s || ''), 'base64').toString('utf8');

/** Kho bí mật Credential Manager (chuẩn DPAPI của Windows). helper tiêm được để test. */
export function credVault(helper = runHelper) {
  return {
    async read(target) { const [r] = await helper([{ op: 'read', target }]); return r?.found ? unb64(r.secret64) || null : null; },
    async write(target, secret) { await helper([{ op: 'write', target, user64: b64('lifeaos'), secret64: b64(secret) }]); },
    async del(target) { await helper([{ op: 'delete', target }]); },
  };
}

// id → { ten, tang? (khoá của keys.mjs, lưu JSON {key, savedAt}) | target (chuỗi thô, đọc bởi travel.mjs) }.
export const KHOA = Object.freeze({
  'free-api': { ten: 'Gemini — API miễn phí (Phòng họp, Trợ lý)', tang: 'free-api' },
  'web-search': { ten: 'Brave Search — tra web', tang: 'web-search' },
  'google-routes': { ten: 'Google Maps Routes — thời gian đi (Đúng giờ)', target: KEY_TARGETS.google },
  'openrouteservice': { ten: 'OpenRouteService — thời gian đi dự phòng', target: KEY_TARGETS.ors },
});

/** 'AIzaSyXXXX…abcd' → 'AIz…abcd'. Không bao giờ trả khoá đầy đủ. */
export const mask = k => (typeof k === 'string' && k.length >= 12 ? `${k.slice(0, 3)}…${k.slice(-4)}` : k ? '…' : null);

export function openConnect({ keys, vault }) {
  async function raw(id) {
    const d = KHOA[id];
    if (d.tang) return keys.get(d.tang);
    try { return await vault.read(d.target); } catch { return null; }
  }
  return {
    async list() {
      const out = [];
      for (const [id, d] of Object.entries(KHOA)) {
        const k = await raw(id);
        out.push({ id, ten: d.ten, da_dat: !!k, che: mask(k), luc: d.tang ? keys.info(d.tang).savedAt : null });
      }
      return [200, { khoa: out, luu: 'Credential Manager (DPAPI)' }];
    },
    async set(id, body) {
      if (!Object.hasOwn(KHOA, id)) return [404, { ok: false, error: 'khong_co_khoa' }];
      let k;
      try { k = checkKey(body?.key); } catch (e) { return [400, { ok: false, error: String(e?.message ?? 'khoá không hợp lệ') }]; }
      const d = KHOA[id];
      let ok = true;
      try { if (d.tang) ok = (await keys.set(d.tang, k).done) !== false; else await vault.write(d.target, k); } catch { ok = false; }
      if (!ok) return [503, { ok: false, error: 'khong_luu_duoc' }];
      return [200, { ok: true, id, da_dat: true, che: mask(k) }];
    },
    async del(id) {
      if (!Object.hasOwn(KHOA, id)) return [404, { ok: false, error: 'khong_co_khoa' }];
      const d = KHOA[id];
      let ok = true;
      try { if (d.tang) ok = (await keys.del(d.tang).done) !== false; else await vault.del(d.target); } catch { ok = false; }
      if (!ok) return [503, { ok: false, error: 'khong_xoa_duoc' }];
      return [200, { ok: true, id, da_dat: false, che: null }];
    },
  };
}

/** GET /api/connect · POST /api/connect/<id> {key} · DELETE /api/connect/<id>. Lối điện thoại: 404. */
export function register({ open }) {
  let cP = null;
  return async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (p !== '/api/connect' && !p.startsWith('/api/connect/')) return false;
    if (remote) { send(res, 404, { error: 'khong co api' }); return true; }
    const C = await (cP ??= open());
    if (p === '/api/connect') {
      if (req.method !== 'GET') { send(res, 405, { error: 'chi GET' }); return true; }
      const [c, r] = await C.list(); send(res, c, r); return true;
    }
    const id = p.slice('/api/connect/'.length);
    if (req.method !== 'POST' && req.method !== 'DELETE') { send(res, 405, { error: 'chi POST / DELETE' }); return true; }
    const why = allowWrite(req);
    if (why) { send(res, 403, { error: why }); return true; }
    if (req.method === 'DELETE') { const [c, r] = await C.del(id); send(res, c, r); return true; }
    let body;
    try { body = JSON.parse((await readBody(req, 4096)) || '{}'); } catch { send(res, 400, { error: 'than JSON' }); return true; }
    const [c, r] = await C.set(id, body); send(res, c, r); return true;
  };
}
