// Sửa tay chương trình học: phủ courses_tay lên bảng courses (Notion), không bao giờ ghi vào cột Notion; nhật ký + hoàn tác.
// Nhập Notion chỉ ghi bảng gốc nên sửa tay không mất. Tập giá trị select lấy từ chính dữ liệu Notion đã nhập (không chép cứng).
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const HANH_CHINH = /h[aà]nh.?ch[ií]nh|hanhchinh/i;
const TRUYEN_MIENG = /^MIL\d/i;

// Trường cho phép sửa: MỘT chỗ duy nhất. kind: text | code | int | bool | select.
export const FIELDS = {
  name: { kind: 'text', max: 200, required: true },
  code: { kind: 'code' },
  credits: { kind: 'int', min: 0, max: 10 },
  semester: { kind: 'select' },
  original_semester: { kind: 'select', from: 'semester' },
  status: { kind: 'select' },
  category: { kind: 'select' },
  result: { kind: 'select' },
  module_track: { kind: 'select' },
  retake: { kind: 'bool' },
  hoc_cai_thien: { kind: 'bool' },
  course_notes: { kind: 'text', max: 2000 },
};
const MA = /^[A-Z]{2,4}\d{4}[A-Z]?$/;

class Loi extends Error {}

export function moMonHoc(file) {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: false });
  db.exec('PRAGMA busy_timeout = 3000');
  db.exec(`CREATE TABLE IF NOT EXISTS courses (notion_id TEXT PRIMARY KEY, created_time TEXT, last_edited_time TEXT, url TEXT);
    CREATE TABLE IF NOT EXISTS courses_tay (hang_id TEXT NOT NULL, cot TEXT NOT NULL, gia_tri TEXT, sua_luc TEXT, PRIMARY KEY (hang_id, cot));
    CREATE TABLE IF NOT EXISTS _nhat_ky_sua (id INTEGER PRIMARY KEY AUTOINCREMENT, luc TEXT, bang TEXT, hang_id TEXT, cot TEXT,
      cu TEXT, moi TEXT, hanh_dong TEXT, nhom TEXT, da_hoan_tac INTEGER DEFAULT 0);`);
  const baseCols = () => new Set(db.prepare('PRAGMA table_info(courses)').all().map(r => r.name));

  function tapChon(field) {
    const col = FIELDS[field].from || field;
    if (!baseCols().has(col)) return new Set();
    return new Set(db.prepare(`SELECT DISTINCT "${col}" v FROM courses WHERE "${col}" IS NOT NULL AND "${col}" != ''`).all().map(r => r.v));
  }

  function kiem(field, v) {
    const f = FIELDS[field];
    if (!f) throw new Loi(`truong ${field} khong duoc sua`);
    if (v === null && !f.required) return null;
    switch (f.kind) {
      case 'text': {
        if (typeof v !== 'string') throw new Loi(`${field} phai la chuoi`);
        const s = v.trim();
        if (f.required && !s) throw new Loi(`${field} khong duoc rong`);
        if (s.length > f.max) throw new Loi(`${field} toi da ${f.max} ky tu`);
        if (field === 'name' && HANH_CHINH.test(s)) throw new Loi('Hanh chinh khong phai mon hoc');
        return s;
      }
      case 'code': {
        const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
        if (!MA.test(s)) throw new Loi('code phai dang chu+so, vd AB1234');
        return s;
      }
      case 'int':
        if (!Number.isInteger(v) || v < f.min || v > f.max) throw new Loi(`${field} phai la so nguyen ${f.min}-${f.max}`);
        return v;
      case 'bool':
        if (typeof v !== 'boolean') throw new Loi(`${field} phai la true/false`);
        return v ? 1 : 0;
      case 'select': {
        if (typeof v !== 'string' || !tapChon(field).has(v)) throw new Loi(`${field} khong nam trong lua chon cua Notion`);
        if (field === 'category' && HANH_CHINH.test(v)) throw new Loi('Hanh chinh khong phai mon hoc');
        return v;
      }
    }
    throw new Loi('kieu truong la');
  }

  const getPhu = (id, cot) => db.prepare('SELECT gia_tri FROM courses_tay WHERE hang_id = ? AND cot = ?').get(id, cot);
  const coHang = id => !!db.prepare('SELECT 1 FROM courses WHERE notion_id = ?').get(id) || !!getPhu(id, '_tao');

  function ghi(nhom, id, cot, moi, hanhDong, now) {
    const cu = getPhu(id, cot);
    if (moi === undefined) db.prepare('DELETE FROM courses_tay WHERE hang_id = ? AND cot = ?').run(id, cot);
    else db.prepare('INSERT OR REPLACE INTO courses_tay VALUES (?, ?, ?, ?)').run(id, cot, JSON.stringify(moi), now);
    db.prepare('INSERT INTO _nhat_ky_sua (luc, bang, hang_id, cot, cu, moi, hanh_dong, nhom) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(now, 'courses', id, cot, cu ? cu.gia_tri : null, moi === undefined ? null : JSON.stringify(moi), hanhDong, nhom);
  }

  function giaoDich(fn) {
    db.exec('BEGIN');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  function kiemBody(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Loi('than phai la doi tuong JSON');
    const out = {};
    for (const [k, v] of Object.entries(body)) out[k] = kiem(k, v);
    if (!Object.keys(out).length) throw new Loi('khong co truong nao');
    return out;
  }

  function them(body, now = new Date().toISOString()) {
    const vals = kiemBody(body);
    if (!vals.name) throw new Loi('name khong duoc rong');
    const id = 'tay-' + randomUUID(), nhom = randomUUID();
    giaoDich(() => {
      ghi(nhom, id, '_tao', 1, 'them', now);
      for (const [k, v] of Object.entries(vals)) ghi(nhom, id, k, v, 'them', now);
    });
    return docMot(id);
  }

  function sua(id, body, now = new Date().toISOString()) {
    if (!coHang(id)) return null;
    const vals = kiemBody(body);
    const nhom = randomUUID();
    giaoDich(() => { for (const [k, v] of Object.entries(vals)) ghi(nhom, id, k, v, 'sua', now); });
    return docMot(id);
  }

  function datAn(id, an, now = new Date().toISOString()) {
    if (!coHang(id)) return null;
    giaoDich(() => ghi(randomUUID(), id, 'an', an ? 1 : undefined, an ? 'an' : 'hien', now));
    return docMot(id, { an: true });
  }

  function hoanTac(now = new Date().toISOString()) {
    const last = db.prepare('SELECT nhom FROM _nhat_ky_sua WHERE da_hoan_tac = 0 ORDER BY id DESC LIMIT 1').get();
    if (!last) return null;
    const rows = db.prepare('SELECT * FROM _nhat_ky_sua WHERE nhom = ? ORDER BY id DESC').all(last.nhom);
    giaoDich(() => {
      for (const r of rows) {
        if (r.cu === null) db.prepare('DELETE FROM courses_tay WHERE hang_id = ? AND cot = ?').run(r.hang_id, r.cot);
        else db.prepare('INSERT OR REPLACE INTO courses_tay VALUES (?, ?, ?, ?)').run(r.hang_id, r.cot, r.cu, now);
      }
      db.prepare('UPDATE _nhat_ky_sua SET da_hoan_tac = 1 WHERE nhom = ?').run(last.nhom);
    });
    return { nhom: last.nhom, so_thay_doi: rows.length, hang_id: rows[0].hang_id };
  }

  const nhatKy = (limit = 100) => db.prepare('SELECT * FROM _nhat_ky_sua ORDER BY id DESC LIMIT ?').all(Math.min(500, Math.max(1, limit | 0 || 100)));

  /** Hàng courses đã ghép phủ. Mặc định bỏ hàng ẩn. */
  function doc({ an = false } = {}) {
    const phu = new Map();
    for (const r of db.prepare('SELECT hang_id, cot, gia_tri FROM courses_tay').all()) {
      if (!phu.has(r.hang_id)) phu.set(r.hang_id, {});
      phu.get(r.hang_id)[r.cot] = JSON.parse(r.gia_tri);
    }
    const out = [];
    for (const row of db.prepare('SELECT * FROM courses ORDER BY rowid').all()) {
      const p = phu.get(row.notion_id) || {};
      const sua = Object.keys(p).filter(k => FIELDS[k]);
      out.push({ ...row, ...Object.fromEntries(sua.map(k => [k, p[k]])), an: p.an ? 1 : 0, nguon: sua.length ? 'notion+tay' : 'notion' });
      phu.delete(row.notion_id);
    }
    for (const [id, p] of phu) {
      if (!p._tao) continue;
      const vals = Object.fromEntries(Object.keys(p).filter(k => FIELDS[k]).map(k => [k, p[k]]));
      out.push({ notion_id: id, ...vals, is_course: 1, chi_truyen_mieng: TRUYEN_MIENG.test(vals.code || '') ? 1 : 0, an: p.an ? 1 : 0, nguon: 'tay' });
    }
    return an ? out : out.filter(r => !r.an);
  }
  const docMot = (id, o = { an: true }) => doc(o).find(r => r.notion_id === id) || null;

  return { doc, them, sua, datAn, hoanTac, nhatKy, close: () => db.close() };
}

export const laLoiKiem = e => e instanceof Loi;
