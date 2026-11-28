import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { openSummer, register } from './summer-api.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const fx = t => { const d = mkdtempSync(join(T, 'he-')); t.after(() => rmSync(d, { recursive: true, force: true })); return openStore(d); };

test('chọn hè: cần confirm, kỳ 2/4/6, lựa chọn hợp lệ, luật lõi (tín 1–8, thực tập cần công ty); lưu và thay theo kỳ', t => {
  const store = fx(t), H = openSummer({ store });
  assert.equal(H.set({ k: 2, choice: 'Relax' })[0], 400);
  assert.equal(H.set({ k: 3, choice: 'Relax', confirm: true })[0], 400);
  assert.equal(H.set({ k: 2, choice: 'Choi', confirm: true })[0], 400);
  assert.equal(H.set({ k: 2, choice: 'Study Summer', credits: '9', confirm: true })[0], 400);
  assert.equal(H.set({ k: 2, choice: 'Internship', company: ' ', confirm: true })[0], 400);
  assert.equal(H.set({ k: 2, choice: 'Study Summer', credits: '6', courses: 'XX1001', company: 'bỏ', confirm: true })[0], 200);
  assert.equal(H.set({ k: 4, choice: 'Relax', confirm: true })[0], 200);
  assert.equal(H.set({ k: 2, choice: 'Internship', company: 'Công ty mẫu', confirm: true })[0], 200);
  const items = H.get()[1].items;
  assert.deepEqual(items.map(x => [x.k, x.choice]), [[2, 'Internship'], [4, 'Relax']]);
  assert.equal(items[0].credits, undefined);
});

test('route: /api/study/summer chỉ máy; /api/phone/summer cho điện thoại', async t => {
  const route = register({ store: fx(t) });
  const call = async (method, url, { remote = false, body = '{}', why = null } = {}) => {
    let out; await route({ method, url }, {}, { remote, send: (r, c, b) => { out = [c, b]; }, readBody: async () => body, allowWrite: () => why });
    return out;
  };
  assert.equal((await call('GET', '/api/study/summer'))[0], 200);
  assert.equal((await call('GET', '/api/study/summer', { remote: true }))[0], 404);
  assert.equal((await call('POST', '/api/study/summer', { why: 'origin' }))[0], 403);
  assert.equal((await call('POST', '/api/phone/summer', { remote: true, body: '{"k":4,"choice":"Relax","confirm":true}' }))[0], 200);
});
