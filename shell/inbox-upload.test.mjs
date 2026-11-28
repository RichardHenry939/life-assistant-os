import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openInboxUpload, safeName, UPLOAD_MAX, CHUNK_MAX, register } from './inbox-upload.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const fx = t => {
  const d = mkdtempSync(join(T, 'inbox-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const root = join(d, 'docs');
  return { d, root, u: openInboxUpload({ root: () => root, inboxName: () => '00 · Inbox', tmpDir: join(d, 'tmp') }) };
};
const part = (id, i, n, ten, buf, size) => ({ id, thu_tu: i, tong: n, ten, kich_thuoc: size, data: buf.toString('base64') });

test('tên tệp: bỏ thư mục (kể cả ../), chặn ký tự cấm, tên dành riêng, đuôi lạ', () => {
  assert.deepEqual(safeName('../../evil.pdf'), [true, 'evil.pdf']);
  assert.deepEqual(safeName('..\\..\\x.docx'), [true, 'x.docx']);
  for (const n of ['..', '.', '', 'a:b.pdf', 'con.pdf', 'x.exe', 'x.pdf.', '.htaccess', 'a?.pdf']) assert.equal(safeName(n)[0], false, n);
});

test('ghép đủ khúc theo thứ tự rồi mới lưu đúng thư mục Inbox; trùng tên thêm (2)', t => {
  const { u, root } = fx(t);
  const a = Buffer.from('xin chao '), b = Buffer.from('the gioi');
  assert.equal(u.chunk(part('tep-0001', 1, 2, '../Bài 1.pdf', b, a.length + b.length))[0], 202);
  const [c, r] = u.chunk(part('tep-0001', 0, 2, '../Bài 1.pdf', a, a.length + b.length));
  assert.equal(c, 200); assert.equal(r.ten, 'Bài 1.pdf');
  assert.equal(readFileSync(join(root, '00 · Inbox', 'Bài 1.pdf'), 'utf8'), 'xin chao the gioi');
  assert.equal(u.chunk(part('tep-0002', 0, 1, 'Bài 1.pdf', a, a.length))[1].ten, 'Bài 1 (2).pdf');
  assert.deepEqual(readdirSync(root), ['00 · Inbox'], 'không ghi ra ngoài Inbox');
});

test('khúc thiếu / thừa / sai / quá cỡ bị từ chối, không lưu gì', t => {
  const { u, root, d } = fx(t);
  const x = Buffer.from('abc');
  assert.equal(u.chunk(part('tep-0003', 0, 2, 'a.pdf', x, 6))[0], 202, 'thiếu khúc: chưa lưu');
  assert.ok(!existsSync(join(root, '00 · Inbox', 'a.pdf')));
  assert.equal(u.chunk(part('tep-0003', 2, 2, 'a.pdf', x, 6))[0], 400, 'thứ tự ngoài khoảng');
  assert.equal(u.chunk(part('tep-0003', 1, 2, 'b.pdf', x, 6))[0], 409, 'khác tệp cùng id');
  assert.equal(u.chunk(part('tep-0004', 0, 2, 'a.pdf', Buffer.from('abcdef'), 4))[0], 413, 'thừa byte');
  assert.ok(!existsSync(join(d, 'tmp', 'tep-0004')));
  assert.equal(u.chunk(part('tep-0005', 0, 1, 'a.pdf', x, UPLOAD_MAX + 1))[0], 413);
  assert.equal(u.chunk(part('tep-0006', 0, 1, 'a.pdf', Buffer.alloc(CHUNK_MAX + 1), CHUNK_MAX + 1))[0], 413);
  assert.equal(u.chunk(part('tep-0007', 0, 1, 'a.pdf', x, 4))[0], 400, 'đủ khúc sai kích thước');
  assert.equal(u.chunk({ ...part('tep-0008', 0, 1, 'a.pdf', x, 3), data: '<<rac>>' })[0], 400);
  assert.equal(u.chunk(part('../x', 0, 1, 'a.pdf', x, 3))[0], 400, 'id có ../');
  assert.equal(u.chunk(part('tep-0009', 0, 1, 'a.exe', x, 3))[0], 400);
});

test('route: lối điện thoại chỉ đường phone; lối máy cần allowWrite', async t => {
  const { u } = fx(t);
  const route = register({ open: () => u });
  const call = async (url, { remote = false, why = null, body = '{}' } = {}) => {
    let out; const send = (res, c, r) => { out = [c, r]; };
    await route({ method: 'POST', url }, {}, { remote, send, readBody: async () => body, allowWrite: () => why });
    return out;
  };
  assert.equal((await call('/api/inbox/upload', { remote: true }))[0], 404);
  assert.equal((await call('/api/inbox/upload', { why: 'origin' }))[0], 403);
  assert.equal((await call('/api/phone/inbox/upload', { remote: true }))[0], 400);
});
