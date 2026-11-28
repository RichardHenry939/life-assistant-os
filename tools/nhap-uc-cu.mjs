// Nạp bản sao thô của UC cũ (data/uc-cu-raw/, chép từ gốc UC cũ ngoài school/) vào bảng uccu_* của data/uc.sqlite. Chạy lại = ghi đè.
//   node tools/nhap-uc-cu.mjs [--raw <thư mục>] [--db <tệp sqlite>]
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DB } from './nhap-drive.mjs';

export const DEFAULT_RAW = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'uc-cu-raw');
const rel = s => (s ? String(s).normalize('NFC').replace(/\\/g, '/').replace(/^\/+/, '') : null);
const iso = t => (typeof t === 'number' && t > 0 ? new Date(t < 1e12 ? t * 1000 : t).toISOString() : null);
const INBOX_COLS = new Set(['id', 'name', 'path', 'relPath', 'folder', 'courseCode', 'courseName', 'title', 'category', 'summary',
  'status', 'source', 'placedBy', 'notion', 'inboxUrl', 'driveLink', 'sha', 'createdAt', 'updatedAt', 'size']);

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS uccu_inbox (id TEXT PRIMARY KEY, ten TEXT, rel_path TEXT, thu_muc TEXT, ma_mon TEXT, ten_mon TEXT,
  tieu_de TEXT, nhom TEXT, tom_tat TEXT, trang_thai TEXT, nguon TEXT, dat_boi TEXT, notion_trang_thai TEXT, notion_url TEXT,
  drive_link TEXT, sha TEXT, kich_thuoc INTEGER, tao_luc TEXT, sua_luc TEXT, them TEXT);
CREATE INDEX IF NOT EXISTS uccu_inbox_rel ON uccu_inbox(rel_path);
CREATE TABLE IF NOT EXISTS uccu_course_folders (thu_muc TEXT PRIMARY KEY, ma_mon TEXT, ten_mon TEXT);
CREATE TABLE IF NOT EXISTS uccu_timetable (id TEXT PRIMARY KEY, tieu_de TEXT, loai TEXT, bat_dau TEXT, ket_thuc TEXT, dia_diem TEXT,
  ghi_chu TEXT, url TEXT, lay_luc TEXT);`;

const readJson = (dir, f) => { const p = join(dir, f); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')) : null; };

export function nhapUcCu({ raw = DEFAULT_RAW, dbPath = DEFAULT_DB } = {}) {
  const db = new DatabaseSync(dbPath);
  const out = {};
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(SCHEMA_SQL);
    db.exec('BEGIN');
    try {
      const inbox = readJson(raw, 'inbox_state.json');
      if (inbox) {
        db.exec('DELETE FROM uccu_inbox');
        const st = db.prepare(`INSERT INTO uccu_inbox VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const x of inbox.items ?? []) {
          // 'path' tuyệt đối (có thư mục người dùng) bỏ, chỉ giữ rel_path.
          const them = Object.fromEntries(Object.entries(x).filter(([k]) => !INBOX_COLS.has(k)));
          st.run(String(x.id), x.name ?? null, rel(x.relPath), rel(x.folder), x.courseCode || null, x.courseName || null,
            x.title ?? null, x.category ?? null, x.summary || null, x.status ?? null, x.source ?? null, x.placedBy ?? null,
            x.notion ?? null, x.inboxUrl ?? null, x.driveLink || null, x.sha ?? null, typeof x.size === 'number' ? x.size : null,
            iso(x.createdAt), iso(x.updatedAt), Object.keys(them).length ? JSON.stringify(them) : null);
        }
        out.uccu_inbox = inbox.items?.length ?? 0;
      }
      const folders = readJson(raw, 'uni_folders.json');
      if (folders) {
        db.exec('DELETE FROM uccu_course_folders');
        const st = db.prepare('INSERT INTO uccu_course_folders VALUES (?,?,?)');
        for (const [k, v] of Object.entries(folders)) st.run(k.normalize('NFC'), Array.isArray(v) ? v[0] ?? null : null, Array.isArray(v) ? v[1] ?? null : null);
        out.uccu_course_folders = Object.keys(folders).length;
      }
      const tt = readJson(raw, 'timetable_cache.json');
      if (tt) {
        db.exec('DELETE FROM uccu_timetable');
        const st = db.prepare('INSERT OR REPLACE INTO uccu_timetable VALUES (?,?,?,?,?,?,?,?,?)');
        const at = iso(tt.fetchedAt);
        for (const e of tt.events ?? []) st.run(String(e.id), e.title ?? null, e.kind ?? null, e.start ?? null, e.end ?? null,
          e.location ?? null, e.notes ?? null, e.url ?? null, at);
        out.uccu_timetable = tt.events?.length ?? 0;
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  } finally { db.close(); }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  try { console.log(JSON.stringify(nhapUcCu({ raw: arg('--raw') || DEFAULT_RAW, dbPath: arg('--db') || DEFAULT_DB }))); }
  catch (e) { console.error('loi:', e.message); process.exit(1); }
}
