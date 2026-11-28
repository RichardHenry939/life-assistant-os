// Ghế giả (không nạp mô hình thật, không mạng).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as Mt from '../ui/lib/meeting/index.js';
import { openStore } from './store.mjs';
import { createMeeting, seatsFrom, callLocal, callLms, lmStudioState } from './meeting.mjs';

function setup(t, { loaded = [{ model: 'qwen3-8b', port: 8421 }, { model: 'liquid/lfm2.5-1.2b', port: 8422 }], call } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-meet-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir);
  const calls = [];
  let i = 0;
  const m = createMeeting({ Mt, store, seats: async () => seatsFrom({ Mt, loaded, chatModel: 'qwen3-8b' }),
    call: call ?? (async (seat, ctx) => { calls.push([seat.id, seat.port, ctx]); return `trả lời giả của ${seat.handle}`; }),
    now: () => new Date('2026-11-25T03:00:00Z'), newId: () => 'id' + (++i) });
  return { m, store, calls, dir };
}

test('meeting-shell: ghế — local đang nạp bật, chat chưa nạp tắt, API chưa khoá tắt, Claude chỉ đặc tả', () => {
  const s = seatsFrom({ Mt, loaded: [{ model: 'liquid/lfm2.5-1.2b', port: 8421 }], chatModel: 'qwen3-8b' });
  assert.deepEqual(s.map(x => [x.id, x.enabled]), [['local:liquid/lfm2.5-1.2b', true], ['local:qwen3-8b', false], ['api:free', false], ['claude', false]]);
  assert.equal(s[0].handle, 'lfm2.5-1.2b');
  assert.match(s[2].note, /Chưa có khoá/);
  const k = seatsFrom({ Mt, hasApiKey: () => true }).find(x => x.id === 'api:free');
  assert.equal(k.enabled, true);
  assert.match(k.note, /Gemini/);
  // trùng handle → hậu tố
  const d = seatsFrom({ Mt, loaded: [{ model: 'a/x', port: 1 }, { model: 'b/x', port: 2 }] });
  assert.deepEqual(d.slice(0, 2).map(x => x.handle), ['x', 'x-2']);
});

test('meeting-shell: câu không gọi ai → hai ghế bật lần lượt nói, ghi JSONL đủ, cổng đúng', async t => {
  const { m, store, calls } = setup(t);
  const [code, r] = await m.post({ text: 'Chào cả phòng' });
  assert.equal(code, 200);
  assert.deepEqual(r.replies.map(x => x.from), ['local:qwen3-8b', 'local:liquid/lfm2.5-1.2b']);
  assert.equal(r.stopped, 'xong');
  assert.deepEqual(calls.map(c => c[1]), [8421, 8422]);
  // ghế thứ hai thấy câu của ghế thứ nhất trong ngữ cảnh
  assert.ok(calls[1][2].some(c => c.content.includes('trả lời giả của qwen3-8b')));
  const h = store.readJsonl('meeting');
  assert.equal(h.length, 3);
  assert.equal(h[0].from, 'me');
  assert.ok(h.slice(1).every(x => x.q === h[0].id));
  const g = await m.get();
  assert.equal(g.total, 3);
  assert.ok(g.seats.every(s => !('port' in s)), 'không lộ cổng ra giao diện');
});

test('meeting-shell: gọi ghế tắt → không ai nói, báo skipped', async t => {
  const { m, calls } = setup(t);
  const [, r] = await m.post({ text: '@claude tóm tắt giúp' });
  assert.deepEqual(r.replies, []);
  assert.equal(r.stopped, 'khong_ai');
  assert.deepEqual(r.skipped, ['claude']);
  assert.equal(calls.length, 0);
});

test('meeting-shell: hai ghế giả gọi nhau mãi → dừng ở trần lượt', async t => {
  const { m } = setup(t, { call: async seat => seat.handle === 'qwen3-8b' ? 'hỏi @lfm2.5-1.2b' : 'hỏi lại @qwen3-8b' });
  const [, r] = await m.post({ text: '@qwen3-8b bắt đầu' });
  assert.ok(r.replies.length <= Mt.LIMITS.maxTurns);
  assert.ok(['het_luot', 'xong'].includes(r.stopped));
});

test('meeting-shell: ghế lỗi ghi tin lỗi, vẫn chuyển ghế kế; câu trống / đang bận bị từ chối', async t => {
  let first = true;
  const { m, store } = setup(t, { call: async () => { if (first) { first = false; throw new Error('nhân chết'); } return 'ok'; } });
  const [, r] = await m.post({ text: 'hỏi' });
  assert.equal(r.replies[0].error, true);
  assert.match(r.replies[0].text, /nhân chết/);
  assert.equal(r.replies[1].text, 'ok');
  assert.equal((await m.post({ text: '  ' }))[0], 400);
  // bận
  let release; const gate = new Promise(r => { release = r; });
  const { m: m2 } = setup(t, { call: async () => { await gate; return 'x'; } });
  const p = m2.post({ text: 'một' });
  await new Promise(r => setImmediate(r));
  assert.equal((await m2.post({ text: 'hai' }))[0], 409);
  release(); await p;
  // dòng JSONL hỏng cuối tệp không làm hỏng lịch sử
  appendFileSync(join(store.dir, 'meeting.jsonl'), '{"hong":');
  assert.equal(store.readJsonl('meeting').length, 3);
});

test('meeting-shell: callLocal gọi đúng 127.0.0.1:<cổng>/v1/chat/completions, bỏ <think>', async () => {
  let seen;
  const f = async (url, o) => { seen = [url, JSON.parse(o.body)]; return { status: 200, json: async () => ({ choices: [{ message: { content: '<think>nháp</think> Xin chào' } }] }) }; };
  assert.equal(await callLocal(8423, [{ role: 'user', content: 'hi' }], { fetch: f }), 'Xin chào');
  assert.equal(seen[0], 'http://127.0.0.1:8423/v1/chat/completions');
  assert.equal(seen[1].stream, false);
  await assert.rejects(callLocal(8423, [], { fetch: async () => ({ status: 500 }) }), /500/);
  await assert.rejects(callLocal(8423, [], { fetch: async () => ({ status: 200, json: async () => ({ choices: [{ message: { content: '<think>x</think>' } }] }) }) }), /trống/);
});

const LM_UP = { up: true, loaded: [], all: ['qwen3-8b', 'liquid/lfm2.5-1.2b'] };
test('meeting-shell: ghế LM Studio — đang nạp thì sẵn sàng; chưa nạp chỉ tự nạp mô hình chủ chọn khi máy chưa nạp gì; tắt / không chạy có lý do', () => {
  const st = s => s.map(x => [x.id, x.enabled]);
  assert.deepEqual(st(seatsFrom({ Mt, lm: { ...LM_UP, loaded: ['qwen3-8b'] } }).filter(x => x.kind === 'lms')), [['lms:qwen3-8b', true]]);
  const none = seatsFrom({ Mt, lm: LM_UP }).find(x => x.kind === 'lms');
  assert.deepEqual([none.enabled, /chưa chọn mô hình/.test(none.note)], [false, true]);
  assert.equal(seatsFrom({ Mt, lm: LM_UP, lmAuto: 'qwen3-8b' }).find(x => x.kind === 'lms').enabled, true);
  assert.equal(seatsFrom({ Mt, lm: LM_UP, lmAuto: 'khong-co' }).find(x => x.kind === 'lms').enabled, false);
  const busy = seatsFrom({ Mt, lm: LM_UP, lmAuto: 'qwen3-8b', loaded: [{ model: 'x', port: 1 }] }).find(x => x.kind === 'lms');
  assert.deepEqual([busy.enabled, /không nạp thêm/.test(busy.note)], [false, true], 'không nạp hai mô hình cùng lúc');
  const off = seatsFrom({ Mt, lm: { up: false, loi: 'LM Studio (:1234) không trả lời' } }).find(x => x.kind === 'lms');
  assert.deepEqual([off.enabled, off.note], [false, 'LM Studio (:1234) không trả lời']);
});

test('meeting-shell: danh sách ghế có trang_thai + ly_do + nguon; đang gọi ghế nào thì ghế đó dang_noi', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'uc-meet-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  let m, during = null;
  m = createMeeting({ Mt, store: openStore(dir), seats: async () => seatsFrom({ Mt, lm: { ...LM_UP, loaded: ['qwen3-8b'] } }),
    call: async seat => { during ??= (await m.get()).seats.find(s => s.id === seat.id).trang_thai; return 'ok'; } });
  const g = await m.get();
  assert.deepEqual(g.seats.map(s => [s.id, s.trang_thai]), [['lms:qwen3-8b', 'san_sang'], ['api:free', 'chua_goi_duoc'], ['claude', 'chua_goi_duoc']]);
  assert.ok(g.seats.every(s => s.nguon && (s.trang_thai === 'san_sang' ? s.ly_do === null : s.ly_do)));
  await m.post({ text: 'chào' });
  assert.equal(during, 'dang_noi');
});

test('meeting-shell: trò chuyện nhanh — một ghế sẵn sàng (LM Studio trước), không ghi lịch sử phòng họp; không có ghế → 503', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'uc-meet-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir), calls = [];
  const m = createMeeting({ Mt, store, seats: async () => seatsFrom({ Mt, loaded: [{ model: 'a/x', port: 1 }], hasApiKey: () => true, lm: { ...LM_UP, loaded: ['qwen3-8b'] } }),
    call: async (seat, ctx) => { calls.push([seat.id, ctx.length]); return 'câu trả lời giả'; } });
  const [c, r] = await m.quick({ text: 'mai mấy giờ học?' });
  assert.deepEqual([c, r.from, r.text], [200, 'lms:qwen3-8b', 'câu trả lời giả']);
  assert.deepEqual(calls, [['lms:qwen3-8b', 2]]);
  assert.deepEqual(store.readJsonl('meeting'), []);
  assert.equal((await m.quick({ text: '' }))[0], 400);
  const m2 = createMeeting({ Mt, store, seats: async () => seatsFrom({ Mt, lm: { up: false } }), call: async () => 'x' });
  assert.equal((await m2.quick({ text: 'x' }))[0], 503);
});

test('meeting-shell: LM Studio — đọc trạng thái nạp chỉ bằng GET, gọi chat có model đúng 127.0.0.1:1234', async () => {
  const seen = [];
  const f = async (url, o = {}) => { seen.push([url, o.method ?? 'GET', o.body ? JSON.parse(o.body).model : null]);
    return url.endsWith('/api/v0/models')
      ? { status: 200, json: async () => ({ data: [{ id: 'qwen3-8b', type: 'llm', state: 'loaded' }, { id: 'e', type: 'embeddings', state: 'loaded' }, { id: 'v', type: 'vlm', state: 'not-loaded' }] }) }
      : { status: 200, json: async () => ({ choices: [{ message: { content: '<think>x</think>chào' } }] }) }; };
  assert.deepEqual(await lmStudioState({ fetch: f }), { up: true, loaded: ['qwen3-8b'], all: ['qwen3-8b', 'v'] });
  assert.equal(await callLms('qwen3-8b', [{ role: 'user', content: 'x' }], { fetch: f }), 'chào');
  assert.deepEqual(seen, [['http://127.0.0.1:1234/api/v0/models', 'GET', null], ['http://127.0.0.1:1234/v1/chat/completions', 'POST', 'qwen3-8b']]);
  assert.equal((await lmStudioState({ fetch: async () => { throw new Error('x'); } })).up, false);
});
