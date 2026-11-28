import { test } from 'node:test';
import assert from 'node:assert/strict';
import { step, overall, nextDue, CYCLE_MS, RETRY_MS } from './health.mjs';

test('lỗi lần đầu → chờ thử lại 60 s, CHƯA báo hỏng', () => {
  const a = step(step(undefined, true, 0), false, 1000, 'timeout');
  assert.equal(a.status, 'cho_thu_lai');
  assert.equal(a.nextAt, 1000 + RETRY_MS);
  assert.equal(overall({ x: a }), 'cho_thu_lai');
});

test('lần thử lại vẫn lỗi → HỎNG', () => {
  const a = step(undefined, false, 0);
  const b = step(a, false, RETRY_MS);
  assert.equal(b.status, 'hong');
  assert.equal(b.brokenSince, RETRY_MS);
  assert.equal(b.nextAt, RETRY_MS + CYCLE_MS);
  assert.equal(overall({ x: b, y: step(undefined, true, 0) }), 'hong');
  const c = step(b, false, RETRY_MS + CYCLE_MS);
  assert.equal(c.brokenSince, RETRY_MS, 'giữ mốc hỏng đầu tiên');
});

test('lần thử lại đạt → về tốt, không bao giờ báo hỏng', () => {
  const a = step(undefined, false, 0);
  const b = step(a, true, RETRY_MS);
  assert.equal(b.status, 'tot');
  assert.equal(b.fails, 0);
  assert.equal(step(b, false, RETRY_MS + 5).status, 'cho_thu_lai', 'đếm lại từ đầu');
});

test('nextDue lấy thành phần sớm nhất', () => {
  const comps = { a: step(undefined, true, 0), b: step(undefined, false, 0) };
  assert.equal(nextDue(comps, 0), RETRY_MS);
  assert.equal(nextDue({}, 5), 5);
});
