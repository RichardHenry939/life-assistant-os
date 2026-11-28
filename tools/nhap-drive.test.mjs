import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { nhapDrive } from './nhap-drive.mjs';

function cay() {
  const root = mkdtempSync(join(tmpdir(), 'uc-drive-'));
  const w = (p, s = 'x') => { mkdirSync(join(root, p, '..'), { recursive: true }); writeFileSync(join(root, p), s); };
  w('Môn Giả A/Bài tập/de1.pdf', 'abc');
  w('Môn Giả A/ghichu.gdoc', JSON.stringify({ doc_id: 'GIA_doc_1234567890' }));
  w('Hành chính/giay.docx');
  w('00 · Inbox/moi.png');
  w('goc.md');
  w('.claude/an.txt');
  w('desktop.ini');
  return root;
}
const rows = db => { const d = new DatabaseSync(db); try { return d.prepare('SELECT * FROM drive_files ORDER BY path').all(); } finally { d.close(); } };

test('quét cây, Hành chính và Inbox không là môn, lối tắt Google có link, bỏ tệp ẩn', async () => {
  const root = cay(), db = join(root, '..', `uc-drive-${process.pid}-1.sqlite`);
  try {
    const r = await nhapDrive({ root, dbPath: db, now: () => new Date('2030-01-01T00:00:00Z') });
    assert.equal(r.so_tep, 5); assert.equal(r.moi, 5); assert.equal(r.so_mon, 1);
    const m = Object.fromEntries(rows(db).map(x => [x.path, x]));
    assert.equal(m['Môn Giả A/Bài tập/de1.pdf'].is_course, 1);
    assert.equal(m['Môn Giả A/Bài tập/de1.pdf'].mon, 'Môn Giả A');
    assert.equal(m['Môn Giả A/Bài tập/de1.pdf'].kich_thuoc, 3);
    assert.equal(m['Môn Giả A/Bài tập/de1.pdf'].danh_muc, 'Bài tập');
    assert.equal(m['Môn Giả A/ghichu.gdoc'].danh_muc, null);
    assert.equal(m['Hành chính/giay.docx'].is_course, 0);
    assert.equal(m['00 · Inbox/moi.png'].is_course, 0);
    assert.equal(m['goc.md'].mon, null);
    assert.equal(m['Môn Giả A/ghichu.gdoc'].drive_link, 'https://drive.google.com/open?id=GIA_doc_1234567890');
    assert.ok(!m['.claude/an.txt'] && !m['desktop.ini']);
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(db, { force: true }); }
});

test('chạy lại không nhân đôi; tệp mất thì da_xoa=1, quay lại thì hồi sinh', async () => {
  const root = cay(), db = join(root, '..', `uc-drive-${process.pid}-2.sqlite`);
  try {
    await nhapDrive({ root, dbPath: db });
    const r2 = await nhapDrive({ root, dbPath: db });
    assert.equal(r2.moi, 0); assert.equal(r2.giu, 5); assert.equal(rows(db).length, 5);
    rmSync(join(root, 'goc.md'));
    const r3 = await nhapDrive({ root, dbPath: db });
    assert.equal(r3.da_xoa, 1);
    assert.equal(rows(db).find(x => x.path === 'goc.md').da_xoa, 1);
    writeFileSync(join(root, 'goc.md'), 'lai');
    const r4 = await nhapDrive({ root, dbPath: db });
    assert.equal(r4.hoi_sinh, 1); assert.equal(rows(db).length, 5);
    assert.equal(rows(db).find(x => x.path === 'goc.md').da_xoa, 0);
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(db, { force: true }); }
});

test('Hành chính không là môn kể cả khi danh mục cài đặt rỗng', async () => {
  const root = cay(), db = join(root, '..', `uc-drive-${process.pid}-3.sqlite`);
  try {
    await nhapDrive({ root, dbPath: db, danhMuc: [] });
    assert.equal(rows(db).find(x => x.path === 'Hành chính/giay.docx').is_course, 0);
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(db, { force: true }); }
});

test('lấy link từ bảng university_inbox nếu có, không sửa bảng đó', async () => {
  const root = cay(), db = join(root, '..', `uc-drive-${process.pid}-4.sqlite`);
  try {
    const d = new DatabaseSync(db);
    d.exec(`CREATE TABLE university_inbox (id TEXT, ten_tep TEXT, drive_link TEXT)`);
    d.prepare('INSERT INTO university_inbox VALUES (?,?,?)').run('1', 'giay.docx', 'https://drive.google.com/file/d/GIA/view');
    d.close();
    await nhapDrive({ root, dbPath: db });
    assert.equal(rows(db).find(x => x.path === 'Hành chính/giay.docx').drive_link, 'https://drive.google.com/file/d/GIA/view');
    const d2 = new DatabaseSync(db);
    assert.equal(d2.prepare('SELECT COUNT(*) n FROM university_inbox').get().n, 1);
    d2.close();
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(db, { force: true }); }
});
