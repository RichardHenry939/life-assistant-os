import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateRamGB, canLoad, planFrame, tryAssign, frameAt, transition, tasksOf, ceilingGB, find, NIGHT_DEFAULT,
  DEFAULT_ASSIGNMENT, CEIL, BASE_GB, type Assignment,
} from './models.ts';
import { SAMPLE_CATALOG as C } from './sample.ts';

const ram = (id: string) => estimateRamGB(find(C, id)!);

test('models: mẫu có 13 mô hình, mặc định đều có trong kho', () => {
  assert.equal(C.length, 13);
  for (const id of Object.values(DEFAULT_ASSIGNMENT)) assert.ok(find(C, id), String(id));
});

test('models: ước RAM = tệp + KV 8k, khớp số ước của chủ', () => {
  assert.ok(ram('liquid/lfm2.5-1.2b') <= 1.5 && ram('liquid/lfm2.5-1.2b') > 1.25);
  assert.ok(ram('qwen3-8b') > 5.9 && ram('qwen3-8b') < 6.5);
  assert.ok(ram('qwen3-14b') > 10.4 && ram('qwen3-14b') < 10.9);
  // KV tỉ lệ thuận ngữ cảnh: 16k > 8k
  assert.ok(estimateRamGB(find(C, 'qwen3-8b')!, 16384) > ram('qwen3-8b'));
});

test('models: bảng trần', () => {
  assert.equal(ceilingGB('day', false, 0), CEIL.noAi);
  assert.equal(ceilingGB('day', true, 0), 3.5);
  assert.equal(ceilingGB('day', true, 1), 10);
  assert.equal(ceilingGB('day', true, 2), 16.5);
  assert.equal(ceilingGB('night', false, 1), 13);
  assert.equal(BASE_GB, 2);
});

test('models: mặc định — ngày ≤ 10 GB (qwen3-8b dùng chung 1 bản), đêm ≤ 13 GB chỉ 14b', () => {
  const d = planFrame(C, 'day', DEFAULT_ASSIGNMENT);
  assert.equal(d.ok, true, d.reason);
  assert.equal(d.slots.length, 2);
  assert.deepEqual(d.slots.find((s) => s.model === 'qwen3-8b')?.tasks, ['chat', 'lecture']);
  assert.ok(d.totalGB <= 10, String(d.totalGB));
  assert.equal(d.ceilingGB, 10);
  const n = planFrame(C, 'night', DEFAULT_ASSIGNMENT);
  assert.equal(n.ok, true, n.reason);
  assert.deepEqual(n.slots.map((s) => s.model), ['qwen3-14b']);
  assert.ok(n.totalGB <= 13);
});

test('models: ngày 2 mô hình khác nhau ≤ 16,5 GB (qwen3-8b + ministral-8b)', () => {
  const a: Assignment = { ...DEFAULT_ASSIGNMENT, lecture: 'ministral-3-8b-instruct-2512' };
  const p = planFrame(C, 'day', a);
  assert.equal(p.ok, true, p.reason);
  assert.equal(p.ceilingGB, 16.5);
  assert.ok(p.totalGB <= 16.5);
});

test('models: canLoad từ chối kèm lý do', () => {
  // ngày: 14b + 14b vượt 16,5
  const r = canLoad(C, 'day', ['liquid/lfm2.5-1.2b', 'qwen3-14b'], 'qwen2.5-coder-14b-instruct', 'liquid/lfm2.5-1.2b');
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /16,5 GB/);
  // ngày: slot thứ 3 thay phiên
  const r3 = canLoad(C, 'day', ['qwen3-8b', 'qwen2.5-coder-7b-instruct'], 'liquid/lfm2.5-1.2b', null);
  assert.equal(r3.ok, false);
  assert.match((r3 as { reason: string }).reason, /tối đa 2 slot/);
  // đêm: mô hình thứ hai
  const rn = canLoad(C, 'night', ['qwen3-14b'], 'qwen3-8b');
  assert.equal(rn.ok, false);
  assert.match((rn as { reason: string }).reason, /Đêm chỉ nạp 1/);
  // đêm: 35B vượt 13
  assert.equal(canLoad(C, 'night', [], 'qwen3.6-35b-a3b').ok, false);
  // nhúng, không có
  assert.match((canLoad(C, 'day', [], 'text-embedding-nomic-embed-text-v1.5') as { reason: string }).reason, /nhúng/);
  assert.match((canLoad(C, 'day', [], 'khong-co') as { reason: string }).reason, /Không có/);
  // dùng chung: nạp lại mô hình đã nạp không cộng thêm
  const s = canLoad(C, 'day', ['liquid/lfm2.5-1.2b', 'qwen3-8b'], 'qwen3-8b', 'liquid/lfm2.5-1.2b');
  assert.equal(s.ok, true);
});

test('models: đọc việc phải vừa trần lúc thường 3,5 GB', () => {
  assert.equal(canLoad(C, 'day', [], 'liquid/lfm2.5-1.2b', 'liquid/lfm2.5-1.2b').ok, true);
  const r = tryAssign(C, DEFAULT_ASSIGNMENT, 'reader', 'qwen3-8b');
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /Đọc việc: .*3,5 GB/);
});

test('models: tryAssign — vượt trần thì báo, hợp lệ thì trả bản mới, bỏ gắn được', () => {
  assert.equal(tryAssign(C, DEFAULT_ASSIGNMENT, 'chat', 'qwen3.6-35b-a3b').ok, false);
  const ok = tryAssign(C, DEFAULT_ASSIGNMENT, 'night', 'ministral-3-14b-instruct-2512');
  assert.equal(ok.ok, true);
  const none = tryAssign(C, DEFAULT_ASSIGNMENT, 'lecture', null);
  assert.equal(none.ok, true);
  if (none.ok) assert.deepEqual(planFrame(C, 'day', none.next).unassigned, ['lecture']);
});

test('models: khung ngày / đêm theo phút (giờ là tham số) + nạp / gỡ khi đổi khung', () => {
  assert.equal(frameAt(22 * 60, 22 * 60, 6 * 60), 'night');
  assert.equal(frameAt(5 * 60 + 59, 22 * 60, 6 * 60), 'night');
  assert.equal(frameAt(6 * 60, 22 * 60, 6 * 60), 'day');
  assert.equal(frameAt(12 * 60, 22 * 60, 6 * 60), 'day');
  assert.deepEqual(NIGHT_DEFAULT, { start: 22 * 60, end: 6 * 60 });
  assert.equal(frameAt(23 * 60, NIGHT_DEFAULT.start, NIGHT_DEFAULT.end), 'night');
  const day = planFrame(C, 'day', DEFAULT_ASSIGNMENT), night = planFrame(C, 'night', DEFAULT_ASSIGNMENT);
  assert.deepEqual(transition(day.slots.map((s) => s.model), night), { unload: ['liquid/lfm2.5-1.2b', 'qwen3-8b'], load: ['qwen3-14b'] });
  assert.deepEqual(transition(['qwen3-14b'], day), { unload: ['qwen3-14b'], load: ['liquid/lfm2.5-1.2b', 'qwen3-8b'] });
});

test('models: tasksOf (ĐÃ GẮN / CHƯA GẮN)', () => {
  assert.deepEqual(tasksOf(DEFAULT_ASSIGNMENT, 'qwen3-8b'), ['chat', 'lecture']);
  assert.deepEqual(tasksOf(DEFAULT_ASSIGNMENT, 'qwen3.5-9b'), []);
});
