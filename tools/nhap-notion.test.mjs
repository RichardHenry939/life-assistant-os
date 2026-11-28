import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { nhap, slug, idFromUrl, tachInbox } from './nhap-notion.mjs';

const ID = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const URL_ = n => `https://app.notion.com/p/${ID(n).replace(/-/g, '')}`;

function mau() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhap-notion-'));
  const raw = path.join(dir, 'raw');
  fs.mkdirSync(raw);
  const viet = (f, o) => fs.writeFileSync(path.join(raw, f), JSON.stringify(o));
  viet('courses.json', { table: 'courses', data_source_id: 'ds-c', title: 'Courses', rows: [
    { id: ID(1), url: URL_(1), createdTime: '2026-01-01 00:00:00Z', Name: 'Môn Bịa A', Code: 'XX1001', Credits: 3, Retake: '__NO__', 'Số điện thoại': '0900000000' },
    { id: ID(2), url: URL_(2), Name: 'Hành chính', Code: 'HANHCHINH', Credits: 0, Retake: '__YES__', 'Số điện thoại': null },
  ] });
  viet('academic_tasks.json', { table: 'academic_tasks', title: 'Tasks', rows: [
    { url: URL_(10), _src: 'view', Task: 'Việc bịa', Course: JSON.stringify([URL_(1)]), Tags: '["a","b"]', MSSV: '99999999' },
    { url: URL_(11), _src: 'view', Task: 'Việc bịa 2', Course: JSON.stringify([URL_(1), URL_(2)]), Tags: '[]' },
  ] });
  return { dir, raw, db: path.join(dir, 'uc.sqlite'), schema: path.join(dir, 'schema.sql') };
}

test('slug bỏ dấu và ra ASCII snake_case', () => {
  assert.equal(slug('Điểm thành phần (trường)'), 'diem_thanh_phan_truong');
  assert.equal(slug('date:Date:start'), 'date_date_start');
  assert.equal(slug('2️⃣ Courses'), 'c_2_courses');
  assert.equal(idFromUrl(URL_(7)), ID(7));
});

test('chạy hai lần không nhân đôi hàng, quan hệ vào bảng nối', () => {
  const m = mau();
  nhap({ rawDir: m.raw, dbPath: m.db, schemaOut: m.schema });
  nhap({ rawDir: m.raw, dbPath: m.db, schemaOut: m.schema });
  const d = new DatabaseSync(m.db, { readOnly: true });
  assert.equal(d.prepare('SELECT COUNT(*) n FROM courses').get().n, 2);
  assert.equal(d.prepare('SELECT COUNT(*) n FROM academic_tasks').get().n, 2);
  assert.equal(d.prepare('SELECT COUNT(*) n FROM academic_tasks__course').get().n, 3);
  assert.equal(d.prepare("SELECT target_table t FROM _columns WHERE column_name = 'academic_tasks__course'").get().t, 'courses');
  assert.equal(d.prepare('SELECT tags FROM academic_tasks WHERE notion_id = ?').get(ID(10)).tags, '["a","b"]');
  assert.equal(d.prepare('SELECT retake FROM courses WHERE notion_id = ?').get(ID(2)).retake, 1);
  assert.equal(d.prepare('SELECT COUNT(*) n FROM _import_log').get().n, 4);
  assert.match(fs.readFileSync(m.schema, 'utf8'), /CREATE TABLE "academic_tasks__course"/);
  d.close();
});

test('bỏ cột định danh cá nhân', () => {
  const m = mau();
  const r = nhap({ rawDir: m.raw, dbPath: m.db, schemaOut: null });
  const d = new DatabaseSync(m.db, { readOnly: true });
  const cot = t => d.prepare(`PRAGMA table_info(${t})`).all().map(x => x.name);
  assert.ok(!cot('courses').some(c => /dien_thoai/.test(c)));
  assert.ok(!cot('academic_tasks').includes('mssv'));
  assert.deepEqual(r.tables.find(t => t.table === 'academic_tasks').skipped, ['MSSV']);
  const tatCa = JSON.stringify(d.prepare('SELECT * FROM academic_tasks').all());
  assert.ok(!tatCa.includes('99999999'));
  d.close();
});

test('Hành chính không phải môn học', () => {
  const m = mau();
  nhap({ rawDir: m.raw, dbPath: m.db, schemaOut: null });
  const d = new DatabaseSync(m.db, { readOnly: true });
  assert.equal(d.prepare('SELECT is_course FROM courses WHERE notion_id = ?').get(ID(2)).is_course, 0);
  assert.equal(d.prepare('SELECT is_course FROM courses WHERE notion_id = ?').get(ID(1)).is_course, 1);
  d.close();
});

test('môn quân sự giữ lại, gắn cờ chỉ truyền miệng', () => {
  const m = mau();
  const f = path.join(m.raw, 'courses.json');
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  j.rows.push({ id: ID(3), Name: 'Quân sự bịa', Code: 'MIL9999' });
  fs.writeFileSync(f, JSON.stringify(j));
  nhap({ rawDir: m.raw, dbPath: m.db, schemaOut: null });
  const d = new DatabaseSync(m.db, { readOnly: true });
  const r = d.prepare('SELECT is_course, chi_truyen_mieng FROM courses WHERE notion_id = ?').get(ID(3));
  assert.deepEqual({ ...r }, { is_course: 1, chi_truyen_mieng: 1 });
  assert.equal(d.prepare('SELECT chi_truyen_mieng c FROM courses WHERE notion_id = ?').get(ID(1)).c, 0);
  d.close();
});

test('tachInbox lấy mã môn, danh mục; Hành chính không có môn', () => {
  assert.deepEqual(tachInbox('Môn: XX1001 Môn Bịa | Đã xếp | Loại: Slide Bài giảng | Drive: -'),
    { mon_ma: 'XX1001', mon: 'XX1001 Môn Bịa', danh_muc: 'Slide Bài giảng' });
  assert.deepEqual(tachInbox('Loại: Hành chính (giấy tờ, KHÔNG phải môn học) | XX1001'), { mon_ma: null, mon: null, danh_muc: 'Hành chính' });
  assert.equal(tachInbox('(none)', 'YY2002').mon_ma, 'YY2002');
});

test('quan hệ bị gỡ trên Notion thì gỡ khỏi bảng nối', () => {
  const m = mau();
  nhap({ rawDir: m.raw, dbPath: m.db, schemaOut: null });
  const f = path.join(m.raw, 'academic_tasks.json');
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  j.rows[1].Course = JSON.stringify([URL_(2)]);
  fs.writeFileSync(f, JSON.stringify(j));
  nhap({ rawDir: m.raw, dbPath: m.db, schemaOut: null });
  const d = new DatabaseSync(m.db, { readOnly: true });
  assert.deepEqual(d.prepare('SELECT dst_id FROM academic_tasks__course WHERE src_id = ?').all(ID(11)).map(r => r.dst_id), [ID(2)]);
  d.close();
});
