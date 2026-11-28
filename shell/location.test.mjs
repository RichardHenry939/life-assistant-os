import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { openLocation, normalize, distanceM } from './location.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
process.env.UC_DATA_DIR = mkdtempSync(join(T, 'loc-'));
const { remoteHandler, localHandler, PHONE_TOKEN_FILE } = await import('./server.mjs');

const T0 = Date.parse('2026-11-27T07:00:00+07:00');
const BK = { lat: 21.0050, lng: 105.8433 }; // khuôn viên Bách khoa (gần đúng)
const mk = (now = T0) => { let n = now; const L = openLocation({ dir: mkdtempSync(join(T, 'locu-')), now: () => n }); return { L, set: v => { n = v; } }; };
const pt = (dLatM, sec, acc = 10, extra = {}) => ({ lat: BK.lat + dLatM / 111195, lng: BK.lng, acc, at: T0 + sec * 1000, ...extra });

test('distanceM: 1 phần nghìn độ vĩ ≈ 111 m', () => {
  assert.ok(Math.abs(distanceM(BK, { lat: BK.lat + 0.001, lng: BK.lng }) - 111.2) < 1);
});

test('normalize: loại sai khuôn, kém chính xác, tương lai, quá cũ', () => {
  assert.equal(normalize({ lat: '21', lng: 105, acc: 5, at: T0 }, T0)[1], 'khuon');
  assert.equal(normalize({ lat: 0, lng: 0, acc: 5, at: T0 }, T0)[1], 'khuon');
  assert.equal(normalize({ lat: 91, lng: 105, acc: 5, at: T0 }, T0)[1], 'khuon');
  assert.equal(normalize({ lat: 21, lng: 105, acc: 0, at: T0 }, T0)[1], 'khuon');
  assert.equal(normalize({ lat: 21, lng: 105, acc: 5, at: 'hom qua' }, T0)[1], 'khuon');
  assert.equal(normalize({ lat: 21, lng: 105, acc: 1500, at: T0 }, T0)[1], 'kem');
  assert.equal(normalize({ lat: 21, lng: 105, acc: 5, at: T0 + 5 * 60000 }, T0)[1], 'tuong_lai');
  assert.equal(normalize({ lat: 21, lng: 105, acc: 5, at: T0 - 25 * 3600000 }, T0)[1], 'qua_cu');
  const [p] = normalize({ lat: 21, lng: 105, acc: 5, at: '2026-11-27T07:00:00+07:00', speed: 1.2, src: 'gps' }, T0);
  assert.deepEqual(p, { lat: 21, lng: 105, acc: 5, at: T0, speed: 1.2, src: 'gps' });
});

test('ingest + latest: lưu, trả về ISO, trùng/cũ hơn bị loại', () => {
  const { L } = mk(T0 + 60000);
  assert.equal(L.latest(), null);
  assert.deepEqual(L.ingest(pt(0, 0))[1], { ok: true, saved: 1, rejected: [] });
  assert.deepEqual(L.ingest(pt(0, 0))[1].rejected, [{ i: 0, why: 'trung' }]);
  L.ingest({ points: [pt(20, 30), pt(10, 20)] }); // lô lộn thứ tự → tự xếp
  const l = L.latest();
  assert.equal(l.at, new Date(T0 + 30000).toISOString()); assert.equal(l.acc, 10);
  assert.equal(L.history().length, 3);
  assert.ok(existsSync(L.file) && JSON.parse(readFileSync(L.file, 'utf8')).points.length === 3);
  assert.equal(L.ingest({})[0], 400);
  assert.equal(L.ingest({ points: [{ lat: 'x' }] })[0], 400);
  assert.equal(L.ingest({ points: Array(101).fill(pt(0, 50)) })[0], 400);
});

test('chống nhảy: điểm vọt 50 km trong 10 s bị loại; nếu điểm sau khớp điểm vọt thì gỡ kẹt', () => {
  const { L } = mk(T0 + 3600000);
  L.ingest(pt(0, 0));
  assert.deepEqual(L.ingest(pt(50000, 10))[1].rejected, [{ i: 0, why: 'nhay' }]);
  assert.equal(L.ingest(pt(30, 20))[1].saved, 1); // quay về gần chỗ cũ → điểm vọt là sai
  assert.equal(L.history().length, 2);
  // Điểm gốc sai (vd Wi-Fi định vị nhầm): hai điểm mới nhất quán với nhau → nhận cả hai.
  const { L: M } = mk(T0 + 3600000);
  M.ingest(pt(0, 0));
  M.ingest(pt(50000, 10));
  const r = M.ingest(pt(50020, 20))[1];
  assert.equal(r.saved, 2);
  assert.ok(Math.abs(distanceM(M.latest(), BK) - 50020) < 5);
});

test('chống nhảy: rung GPS trong nhà (sai số lớn) không bị loại', () => {
  const { L } = mk(T0 + 60000);
  L.ingest(pt(0, 0, 200));
  assert.equal(L.ingest(pt(300, 5, 200))[1].saved, 1);
});

test('xoay vòng 24 giờ', () => {
  const { L, set } = mk(T0);
  L.ingest(pt(0, -23 * 3600));
  set(T0 + 2 * 3600000);
  L.ingest(pt(10, 2 * 3600));
  assert.equal(L.history().length, 1);
});

test('isMoving: đứng yên rung nhẹ = false, đi bộ 200 m trong 3 phút = true, tốc độ GPS = true, thiếu điểm = false', () => {
  const { L, set } = mk(T0 + 180000);
  assert.equal(L.isMoving(5), false);
  L.ingest({ points: [pt(0, 0, 15), pt(8, 60, 15), pt(-5, 120, 15), pt(3, 180, 15)] });
  assert.equal(L.isMoving(5), false);
  const { L: W } = mk(T0 + 180000);
  W.ingest({ points: [pt(0, 0), pt(70, 60), pt(140, 120), pt(200, 180)] });
  assert.equal(W.isMoving(5), true);
  const { L: S } = mk(T0 + 60000);
  S.ingest({ points: [pt(0, 30, 30, { speed: 2 }), pt(20, 60, 30, { speed: 2.2 })] });
  assert.equal(S.isMoving(5), true);
  set(T0 + 3600000); // dữ liệu cũ hết cửa sổ
  assert.equal(L.isMoving(5), false);
});

test('isAt: trong bán kính, ngoài bán kính, điểm cũ, nơi không toạ độ', () => {
  const { L, set } = mk(T0 + 60000);
  assert.equal(L.isAt(BK), null); // chưa có vị trí: không phán được
  L.ingest(pt(120, 30, 20));
  assert.equal(L.isAt(BK, 150), true);
  assert.equal(L.isAt({ place: BK }, 150), true); // nhận cả sự kiện có place
  assert.equal(L.isAt(BK, 50), false);
  assert.equal(L.isAt({ name: 'CGV' }), null); // nơi không toạ độ
  set(T0 + 30 * 60000);
  assert.equal(L.isAt(BK, 150), null); // vị trí cũ
});

function call(port, { path = '/api/phone/location', method = 'POST', host, token, body } = {}) {
  return new Promise((ok, fail) => {
    const headers = { host: host || `127.0.0.1:${port}`, 'content-type': 'application/json' };
    if (token) headers['x-uc-token'] = token;
    const r = request({ host: '127.0.0.1', port, path, method, headers }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => ok({ code: res.statusCode, body: Buffer.concat(parts).toString() }));
    });
    r.on('error', fail); r.end(body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}
const listen = h => new Promise(ok => { const s = createServer(h); s.listen(0, '127.0.0.1', () => ok(s)); });

test('máy chủ thật, lối Tailscale: không mã 401, có mã 200 + lưu, đường khác 404, GET 404, thân hỏng 400', async () => {
  const s = await listen(remoteHandler('127.0.0.1'));
  const port = s.address().port;
  try {
    const p = { lat: 21.005, lng: 105.8433, acc: 12, at: new Date().toISOString() };
    assert.equal((await call(port, { body: p })).code, 401);
    assert.equal((await call(port, { body: p, token: 'x'.repeat(43) })).code, 401);
    const token = readFileSync(PHONE_TOKEN_FILE, 'utf8').trim();
    const r = await call(port, { body: p, token });
    assert.equal(r.code, 200); assert.equal(JSON.parse(r.body).saved, 1);
    assert.ok(existsSync(join(process.env.UC_DATA_DIR, 'location', 'lich-su.json')));
    assert.equal((await call(port, { token, path: '/api/phone/locations', body: p })).code, 405); // ghi ngoài danh sách
    assert.equal((await call(port, { token, path: '/api/phone/location2', method: 'GET' })).code, 404);
    assert.equal((await call(port, { token, method: 'GET' })).code, 404); // điện thoại không đọc lại lịch sử
    assert.equal((await call(port, { token, path: '/api/data/location', method: 'GET' })).code, 404);
    assert.equal((await call(port, { token, body: '{hong' })).code, 400);
    assert.equal((await call(port, { token, body: { points: [] } })).code, 400);
    assert.equal((await call(port, { token, body: p, host: 'evil.example' })).code, 403);
  } finally { s.close(); }
});

test('máy chủ thật, lối 127.0.0.1: GET trả điểm mới nhất; /api/data không lộ lịch sử', async () => {
  const s = await listen(localHandler());
  const port = s.address().port;
  try {
    const g = await call(port, { method: 'GET' });
    assert.equal(g.code, 200); assert.equal(JSON.parse(g.body).latest.acc, 12);
    for (const path of ['/api/data/location', '/api/data/lich-su']) assert.notEqual((await call(port, { path, method: 'GET' })).code, 200, path);
  } finally { s.close(); }
});
