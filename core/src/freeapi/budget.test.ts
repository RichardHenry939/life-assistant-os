// Ngân sách tầng API miễn phí / tra web. Không mạng, giờ là tham số.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_BUDGET as G, SEARCH_BUDGET, freshUsage, normalize, decide, record, recordDeferred, rateLimited, summary, priorityOf,
  type BudgetConfig,
} from './budget.ts';

const T0 = Date.UTC(2026, 10, 25, 4, 0, 0);
const F = 'gemini-3.5-flash', L = 'gemini-3.5-flash-lite';
const small: BudgetConfig = { ...G, perPeriod: { [F]: 10, [L]: 10 }, perMinute: { [F]: 3, [L]: 3 } };

test('freeapi: kho trống → gọi được model xin, không dự phòng', () => {
  assert.deepEqual(decide(freshUsage('2026-11-24'), G, F, 'chat', T0), { ok: true, model: F, fallbackFrom: null });
});

test('freeapi: trần phút tính tại máy → đổi sang dự phòng; cả hai đầy → từ chối kèm thời gian chờ', () => {
  let u = freshUsage('p');
  for (let i = 0; i < 3; i++) u = record(u, F, T0 + i * 1000, { ok: true });
  assert.deepEqual(decide(u, small, F, 'chat', T0 + 3000), { ok: true, model: L, fallbackFrom: F });
  for (let i = 0; i < 3; i++) u = record(u, L, T0 + i * 1000, { ok: true });
  const v = decide(u, small, F, 'chat', T0 + 3000);
  assert.equal(v.ok, false);
  if (!v.ok) { assert.match(v.reason, /1 phút/); assert.equal(v.retryAfterMs, 57000); }
  // qua 60 s thì cửa sổ trôi
  assert.equal(decide(u, small, F, 'chat', T0 + 61000).ok, true);
});

test('freeapi: tới softRatio thì hoãn việc ưu tiên thấp, chat vẫn qua; hết trần thì chat cũng dừng', () => {
  let u = freshUsage('p');
  const noFb: BudgetConfig = { ...small, fallback: {}, perMinute: { [F]: 100 } };
  for (let i = 0; i < 8; i++) u = record(u, F, T0 + i * 1000, { ok: true });
  const lec = decide(u, noFb, F, 'lecture', T0 + 9000);
  assert.equal(lec.ok, false);
  if (!lec.ok) assert.match(lec.reason, /hoãn việc ưu tiên thấp/);
  assert.equal(decide(u, noFb, F, 'chat', T0 + 9000).ok, true);
  u = record(record(u, F, T0 + 9000, { ok: true }), F, T0 + 9500, { ok: false });
  const c = decide(u, noFb, F, 'chat', T0 + 10000);
  assert.equal(c.ok, false);
  if (!c.ok) { assert.match(c.reason, /hết 10 request/); assert.equal(c.retryAfterMs, null); }
});

test('freeapi: 429 quota kỳ → hết quota tới kỳ sau; 429 quota phút → nghỉ theo thời gian báo', () => {
  let u = rateLimited(freshUsage('2026-11-24'), F, T0, 'period');
  assert.deepEqual(decide(u, G, F, 'chat', T0), { ok: true, model: L, fallbackFrom: F });
  u = rateLimited(u, L, T0, 'minute', 30000);
  const v = decide(u, G, F, 'chat', T0 + 1000);
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.retryAfterMs, 29000);
  assert.equal(decide(u, G, F, 'chat', T0 + 31000).ok, true);
  // sang kỳ mới: normalize về 0
  const n = normalize(JSON.parse(JSON.stringify(u)), '2026-11-25');
  assert.deepEqual(n, freshUsage('2026-11-25'));
});

test('freeapi: normalize bỏ trường hỏng, giữ số hợp lệ cùng kỳ', () => {
  const n = normalize({ period: 'p', models: { [F]: { requests: 5, errors: -1, recent: [1, 'x', 2], exhausted: 'yes' }, bad: null } }, 'p');
  assert.equal(n.models[F]!.requests, 5);
  assert.equal(n.models[F]!.errors, 0);
  assert.deepEqual(n.models[F]!.recent, [1, 2]);
  assert.equal(n.models[F]!.exhausted, false);
  assert.equal(n.models['bad']!.requests, 0);
  assert.deepEqual(normalize(null, 'p'), freshUsage('p'));
  assert.deepEqual(normalize('rác', 'p'), freshUsage('p'));
});

test('freeapi: record không sửa bản cũ; đếm token, lỗi, hoãn; summary đúng trạng thái', () => {
  const a = freshUsage('p');
  const b = record(a, F, T0, { ok: true, promptTokens: 100, outputTokens: 20 });
  assert.deepEqual(a, freshUsage('p'));
  const c = recordDeferred(record(b, F, T0 + 1, { ok: false }), F);
  assert.deepEqual([c.models[F]!.requests, c.models[F]!.errors, c.models[F]!.promptTokens, c.models[F]!.outputTokens, c.models[F]!.deferred], [2, 1, 100, 20, 1]);
  const s = summary(rateLimited(c, L, T0, 'minute'), G, T0 + 1000, [F, L]);
  assert.deepEqual(s.map((x) => [x.model, x.requests, x.limit, x.state]), [[F, 2, 250, 'san_sang'], [L, 0, 1000, 'nghi']]);
  assert.equal(s[0]!.usedPct, 0.8);
  assert.equal(summary(rateLimited(c, F, T0, 'period'), G, T0)[0]!.state, 'het_quota');
});

test('freeapi: ưu tiên theo đường gọi; tra web có trần tháng riêng', () => {
  assert.equal(priorityOf(G, 'chat'), 1);
  assert.equal(priorityOf(G, 'la'), 3);
  let u = freshUsage('2026-11');
  for (let i = 0; i < 20; i++) u = record(u, 'brave', T0 + i, { ok: true });
  assert.equal(decide(u, SEARCH_BUDGET, 'brave', 'chat', T0 + 100).ok, false);
  assert.equal(decide(u, SEARCH_BUDGET, 'brave', 'chat', T0 + 61000).ok, true);
});
