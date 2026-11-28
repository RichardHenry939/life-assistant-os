// Nhập data/notion-raw/*.json (agent dump bằng connector Notion MCP) -> data/uc.sqlite; upsert theo id trang, chạy lại được.
// Giới hạn: script không tự gọi Notion (connector chỉ có trong phiên agent); muốn mới thì agent dump JSON lại rồi chạy lại.
// Hàng lấy qua view mode thiếu created_time và bỏ thuộc tính rỗng; last_edited_time cả hai đường đều không có (để NULL).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const META = new Set(['id', 'url', 'createdTime', '_src']);
const RESERVED = new Set(['notion_id', 'created_time', 'last_edited_time', 'url', 'is_course', 'chi_truyen_mieng', 'mon_ma', 'mon', 'danh_muc', 'rowid']);
// Cột định danh cá nhân: không nhập. "Người gửi" chứa email người khác.
const PII = /mssv|student.?id|ma.?so.?sinh.?vien|so.?dien.?thoai|phone|e-?mail|cccd|cmnd|can.?cuoc|ho.?chieu|passport|ngay.?sinh|birth|dia.?chi|address|nguoi.?gui|sender/i;
const HANH_CHINH = /hanh.?chinh|hanhchinh/i;
// Môn quân sự: trường không có nguồn đọc, lời chủ là nguồn -> không lọc bỏ, chỉ gắn cờ.
const TRUYEN_MIENG = /^MIL\d/i;
const MA_MON = /\b([A-Z]{2,4}\d{4}[A-Z]?)\b/;

// Inbox: tách môn + danh mục từ Context ("Môn: MI1141 Đại số | Loại: Slide Bài giảng | ..."), dự phòng bằng quan hệ môn.
export function tachInbox(context, maTuQuanHe = null) {
  const s = String(context || '');
  const loai = (s.match(/Loại:\s*([^|]+)/) || [])[1]?.trim() || null;
  const danhMuc = loai && HANH_CHINH.test(slug(loai)) ? 'Hành chính' : loai;
  if (danhMuc === 'Hành chính') return { mon_ma: null, mon: null, danh_muc: danhMuc };
  const monTxt = (s.match(/Môn:\s*([^|]+)/) || [])[1]?.trim() || null;
  const ma = (monTxt && (monTxt.match(MA_MON) || [])[1]) || (s.match(MA_MON) || [])[1] || maTuQuanHe || null;
  return { mon_ma: ma, mon: monTxt || ma, danh_muc: danhMuc };
}

export function slug(s) {
  const a = String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return !a ? 'cot' : /^\d/.test(a) ? 'c_' + a : a;
}

const q = n => '"' + String(n).replace(/"/g, '""') + '"';
const NOTION_ID = /([0-9a-f]{32})(?:[?#]|$)/;
export function idFromUrl(u) {
  const h = (String(u).match(NOTION_ID) || [])[1];
  return h ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : null;
}

function parseArr(v) {
  if (typeof v !== 'string' || !v.startsWith('[')) return null;
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : null; } catch { return null; }
}
const isRelArr = a => a.length > 0 && a.every(x => typeof x === 'string' && /notion\.(so|com)\//.test(x) && idFromUrl(x));

function kindOf(values) {
  const vs = values.filter(v => v !== null && v !== undefined && v !== '');
  if (!vs.length) return 'text';
  if (vs.every(v => v === '__YES__' || v === '__NO__')) return 'checkbox';
  const arrs = vs.map(parseArr);
  if (arrs.every(Boolean)) {
    const nonEmpty = arrs.filter(a => a.length);
    if (nonEmpty.length && nonEmpty.every(isRelArr)) return 'relation';
    return 'json';
  }
  if (vs.every(v => typeof v === 'number')) return 'number';
  return 'text';
}

function readRaw(rawDir) {
  if (!fs.existsSync(rawDir)) return [];
  return fs.readdirSync(rawDir).filter(f => f.endsWith('.json')).sort().map(f => {
    const j = JSON.parse(fs.readFileSync(path.join(rawDir, f), 'utf8'));
    return { table: slug(j.table || path.basename(f, '.json')), title: j.title || '', ds: j.data_source_id || '', rows: j.rows || [] };
  });
}

function plan(src) {
  const names = [...new Set(src.rows.flatMap(r => Object.keys(r)).filter(k => !META.has(k)))];
  const used = new Set(RESERVED), cols = [], skipped = [];
  for (const name of names) {
    if (PII.test(slug(name)) || PII.test(name)) { skipped.push(name); continue; }
    let c = slug(name);
    if (used.has(c)) { let i = 2; while (used.has(`${c}_${i}`)) i++; c = `${c}_${i}`; }
    used.add(c);
    cols.push({ name, col: c, kind: kindOf(src.rows.map(r => r[name])) });
  }
  return { cols, skipped };
}

function cell(kind, v) {
  if (v === undefined || v === '') return null;
  if (kind === 'checkbox') return v === '__YES__' ? 1 : v === '__NO__' ? 0 : null;
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v;
}

const SQL_TYPE = { number: 'REAL', checkbox: 'INTEGER', text: 'TEXT', json: 'TEXT' };

/** Nhập toàn bộ JSON thô. Trả { tables: [{table, rows, skipped}] }. */
const DATA = process.env.UC_DATA_DIR || path.join(ROOT, 'data');
export function nhap({ rawDir = path.join(DATA, 'notion-raw'), dbPath = process.env.UC_DB_PATH || path.join(DATA, 'uc.sqlite'),
  schemaOut = path.join(DATA, 'notion-schema.sql'), now = () => new Date() } = {}) {
  const srcs = readRaw(rawDir);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  // Không ép khoá ngoại: quan hệ có thể trỏ tới trang đã lưu trữ / bảng chưa dump.
  const db = new DatabaseSync(dbPath, { enableForeignKeyConstraints: false });
  db.exec(`CREATE TABLE IF NOT EXISTS _tables (table_name TEXT PRIMARY KEY, notion_data_source_id TEXT, title TEXT);
    CREATE TABLE IF NOT EXISTS _columns (table_name TEXT, column_name TEXT, notion_name TEXT, kind TEXT, target_table TEXT,
      PRIMARY KEY (table_name, column_name));
    CREATE TABLE IF NOT EXISTS _skipped_columns (table_name TEXT, notion_name TEXT, reason TEXT, PRIMARY KEY (table_name, notion_name));
    CREATE TABLE IF NOT EXISTS _import_log (at TEXT, table_name TEXT, rows INTEGER);`);

  const plans = srcs.map(s => ({ s, ...plan(s) }));
  // Bảng đích của quan hệ: bảng chứa nhiều id đích nhất.
  const owner = new Map();
  for (const { s } of plans) for (const r of s.rows) owner.set(r.id || idFromUrl(r.url), s.table);
  const courseCode = new Map((plans.find(p => p.s.table === 'courses')?.s.rows || []).map(r => [r.id || idFromUrl(r.url), r.Code]));
  const out = [];
  db.exec('BEGIN');
  try {
    for (const { s } of plans) db.exec(`CREATE TABLE IF NOT EXISTS ${q(s.table)} (notion_id TEXT PRIMARY KEY, created_time TEXT, last_edited_time TEXT, url TEXT)`);
    for (const { s, cols, skipped } of plans) {
      const scalar = cols.filter(c => c.kind !== 'relation');
      const isCourses = s.table === 'courses';
      const isInbox = s.table === 'university_inbox';
      const have = new Set(db.prepare(`PRAGMA table_info(${q(s.table)})`).all().map(r => r.name));
      const want = [...scalar.map(c => [c.col, SQL_TYPE[c.kind]]),
        ...(isCourses ? [['is_course', 'INTEGER'], ['chi_truyen_mieng', 'INTEGER']] : []),
        ...(isInbox ? [['mon_ma', 'TEXT'], ['mon', 'TEXT'], ['danh_muc', 'TEXT']] : [])];
      for (const [c, t] of want) if (!have.has(c)) db.exec(`ALTER TABLE ${q(s.table)} ADD COLUMN ${q(c)} ${t}`);

      db.prepare('INSERT OR REPLACE INTO _tables VALUES (?, ?, ?)').run(s.table, s.ds, s.title);
      for (const n of skipped) db.prepare('INSERT OR REPLACE INTO _skipped_columns VALUES (?, ?, ?)').run(s.table, n, 'dinh danh ca nhan');

      const allCols = ['notion_id', 'created_time', 'url', ...want.map(w => w[0])];
      const upd = allCols.filter(c => c !== 'notion_id').map(c => `${q(c)}=excluded.${q(c)}`).join(', ');
      const ins = db.prepare(`INSERT INTO ${q(s.table)} (${allCols.map(q).join(', ')}) VALUES (${allCols.map(() => '?').join(', ')})
        ON CONFLICT(notion_id) DO UPDATE SET ${upd}`);

      const rel = cols.filter(c => c.kind === 'relation').map(c => {
        const counts = {};
        for (const r of s.rows) for (const u of parseArr(r[c.name]) || []) { const t = owner.get(idFromUrl(u)); if (t) counts[t] = (counts[t] || 0) + 1; }
        const target = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        const jt = `${s.table}__${c.col}`;
        const fk = target ? ` REFERENCES ${q(target)}(notion_id)` : '';
        db.exec(`CREATE TABLE IF NOT EXISTS ${q(jt)} (src_id TEXT NOT NULL REFERENCES ${q(s.table)}(notion_id), dst_id TEXT NOT NULL${fk},
          PRIMARY KEY (src_id, dst_id))`);
        return { ...c, target, jt, del: db.prepare(`DELETE FROM ${q(jt)} WHERE src_id = ?`), add: db.prepare(`INSERT OR IGNORE INTO ${q(jt)} VALUES (?, ?)`) };
      });
      for (const c of [...scalar, ...rel]) {
        db.prepare('INSERT OR REPLACE INTO _columns VALUES (?, ?, ?, ?, ?)').run(s.table, c.jt || c.col, c.name, c.kind, c.target || null);
      }

      let n = 0;
      for (const r of s.rows) {
        const id = r.id || idFromUrl(r.url);
        if (!id) continue;
        const vals = scalar.map(c => cell(c.kind, r[c.name]));
        if (isCourses) {
          const label = ['Name', 'Code', 'Category'].map(k => r[k] || '').join(' ');
          vals.push(HANH_CHINH.test(slug(label)) ? 0 : 1, TRUYEN_MIENG.test(r.Code || '') ? 1 : 0);
        }
        if (isInbox) {
          const rel = parseArr(r['Detected Course']) || [];
          const t = tachInbox(r.Context, rel.map(u => courseCode.get(idFromUrl(u))).find(Boolean));
          vals.push(t.mon_ma, t.mon, t.danh_muc);
        }
        ins.run(id, r.createdTime || null, r.url || null, ...vals);
        for (const c of rel) {
          c.del.run(id);
          for (const u of parseArr(r[c.name]) || []) { const d = idFromUrl(u); if (d) c.add.run(id, d); }
        }
        n++;
      }
      db.prepare('INSERT INTO _import_log VALUES (?, ?, ?)').run(now().toISOString(), s.table, n);
      out.push({ table: s.table, rows: n, skipped });
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); db.close(); throw e; }
  if (schemaOut) {
    const ddl = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL ORDER BY name").all().map(r => r.sql + ';');
    fs.writeFileSync(schemaOut, ddl.join('\n\n') + '\n');
  }
  db.close();
  return { tables: out };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = nhap();
  for (const t of r.tables) console.log(`${t.table}: ${t.rows} hang${t.skipped.length ? `, bo cot: ${t.skipped.join(', ')}` : ''}`);
}
