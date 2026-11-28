import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { nhapUcCu } from './nhap-uc-cu.mjs';
import { nhapDrive } from './nhap-drive.mjs';

function moc() {
  const dir = mkdtempSync(join(tmpdir(), 'uc-cu-')), raw = join(dir, 'raw'), docs = join(dir, 'docs');
  mkdirSync(raw); mkdirSync(join(docs, 'Môn Giả B', 'Tuần 1'), { recursive: true });
  writeFileSync(join(docs, 'Môn Giả B', 'Tuần 1', 'bai.pdf'), 'x');
  writeFileSync(join(raw, 'inbox_state.json'), JSON.stringify({ items: [
    { id: 'a1', name: 'bai.pdf', path: 'X:\\nguoi\\bai.pdf', relPath: 'Môn Giả B\\Tuần 1\\bai.pdf', courseCode: 'GIA101',
      createdAt: 1700000000.5, driveLink: 'https://drive.google.com/file/d/GIAB/view', dupOf: 'z' },
    { id: 'a2', name: 'khac.pdf', relPath: 'Môn Giả B\\khac.pdf', driveLink: '' }] }));
  writeFileSync(join(raw, 'uni_folders.json'), JSON.stringify({ 'Môn Giả B': ['GIA101', 'Môn giả B'] }));
  writeFileSync(join(raw, 'timetable_cache.json'), JSON.stringify({ fetchedAt: 1700000000, events: [{ id: 'e1', title: 'Học giả', start: '2030-01-01T07:00' }] }));
  return { dir, raw, docs, db: join(dir, 'uc.sqlite') };
}
const q = (db, sql) => { const d = new DatabaseSync(db); try { return d.prepare(sql).all(); } finally { d.close(); } };

test('nạp inbox/thư mục môn/lịch cũ, bỏ đường dẫn tuyệt đối, chạy lại không nhân đôi', () => {
  const m = moc();
  try {
    assert.deepEqual(nhapUcCu({ raw: m.raw, dbPath: m.db }), { uccu_inbox: 2, uccu_course_folders: 1, uccu_timetable: 1 });
    nhapUcCu({ raw: m.raw, dbPath: m.db });
    const r = q(m.db, 'SELECT * FROM uccu_inbox ORDER BY id');
    assert.equal(r.length, 2);
    assert.equal(r[0].rel_path, 'Môn Giả B/Tuần 1/bai.pdf');
    assert.equal(r[0].tao_luc, new Date(1700000000500).toISOString());
    assert.equal(JSON.parse(r[0].them).dupOf, 'z');
    assert.ok(!JSON.stringify(r).includes('X:\\\\nguoi'));
    assert.equal(r[1].drive_link, null);
    assert.equal(q(m.db, 'SELECT ma_mon FROM uccu_course_folders')[0].ma_mon, 'GIA101');
    assert.equal(q(m.db, 'SELECT COUNT(*) n FROM uccu_timetable')[0].n, 1);
  } finally { rmSync(m.dir, { recursive: true, force: true }); }
});

test('nhap-drive lấy drive_link từ uccu_inbox theo đường dẫn tương đối', async () => {
  const m = moc();
  try {
    nhapUcCu({ raw: m.raw, dbPath: m.db });
    const r = await nhapDrive({ root: m.docs, dbPath: m.db });
    assert.equal(r.co_link, 1);
    assert.equal(q(m.db, 'SELECT drive_link FROM drive_files')[0].drive_link, 'https://drive.google.com/file/d/GIAB/view');
  } finally { rmSync(m.dir, { recursive: true, force: true }); }
});
