// Kho tài khoản: cách đặt tên mục như Python keyring (kho giả trong bộ nhớ) + một lượt thật trên Credential Manager với mục "uc2-test-*".
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { openCred } from './school-cred.mjs';

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const unb64 = s => Buffer.from(s, 'base64').toString('utf8');

function fakeHelper() {
  const m = new Map();
  const h = async ops => ops.map(o => {
    if (o.op === 'read') { const e = m.get(o.target); return e ? { ok: true, found: true, user64: b64(e.user), secret64: b64(e.secret) } : { ok: true, found: false }; }
    if (o.op === 'exists') return { ok: true, found: m.has(o.target) };
    if (o.op === 'write') { m.set(o.target, { user: unb64(o.user64), secret: unb64(o.secret64) }); return { ok: true }; }
    if (o.op === 'delete') return { ok: true, found: m.delete(o.target) };
    return { ok: false };
  });
  return { h, m };
}

test('school-cred: đặt tên mục giống keyring của UC cũ (mục chính = email, "__email__@dịch vụ" giữ email)', async () => {
  const { h, m } = fakeHelper();
  const c = openCred({ services: { truong: 'svc-t', ictsv: 'svc-i' }, helper: h });
  assert.equal(await c.has('truong'), false);
  await c.set('truong', 'sv.gia@sis.hust.edu.vn', 'pw-gia-1');
  assert.deepEqual(m.get('svc-t'), { user: 'sv.gia@sis.hust.edu.vn', secret: 'pw-gia-1' });
  assert.deepEqual(m.get('__email__@svc-t'), { user: '__email__', secret: 'sv.gia@sis.hust.edu.vn' });
  assert.deepEqual(await c.get('truong'), { user: 'sv.gia@sis.hust.edu.vn', secret: 'pw-gia-1' });
  await c.set('truong', 'sv.khac@sis.hust.edu.vn', 'pw-gia-2');
  assert.deepEqual(await c.get('truong'), { user: 'sv.khac@sis.hust.edu.vn', secret: 'pw-gia-2' });
  assert.ok(![...m.keys()].some(k => k.includes('sv.gia')), 'email cũ đã xoá');
  await c.set('ictsv', 'tk-gia', 'pw-i');
  assert.ok(m.has('__user__@svc-i'));
  await c.del('truong');
  assert.equal(await c.get('truong'), null);
  assert.equal(await c.has('ictsv'), true);
});

test('school-cred: từ chối email ngoài @sis.hust.edu.vn, thiếu mật khẩu', async () => {
  const c = openCred({ services: { truong: 'svc-t', ictsv: 'svc-i' }, helper: fakeHelper().h });
  await assert.rejects(c.set('truong', 'a@gmail.com', 'x'), /sis\.hust/);
  await assert.rejects(c.set('ictsv', 'tk', ''), /thiếu/);
  await assert.rejects(c.get('khac'), /nguồn/);
});

test('school-cred: Credential Manager thật với mục uc2-test-* (tạo, đọc, xoá)', { skip: process.platform !== 'win32' && 'không phải Windows', timeout: 120000 }, async () => {
  const r = randomBytes(4).toString('hex');
  const services = { truong: `uc2-test-${r}-t`, ictsv: `uc2-test-${r}-i` };
  const c = openCred({ services });
  try {
    assert.equal(await c.has('truong'), false);
    await c.set('truong', 'sv.gia@sis.hust.edu.vn', 'Gia P39 ă&"\'$');
    assert.equal(await c.has('truong'), true);
    assert.deepEqual(await c.get('truong'), { user: 'sv.gia@sis.hust.edu.vn', secret: 'Gia P39 ă&"\'$' });
  } finally {
    await c.del('truong');
  }
  assert.equal(await c.has('truong'), false);
  assert.equal(await c.get('truong'), null);
});
