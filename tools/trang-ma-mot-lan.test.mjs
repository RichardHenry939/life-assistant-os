import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { register, createPending, ensureTopic, pendingFile, TTL_MS } from './trang-ma-mot-lan.mjs';

const IP = '100.64.1.2';
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'uc-motlan-'));
  mkdirSync(join(dir, 'phone'), { recursive: true });
  writeFileSync(join(dir, 'phone', 'token.txt'), 'T'.repeat(43));
  return dir;
}
function call(h, url, { host = `${IP}:8420`, method = 'GET' } = {}) {
  const res = { code: 0, headers: {}, body: '', writeHead(c, hd) { this.code = c; this.headers = hd; }, end(b) { this.body = String(b); } };
  const handled = h({ url, method, headers: { host } }, res, IP);
  return { handled, ...res };
}

test('đường khác /mot-lan/ không bị chặn lại', () => {
  const h = register({ dir: setup() });
  assert.equal(call(h, '/api/health').handled, false);
});

test('mã đúng: trang có địa chỉ, mã thiết bị, kênh; xem lần hai là 404', () => {
  const dir = setup(), topic = ensureTopic(dir), code = createPending(dir);
  const h = register({ dir });
  const r = call(h, `/mot-lan/${code}`);
  assert.equal(r.code, 200);
  assert.match(r.body, new RegExp(`http://${IP.replace(/\./g, '\\.')}:8420`));
  assert.ok(r.body.includes('T'.repeat(43)) && r.body.includes(topic));
  assert.equal(r.headers['Cache-Control'], 'no-store');
  assert.equal(existsSync(pendingFile(dir)), false);
  assert.equal(call(h, `/mot-lan/${code}`).code, 404);
});

test('mã sai, sai Host, POST, mã dạng lạ đều 404 và không tiêu tệp chờ', () => {
  const dir = setup(), code = createPending(dir), h = register({ dir });
  const wrong = (code[0] === 'A' ? 'B' : 'A') + code.slice(1);
  assert.equal(call(h, `/mot-lan/${wrong}`).code, 404);
  assert.equal(call(h, `/mot-lan/${code}`, { host: 'evil.example' }).code, 404);
  assert.equal(call(h, `/mot-lan/${code}`, { method: 'POST' }).code, 404);
  assert.equal(call(h, '/mot-lan/ngan').code, 404);
  assert.ok(existsSync(pendingFile(dir)));
  assert.equal(call(h, `/mot-lan/${code}`).code, 200);
});

test('quá 15 phút: 404 và tệp chờ bị xoá', () => {
  const dir = setup(), t0 = Date.parse('2026-11-27T08:00:00Z'), code = createPending(dir, t0);
  const h = register({ dir, now: () => t0 + TTL_MS + 1 });
  assert.equal(call(h, `/mot-lan/${code}`).code, 404);
  assert.equal(existsSync(pendingFile(dir)), false);
});

test('tệp chờ chỉ chứa băm, không chứa mã', () => {
  const dir = setup(), code = createPending(dir);
  assert.ok(!readFileSync(pendingFile(dir), 'utf8').includes(code));
});

test('ensureTopic giữ kênh đã có', () => {
  const dir = setup();
  writeFileSync(join(dir, 'phone', 'ntfy.json'), JSON.stringify({ topic: 'uc2-kenhcosan123', server: 'https://ntfy.sh' }));
  assert.equal(ensureTopic(dir), 'uc2-kenhcosan123');
});

test('ký tự HTML trong giá trị được thoát', () => {
  const dir = setup();
  writeFileSync(join(dir, 'phone', 'token.txt'), '"><script>x</script>' + 'a'.repeat(30));
  const code = createPending(dir), r = call(register({ dir }), `/mot-lan/${code}`);
  assert.ok(!r.body.includes('"><script>x'));
});
