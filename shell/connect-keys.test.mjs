import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openKeys, VAULT_TARGET } from './keys.mjs';
import { openConnect, credVault, mask, register, KHOA } from './connect-keys.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
// Khoá giả, kho DPAPI giả lập (Map); không chạm Credential Manager thật.
const FAKE = 'AIzaGIAgiaGIAgiaGIA-abcd';
const fakeVault = (fail = false) => { const m = new Map(); return { m, read: async t => m.get(t) ?? null,
  write: async (t, v) => { if (fail) throw new Error('x'); m.set(t, v); }, del: async t => { m.delete(t); } }; };
const tmp = t => { const d = mkdtempSync(join(T, 'keys-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };

test('che khoá: không bao giờ trả khoá đầy đủ', () => {
  assert.equal(mask(FAKE), 'AIz…abcd');
  assert.equal(mask(null), null);
  assert.ok(!mask(FAKE).includes(FAKE.slice(3, -4)));
});

test('kho khoá có vault: khoá chỉ ở vault + bộ nhớ; tệp chữ thường cũ chuyển vào vault rồi xoá', async t => {
  const d = tmp(t), v = fakeVault();
  writeFileSync(join(d, 'free-api.json'), JSON.stringify({ key: FAKE, savedAt: 'x' }));
  const k = openKeys(d, { vault: v });
  await k.load();
  assert.equal(k.get('free-api'), FAKE);
  assert.ok(!existsSync(join(d, 'free-api.json')), 'đã xoá tệp chữ thường');
  assert.equal(JSON.parse(v.m.get(VAULT_TARGET('free-api'))).key, FAKE);
  const k2 = openKeys(d, { vault: v }); await k2.load();
  assert.equal(k2.get('free-api'), FAKE, 'khởi động lại vẫn đọc từ vault');
  const bad = openKeys(tmp(t), { vault: fakeVault(true) });
  assert.equal(await bad.set('web-search', FAKE).done, false, 'vault lỗi → done false, không ném');
});

test('Connect: GET chỉ dạng che + đã đặt; POST lưu qua vault; DELETE xoá; khoá sai / id lạ bị từ chối', async t => {
  const v = fakeVault(), keys = openKeys(tmp(t), { vault: v });
  const C = openConnect({ keys, vault: v });
  let [, l] = await C.list();
  assert.deepEqual(l.khoa.map(x => [x.id, x.da_dat]), Object.keys(KHOA).map(id => [id, false]));
  assert.equal((await C.set('free-api', { key: 'ngan' }))[0], 400);
  assert.equal((await C.set('khac', { key: FAKE }))[0], 404);
  const [c, r] = await C.set('free-api', { key: FAKE });
  assert.deepEqual([c, r.che], [200, 'AIz…abcd']);
  assert.equal((await C.set('google-routes', { key: FAKE }))[0], 200);
  [, l] = await C.list();
  assert.ok(!JSON.stringify(l).includes(FAKE), 'GET không lộ khoá');
  assert.deepEqual(l.khoa.filter(x => x.da_dat).map(x => [x.id, x.che]), [['free-api', 'AIz…abcd'], ['google-routes', 'AIz…abcd']]);
  assert.equal(keys.get('free-api'), FAKE, 'dịch vụ dùng được ngay');
  assert.equal((await C.del('google-routes'))[0], 200);
  assert.equal((await C.list())[1].khoa.find(x => x.id === 'google-routes').da_dat, false);
  const C2 = openConnect({ keys: openKeys(tmp(t), { vault: fakeVault(true) }), vault: fakeVault(true) });
  assert.equal((await C2.set('free-api', { key: FAKE }))[0], 503);
});

test('credVault: gửi khoá qua trình trợ giúp dạng base64, không ghi đâu khác', async () => {
  const seen = [];
  const vv = credVault(async ops => { seen.push(...ops); return ops.map(o => (o.op === 'read' ? { ok: true, found: true, secret64: Buffer.from(FAKE).toString('base64') } : { ok: true })); });
  await vv.write('t1', FAKE);
  assert.equal(await vv.read('t1'), FAKE);
  assert.deepEqual(seen.map(o => o.op), ['write', 'read']);
  assert.equal(Buffer.from(seen[0].secret64, 'base64').toString(), FAKE);
});

test('route: chỉ 127.0.0.1 (lối điện thoại 404), POST/DELETE cần allowWrite', async t => {
  const v = fakeVault();
  const route = register({ open: async () => openConnect({ keys: openKeys(tmp(t), { vault: v }), vault: v }) });
  const call = async (method, url, { remote = false, why = null, body = '{}' } = {}) => {
    let out; await route({ method, url }, {}, { remote, send: (r, c, b) => { out = [c, b]; }, readBody: async () => body, allowWrite: () => why }); return out;
  };
  assert.equal((await call('GET', '/api/connect', { remote: true }))[0], 404);
  assert.equal((await call('POST', '/api/connect/free-api', { why: 'origin', body: JSON.stringify({ key: FAKE }) }))[0], 403);
  assert.equal((await call('POST', '/api/connect/free-api', { body: JSON.stringify({ key: FAKE }) }))[0], 200);
  assert.equal((await call('DELETE', '/api/connect/free-api'))[0], 200);
  assert.equal((await call('GET', '/api/connect'))[0], 200);
});
