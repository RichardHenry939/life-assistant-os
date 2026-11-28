// Trang nhập một lần: mã sai → 404, mã đúng → cất (kho giả / mục Credential Manager "uc2-test-*") rồi tự tắt; không log nội dung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { startNhap } from './nhap-tai-khoan.mjs';
import { openCred } from '../shell/school-cred.mjs';
import { lockFiles } from '../shell/school-sync.mjs';
import { spawnNhap } from '../shell/school-api.mjs';

const PW = 'MatKhauGia-Nhap-77x!';
const post = (url, fields, headers = {}) => fetch(url, { method: 'POST', body: new URLSearchParams(fields).toString(),
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers } });

function memCred() {
  const m = new Map();
  return { m, set: async (n, u, s) => { if (n === 'truong' && !u.endsWith('@sis.hust.edu.vn')) throw new Error('chỉ nhận email @sis.hust.edu.vn'); m.set(n, { u, s }); } };
}
function tmp(t) { const d = mkdtempSync(join(tmpdir(), 'uc-nhap-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; }

test('nhap-tai-khoan: mã sai → 404, GET đúng → form type=password', async t => {
  const said = [];
  const n = startNhap({ cred: memCred(), dataDir: tmp(t), say: s => said.push(s) });
  t.after(() => n.stop('test'));
  const url = await n.ready;
  const code = new URL(url).pathname.slice(1);
  assert.ok(Buffer.from(code, 'base64url').length >= 12);
  assert.equal((await fetch(new URL('/khong-dung', url))).status, 404);
  assert.equal((await fetch(new URL('/' + code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A'), url))).status, 404);
  assert.equal((await post(new URL('/' + 'x'.repeat(code.length), url), { nguon: 'truong' })).status, 404);
  const r = await fetch(url);
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.match(h, /type="password"/);
  assert.match(h, /value="ictsv"/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  assert.deepEqual(said, []);
});

test('nhap-tai-khoan: lỗi thì giữ trang; cất được thì gỡ login.lock, tự tắt, chỉ nói "da cat"', async t => {
  const dir = tmp(t), cred = memCred(), said = [];
  const L = lockFiles(dir).truong;
  mkdirSync(join(dir, 'school'), { recursive: true }); writeFileSync(L, 'khoa');
  const n = startNhap({ cred, dataDir: dir, say: s => said.push(s) });
  const url = await n.ready;
  const bad = await post(url, { nguon: 'truong', tai_khoan: 'a@gmail.com', mat_khau: PW });
  assert.equal(bad.status, 400);
  assert.ok(!(await bad.text()).includes(PW));
  assert.equal((await post(url, { nguon: 'x', tai_khoan: 'a', mat_khau: 'b' }, { Origin: 'http://evil.test' })).status, 403);
  const ok = await post(url, { nguon: 'truong', tai_khoan: 'sv.gia@sis.hust.edu.vn', mat_khau: PW });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /Đã cất/);
  assert.equal(await n.done, 'da_cat');
  assert.deepEqual(cred.m.get('truong'), { u: 'sv.gia@sis.hust.edu.vn', s: PW });
  assert.equal(existsSync(L), false);
  assert.deepEqual(said, ['loi', 'da cat']);
  await assert.rejects(fetch(url, { signal: AbortSignal.timeout(3000) }));
});

test('nhap-tai-khoan: tự tắt khi hết giờ; không nghe 0.0.0.0', async () => {
  const n = startNhap({ cred: memCred(), dataDir: tmpdir(), ttlMs: 50 });
  await n.ready;
  assert.equal(await n.done, 'het_gio');
  assert.throws(() => startNhap({ host: '0.0.0.0', cred: memCred() }), /không nghe mọi địa chỉ/);
});

test('nhap-tai-khoan: tiến trình con thật + Credential Manager mục uc2-test-*; mật khẩu không có trong stdout / tệp',
  { skip: process.platform !== 'win32' && 'không phải Windows', timeout: 120000 }, async t => {
    const dir = tmp(t);
    const r = randomBytes(4).toString('hex');
    const services = { truong: `uc2-test-${r}-t`, ictsv: `uc2-test-${r}-i` };
    const logs = [];
    const h = await spawnNhap({ args: ['--muc-truong', services.truong, '--muc-ictsv', services.ictsv, '--data', dir], log: s => logs.push(s) });
    const ended = new Promise(ok => h.onEnd(ok));
    const cred = openCred({ services });
    try {
      const res = await post(h.url, { nguon: 'ictsv', tai_khoan: 'tk-gia', mat_khau: PW });
      assert.equal(res.status, 200, await res.text());
      await ended;
      assert.deepEqual(await cred.get('ictsv'), { user: 'tk-gia', secret: PW });
      assert.deepEqual(logs, ['nhap tai khoan: da cat']);
    } finally { await cred.del('ictsv'); }
    assert.equal(await cred.has('ictsv'), false);
    const walk = d => (existsSync(d) ? readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
    for (const f of walk(dir)) assert.ok(!readFileSync(f, 'utf8').includes(PW));
    assert.ok(!logs.join('').includes(PW));
  });
