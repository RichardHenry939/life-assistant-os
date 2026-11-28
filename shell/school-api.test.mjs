// API vỏ nguồn trường: trạng thái + mở trang nhập (giả), một trang tại một thời điểm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSchoolApi } from './school-api.mjs';

test('school-api: GET trạng thái, POST mở trang nhập một lần, đóng thì mở lại được', async () => {
  let opens = 0, end = null, forgot = 0;
  const sync = { status: async () => ({ enabled: false, creds: null }), forgetCreds: () => { forgot++; } };
  const api = createSchoolApi({ sync, open: async () => { opens++; return { url: `http://127.0.0.1:1/ma${opens}`, onEnd: f => { end = f; } }; } });
  assert.equal(await api.get('/api/khac'), null);
  const [c, s] = await api.get('/api/school-sync/status');
  assert.equal(c, 200);
  assert.deepEqual(s, { enabled: false, creds: null, nhap: { dang_mo: false } });
  const [c1, r1] = await api.post('/api/school-cred/open');
  assert.deepEqual([c1, r1.url], [200, 'http://127.0.0.1:1/ma1']);
  const [, r2] = await api.post('/api/school-cred/open');
  assert.deepEqual([r2.url, r2.da_mo_san, opens], ['http://127.0.0.1:1/ma1', true, 1]);
  assert.equal((await api.get('/api/school-sync/status'))[1].nhap.dang_mo, true);
  end();
  assert.equal(forgot, 1);
  const [, r3] = await api.post('/api/school-cred/open');
  assert.equal(r3.url, 'http://127.0.0.1:1/ma2');
});

test('school-api: mở trang lỗi → 500, không lộ chi tiết', async () => {
  const api = createSchoolApi({ sync: { status: async () => ({}) }, open: async () => { throw new Error('không mở được trang nhập'); } });
  const [c, r] = await api.post('/api/school-cred/open');
  assert.deepEqual([c, r.ok], [500, false]);
});
