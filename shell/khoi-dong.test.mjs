// Cổng đã có UC mới → thoát êm mã 0; cổng bị chương trình khác chiếm → mã 1 (trigger lặp 5 phút của tác vụ máy chủ dựa vào đây để không chạy trùng).
// Test tích hợp: sinh tiến trình node thật, ghi 1 dòng vào .tmp/uc2-server.log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
process.env.UC_DATA_DIR = mkdtempSync(join(T, 'kd-'));
const { quyetDinhLoiNghe } = await import('./server.mjs');

test('EADDRINUSE + cổng là UC mới → mã 0', () => {
  const d = quyetDinhLoiNghe('EADDRINUSE', true, 8420);
  assert.equal(d.exitCode, 0);
  assert.match(d.msg, /thoat em/);
});

test('EADDRINUSE + chương trình khác → mã 1, nêu cổng', () => {
  const d = quyetDinhLoiNghe('EADDRINUSE', false, 8420);
  assert.equal(d.exitCode, 1);
  assert.match(d.msg, /8420/);
});

test('lỗi khác (EACCES) → mã 1 dù có UC mới', () => {
  assert.equal(quyetDinhLoiNghe('EACCES', true).exitCode, 1);
});

function giaMayChu(body) {
  return new Promise(ok => {
    const s = createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); });
    s.listen(0, '127.0.0.1', () => ok(s));
  });
}

function chayServer(port) {
  return new Promise((ok, fail) => {
    const p = spawn(process.execPath, [join(HERE, 'server.mjs')], {
      env: { ...process.env, UC_PORT: String(port), UC_NO_MODELS: '1', UC_NO_JOBS: '1', UC_NO_SAMPLE: '1' },
      stdio: 'ignore',
    });
    const t = setTimeout(() => { p.kill(); fail(new Error('server khong thoat trong 20 s')); }, 20000);
    p.on('exit', code => { clearTimeout(t); ok(code); });
  });
}

test('tích hợp: cổng đã có UC mới (health app=uc-moi) → server.mjs thoát mã 0', async () => {
  const s = await giaMayChu({ app: 'uc-moi', ok: true });
  try { assert.equal(await chayServer(s.address().port), 0); } finally { s.close(); }
});

test('tích hợp: cổng bị chương trình khác chiếm → server.mjs thoát mã 1', async () => {
  const s = await giaMayChu({ app: 'khac' });
  try { assert.equal(await chayServer(s.address().port), 1); } finally { s.close(); }
});
