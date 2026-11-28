import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { layInboxCu, soSanh, doiChieu } from './doi-chieu-inbox.mjs';
import { openStore } from '../shell/store.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });

// Sổ Inbox giả (luật 5: tên tự bịa). 120 mục môn GIA1001 để thử phân trang 50/lần.
const items = [];
for (let i = 0; i < 120; i++) items.push({ id: `a${i}`, status: 'placed', courseCode: 'GIA1001', category: 'Bài tập', relPath: `Môn Giả A\\Bài tập\\bt${i}.pdf` });
items.push({ id: 'b1', status: 'placed', courseCode: 'HANHCHINH', category: 'Giấy tờ', relPath: 'Hành chính\\giay.pdf' });
items.push({ id: 'c1', status: 'needs_choice', name: 'cho.pdf' });
const grp = it => (it.status !== 'placed' || !it.courseCode ? '__pending' : it.courseCode);

function oldUc() {
  const srv = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method !== 'GET' || u.pathname !== '/api/inbox') { res.writeHead(404); return res.end(); }
    const mon = u.searchParams.get('mon'); const trang = +u.searchParams.get('trang') || 1;
    const keys = [...new Set(items.map(grp))];
    const nav = keys.map(k => ({ key: k, count: items.filter(i => grp(i) === k).length }));
    const sel = mon === '__new' ? items.slice(0, 30) : items.filter(i => grp(i) === mon);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ total: items.length, nav, per: 50, matched: sel.length, items: sel.slice((trang - 1) * 50, trang * 50) }));
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

test('lấy hết mục Inbox UC cũ qua phân trang (chỉ GET)', async () => {
  const srv = await oldUc();
  try {
    const r = await layInboxCu({ base: `http://127.0.0.1:${srv.address().port}` });
    assert.equal(r.items.length, 122);
    assert.equal(r.calls, 1 + 3 + 1 + 1); // nav + 3 trang GIA1001 + HANHCHINH + __pending
  } finally { srv.close(); }
});

test('so sánh: cả hai / chỉ cũ / chỉ mới, không phân biệt hoa thường, đếm theo thư mục', () => {
  const files = [
    { p: 'Môn Giả A/Bài tập/BT0.pdf', size: 1, mtime: 1, top: 'Môn Giả A' },
    { p: 'Môn Giả A/Bài tập/bt1.pdf', size: 1, mtime: 1, top: 'Môn Giả A' },
    { p: 'Môn Giả B/moi.docx', size: 1, mtime: 1, top: 'Môn Giả B' },
    { p: 'Hành chính/giay.pdf', size: 1, mtime: 1, top: 'Hành chính' },
  ];
  const kq = soSanh(items, files);
  assert.equal(kq.so_cu, 122); assert.equal(kq.khong_duong_dan, 1);
  assert.equal(kq.ca_hai, 3);
  assert.equal(kq.chi_cu.length, 118);
  assert.deepEqual(kq.chi_moi, ['Môn Giả B/moi.docx']);
  assert.deepEqual(kq.theoTop['Môn Giả A'], { loai: 'mon', cu: 120, moi: 2, ca_hai: 2, chi_cu: 118, chi_moi: 0 });
  assert.equal(kq.theoTop['Hành chính'].loai, 'danh_muc');
  assert.deepEqual(kq.theoMon['GIA1001 | Bài tập'], { cu: 120, thay_tren_dia: 2 });
});

test('doiChieu chạy trọn: đọc chỉ mục từ kho, ghi báo cáo + tóm tắt', async () => {
  const srv = await oldUc();
  const d = mkdtempSync(join(T, 'dci-'));
  const store = openStore(d);
  store.writeJson('docs-index', { scannedAt: '2026-11-25T01:00:00.000Z', files: [{ p: 'Hành chính/giay.pdf', size: 1, mtime: 1, top: 'Hành chính' }] });
  try {
    const r = await doiChieu({ store, base: `http://127.0.0.1:${srv.address().port}`, mdFile: join(d, 'bc.md'), tomtatFile: join(d, 'tt.md') });
    assert.deepEqual([r.so_cu, r.ca_hai, r.chi_cu, r.chi_moi], [122, 1, 120, 0]);
    const md = readFileSync(join(d, 'bc.md'), 'utf8');
    assert.match(md, /\| Hành chính \| danh_muc \| 1 \| 1 \| 1 \| 0 \| 0 \|/);
    assert.match(md, /liệt kê 150 đầu|Chỉ bên cũ \(120\)/);
    assert.match(readFileSync(join(d, 'tt.md'), 'utf8'), /chỉ cũ: 120/);
  } finally { srv.close(); }
});

test('chưa có chỉ mục → lỗi rõ', async () => {
  const store = openStore(mkdtempSync(join(T, 'dci-')));
  await assert.rejects(doiChieu({ store, base: 'http://127.0.0.1:9' }), /docs-index/);
});
