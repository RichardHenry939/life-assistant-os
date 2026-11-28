// API dữ liệu Notion đã nhập vào data/uc.sqlite: đọc mọi bảng; ghi có kiểm CHỈ cho chương trình học (phủ courses_tay). Chỉ cho chính máy.
// Tên bảng chỉ nhận từ danh sách bảng thật (_tables + bảng nối của chúng); DB chưa có thì trả rỗng, không làm sập server.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { moMonHoc, laLoiKiem } from './mon-hoc-ghi.mjs';

const q = n => '"' + String(n).replace(/"/g, '""') + '"';
const MAX_LIMIT = 500;
const MAX_BODY = 16 * 1024;
const TITLE_COLS = ['upload', 'name', 'material', 'task', 'hoat_dong', 'su_kien', 'ten', 'record', 'revision_item'];
const kep = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Math.floor(Number(v)) || d));

export function moDuLieu(file) {
  let db = null, mh = null;
  const open = () => {
    if (db) return db;
    if (!existsSync(file)) return null;
    db = new DatabaseSync(file, { readOnly: true });
    return db;
  };
  const monHocDb = () => (mh ??= existsSync(file) ? moMonHoc(file) : null);
  const coBang = name => !!open()?.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

  function bangs() {
    const d = open();
    if (!d || !coBang('_tables')) return [];
    const main = d.prepare('SELECT table_name, title FROM _tables ORDER BY table_name').all();
    const names = new Set(main.map(r => r.table_name));
    const all = d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name);
    const joins = all.filter(n => n.includes('__') && names.has(n.split('__')[0]));
    return [...main.filter(r => all.includes(r.table_name)).map(r => ({ bang: r.table_name, tieu_de: r.title, loai: 'notion' })),
      ...joins.sort().map(n => ({ bang: n, tieu_de: null, loai: 'noi' }))]
      .map(b => ({ ...b, so_hang: d.prepare(`SELECT COUNT(*) AS n FROM ${q(b.bang)}`).get().n }));
  }

  // limit chỉ là cỡ trang; total = số hàng khớp lọc, gọi tiếp offset để lấy hết (không cắt dòng).
  function hang(bang, { limit = 100, offset = 0, mon = null, danh_muc = null, q: tim = null, an = false } = {}) {
    if (!bangs().some(b => b.bang === bang)) return null;
    const lim = kep(limit, 100, 1, MAX_LIMIT), off = kep(offset, 0, 0, Number.MAX_SAFE_INTEGER);
    if (bang === 'courses') {
      // Đi tắt: ghép phủ trong bộ nhớ rồi cắt trang; ổn vì chương trình học chỉ cỡ vài trăm hàng.
      const all = monHocDb().doc({ an });
      return { bang, total: all.length, limit: lim, offset: off, hang: all.slice(off, off + lim) };
    }
    const d = open();
    const cols = new Set(d.prepare(`PRAGMA table_info(${q(bang)})`).all().map(r => r.name));
    const where = [], args = [];
    if (mon && cols.has('mon_ma')) { where.push('(mon_ma = ? OR mon = ?)'); args.push(mon, mon); }
    if (danh_muc && cols.has('danh_muc')) { where.push('danh_muc = ?'); args.push(danh_muc); }
    const tieuDe = TITLE_COLS.filter(c => cols.has(c));
    if (tim && tieuDe.length) {
      const norm = c => `replace(lower(coalesce(${q(c)}, '')), '_', ' ')`;
      where.push('(' + tieuDe.map(c => `${norm(c)} LIKE ?`).join(' OR ') + ')');
      const pat = '%' + String(tim).toLowerCase().replace(/_/g, ' ') + '%';
      for (const _ of tieuDe) args.push(pat);
    }
    const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const total = d.prepare(`SELECT COUNT(*) AS n FROM ${q(bang)}${w}`).get(...args).n;
    const rows = d.prepare(`SELECT * FROM ${q(bang)}${w} ORDER BY rowid LIMIT ? OFFSET ?`).all(...args, lim, off);
    return { bang, total, limit: lim, offset: off, hang: rows };
  }

  function monHoc({ an = false } = {}) {
    if (!coBang('courses')) return [];
    const key = r => [r.semester ?? '~', r.code ?? '~', r.name ?? ''].join('\u0000');
    return monHocDb().doc({ an }).filter(r => r.is_course !== 0).sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
  }

  const close = () => { db?.close(); db = null; mh?.close(); mh = null; };
  return { bangs, hang, monHoc, ghi: monHocDb, close };
}

export function register({ file, send, readBody, allowWrite }) {
  const dl = moDuLieu(file);
  const docBody = async req => {
    const s = await readBody(req, MAX_BODY);
    try { return JSON.parse(s || '{}'); } catch { return undefined; }
  };
  return async (req, res, rawPath, remote) => {
    if (rawPath !== '/api/db' && !rawPath.startsWith('/api/db/')) return false;
    if (remote) { send(res, 404, { error: 'khong co api' }); return true; }
    const sp = new URL(req.url, 'http://x').searchParams;
    const an = sp.get('an') === '1';
    try {
      if (req.method === 'GET') {
        if (rawPath === '/api/db') { send(res, 200, { bang: dl.bangs() }); return true; }
        if (rawPath === '/api/db/mon-hoc') { const mon = dl.monHoc({ an }); send(res, 200, { total: mon.length, mon }); return true; }
        if (rawPath === '/api/db/mon-hoc/nhat-ky') {
          send(res, 200, existsSync(file) ? { nhat_ky: dl.ghi().nhatKy(Number(sp.get('limit')) || 100) } : { nhat_ky: [] });
          return true;
        }
        let name;
        try { name = decodeURIComponent(rawPath.slice('/api/db/'.length)); } catch { send(res, 400, { error: 'ten bang' }); return true; }
        const r = dl.hang(name, { limit: sp.get('limit') ?? 100, offset: sp.get('offset') ?? 0,
          mon: sp.get('mon'), danh_muc: sp.get('danh_muc'), q: sp.get('q'), an });
        send(res, r ? 200 : 404, r ?? { error: 'khong co bang' });
        return true;
      }
      const m = rawPath.match(/^\/api\/db\/mon-hoc(?:\/([^/]+))?(?:\/(an|hien))?$/);
      if (!m || !['POST', 'PATCH'].includes(req.method)) { send(res, 404, { error: 'khong co api' }); return true; }
      const why = allowWrite(req);
      if (why) { send(res, 403, { error: why }); return true; }
      if (!existsSync(file)) { send(res, 409, { error: 'chua co du lieu, chay nhap Notion truoc' }); return true; }
      const g = dl.ghi();
      const [, idRaw, act] = m;
      let id = null;
      if (idRaw) { try { id = decodeURIComponent(idRaw); } catch { send(res, 400, { error: 'id' }); return true; } }
      let out;
      if (req.method === 'POST' && id === 'hoan-tac' && !act) out = g.hoanTac() ?? { error: 'khong co gi de hoan tac' };
      else if (req.method === 'POST' && !id) {
        const b = await docBody(req);
        if (b === undefined) { send(res, 400, { error: 'JSON hong' }); return true; }
        send(res, 201, { mon: g.them(b) }); return true;
      } else if (req.method === 'PATCH' && id && !act) {
        const b = await docBody(req);
        if (b === undefined) { send(res, 400, { error: 'JSON hong' }); return true; }
        out = g.sua(id, b);
      } else if (req.method === 'POST' && id && act) out = g.datAn(id, act === 'an');
      else { send(res, 404, { error: 'khong co api' }); return true; }
      if (out === null) { send(res, 404, { error: 'khong co mon' }); return true; }
      send(res, out.error ? 409 : 200, out.error ? out : { ok: true, ...(out.notion_id ? { mon: out } : out) });
    } catch (e) {
      if (laLoiKiem(e)) send(res, 400, { error: e.message });
      else if (/qua lon/.test(e?.message)) send(res, 413, { error: 'than qua lon' });
      else send(res, 500, { error: String(e?.message || e).slice(0, 200) });
    }
    return true;
  };
}
