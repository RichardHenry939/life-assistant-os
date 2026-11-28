import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { makeWeatherJob, makeCloudStatusJob, docLog } from './viec-nen.mjs';
import { openStore } from './store.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });

test('thời tiết mặc định TẮT, không gọi mạng', async () => {
  const store = openStore(mkdtempSync(join(T, 'wx-')));
  assert.deepEqual(await makeWeatherJob({ store })(), { status: 'tat' });
  assert.equal(store.readJson('weather').status, 'tat');
});

test('thời tiết có nguồn tiêm vào thì ghi giá trị', async () => {
  const store = openStore(mkdtempSync(join(T, 'wx-')));
  await makeWeatherJob({ store, fetchWeather: async () => ({ nhiet_do: 27 }) })();
  assert.deepEqual(store.readJson('weather').value, { nhiet_do: 27 });
});

test('đọc nhật ký tín hiệu sống: lần gửi cuối, lần OK cuối', () => {
  const s = ['2026-11-25T01:00:00.000Z pid=1 khoi dong', '2026-11-25T01:01:00.000Z pid=1 push 200',
    '2026-11-25T01:02:00.000Z pid=1 push loi fetch failed', 'rac'].join('\n');
  assert.deepEqual(docLog(s), { lastAt: '2026-11-25T01:02:00.000Z', lastStatus: 'loi', lastOkAt: '2026-11-25T01:01:00.000Z' });
});

test('trạng thái cloud: OK khi lần gửi 2xx còn mới, không OK khi cũ hoặc không có log', async () => {
  const d = mkdtempSync(join(T, 'cl-'));
  const store = openStore(d);
  const logFile = join(d, 'agent.log');
  writeFileSync(logFile, '2026-11-25T01:01:00.000Z pid=1 push 200\n');
  const now = () => Date.parse('2026-11-25T01:02:00.000Z');
  assert.equal((await makeCloudStatusJob({ store, logFile, now })()).ok, true);
  assert.equal(store.readJson('cloud-sync').tuoi_giay, 60);
  const later = () => Date.parse('2026-11-25T01:10:00.000Z');
  assert.equal((await makeCloudStatusJob({ store, logFile, now: later })()).ok, false);
  assert.equal((await makeCloudStatusJob({ store, logFile: join(d, 'khong.log'), now })()).ok, false);
});
