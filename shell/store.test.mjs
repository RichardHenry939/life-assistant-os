import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync, appendFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, safeName } from './store.mjs';

// Thư mục tạm chỉ trong D:/Tools/uc/.tmp (luật: không ghi ổ C).
const TMP = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.tmp', 'test-store');
mkdirSync(TMP, { recursive: true });
const fresh = () => openStore(mkdtempSync(join(TMP, 's-')));

test('ghi rồi đọc JSON, không để lại tệp tạm', () => {
  const s = fresh();
  s.writeJson('vi', { a: 1, chu: 'Tiếng Việt' });
  s.writeJson('vi', { a: 2 });
  assert.deepEqual(s.readJson('vi'), { a: 2 });
  assert.deepEqual(readdirSync(s.dir), ['vi.json']);
  rmSync(s.dir, { recursive: true });
});

test('readJson trả fallback khi chưa có tệp', () => {
  const s = fresh();
  assert.equal(s.readJson('khong-co', 7), 7);
  assert.equal(s.read('khong-co'), null);
});

test('JSONL nối dòng, bỏ dòng cuối dở dang', () => {
  const s = fresh();
  s.appendJsonl('nhat-ky', { i: 1 });
  s.appendJsonl('nhat-ky', { i: 2, s: 'a\nb' }); // \n trong chuỗi được JSON thoát → vẫn một dòng
  appendFileSync(join(s.dir, 'nhat-ky.jsonl'), '{"i":3,"dở'); // giả máy tắt giữa lúc ghi
  assert.deepEqual(s.readJsonl('nhat-ky'), [{ i: 1 }, { i: 2, s: 'a\nb' }]);
  assert.equal(s.read('nhat-ky').kind, 'jsonl');
});

test('tên kho chặn đi ngược thư mục và ký tự lạ', () => {
  for (const bad of ['../x', '..', 'a/b', 'a\b', 'A', 'x.json', '', '%2e%2e', 'a b', null]) {
    assert.throws(() => safeName(bad), /không hợp lệ/, String(bad));
  }
  assert.equal(safeName('health'), 'health');
  const s = fresh();
  assert.throws(() => s.writeJson('../ngoai', {}), /không hợp lệ/);
});

test('ghi lỗi giữa chừng không làm hỏng bản cũ', () => {
  const s = fresh();
  s.writeJson('k', { ok: true });
  const vongTron = {}; vongTron.self = vongTron; // JSON.stringify ném lỗi trước khi ghi
  assert.throws(() => s.writeJson('k', vongTron));
  assert.deepEqual(s.readJson('k'), { ok: true });
  assert.deepEqual(readdirSync(s.dir), ['k.json']);
});

test('writeJsonAsync / readJsonAsync: ghi rồi đọc giống bản đồng bộ, thiếu tệp trả fallback, không để tệp tạm', async () => {
  const s = fresh();
  await s.writeJsonAsync('lon', { a: [1, 2], b: 'chữ' });
  assert.deepEqual(s.readJson('lon'), { a: [1, 2], b: 'chữ' });
  assert.deepEqual(await s.readJsonAsync('lon'), { a: [1, 2], b: 'chữ' });
  assert.equal(await s.readJsonAsync('khong-co', 7), 7);
  assert.deepEqual(readdirSync(s.dir), ['lon.json']);
  await assert.rejects(s.readJsonAsync('../ngoai'), /không hợp lệ/);
});

test('writeJsonAsync lỗi giữa chừng không làm hỏng bản cũ', async () => {
  const s = fresh();
  await s.writeJsonAsync('k', { ok: true });
  const vongTron = {}; vongTron.self = vongTron;
  await assert.rejects(s.writeJsonAsync('k', vongTron));
  assert.deepEqual(await s.readJsonAsync('k'), { ok: true });
  assert.deepEqual(readdirSync(s.dir), ['k.json']);
});
