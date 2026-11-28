import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { moDuLieu, register } from './du-lieu.mjs';
import { nhap } from '../tools/nhap-notion.mjs';

const ID = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function taoDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'du-lieu-'));
  const raw = path.join(dir, 'raw');
  fs.mkdirSync(raw);
  fs.writeFileSync(path.join(raw, 'courses.json'), JSON.stringify({ table: 'courses', title: 'Courses', rows: [
    { id: ID(1), Name: 'Môn Bịa B', Code: 'YY2002', Semester: 'S2' },
    { id: ID(2), Name: 'Môn Bịa A', Code: 'YY1001', Semester: 'S1' },
    { id: ID(3), Name: 'Hành chính', Code: 'HANHCHINH' },
  ] }));
  const file = path.join(dir, 'uc.sqlite');
  nhap({ rawDir: raw, dbPath: file, schemaOut: null });
  return file;
}

function goi(handler, url, { remote = false, method = 'GET' } = {}) {
  let out = null;
  const send = (_res, code, body) => { out = { code, body }; };
  return { send, run: async h => { const ok = await h({ url, method }, {}, url.split('?')[0], remote); return { ok, ...out }; } };
}

async function api(file, url, opt) {
  const g = goi(null, url, opt);
  return g.run(register({ file, send: g.send }));
}

test('liệt kê bảng kèm số hàng', () => {
  const dl = moDuLieu(taoDb());
  const b = dl.bangs();
  assert.deepEqual(b.map(x => [x.bang, x.so_hang]), [['courses', 3]]);
  dl.close();
});

test('tên bảng lạ hoặc kiểu tiêm SQL bị từ chối', async () => {
  const file = taoDb();
  const dl = moDuLieu(file);
  assert.equal(dl.hang('sqlite_master'), null);
  assert.equal(dl.hang('_tables'), null);
  assert.equal(dl.hang('courses; DROP TABLE courses'), null);
  dl.close();
  const r = await api(file, '/api/db/courses%22%3B%20DROP%20TABLE%20courses%3B--');
  assert.equal(r.code, 404);
  assert.equal(moDuLieu(file).bangs()[0].so_hang, 3);
});

test('limit/offset bị kẹp trong giới hạn', () => {
  const dl = moDuLieu(taoDb());
  const r = dl.hang('courses', { limit: 999999, offset: -5 });
  assert.equal(r.limit, 500);
  assert.equal(r.offset, 0);
  assert.equal(dl.hang('courses', { limit: 1, offset: 1 }).hang.length, 1);
  dl.close();
});

test('mon-hoc bỏ Hành chính và xếp theo kỳ', async () => {
  const r = await api(taoDb(), '/api/db/mon-hoc');
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.mon.map(m => m.code), ['YY1001', 'YY2002']);
});

test('DB chưa có thì trả rỗng, không ném lỗi', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'du-lieu-')), 'khong-co.sqlite');
  assert.deepEqual((await api(file, '/api/db')).body, { bang: [] });
  assert.deepEqual((await api(file, '/api/db/mon-hoc')).body, { total: 0, mon: [] });
  assert.equal((await api(file, '/api/db/courses')).code, 404);
});

function taoInbox(n) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'du-lieu-'));
  const raw = path.join(dir, 'raw');
  fs.mkdirSync(raw);
  const rows = Array.from({ length: n }, (_, i) => ({ id: ID(1000 + i), Upload: `Tep_bia_${i}`,
    Context: i % 3 === 0 ? 'Loại: Hành chính (giấy tờ) | x' : `Môn: ${i % 2 ? 'AB1001 Môn Bịa' : 'CD2002 Môn Khác'} | Loại: ${i % 4 ? 'Slide' : 'Bài tập'}` }));
  fs.writeFileSync(path.join(raw, 'university_inbox.json'), JSON.stringify({ table: 'university_inbox', rows }));
  const file = path.join(dir, 'uc.sqlite');
  nhap({ rawDir: raw, dbPath: file, schemaOut: null });
  return file;
}

test('inbox không cắt dòng: phân trang theo total lấy đủ mọi hàng', () => {
  const dl = moDuLieu(taoInbox(1234));
  const seen = new Set();
  let off = 0, total;
  do {
    const r = dl.hang('university_inbox', { limit: 500, offset: off });
    total = r.total;
    r.hang.forEach(h => seen.add(h.notion_id));
    off += r.hang.length;
    if (!r.hang.length) break;
  } while (off < total);
  assert.equal(total, 1234);
  assert.equal(seen.size, 1234);
  dl.close();
});

test('inbox lọc theo môn và danh mục, tìm tên coi cách = gạch dưới', () => {
  const dl = moDuLieu(taoInbox(24));
  const all = dl.hang('university_inbox', { limit: 500 }).hang;
  const ky = all.filter(h => h.mon_ma === 'AB1001' && h.danh_muc === 'Slide').length;
  assert.ok(ky > 0);
  assert.equal(dl.hang('university_inbox', { mon: 'AB1001', danh_muc: 'Slide' }).total, ky);
  assert.equal(dl.hang('university_inbox', { danh_muc: 'Hành chính' }).hang.every(h => h.mon_ma === null), true);
  assert.equal(dl.hang('university_inbox', { q: 'tep bia 7' }).hang[0].upload, 'Tep_bia_7');
  assert.equal(dl.hang('university_inbox', { q: 'Tep_bia_7' }).total, 1);
  dl.close();
});

test('lối điện thoại và phương thức ghi không thấy API', async () => {
  const file = taoDb();
  assert.equal((await api(file, '/api/db', { remote: true })).code, 404);
  assert.equal((await api(file, '/api/db/courses', { method: 'POST' })).code, 404);
  assert.equal((await api(file, '/api/khac')).ok, false);
});
