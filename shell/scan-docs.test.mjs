import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, writeFileSync, utimesSync, rmSync } from 'node:fs';
import { scanDocs, walk, loaiCap1, diff, chuan } from './scan-docs.mjs';
import { openStore } from './store.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });

// Thư mục giả (luật 5: tên tự bịa).
function dung() {
  const r = mkdtempSync(join(T, 'docs-'));
  const w = (rel, s = 'x') => { const f = join(r, ...rel.split('/')); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, s); return f; };
  w('Môn Giả A/Bài tập/bt1.pdf', 'abc');
  w('Môn Giả A/Slide Bài giảng/c1.pptx', 'abcd');
  w('Môn Giả B/de.docx');
  w('Hành chính/giay.pdf');
  w('00 · Inbox/moi.txt');
  w('goc.txt');
  w('.an/khong.txt');
  w('Môn Giả B/desktop.ini');
  w('Môn Giả B/~$tam.docx');
  return { r, w };
}

test('loại thư mục cấp 1', () => {
  assert.equal(loaiCap1('Hành chính'), 'danh_muc');
  assert.equal(loaiCap1('00 · Inbox'), 'inbox');
  assert.equal(loaiCap1('Môn Giả A'), 'mon');
  assert.equal(chuan('a\\b\\c'), 'a/b/c');
});

test('walk: chỉ tệp thật, bỏ thư mục ẩn + tệp rác, đường dẫn tương đối "/"', async () => {
  const { r } = dung();
  const { files, cut } = await walk(r);
  assert.equal(cut, false);
  assert.deepEqual(files.map(f => f.p).sort(), ['00 · Inbox/moi.txt', 'Hành chính/giay.pdf', 'Môn Giả A/Bài tập/bt1.pdf',
    'Môn Giả A/Slide Bài giảng/c1.pptx', 'Môn Giả B/de.docx', 'goc.txt'].sort());
  assert.equal(files.find(f => f.p.endsWith('bt1.pdf')).size, 3);
  assert.equal(files.find(f => f.p === 'goc.txt').top, '');
  assert.ok(files.every(f => !f.p.includes('\\') && !/^[A-Za-z]:/.test(f.p)));
});

test('scanDocs: ghi chỉ mục, nhóm theo môn/danh mục, quét tăng dần thấy thêm/sửa/xoá', async () => {
  const { r, w } = dung();
  const store = openStore(mkdtempSync(join(T, 'docsidx-')));
  let t = Date.UTC(2026, 10, 25, 2, 0, 0);
  const now = () => t;
  const a = await scanDocs({ root: r, store, now });
  assert.equal(a.so_tep, 6); assert.equal(a.so_mon, 2); assert.equal(a.them, 6); assert.equal(a.ghi, true);
  const idx = store.readJson('docs-index');
  assert.equal(idx.groups['Hành chính'].loai, 'danh_muc');
  assert.equal(idx.groups['Môn Giả A'].so_tep, 2);
  assert.equal(idx.groups['00 · Inbox'].loai, 'inbox');
  assert.equal(idx.groups['(gốc)'].loai, 'goc');

  t += 900000;
  const b = await scanDocs({ root: r, store, now });
  assert.deepEqual([b.them, b.sua, b.xoa, b.ghi], [0, 0, 0, false]);
  assert.equal(store.readJson('docs-index').scannedAt, idx.scannedAt); // chỉ mục lớn không bị viết lại
  assert.equal(store.readJson('docs-index-last').scannedAt, new Date(t).toISOString());

  const f = w('Môn Giả A/Bài tập/bt1.pdf', 'abcdef');
  utimesSync(f, new Date(t + 5000), new Date(t + 5000));
  w('Môn Giả C/moi.pdf');
  rmSync(join(r, 'goc.txt'));
  t += 900000;
  const c = await scanDocs({ root: r, store, now });
  assert.deepEqual([c.them, c.sua, c.xoa, c.ghi, c.so_mon], [1, 1, 1, true, 3]);
});

test('diff không phân biệt hoa thường (Windows)', () => {
  assert.deepEqual(diff([{ p: 'A/b.pdf', size: 1, mtime: 1 }], [{ p: 'a/B.pdf', size: 1, mtime: 1 }]), { them: 0, sua: 0, xoa: 0 });
});

test('thư mục gốc không có → lỗi rõ', async () => {
  await assert.rejects(scanDocs({ root: join(T, 'khong-co-thu-muc-nay'), store: null }), /không đọc được/);
});
