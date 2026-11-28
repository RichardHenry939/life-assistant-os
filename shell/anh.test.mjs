import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { sniff, openAnh, register, MAX_BYTES } from './anh.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const TMP = join(dirname(fileURLToPath(import.meta.url)), '..', '.tmp');   // ổ C chỉ cho hệ điều hành
const tmp = () => { mkdirSync(TMP, { recursive: true }); return mkdtempSync(join(TMP, 'uc-anh-')); };

test('sniff nhận PNG, JPEG, WebP theo byte đầu và từ chối SVG / rác', () => {
  assert.equal(sniff(PNG), 'png'); assert.equal(sniff(JPG), 'jpg'); assert.equal(sniff(WEBP), 'webp');
  assert.equal(sniff(SVG), null); assert.equal(sniff(Buffer.from('xin chao the gioi')), null); assert.equal(sniff('PNG'), null);
});

test('lưu đè đổi định dạng, xoá về mặc định, loại lạ 404, quá cỡ 413', () => {
  const d = tmp();
  try {
    const A = openAnh(d);
    assert.equal(A.save('logo', PNG)[0], 200);
    assert.equal(A.read('logo').type, 'image/png');
    assert.equal(A.save('logo', JPG)[0], 200);
    assert.deepEqual(readdirSync(d).filter((f) => f.startsWith('logo')), ['logo.jpg']);
    assert.equal(A.list().logo.co, true);
    assert.equal(A.save('logo', SVG)[0], 415);
    assert.equal(A.save('../x', PNG)[0], 404);
    assert.equal(A.save('nen', Buffer.alloc(MAX_BYTES + 1, 0xff))[0], 413);
    assert.equal(A.remove('logo')[0], 200);
    assert.equal(A.read('logo'), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

function fakeRes() { const r = { code: 0, body: null, type: null }; return r; }
const send = (res, code, body, type) => { res.code = code; res.body = body; res.type = type ?? 'json'; };

test('route: ghi cần allowWrite, lối điện thoại 404, GET trả ảnh', async () => {
  const d = tmp();
  try {
    const route = register({ dir: d });
    const call = (method, url, { remote = false, deny = null, body = '' } = {}) => {
      const res = fakeRes();
      return route({ method, url }, res, { remote, send, readBody: async () => body, allowWrite: () => deny }).then((hit) => ({ hit, res }));
    };
    assert.equal((await call('GET', '/api/khac')).hit, false);
    assert.equal((await call('GET', '/api/anh', { remote: true })).res.code, 404);
    assert.equal((await call('PUT', '/api/anh/logo', { deny: 'chi 127.0.0.1', body: JSON.stringify({ data: PNG.toString('base64') }) })).res.code, 403);
    assert.equal((await call('PUT', '/api/anh/logo', { body: JSON.stringify({ data: SVG.toString('base64') }) })).res.code, 415);
    assert.equal((await call('PUT', '/api/anh/logo', { body: JSON.stringify({ data: 'data:image/png;base64,' + PNG.toString('base64') }) })).res.code, 200);
    const g = (await call('GET', '/api/anh/logo')).res;
    assert.equal(g.code, 200); assert.equal(g.type, 'image/png'); assert.ok(Buffer.isBuffer(g.body));
    assert.equal((await call('GET', '/api/anh/nen')).res.code, 404);
    assert.equal((await call('DELETE', '/api/anh/logo')).res.code, 200);
    assert.equal((await call('GET', '/api/anh/logo')).res.code, 404);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('logo tắt trong Cài đặt: GET /api/anh/logo → 404 {error:"tat"}; ảnh khác vẫn đọc', async t => {
  const d = mkdtempSync(join(fileURLToPath(new URL('..', import.meta.url)), '.tmp', 'anh-tat-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const route = register({ dir: d, tat: l => l === 'logo' });
  const call = async url => { let out; await route({ method: 'GET', url }, {}, { remote: false, send: (r, c, b) => { out = [c, b]; }, readBody: async () => '', allowWrite: () => null }); return out; };
  assert.deepEqual(await call('/api/anh/logo'), [404, { error: 'tat' }]);
  assert.deepEqual(await call('/api/anh/nen'), [404, { error: 'chua co anh' }]);
});
