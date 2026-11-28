import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { allowWrite } from './models-api.mjs';
import { configure, listEvents, addEvent, cancelEvent, register, refineWithAi, moveEvent, uncancelEvent } from './events.mjs';
import { parseSentence } from './events-classify.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
// Thứ Năm 26/11/2026 15:00 GMT+7
let nowMs = Date.parse('2026-11-26T15:00:00+07:00');
const fresh = t => {
  const d = mkdtempSync(join(T, 'events-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const s = openStore(d); configure({ store: s, now: () => new Date(nowMs) }); return s;
};
const ROW = ['1', '123456 - XX9991 (LT)', 'Môn giả A', '', 'Chiều T5, Tuần: 2-9\n16:00 - 17:30\nD9-101', '0'];

test('thêm lịch: ghi data/events.json dạng mảng đúng giao diện chung, thêm trùng trả bản cũ', t => {
  const s = fresh(t);
  const r = addEvent({ title: 'Xem phim', start: '2026-11-26T19:30:00+07:00', place: { name: 'CGV Times City' }, kind: 'hen' });
  assert.equal(r.ok, true);
  const raw = s.readJson('events');
  assert.ok(Array.isArray(raw)); assert.equal(raw.length, 1);
  assert.deepEqual(Object.keys(raw[0]).sort(), ['created', 'id', 'kind', 'place', 'source', 'start', 'title']);
  assert.equal(raw[0].start, '2026-11-26T19:30:00+07:00');
  assert.equal(addEvent({ title: 'Xem phim', start: '2026-11-26T12:30:00Z' }).trung, true);
  assert.equal(s.readJson('events').length, 1);
});

test('thêm lịch: chặn lịch đã qua, thiếu tên, kết thúc trước bắt đầu, loại thi; tự tổ chức không địa điểm thành cá nhân', t => {
  fresh(t);
  assert.equal(addEvent({ title: 'x', start: '2026-11-26T10:00:00+07:00' }).code, 'da_qua');
  assert.equal(addEvent({ title: ' ', start: '2026-11-27T10:00:00+07:00' }).code, 'tieu_de');
  assert.equal(addEvent({ title: 'x', start: '2026-11-27T10:00:00+07:00', end: '2026-11-27T09:00:00+07:00' }).code, 'gio_ket_thuc');
  assert.equal(addEvent({ title: 'x', start: '2026-11-27T10:00:00+07:00', kind: 'thi' }).code, 'thi');
  assert.equal(addEvent({ title: 'x', start: '2026-11-27T10:00:00+07:00', kind: 'tu_to_chuc' }).event.kind, 'ca_nhan');
});

test('danh sách gộp buổi học + thi từ nguồn trường (chỉ đọc), xếp theo giờ, đánh dấu áp luật đúng giờ', t => {
  const s = fresh(t);
  s.writeJson('school-latest', { at: 'x', tkb: { sem: '20261', rows: [ROW] } });
  s.writeJson('exams', { v: 1, items: [{ code: 'XX9991', name: 'Môn giả A', start: '2026-11-28T07:00:00+07:00', room: 'D5-101' }] });
  addEvent({ title: 'Đi chợ', start: '2026-11-26T18:00:00+07:00' });
  const l = listEvents({ to: '2026-11-28T23:00:00+07:00' });
  assert.deepEqual(l.map(e => [e.kind, e.source]), [['hoc', 'truong'], ['ca_nhan', 'tro_ly'], ['thi', 'truong']]);
  assert.equal(l[0].start, '2026-11-26T16:00:00+07:00');
  assert.deepEqual(l[0].place, { name: 'D9-101' });
  assert.deepEqual(l.map(e => e.dung_gio), [true, false, true]);
  assert.equal(s.readJson('events').length, 1);
});

test('huỷ: hẹn hỏi đã báo ai; trả lời "chưa" → huỷ kèm lời nhắc báo; nhật ký ghi lại', t => {
  const s = fresh(t);
  const id = addEvent({ title: 'Cafe', start: '2026-11-26T20:00:00+07:00', place: { name: 'Highlands' }, voi: 'Nam' }).event.id;
  assert.equal(cancelEvent(id, 'bận').code, 'hoi_bao');
  const r = cancelEvent(id, 'bận', { da_bao: 'chưa' });
  assert.equal(r.ok, true); assert.ok(r.nhac);
  assert.equal(s.readJson('events')[0].cancelled.chua_bao, true);
  assert.equal(listEvents()[0].dung_gio, false);
  assert.deepEqual(s.readJsonl('events-log').map(x => x.op), ['them', 'huy']);
});

test('huỷ trong 30 phút cuối: hẹn bị chặn; buổi học trường huỷ được khi có lý do, lưu bản sao đã huỷ cùng id', t => {
  const s = fresh(t);
  s.writeJson('school-latest', { at: 'x', tkb: { sem: '20261', rows: [ROW] } });
  const id = addEvent({ title: 'Gặp nhóm', start: '2026-11-26T15:20:00+07:00', place: { name: 'C2' }, kind: 'hen' }).event.id;
  assert.equal(cancelEvent(id, 'lý do đủ dài', { da_bao: 'nhóm' }).code, 'khoa_30p');
  nowMs = Date.parse('2026-11-26T15:45:00+07:00');
  t.after(() => { nowMs = Date.parse('2026-11-26T15:00:00+07:00'); });
  const hoc = listEvents().find(e => e.source === 'truong');
  assert.equal(cancelEvent(hoc.id, '', { da_bao: 'lớp trưởng' }).code, 'can_ly_do');
  assert.equal(cancelEvent(hoc.id, 'đau bụng phải đi khám', { da_bao: 'lớp trưởng' }).ok, true);
  const after = listEvents().filter(e => e.id === hoc.id);
  assert.equal(after.length, 1); assert.ok(after[0].cancelled);
});

test('AI chỉ bổ sung chỗ thiếu; không có khoá / trả rác → giữ bản quy tắc', async () => {
  const now = new Date('2026-11-26T15:00:00+07:00');
  const d = parseSentence('đi hẹn bạn bè 1 ván game3', now);
  assert.equal((await refineWithAi('x', d, { hasKey: () => false }, now)).src, 'quy_tac');
  assert.equal((await refineWithAi('x', d, { hasKey: () => true, generate: async () => ({ ok: true, text: 'không phải json' }) }, now)).src, 'quy_tac');
  const ai = { hasKey: () => true, generate: async () => ({ ok: true, text: '```json\n{"title":"khác","start":"2026-11-26T21:00:00+07:00","place":"Game3 Láng","kind":"hen"}\n```' }) };
  const r = await refineWithAi('x', d, ai, now);
  assert.equal(r.src, 'ai');
  assert.equal(r.draft.start, '2026-11-26T21:00:00+07:00');
  assert.equal(r.draft.title, 'Hẹn bạn bè 1 ván game3');
  assert.equal(r.draft.place.name, 'Game3 Láng');
});

function readBody(req, max) {
  return new Promise((ok, fail) => { let b = ''; req.on('data', c => { b += c; if (b.length > max) fail(new Error('lon')); }); req.on('end', () => ok(b)); });
}
const sendF = (res, code, body) => { const s = JSON.stringify(body); res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(s); };

test('API /api/events: parse → thêm → danh sách → huỷ; lối điện thoại (remote) không thấy; POST thiếu JSON bị chặn', async t => {
  const s = fresh(t);
  let port;
  const route = register({ store: s, get port() { return port; }, send: sendF, readBody, allowWrite: (req) => allowWrite(req, port) });
  configure({ now: () => new Date(nowMs) });
  const srv = createServer((req, res) => route(req, res, req.url.split('?')[0], req.headers['x-remote'] === '1'));
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); port = srv.address().port; t.after(() => srv.close());
  const call = async (path, body, h = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, body === undefined ? { headers: h } : { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(body) });
    return [r.status, await r.json()];
  };
  const [c1, p] = await call('/api/events/parse', { text: 'Hôm nay đi xem phim CGV tại Times City với lớp lúc 7h30' });
  assert.equal(c1, 200); assert.equal(p.draft.start, '2026-11-26T19:30:00+07:00');
  const [c2, a] = await call('/api/events', p.draft);
  assert.equal(c2, 200); assert.equal(a.event.kind, 'hen');
  const [, l] = await call('/api/events');
  assert.equal(l.items.length, 1); assert.equal(l.items[0].dung_gio, true);
  const [c3, h] = await call('/api/events/cancel', { id: a.event.id, reason: 'mưa' });
  assert.equal(c3, 409); assert.equal(h.code, 'hoi_bao');
  const [c4] = await call('/api/events/cancel', { id: a.event.id, reason: 'mưa', da_bao: 'cả lớp' });
  assert.equal(c4, 200);
  assert.equal((await call('/api/events', undefined, { 'x-remote': '1' }))[0], 404);
  const r = await fetch(`http://127.0.0.1:${port}/api/events`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 403);
});

test('câu thường không có "tại" (đường connector / cloud-bridge): CGV Times City vào place, luật đúng giờ áp; tên người không bị nhận là nơi', async t => {
  fresh(t);
  const { ALLOW } = await import('./cloud-bridge.mjs');
  const mods = { now: () => nowMs, events: async () => import('./events.mjs'), classify: () => import('./events-classify.mjs') };
  const r = await ALLOW.them_lich({ cau: 'xem phim CGV Times City với lớp 19h30 hôm nay' }, mods);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.event.place, { name: 'CGV Times City' });
  assert.equal(r.event.title, 'Xem phim CGV');
  assert.equal(r.event.dung_gio, true);
  const r2 = addEvent({ text: 'Mai 20h gặp Nguyễn Văn An' });
  assert.equal(r2.ok, true); assert.equal(r2.event.place, undefined);
  assert.equal(addEvent({ text: 'đi chơi' }).code, 'can_hoi');
});

test('DỜI buổi trường qua lớp phủ: giờ mới + lý do + nguồn; dữ liệu gốc không đổi; gỡ được', t => {
  const s = fresh(t);
  const goc = { at: 'x', tkb: { sem: '20261', rows: [ROW] } };
  s.writeJson('school-latest', goc);
  const hoc = listEvents().find(e => e.source === 'truong');
  assert.equal(moveEvent({ id: hoc.id, newStart: '2026-11-27T08:00:00+07:00', reason: 'thầy bận' }).code, 'can_nguon');
  assert.equal(moveEvent({ id: hoc.id, newStart: '2026-11-27T08:00:00+07:00', source: 'Teams' }).code, 'can_ly_do');
  assert.equal(moveEvent({ id: hoc.id, newStart: '2026-11-27T08:00:00', reason: 'thầy bận', source: 'Teams' }).code, 'sai_gio', 'giờ thiếu múi giờ bị từ chối');
  assert.equal(moveEvent({ id: 'ev_x', newStart: '2026-11-27T08:00:00+07:00', reason: 'abc', source: 'x' }).code, 'chi_buoi_truong');
  const r = moveEvent({ id: hoc.id, newStart: '2026-11-27T08:00:00+07:00', newLocation: 'D3-201', reason: 'thầy bận', source: 'Teams 26/11' });
  assert.equal(r.ok, true);
  const moved = listEvents({ to: '2026-11-28T00:00:00+07:00' }).find(e => e.id === hoc.id);
  assert.deepEqual([moved.start, moved.end, moved.place.name, moved.moved.reason, moved.moved.source],
    ['2026-11-27T08:00:00+07:00', '2026-11-27T09:30:00+07:00', 'D3-201', 'thầy bận', 'Teams 26/11']);
  assert.deepEqual(s.readJson('school-latest'), goc, 'không ghi đè dữ liệu gốc');
  assert.equal(s.readJson('lich-overrides').items.length, 1);
  assert.equal(uncancelEvent(hoc.id).ok, true);
  assert.equal(listEvents().find(e => e.id === hoc.id).start, '2026-11-26T16:00:00+07:00');
  assert.equal(uncancelEvent(hoc.id).code, 'khong_co');
});

test('gỡ NGHỈ: buổi trường đã huỷ và lịch cá nhân đã huỷ trở lại bình thường', t => {
  const s = fresh(t);
  s.writeJson('school-latest', { at: 'x', tkb: { sem: '20261', rows: [ROW] } });
  const hoc = listEvents().find(e => e.source === 'truong');
  assert.equal(cancelEvent(hoc.id, 'đau bụng phải đi khám', { da_bao: 'lớp trưởng' }).ok, true);
  assert.ok(listEvents().find(e => e.id === hoc.id).cancelled);
  assert.equal(uncancelEvent(hoc.id).ok, true);
  assert.equal(listEvents().find(e => e.id === hoc.id).cancelled, undefined);
  const id = addEvent({ title: 'Đi chợ', start: '2026-11-26T18:00:00+07:00' }).event.id;
  cancelEvent(id, 'mưa to');
  assert.equal(uncancelEvent(id).ok, true);
  assert.equal(s.readJson('events').find(e => e.id === id).cancelled, undefined);
  assert.deepEqual(s.readJsonl('events-log').map(x => x.op).filter(x => x === 'go').length, 2);
});
