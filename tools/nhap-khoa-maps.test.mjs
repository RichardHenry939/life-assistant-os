import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startNhapMaps, checkMapsKey } from './nhap-khoa-maps.mjs';
import { runHelper } from '../shell/school-cred.mjs';
import { readKeysFromCred } from '../shell/travel.mjs';

const GKEY = 'AIza' + 'GiaGiaGia_khong-that-0123456789abcd'.slice(0, 35);
const OKEY = 'khoa-ors-gia-' + 'x'.repeat(40);
const post = (url, fields, headers = {}) => fetch(url, { method: 'POST', body: new URLSearchParams(fields).toString(),
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers } });
const memHelper = () => { const ops = []; const h = async o => { ops.push(...o); return o.map(() => ({ ok: true })); }; h.ops = ops; return h; };
const unb64 = s => Buffer.from(s, 'base64').toString('utf8');

test('nhap-khoa-maps: mã sai → 404, GET đúng → ô khoá type=password, CSP chặt', async t => {
  const n = startNhapMaps({ helper: memHelper() });
  t.after(() => n.stop('test'));
  const url = await n.ready;
  assert.equal((await fetch(new URL('/sai', url))).status, 404);
  const r = await fetch(url);
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.match(h, /name="khoa" type="password"/);
  assert.match(h, /value="ors"/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
});

test('nhap-khoa-maps: khoá Google sai dạng → 400 không lộ khoá; đúng → ghi đúng mục rồi tự tắt', async () => {
  const helper = memHelper(), said = [];
  const n = startNhapMaps({ helper, targets: { google: 'uc2-test-g', ors: 'uc2-test-o' }, say: s => said.push(s) });
  const url = await n.ready;
  const bad = await post(url, { dich_vu: 'google', khoa: 'khong-phai-google-key-123' });
  assert.equal(bad.status, 400);
  assert.ok(!(await bad.text()).includes('khong-phai-google-key-123'));
  assert.equal((await post(url, { dich_vu: 'google', khoa: GKEY }, { Origin: 'http://evil.test' })).status, 403);
  assert.equal(helper.ops.length, 0);
  const ok = await post(url, { dich_vu: 'google', khoa: ` ${GKEY} ` });
  assert.equal(ok.status, 200);
  assert.equal(await n.done, 'da_cat');
  assert.equal(helper.ops.length, 1);
  assert.equal(helper.ops[0].op, 'write');
  assert.equal(helper.ops[0].target, 'uc2-test-g');
  assert.equal(unb64(helper.ops[0].secret64), GKEY);
  assert.deepEqual(said, ['loi', 'da cat']);
});

test('nhap-khoa-maps: dịch vụ lạ bị từ chối; hết giờ tự tắt; không nghe 0.0.0.0', async () => {
  const helper = memHelper();
  const n = startNhapMaps({ helper, ttlMs: 300 });
  const url = await n.ready;
  assert.equal((await post(url, { dich_vu: 'brave', khoa: OKEY })).status, 400);
  assert.equal(helper.ops.length, 0);
  assert.equal(await n.done, 'het_gio');
  assert.throws(() => startNhapMaps({ host: '0.0.0.0' }), /không nghe mọi địa chỉ/);
  assert.equal(checkMapsKey('ors', ` ${OKEY}`), OKEY);
  assert.throws(() => checkMapsKey('ors', 'ngan'), /16–256/);
});

test('nhap-khoa-maps + travel: Credential Manager mục uc2-test-* ghi → đọc lại → xoá',
  { skip: process.platform !== 'win32' && 'không phải Windows', timeout: 120000 }, async () => {
    const r = randomBytes(4).toString('hex');
    const targets = { google: `uc2-test-${r}-g`, ors: `uc2-test-${r}-o` };
    const n = startNhapMaps({ targets });
    const url = await n.ready;
    try {
      const res = await post(url, { dich_vu: 'ors', khoa: OKEY });
      assert.equal(res.status, 200, await res.text());
      assert.equal(await n.done, 'da_cat');
      const helper = ops => runHelper(ops.map(o => ({ ...o, target: o.target === 'uc2-maps-google' ? targets.google : targets.ors })));
      assert.deepEqual(await readKeysFromCred(helper), { google: null, ors: OKEY });
    } finally {
      await runHelper([{ op: 'delete', target: targets.ors }, { op: 'delete', target: targets.google }]);
    }
  });
