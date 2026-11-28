// Quét Uni-Documents (bản đồng bộ Drive) CHỈ ĐỌC tên/kích thước/mtime → bảng drive_files trong data/uc.sqlite. Không chép nội dung tệp.
//   node tools/nhap-drive.mjs [--root <thư mục>] [--db <tệp sqlite>] [--json]
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, loaiCap1, khoa, INBOX_DIR, DANH_MUC } from '../shell/scan-docs.mjs';
import { openSettings } from '../shell/settings.mjs';

export const DEFAULT_DB = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'uc.sqlite');
const LUON_DANH_MUC = 'Hành chính'; // luật cố định: không bao giờ là môn, kể cả khi cài đặt bỏ khỏi danh mục
const GOOGLE_SHORTCUT = new Set(['.gdoc', '.gsheet', '.gslides', '.gform', '.gdraw', '.gmap', '.gsite']);

export const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS drive_files (
  path TEXT PRIMARY KEY, ten TEXT NOT NULL, mon TEXT, danh_muc TEXT, is_course INTEGER NOT NULL DEFAULT 0, duoi TEXT,
  kich_thuoc INTEGER, sua_luc TEXT, drive_link TEXT, quet_luc TEXT NOT NULL, da_xoa INTEGER NOT NULL DEFAULT 0)`;

// Tệp lối tắt Google Drive for Desktop là JSON nhỏ có doc_id/url; chỉ đọc khi < 64 KB.
export function linkFromShortcut(abs, size) {
  if (size > 65536) return null;
  try {
    const j = JSON.parse(readFileSync(abs, 'utf8'));
    if (typeof j.url === 'string' && /^https:\/\/(docs|drive)\.google\.com\//.test(j.url)) return j.url;
    if (typeof j.doc_id === 'string' && /^[\w-]{10,}$/.test(j.doc_id)) return `https://drive.google.com/open?id=${j.doc_id}`;
  } catch {}
  return null;
}

// Chỉ đọc: uccu_inbox (nhap-uc-cu.mjs, khoá rel_path) trước, rồi university_inbox của phần Notion (lược đồ chưa chốt nên dò tên cột).
// Khoá = khoa(đường dẫn tương đối) hoặc khoa(tên tệp); tên tệp trùng ở hai môn có thể gắn nhầm link, đường dẫn luôn được ưu tiên.
export function linksFromInbox(db, tables = ['uccu_inbox', 'university_inbox']) {
  const byPath = new Map(), byName = new Map();
  for (const t of tables) {
    try {
      const cols = db.prepare(`PRAGMA table_info("${t}")`).all().map(c => c.name);
      if (!cols.length) continue;
      const link = cols.find(c => /^(drive_?link|drivelink|link_drive|file_url|url)$/i.test(c));
      const pathCols = cols.filter(c => /^(rel_path|duong_dan|path|file_path)$/i.test(c));
      const nameCols = cols.filter(c => /^(ten_tep|file_name|filename|name|ten)$/i.test(c));
      if (!link || !(pathCols.length + nameCols.length)) continue;
      const sel = [link, ...pathCols, ...nameCols].map(c => `"${c}"`).join(', ');
      for (const r of db.prepare(`SELECT ${sel} FROM "${t}" WHERE "${link}" LIKE 'https://%'`).all()) {
        for (const k of pathCols) if (r[k]) { const s = khoa(r[k]); if (!byPath.has(s)) byPath.set(s, r[link]); }
        for (const k of nameCols) if (r[k]) { const s = khoa(r[k]); if (!byName.has(s)) byName.set(s, r[link]); }
      }
    } catch {}
  }
  return { get: k => byPath.get(k), getName: k => byName.get(k) };
}

export function toRows(files, root, { inbox = INBOX_DIR, danhMuc = DANH_MUC } = {}) {
  const dm = new Set([...danhMuc, LUON_DANH_MUC]);
  return files.map(f => {
    const ten = basename(f.p), duoi = extname(ten).toLowerCase() || null;
    const mon = f.top || null, seg = f.p.split('/');
    const danh_muc = mon && seg.length >= 3 ? seg[1] : null;
    const is_course = mon && loaiCap1(mon, { inbox, danhMuc: dm }) === 'mon' ? 1 : 0;
    const drive_link = duoi && GOOGLE_SHORTCUT.has(duoi) ? linkFromShortcut(join(root, f.p), f.size) : null;
    return { path: f.p, ten, mon, danh_muc, is_course, duoi, kich_thuoc: f.size, sua_luc: new Date(f.mtime).toISOString(), drive_link };
  });
}

// Upsert; tệp không còn thấy → da_xoa=1 (giữ dòng). drive_link cũ không bị xoá khi lượt này không suy ra được.
export function upsert(db, rows, quetLuc, inboxLinks = { get: () => undefined, getName: () => undefined }) {
  db.exec(SCHEMA_SQL);
  if (!db.prepare('PRAGMA table_info(drive_files)').all().some(c => c.name === 'danh_muc')) db.exec('ALTER TABLE drive_files ADD COLUMN danh_muc TEXT');
  const old = new Map(db.prepare('SELECT path, kich_thuoc, sua_luc, da_xoa, drive_link FROM drive_files').all().map(r => [r.path, r]));
  const ins = db.prepare(`INSERT INTO drive_files (path, ten, mon, danh_muc, is_course, duoi, kich_thuoc, sua_luc, drive_link, quet_luc, da_xoa)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT(path) DO UPDATE SET ten=excluded.ten, mon=excluded.mon, danh_muc=excluded.danh_muc, is_course=excluded.is_course, duoi=excluded.duoi,
      kich_thuoc=excluded.kich_thuoc, sua_luc=excluded.sua_luc, drive_link=COALESCE(excluded.drive_link, drive_files.drive_link),
      quet_luc=excluded.quet_luc, da_xoa=0`);
  const del = db.prepare('UPDATE drive_files SET da_xoa=1, quet_luc=? WHERE path=? AND da_xoa=0');
  const t = { moi: 0, sua: 0, giu: 0, hoi_sinh: 0, da_xoa: 0, co_link: 0 };
  const seen = new Set();
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      seen.add(r.path);
      const link = r.drive_link || inboxLinks.get(khoa(r.path)) || inboxLinks.getName(khoa(r.ten)) || null;
      const o = old.get(r.path);
      if (!o) t.moi++; else if (o.da_xoa) t.hoi_sinh++; else if (o.kich_thuoc !== r.kich_thuoc || o.sua_luc !== r.sua_luc) t.sua++; else t.giu++;
      if (link || o?.drive_link) t.co_link++;
      ins.run(r.path, r.ten, r.mon, r.danh_muc, r.is_course, r.duoi, r.kich_thuoc, r.sua_luc, link, quetLuc);
    }
    for (const [p, o] of old) if (!seen.has(p) && !o.da_xoa) { del.run(quetLuc, p); t.da_xoa++; }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return t;
}

export async function nhapDrive({ root, dbPath = DEFAULT_DB, now = () => new Date(), inbox, danhMuc } = {}) {
  const { files, cut, errors } = await walk(root);
  if (errors && !files.length) throw new Error(`không đọc được thư mục (${errors} lỗi)`);
  if (cut) throw new Error('cây vượt trần số tệp/độ sâu của scan-docs: không ghi để tránh đánh dấu xoá nhầm');
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const t = upsert(db, toRows(files, root, { inbox, danhMuc }), now().toISOString(), linksFromInbox(db));
    const mon = db.prepare('SELECT COUNT(DISTINCT mon) n FROM drive_files WHERE da_xoa=0 AND is_course=1').get().n;
    return { so_tep: files.length, so_mon: mon, errors, ...t };
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const cfg = openSettings().get('tai-lieu');
  nhapDrive({ root: arg('--root') || process.env.UC_DOCS_ROOT || cfg.thu_muc_goc, dbPath: arg('--db') || DEFAULT_DB, inbox: cfg.thu_muc_inbox, danhMuc: cfg.danh_muc })
    .then(r => console.log(a.includes('--json') ? JSON.stringify(r) : Object.entries(r).map(([k, v]) => `${k}=${v}`).join(' ')))
    .catch(e => { console.error('loi:', e.message); process.exit(1); });
}
