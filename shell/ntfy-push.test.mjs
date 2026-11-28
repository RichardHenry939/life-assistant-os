import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { loadCore } from './phone-data.mjs';
import { createNtfyPush, events, readTopic } from './ntfy-push.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const core = await loadCore();
const NOW = new Date('2026-11-25T03:00:00Z');   // 10:00 GMT+7, thứ Tư

function setup(t, { topic = 'uc2-kenh-gia-test-1234' } = {}) {
  const d = mkdtempSync(join(T, 'ntfy-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const store = openStore(d);
  if (topic) { mkdirSync(join(d, 'phone'), { recursive: true }); writeFileSync(join(d, 'phone', 'ntfy.json'), JSON.stringify({ topic })); }
  store.writeJson('tasks', { v: 1, items: [{ id: 'h1', title: 'Hạn giả gần', due: '2026-11-25T10:40:00+07:00' },
    { id: 'h2', title: 'Hạn giả mai', due: '2026-11-26T09:00:00+07:00' }, { id: 'h3', title: 'Hạn giả xa', due: '2026-11-29T09:00:00+07:00' }] });
  store.writeJson('school-latest', { ehust: { tuan_1: '2026-11-16' }, tkb: { rows: [['1', '123456 - XX9991 (LT)', '', '', 'Sáng T4, Tuần: 2-9\n10:10 - 11:45\nD9-101', '0']] } });
  store.writeJson('scheduler', { jobs: { quet_tai_lieu: { lastOk: false, lastError: 'ổ D mất', lastEnd: 'a' }, thong_bao: { lastOk: false }, dong_bo_cloud: { lastOk: true } } });
  const calls = [];
  const fetch = async (url, o) => { calls.push({ url, body: JSON.parse(o.body) }); return { ok: true, status: 200 }; };
  return { store, d, calls, fetch };
}

test('chưa có kênh → không gọi mạng', async t => {
  const { store, calls, fetch } = setup(t, { topic: null });
  const r = await createNtfyPush({ store, core, fetch, now: () => NOW }).tick();
  assert.equal(r.status, 'chua_co_kenh'); assert.equal(calls.length, 0);
});

test('kênh sai dạng bị bỏ qua', t => {
  const d = mkdtempSync(join(T, 'ntfy-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  writeFileSync(join(d, 'a.json'), JSON.stringify({ topic: 'ngan' }));
  assert.equal(readTopic(join(d, 'a.json')), null);
  writeFileSync(join(d, 'b.json'), JSON.stringify({ topic: 'uc2-hop-le-123', server: 'http://lan' }));
  assert.deepEqual(readTopic(join(d, 'b.json')), { topic: 'uc2-hop-le-123', server: 'https://ntfy.sh' });
});

test('tin: hạn 1 giờ, hạn 24 giờ, buổi học trong 15 phút, việc nền lỗi (trừ chính việc thông báo)', t => {
  const { store } = setup(t);
  const e = events(store, NOW, core);
  assert.deepEqual(e.map(x => x.key.split(':')[0]).sort(), ['buoi', 'han1h', 'han24h', 'loi']);
  assert.ok(e.find(x => x.key === 'loi:quet_tai_lieu').message.includes('ổ D mất'));
  assert.ok(!e.some(x => x.key.includes('h3')));
});

test('gửi lên đúng kênh qua mạng giả, không gửi lặp ở lượt sau', async t => {
  const { store, calls, fetch } = setup(t);
  const p = createNtfyPush({ store, core, fetch, now: () => NOW });
  const r = await p.tick();
  assert.deepEqual([r.gui, r.loi], [4, 0]);
  assert.ok(calls.every(c => c.url === 'https://ntfy.sh' && c.body.topic === 'uc2-kenh-gia-test-1234' && c.body.title && c.body.message));
  await p.tick();
  assert.equal(calls.length, 4);
  assert.equal(Object.keys(store.readJson('ntfy-sent').sent).length, 4);
});

test('việc nền chạy lại ổn thì lần lỗi sau được báo lại', async t => {
  const { store, calls, fetch } = setup(t);
  const p = createNtfyPush({ store, core, fetch, now: () => NOW });
  await p.tick();
  store.writeJson('scheduler', { jobs: { quet_tai_lieu: { lastOk: true } } });
  await p.tick();
  store.writeJson('scheduler', { jobs: { quet_tai_lieu: { lastOk: false, lastError: 'lại lỗi' } } });
  await p.tick();
  assert.equal(calls.filter(c => c.body.title === 'Việc nền LifeAOS lỗi').length, 2);
});

test('mạng lỗi hết → việc báo lỗi, không ghi là đã gửi', async t => {
  const { store } = setup(t);
  const p = createNtfyPush({ store, core, fetch: async () => { throw new Error('mất mạng'); }, now: () => NOW });
  await assert.rejects(p.tick(), /gửi ntfy lỗi/);
  assert.equal(store.readJson('ntfy-sent'), null);
});
