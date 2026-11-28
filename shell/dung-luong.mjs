// Dung lượng dữ liệu trên máy: kích thước data/ + uc.sqlite; sao lưu SQL (VACUUM INTO, bản nhất quán) vào data/sao-luu/; dọn bản sao lưu cũ (giữ N).
// Không bao giờ xoá dữ liệu chính: chỉ xoá tệp đúng mẫu tên sao lưu trong data/sao-luu/. Ghi cần confirm:true. Chỉ 127.0.0.1.
import { readdirSync, statSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const BACKUP_DIR = 'sao-luu';
export const BACKUP_RE = /^uc-(\d{8})-(\d{6})\.sqlite$/;
export const KEEP = Object.freeze({ min: 1, max: 50, def: 7 });
const TOP = 20;

function walk(dir, rel = '', out = []) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = join(dir, e.name), r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) walk(p, r, out);
    else if (e.isFile()) { try { out.push({ ten: r, bytes: statSync(p).size }); } catch {} }
  }
  return out;
}

const stamp = d => { const t = new Date(d.getTime() + 7 * 3600e3).toISOString(); return `${t.slice(0, 10).replace(/-/g, '')}-${t.slice(11, 19).replace(/:/g, '')}`; };

export function openDungLuong({ dataDir, dbFile = join(dataDir, 'uc.sqlite'), now = () => new Date() }) {
  const bdir = join(dataDir, BACKUP_DIR);
  const backups = () => (existsSync(bdir) ? readdirSync(bdir).filter(f => BACKUP_RE.test(f)).sort().reverse()
    .map(f => ({ ten: f, bytes: statSync(join(bdir, f)).size })) : []);
  const size = f => { try { return statSync(f).size; } catch { return null; } };
  return {
    view() {
      const files = walk(dataDir);
      const total = files.reduce((a, f) => a + f.bytes, 0);
      return [200, { at: now().toISOString(), tong_bytes: total, so_tep: files.length,
        sqlite: { bytes: size(dbFile), wal_bytes: size(dbFile + '-wal') }, lon_nhat: files.sort((a, b) => b.bytes - a.bytes).slice(0, TOP),
        sao_luu: backups(), giu_mac_dinh: KEEP.def }];
    },
    backup(body) {
      if (body?.confirm !== true) return [400, { ok: false, error: 'can confirm: true' }];
      if (!existsSync(dbFile)) return [404, { ok: false, error: 'chua_co_csdl' }];
      mkdirSync(bdir, { recursive: true });
      const ten = `uc-${stamp(now())}.sqlite`, out = join(bdir, ten);
      if (existsSync(out)) return [409, { ok: false, error: 'trung_ten_thu_lai_sau_1_giay' }];
      const db = new DatabaseSync(dbFile, { readOnly: true });
      try { db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`); } catch (e) { rmSync(out, { force: true }); return [500, { ok: false, error: String(e?.message ?? e).slice(0, 160) }]; }
      finally { db.close(); }
      return [200, { ok: true, ten, bytes: size(out) }];
    },
    prune(body) {
      if (body?.confirm !== true) return [400, { ok: false, error: 'can confirm: true' }];
      const giu = body?.giu ?? KEEP.def;
      if (!Number.isInteger(giu) || giu < KEEP.min || giu > KEEP.max) return [400, { ok: false, error: `giu phải là ${KEEP.min}–${KEEP.max}` }];
      const old = backups().slice(giu);
      for (const b of old) rmSync(join(bdir, b.ten), { force: true });
      return [200, { ok: true, da_xoa: old.map(b => b.ten), con: backups().length }];
    },
  };
}

export function register({ open }) {
  let D = null;
  return async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (p !== '/api/dung-luong' && p !== '/api/dung-luong/sao-luu' && p !== '/api/dung-luong/don') return false;
    if (remote) { send(res, 404, { error: 'khong co api' }); return true; }
    D ??= open();
    if (p === '/api/dung-luong') { if (req.method !== 'GET') send(res, 405, { error: 'chi GET' }); else { const [c, r] = D.view(); send(res, c, r); } return true; }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi POST' }); return true; }
    const why = allowWrite(req);
    if (why) { send(res, 403, { error: why }); return true; }
    let body;
    try { body = JSON.parse((await readBody(req, 1024)) || '{}'); } catch { send(res, 400, { error: 'than JSON' }); return true; }
    const [c, r] = p.endsWith('/sao-luu') ? D.backup(body) : D.prune(body);
    send(res, c, r); return true;
  };
}
