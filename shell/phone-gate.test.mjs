import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { phoneGate, loadOrCreateToken, rotateToken, isTailscaleIp, PHONE_PATHS } from './phone-gate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
process.env.UC_DATA_DIR = mkdtempSync(join(T, 'phone-'));
const { localHandler, remoteHandler, PHONE_TOKEN_FILE } = await import('./server.mjs');

const IP = '100.101.102.103';
const req = (o = {}) => ({ method: 'GET', url: '/api/health', ...o, headers: { host: `${IP}:8420`, ...(o.headers || {}) } });

test('phoneGate: thiếu hoặc sai mã thiết bị → 401', () => {
  assert.equal(phoneGate(req(), { token: 'a'.repeat(43), ip: IP })[0], 401);
  assert.equal(phoneGate(req({ headers: { 'x-uc-token': 'b'.repeat(43) } }), { token: 'a'.repeat(43), ip: IP })[0], 401);
  assert.equal(phoneGate(req({ headers: { 'x-uc-token': 'a' } }), { token: 'a'.repeat(43), ip: IP })[0], 401);
  assert.equal(phoneGate(req({ headers: { 'x-uc-token': '' } }), { token: null, ip: IP })[0], 401);
});

test('phoneGate: Host khác IP Tailscale → 403', () => {
  const r = req({ headers: { host: 'evil.example:8420', 'x-uc-token': 'a'.repeat(43) } });
  assert.equal(phoneGate(r, { token: 'a'.repeat(43), ip: IP })[0], 403);
});

test('phoneGate: đúng mã nhưng đường ngoài danh sách hoặc ghi → chặn', () => {
  const ok = { token: 'a'.repeat(43), ip: IP }, h = { 'x-uc-token': 'a'.repeat(43) };
  for (const url of ['/', '/index.html', '/api/models', '/api/meeting', '/api/data/meeting', '/api/data/%68ealth',
    '/api/free-api/status', '/api/data/keys', '/api/health/../models']) {
    assert.equal(phoneGate(req({ url, headers: h }), ok)[0], 404, url);
  }
  assert.equal(phoneGate(req({ method: 'POST', url: '/api/meeting/message', headers: h }), ok)[0], 405);
  for (const url of PHONE_PATHS) assert.equal(phoneGate(req({ url, headers: h }), ok), null, url);
  assert.equal(phoneGate(req({ url: '/api/health?x=1', headers: h }), ok), null);
});

test('isTailscaleIp chỉ nhận dải 100.64.0.0/10', () => {
  for (const ip of ['100.64.0.1', '100.127.255.254', IP]) assert.ok(isTailscaleIp(ip), ip);
  for (const ip of ['0.0.0.0', '127.0.0.1', '100.63.1.1', '100.128.0.1', '192.168.1.2', '100.64.0.256', '', null]) assert.ok(!isTailscaleIp(ip), String(ip));
});

test('mã thiết bị: tạo một lần, đọc lại giữ nguyên, đổi được', () => {
  const f = join(process.env.UC_DATA_DIR, 'phone', 't1.txt');
  const a = loadOrCreateToken(f);
  assert.ok(a.length >= 43 && /^[A-Za-z0-9_-]+$/.test(a));
  assert.equal(loadOrCreateToken(f), a);
  const b = rotateToken(f);
  assert.notEqual(b, a); assert.equal(readFileSync(f, 'utf8'), b);
});

function call(port, { path = '/api/health', method = 'GET', host, token } = {}) {
  return new Promise((ok, fail) => {
    const headers = { host: host || `127.0.0.1:${port}` };
    if (token) headers['x-uc-token'] = token;
    const r = request({ host: '127.0.0.1', port, path, method, headers }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => ok({ code: res.statusCode, body: Buffer.concat(parts).toString() }));
    });
    r.on('error', fail); r.end();
  });
}
const listen = h => new Promise(ok => { const s = createServer(h); s.listen(0, '127.0.0.1', () => ok(s)); });

test('lối Tailscale qua máy chủ thật: không mã → 401, có mã → health 200, đường khác → 404', async () => {
  const s = await listen(remoteHandler('127.0.0.1'));
  const port = s.address().port;
  try {
    assert.equal((await call(port)).code, 401);
    assert.ok(existsSync(PHONE_TOKEN_FILE));
    const token = readFileSync(PHONE_TOKEN_FILE, 'utf8').trim();
    assert.equal((await call(port, { token: 'x'.repeat(43) })).code, 401);
    const h = await call(port, { token });
    assert.equal(h.code, 200); assert.equal(JSON.parse(h.body).app, 'uc-moi');
    assert.ok(!h.body.includes(token));
    assert.equal((await call(port, { token, path: '/' })).code, 404);
    assert.equal((await call(port, { token, path: '/api/models' })).code, 404);
    assert.equal((await call(port, { token, path: '/api/data/token' })).code, 404);
    assert.equal((await call(port, { token, path: '/api/meeting/message', method: 'POST' })).code, 405);
    assert.equal((await call(port, { token, host: 'evil.example' })).code, 403);
  } finally { s.close(); }
});

test('lối 127.0.0.1 vẫn như cũ: health 200, UI có, Host lạ 403, tệp mã không lọt qua /api/data', async () => {
  const s = await listen(localHandler());
  const port = s.address().port;
  try {
    assert.equal((await call(port)).code, 200);
    assert.equal((await call(port, { path: '/' })).code, 200);
    assert.equal((await call(port, { host: 'evil.example' })).code, 403);
    for (const p of ['/api/data/token', '/api/data/phone', '/api/data/phone%2Ftoken']) {
      const r = await call(port, { path: p });
      assert.notEqual(r.code, 200, p);
    }
  } finally { s.close(); }
});
