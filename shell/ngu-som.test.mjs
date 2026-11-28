import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { openNguSom, toggle, bedFor, isOn, quietWithEarly, eveOf, register } from './ngu-som.mjs';
import { wakeWindow } from './wake.mjs';
import { nightDoc } from './locks-signal.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const vn = s => new Date(`${s}+07:00`);
const fx = t => {
  const d = mkdtempSync(join(T, 'ngu-som-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  let n = vn('2026-12-01T20:59:00');
  const N = openNguSom({ store: openStore(d), now: () => n, baseHm: () => '22:00' });
  return { N, set: s => { n = vn(s); } };
};

test('20:59 bật → giờ ngủ tối đó 21:00; 21:30 tắt → về lịch thường 22:00', t => {
  const { N, set } = fx(t);
  const [c, r] = N.set(true);
  assert.equal(c, 200); assert.deepEqual([r.bat, r.toi, r.gio_ngu, r.tat_duoc], [true, '2026-12-01', '21:00', true]);
  assert.equal(N.bedFor('2026-12-01', '22:00'), '21:00');
  set('2026-12-01T21:30:00');
  const [c2, r2] = N.set(false);
  assert.equal(c2, 200); assert.deepEqual([r2.bat, r2.gio_ngu], [false, '22:00']);
  assert.equal(N.bedFor('2026-12-01', '22:00'), '22:00');
});

test('22:05 tắt → 409, vẫn ngủ sớm; 00:30 và sáng sớm cũng không tắt được', t => {
  const { N, set } = fx(t);
  N.set(true);
  for (const at of ['2026-12-01T22:00:00', '2026-12-01T22:05:00', '2026-12-02T00:30:00', '2026-12-02T05:00:00']) {
    set(at);
    const [c, r] = N.set(false);
    assert.equal(c, 409, at); assert.equal(r.bat, true, at); assert.equal(r.tat_duoc, false, at);
  }
});

test('tự hết 12:00 sáng hôm sau; bật buổi sáng là cho tối nay', t => {
  const { N, set } = fx(t);
  N.set(true);
  set('2026-12-02T11:59:00'); assert.equal(N.isOn(), true);
  set('2026-12-02T12:00:00'); assert.equal(N.isOn(), false); assert.equal(N.view().bat, false);
  set('2026-12-03T08:00:00'); N.set(true);
  assert.deepEqual([N.view().toi, N.bedFor('2026-12-02', '22:00'), N.bedFor('2026-12-03', '22:00')], ['2026-12-03', '22:00', '21:00']);
  set('2026-12-03T09:00:00'); assert.equal(N.set(false)[0], 200, 'chưa tới tối thì tắt được');
});

test('không bao giờ làm giờ ngủ muộn hơn lịch thường', () => {
  const st = { bat: true, ngay: '2026-12-01' };
  for (const base of ['18:00', '20:30', '21:00', '21:30', '22:00']) assert.ok(bedFor(st, '2026-12-01', base) <= base, base);
  assert.equal(bedFor(st, '2026-12-01', '20:30'), '20:30');
  assert.equal(bedFor({ bat: false, ngay: '2026-12-01' }, '2026-12-01', '22:00'), '22:00');
  assert.equal(toggle(null, false, vn('2026-12-01T21:00:00'))[0], 200);
  assert.equal(isOn(null, vn('2026-12-01T21:00:00')), false);
  assert.equal(eveOf(vn('2026-12-02T03:00:00')), '2026-12-01');
});

test('ngủ sớm: giờ ngủ 21:00, mốc dậy vẫn theo đồng hồ (sớm nhất 05:00)', () => {
  const w = wakeWindow('2026-12-02', { bedHm: bedFor({ bat: true, ngay: '2026-12-01' }, '2026-12-01', '22:00') });
  assert.deepEqual([w.bedtime, w.min_wake], ['2026-12-01T21:00:00+07:00', '2026-12-02T05:00:00+07:00']);
});

test('tín hiệu đêm của UC (nightDoc) phản ánh ngủ sớm; tắt thì về giờ thường; lịch sớm hơn 21:00 giữ nguyên', () => {
  const q = { sleep: '22:00', wake: '06:00', periods: [] };
  assert.deepEqual(nightDoc(vn('2026-12-01T20:00:00'), quietWithEarly(q, { bat: true, ngay: '2026-12-01' })).spans, [['00:00', '06:00'], ['21:00', '24:00']]);
  assert.deepEqual(nightDoc(vn('2026-12-01T20:00:00'), quietWithEarly(q, { bat: false, ngay: '2026-12-01' })).spans, [['00:00', '06:00'], ['22:00', '24:00']]);
  assert.deepEqual(nightDoc(vn('2026-12-02T20:00:00'), quietWithEarly(q, { bat: true, ngay: '2026-12-01' })).spans[1], ['22:00', '24:00'], 'chỉ tối đã bật');
  const sm = { sleep: '20:30', wake: '06:00', periods: [] };
  assert.equal(quietWithEarly(sm, { bat: true, ngay: '2026-12-01' }), sm);
});

test('route: lối máy POST cần allowWrite; lối điện thoại không có /api/ngu-som; thân phải có bat boolean', async t => {
  const d = mkdtempSync(join(T, 'ngu-som-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const route = register({ store: openStore(d), now: () => vn('2026-12-01T20:00:00') });
  const call = async (method, url, { remote = false, body = '', why = null } = {}) => {
    let out; const send = (res, c, r) => { out = [c, r]; };
    const done = await route({ method, url }, {}, { remote, send, readBody: async () => body, allowWrite: () => why });
    return done ? out : null;
  };
  assert.equal((await call('GET', '/api/ngu-som'))[0], 200);
  assert.equal((await call('POST', '/api/ngu-som', { body: '{"bat":true}', why: 'origin' }))[0], 403);
  assert.equal((await call('POST', '/api/ngu-som', { body: '{"bat":"co"}' }))[0], 400);
  assert.equal((await call('POST', '/api/ngu-som', { remote: true, body: '{"bat":true}' }))[0], 404);
  const [c, r] = await call('POST', '/api/phone/ngu-som', { remote: true, body: '{"bat":true}' });
  assert.deepEqual([c, r.bat, r.gio_ngu], [200, true, '21:00']);
  assert.equal(await call('GET', '/api/khac'), null);
});

test('tín hiệu đêm UC: tắt / tệp hỏng → đúng lịch thường từng phút; bật → 21:00; chỉ ghi vào locks-pending', async t => {
  const { nightSignal } = await import('./ngu-som.mjs');
  const q = { sleep: '22:00', wake: '06:00', periods: [] };
  const base = nightDoc(vn('2026-12-01T20:00:00'), q);
  for (const st of [null, {}, { bat: false, ngay: '2026-12-01' }, { bat: 'co', ngay: '2026-12-01' }, { bat: true, ngay: 'rac' }, { bat: true, ngay: '2026-11-30' }])
    assert.deepEqual(nightSignal(vn('2026-12-01T20:00:00'), q, st), base, JSON.stringify(st));
  assert.deepEqual(nightSignal(vn('2026-12-01T20:00:00'), q, { bat: true, ngay: '2026-12-01' }).spans[1], ['21:00', '24:00']);
  assert.deepEqual(nightSignal(vn('2026-12-02T12:30:00'), q, { bat: true, ngay: '2026-12-01' }).spans, [['00:00', '06:00'], ['22:00', '24:00']], 'tự hết hôm sau');
  const d = mkdtempSync(join(T, 'ngu-som-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const store = openStore(d);
  let n = vn('2026-12-01T20:30:00');
  const route = register({ store, now: () => n });
  const send = () => {};
  await route({ method: 'POST', url: '/api/ngu-som' }, {}, { remote: false, send, readBody: async () => '{"bat":true}', allowWrite: () => null });
  const f = join(d, 'locks-pending', 'night.json');
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')).spans[1], ['21:00', '24:00']);
  n = vn('2026-12-01T21:10:00');
  await route({ method: 'POST', url: '/api/ngu-som' }, {}, { remote: false, send, readBody: async () => '{"bat":false}', allowWrite: () => null });
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')).spans[1], ['22:00', '24:00']);
  assert.throws(() => register({ store, pendingDir: join(d, 'locks') }), /locks/);
});
