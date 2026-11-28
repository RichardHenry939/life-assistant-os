import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDungLuong, register } from './dung-luong.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const fx = t => {
  const d = mkdtempSync(join(T, 'dl-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const db = new DatabaseSync(join(d, 'uc.sqlite')); db.exec("CREATE TABLE x(a); INSERT INTO x VALUES ('gia');"); db.close();
  writeFileSync(join(d, 'events.json'), '[]');
  let n = new Date('2026-12-01T03:00:00Z');
  return { d, D: openDungLuong({ dataDir: d, now: () => n }), tick: () => { n = new Date(n.getTime() + 1000); } };
};

test('dung lượng: tổng + sqlite + tệp lớn nhất + danh sách sao lưu', t => {
  const { D } = fx(t);
  const [c, r] = D.view();
  assert.equal(c, 200);
  assert.ok(r.tong_bytes > 0 && r.sqlite.bytes > 0);
  assert.ok(r.lon_nhat.some(f => f.ten === 'uc.sqlite'));
  assert.deepEqual(r.sao_luu, []);
});

test('sao lưu cần confirm, tạo bản đọc được trong data/sao-luu; dọn giữ N bản mới nhất, không đụng dữ liệu chính', t => {
  const { d, D, tick } = fx(t);
  assert.equal(D.backup({})[0], 400);
  for (let i = 0; i < 3; i++) { assert.equal(D.backup({ confirm: true })[0], 200); tick(); }
  const files = readdirSync(join(d, 'sao-luu')).sort();
  assert.equal(files.length, 3);
  const b = new DatabaseSync(join(d, 'sao-luu', files[0]), { readOnly: true });
  assert.equal(b.prepare('SELECT a FROM x').get().a, 'gia'); b.close();
  writeFileSync(join(d, 'sao-luu', 'khac.txt'), 'x');
  assert.equal(D.prune({ giu: 1 })[0], 400);
  assert.equal(D.prune({ giu: 0, confirm: true })[0], 400);
  const [c, r] = D.prune({ giu: 1, confirm: true });
  assert.deepEqual([c, r.da_xoa.sort(), r.con], [200, files.slice(0, 2), 1]);
  assert.ok(existsSync(join(d, 'uc.sqlite')) && existsSync(join(d, 'events.json')) && existsSync(join(d, 'sao-luu', 'khac.txt')));
});

test('route: chỉ máy; POST cần allowWrite', async t => {
  const { D } = fx(t);
  const route = register({ open: () => D });
  const call = async (method, url, { remote = false, why = null, body = '{}' } = {}) => {
    let out; await route({ method, url }, {}, { remote, send: (r, c, b) => { out = [c, b]; }, readBody: async () => body, allowWrite: () => why }); return out;
  };
  assert.equal((await call('GET', '/api/dung-luong', { remote: true }))[0], 404);
  assert.equal((await call('POST', '/api/dung-luong/sao-luu', { why: 'origin', body: '{"confirm":true}' }))[0], 403);
  assert.equal((await call('POST', '/api/dung-luong/sao-luu', { body: '{"confirm":true}' }))[0], 200);
  assert.equal((await call('GET', '/api/dung-luong'))[1].sao_luu.length, 1);
});
