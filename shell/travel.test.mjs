import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openTravel, estimateSeconds, haversineM, UNKNOWN_SECONDS } from './travel.mjs';

const A = { lat: 21.0050, lng: 105.8430 }, B = { lat: 21.0300, lng: 105.8500 };
const KEYS = { google: 'AIzaKhoaGiaGoogle-khong-that-000000000', ors: 'khoa-ors-gia-khong-that' };
const NOW = new Date('2026-12-01T07:00:00+07:00');
const res = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

function fakeNet(handlers) {
  const calls = [];
  const f = async (url, init = {}) => {
    const u = String(url);
    calls.push({ u, init, body: init.body ? JSON.parse(init.body) : null });
    for (const [re, h] of handlers) if (re.test(u)) return h(u, init);
    throw new Error('mạng giả không có ' + u);
  };
  f.calls = calls;
  return f;
}
function mk(t, { net, keys = KEYS, now = () => NOW } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'uc-travel-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  let keyReads = 0;
  const tr = openTravel({ fetch: net, getKeys: async () => { keyReads++; return keys; }, now, dataDir });
  return { tr, dataDir, keyReads: () => keyReads };
}
const GOOGLE_OK = [/routes\.googleapis\.com/, () => res({ routes: [{ duration: '754s', distanceMeters: 4100 }] })];

test('travel: Google Routes mặc định — TWO_WHEELER, giờ khởi hành tương lai, khoá ở header, kết quả có đệm', async t => {
  const net = fakeNet([GOOGLE_OK]);
  const { tr, keyReads } = mk(t, { net });
  const departAt = '2026-12-01T07:30:00+07:00';
  assert.deepEqual(await tr.travelSeconds({ from: A, to: B, departAt }), { seconds: 754, src: 'google' });
  const c = net.calls[0];
  assert.equal(c.init.headers['X-Goog-Api-Key'], KEYS.google);
  assert.match(c.init.headers['X-Goog-FieldMask'], /routes\.duration/);
  assert.ok(!c.u.includes(KEYS.google));
  assert.equal(c.body.travelMode, 'TWO_WHEELER');
  assert.equal(c.body.routingPreference, 'TRAFFIC_AWARE');
  assert.equal(c.body.departureTime, new Date(departAt).toISOString());
  assert.deepEqual(c.body.destination.location.latLng, { latitude: B.lat, longitude: B.lng });
  await tr.travelSeconds({ from: A, to: B, departAt });
  assert.equal(net.calls.length, 1);
  assert.equal(keyReads(), 1);
});

test('travel: đi bộ không gửi routingPreference; giờ khởi hành quá khứ không gửi departureTime', async t => {
  const net = fakeNet([GOOGLE_OK]);
  const { tr } = mk(t, { net });
  await tr.travelSeconds({ from: A, to: B, mode: 'walk', departAt: '2026-12-01T08:00:00+07:00' });
  assert.equal(net.calls[0].body.travelMode, 'WALK');
  assert.equal(net.calls[0].body.routingPreference, undefined);
  await tr.travelSeconds({ from: A, to: B, departAt: '2026-12-01T06:00:00+07:00' });
  assert.equal(net.calls[1].body.departureTime, undefined);
});

test('travel: Google lỗi → ORS (lng,lat, khoá ở Authorization, xe máy cộng phí gửi xe)', async t => {
  const net = fakeNet([[/routes\.googleapis/, () => res({ error: {} }, 403)],
    [/openrouteservice\.org\/v2\/directions\/driving-car/, () => res({ routes: [{ summary: { duration: 600.4 } }] })]]);
  const { tr } = mk(t, { net });
  assert.deepEqual(await tr.travelSeconds({ from: A, to: B }), { seconds: 780, src: 'ors' });
  const c = net.calls[1];
  assert.deepEqual(c.body.coordinates, [[A.lng, A.lat], [B.lng, B.lat]]);
  assert.equal(c.init.headers.Authorization, KEYS.ors);
});

test('travel: cả hai lỗi / chưa có khoá → ước lượng theo khoảng cách, không đệm, không ném', async t => {
  const net = fakeNet([[/./, () => { throw new Error('mất mạng'); }]]);
  const { tr } = mk(t, { net });
  const r = await tr.travelSeconds({ from: A, to: B });
  assert.equal(r.src, 'uoc_luong');
  assert.equal(r.seconds, estimateSeconds(A, B));
  await tr.travelSeconds({ from: A, to: B });
  assert.equal(net.calls.length, 4);

  const net2 = fakeNet([]);
  const { tr: tr2 } = mk(t, { net: net2, keys: { google: null, ors: null } });
  assert.equal((await tr2.travelSeconds({ from: A, to: B, mode: 'walk' })).src, 'uoc_luong');
  assert.equal(net2.calls.length, 0);
});

test('travel: ước lượng hợp lý (~2,9 km xe máy 7–15 phút, đi bộ chậm hơn)', () => {
  const d = haversineM(A, B);
  assert.ok(d > 2700 && d < 3000, String(d));
  const xe = estimateSeconds(A, B), bo = estimateSeconds(A, B, 'walk');
  assert.ok(xe > 7 * 60 && xe < 15 * 60, String(xe));
  assert.ok(bo > 3 * xe);
  assert.equal(estimateSeconds(A, A), 0);
});

test('travel: tên địa điểm → geocode Google, đệm vào tệp; lần sau (phiên mới) không gọi lại', async t => {
  const net = fakeNet([[/maps\.googleapis\.com\/maps\/api\/geocode/, () => res({ status: 'OK', results: [{ geometry: { location: B } }] })], GOOGLE_OK]);
  const { tr, dataDir } = mk(t, { net });
  const r = await tr.travelSeconds({ from: A, to: { name: '  CGV  Times City ' } });
  assert.deepEqual(r, { seconds: 754, src: 'google' });
  const g = new URL(net.calls[0].u);
  assert.equal(g.searchParams.get('address'), 'cgv times city');
  assert.equal(g.searchParams.get('region'), 'vn');
  const cache = JSON.parse(readFileSync(join(dataDir, 'travel', 'geocode.json'), 'utf8'));
  assert.deepEqual({ lat: cache['cgv times city'].lat, src: cache['cgv times city'].src }, { lat: B.lat, src: 'google' });
  assert.ok(!readFileSync(join(dataDir, 'travel', 'geocode.json'), 'utf8').includes(KEYS.google));

  const net2 = fakeNet([GOOGLE_OK]);
  const tr2 = openTravel({ fetch: net2, getKeys: async () => KEYS, now: () => NOW, dataDir });
  assert.deepEqual(await tr2.geocode('CGV Times City'), { ...B, src: 'google' });
  assert.equal(net2.calls.length, 0);
});

test('travel: geocode Google không thấy → ORS geocode; mất mạng thì không ghi đệm "không thấy"', async t => {
  const net = fakeNet([[/geocode\/json/, () => res({ status: 'ZERO_RESULTS', results: [] })],
    [/openrouteservice\.org\/geocode/, () => res({ features: [{ geometry: { coordinates: [B.lng, B.lat] } }] })]]);
  const { tr } = mk(t, { net });
  assert.deepEqual(await tr.geocode('Nhà văn hoá X'), { ...B, src: 'ors' });
  assert.equal(net.calls[1].init.headers.Authorization, KEYS.ors);
  assert.equal(new URL(net.calls[1].u).searchParams.get('boundary.country'), 'VN');

  const down = fakeNet([[/./, () => { throw new Error('mất mạng'); }]]);
  const { tr: tr2, dataDir } = mk(t, { net: down });
  assert.equal(await tr2.geocode('Chỗ lạ'), null);
  assert.equal(existsSync(join(dataDir, 'travel', 'geocode.json')), false);
});

test('travel: tên không geocode được → Google nhận address; hỏng hết → số an toàn có lý do', async t => {
  const net = fakeNet([[/geocode/, () => res({ status: 'ZERO_RESULTS', results: [] })], GOOGLE_OK]);
  const { tr } = mk(t, { net, keys: { google: KEYS.google, ors: null } });
  assert.deepEqual(await tr.travelSeconds({ from: A, to: { name: 'Quán Y' } }), { seconds: 754, src: 'google' });
  assert.deepEqual(net.calls.at(-1).body.destination, { address: 'Quán Y' });

  const { tr: tr2 } = mk(t, { net: fakeNet([]), keys: {} });
  assert.deepEqual(await tr2.travelSeconds({ from: A, to: { name: 'Quán Y' } }), { seconds: UNKNOWN_SECONDS, src: 'uoc_luong', reason: 'khong_ro_dia_diem' });
  assert.deepEqual(await tr2.travelSeconds({ from: null, to: B }), { seconds: UNKNOWN_SECONDS, src: 'uoc_luong', reason: 'thieu_diem_di' });
});

test('travel: đọc khoá lỗi không làm hỏng; khoá đọc lại sau 10 phút; status không trả khoá', async t => {
  let clock = +NOW;
  const net = fakeNet([GOOGLE_OK]);
  const { tr, keyReads } = mk(t, { net, now: () => new Date(clock) });
  assert.deepEqual(await tr.status(), { google: true, ors: true });
  clock += 11 * 60e3;
  await tr.status();
  assert.equal(keyReads(), 2);
  const bad = openTravel({ fetch: net, getKeys: async () => { throw new Error('PowerShell hỏng'); }, now: () => NOW, dataDir: tmpdir() });
  assert.equal((await bad.travelSeconds({ from: A, to: B })).src, 'uoc_luong');
});
