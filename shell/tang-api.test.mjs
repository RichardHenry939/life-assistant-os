// Khoá GIẢ, không gọi mạng.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as B from '../ui/lib/freeapi/index.js';
import { openStore } from './store.mjs';
import { openKeys } from './keys.mjs';
import { createFreeApi } from './free-api.mjs';
import { createWebSearch } from './web-search.mjs';
import { createTangApi } from './tang-api.mjs';

const FAKE = 'gia-khoa-tang-api-abcdef0123456789';

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-tang-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir), keys = openKeys(join(dir, 'keys'));
  const noNet = async () => { throw new Error('không được gọi mạng'); };
  const freeApi = createFreeApi({ keys, store, B, fetch: noNet });
  const webSearch = createWebSearch({ keys, store, B, fetch: noNet });
  return { api: createTangApi({ keys, freeApi, webSearch }), store, keys };
}

test('tang-api: GET trạng thái — mặc định cả hai TẮT chưa khoá; đường lạ → null', t => {
  const { api } = setup(t);
  const [c1, s1] = api.get('/api/free-api/status');
  assert.equal(c1, 200);
  assert.deepEqual([s1.state, s1.hasKey, s1.seat], ['tat_chua_khoa', false, 'api_mien_phi']);
  assert.equal(api.get('/api/web-search/status')[1].state, 'tat_chua_khoa');
  const [, all] = api.get('/api/tang');
  assert.deepEqual(Object.keys(all), ['free-api', 'web-search']);
  assert.equal(api.get('/api/free-api/khac'), null);
  assert.equal(api.get('/api/models'), null);
});

test('tang-api: POST lưu → bật, phản hồi KHÔNG có khoá (kể cả 4 ký tự cuối); khoá sai → 400; xoá → tắt; tầng lạ → 404', t => {
  const { api, store } = setup(t);
  const [c, r] = api.post('free-api', { key: FAKE });
  assert.equal(c, 200);
  assert.deepEqual([r.ok, r.tang, r.hasKey], [true, 'free-api', true]);
  assert.ok(!JSON.stringify(r).includes(FAKE.slice(-4)));
  const [, s] = api.get('/api/tang');
  assert.equal(s['free-api'].state, 'bat');
  assert.equal(s['web-search'].state, 'tat_chua_khoa');
  assert.ok(!JSON.stringify(s).includes(FAKE.slice(-4)));
  // khoá không nằm trong kho đọc được qua /api/data (store.read chỉ đọc data/<tên>.json|jsonl)
  assert.equal(store.read('keys'), null);
  assert.throws(() => store.read('keys/free-api'));
  const [c2, r2] = api.post('web-search', { key: 'co khoang trang 1234567890' });
  assert.equal(c2, 400);
  assert.ok(!r2.reason.includes('1234567890'));
  assert.equal(api.post('web-search', {})[0], 400);
  const [c3, r3] = api.post('free-api', { xoa: true });
  assert.deepEqual([c3, r3.hasKey], [200, false]);
  assert.equal(api.get('/api/free-api/status')[1].state, 'tat_chua_khoa');
  assert.equal(api.post('../keys', { key: FAKE })[0], 404);
});
