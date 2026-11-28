import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { view, mark, setItems, register, DEFAULT_ITEMS } from './morning.mjs';

const fresh = () => openStore(mkdtempSync(join(tmpdir(), 'uc-morning-')));

test('mặc định 4 việc, chưa đánh dấu', () => {
  const v = view(fresh(), '2026-11-27');
  assert.deepEqual(v.items.map(x => x.id), DEFAULT_ITEMS.map(x => x.id));
  assert.equal(v.xong_het, false);
});

test('đánh dấu / bỏ dấu theo ngày; ngày khác không dính', () => {
  const s = fresh();
  mark(s, '2026-11-27', 'an_sang', true, '2026-11-27T00:10:00Z');
  assert.equal(view(s, '2026-11-27').items.find(x => x.id === 'an_sang').xong, true);
  assert.equal(view(s, '2026-11-28').items.find(x => x.id === 'an_sang').xong, false);
  mark(s, '2026-11-27', 'an_sang', false, 'x');
  assert.equal(view(s, '2026-11-27').items.find(x => x.id === 'an_sang').xong, false);
  assert.equal(mark(s, '2026-11-27', 'khong_co', true, 'x'), null);
});

test('xong hết khi mọi mục đã đánh dấu', () => {
  const s = fresh();
  for (const x of DEFAULT_ITEMS) mark(s, '2026-11-27', x.id, true, 't');
  assert.equal(view(s, '2026-11-27').xong_het, true);
});

test('sửa danh sách giữ dấu của mục cùng tên, chặn rỗng / quá dài', () => {
  const s = fresh();
  mark(s, '2026-11-27', 've_sinh', true, 't');
  setItems(s, ['Vệ sinh cá nhân', '  Uống nước  ', '']);
  const v = view(s, '2026-11-27');
  assert.deepEqual(v.items.map(x => x.ten), ['Vệ sinh cá nhân', 'Uống nước']);
  assert.equal(v.items[0].xong, true);
  assert.equal(setItems(s, []), null);
  assert.equal(setItems(s, ['x'.repeat(81)]), null);
  assert.equal(setItems(s, 'khong phai mang'), null);
});

test('chỉ giữ 30 ngày gần nhất', () => {
  const s = fresh();
  const day = i => new Date(Date.UTC(2026, 9, 1) + i * 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < 35; i++) mark(s, day(i), 'an_sang', true, 't');
  const days = Object.keys(s.readJson('morning').days);
  assert.equal(days.length, 30);
  assert.ok(days.includes(day(34)) && !days.includes(day(0)));
});

function api(store, now = new Date('2026-11-27T00:30:00Z')) {
  const out = {};
  const send = (res, code, body) => { out.code = code; out.body = body; };
  const h = register({ store, send, readBody: async req => req.body, allowWrite: req => (req.local ? null : 'chi 127.0.0.1'), now: () => now });
  return { out, h };
}

test('API: GET theo ngày VN, POST cần ghi được từ máy, lối Tailscale 404, đường khác bỏ qua', async () => {
  const s = fresh(), { out, h } = api(s);
  assert.equal(await h({ method: 'GET' }, {}, '/api/health', false), false);
  await h({ method: 'GET' }, {}, '/api/morning', false);
  assert.equal(out.code, 200); assert.equal(out.body.ngay, '2026-11-27');
  await h({ method: 'POST', body: '{"id":"an_sang","xong":true}' }, {}, '/api/morning', false);
  assert.equal(out.code, 403);
  await h({ method: 'POST', local: true, body: '{"id":"an_sang","xong":true}' }, {}, '/api/morning', false);
  assert.equal(out.code, 200); assert.equal(out.body.items.find(x => x.id === 'an_sang').xong, true);
  await h({ method: 'POST', local: true, body: '{"items":["A","B"]}' }, {}, '/api/morning/muc', false);
  assert.deepEqual(out.body.items.map(x => x.ten), ['A', 'B']);
  await h({ method: 'GET' }, {}, '/api/morning', true);
  assert.equal(out.code, 404);
  await h({ method: 'POST', local: true, body: 'khong json' }, {}, '/api/morning', false);
  assert.equal(out.code, 400);
});
