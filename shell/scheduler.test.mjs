import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createScheduler } from './scheduler.mjs';
import { openStore } from './store.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });

// Đồng hồ + hẹn giờ giả: advance(ms) gọi các hẹn giờ tới hạn theo thứ tự.
function fakeClock(start = Date.UTC(2026, 10, 25, 1, 0, 0)) {
  let t = start, seq = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimer: id => { timers.delete(id); },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); t = due[1].at; due[1].fn();
        await new Promise(r => setImmediate(r));
      }
      t = end;
    },
    pending: () => timers.size,
  };
}

test('chạy lần đầu sau firstDelay rồi theo chu kỳ, ghi trạng thái vào kho', async () => {
  const c = fakeClock();
  const store = openStore(mkdtempSync(join(T, 'sch-')));
  const s = createScheduler({ ...c, store });
  let n = 0;
  s.add('dem', { everyMs: 60000, firstDelayMs: 1000, run: async () => ({ n: ++n }) });
  await c.advance(999); assert.equal(n, 0);
  await c.advance(1); assert.equal(n, 1);
  await c.advance(60000); assert.equal(n, 2);
  await c.advance(120000); assert.equal(n, 4);
  const st = store.readJson('scheduler');
  assert.equal(st.jobs.dem.runs, 4);
  assert.equal(st.jobs.dem.lastOk, true);
  assert.deepEqual(st.jobs.dem.lastResult, { n: 4 });
  s.stop(); assert.equal(c.pending(), 0);
});

test('lỗi được ghi lại, việc vẫn chạy tiếp chu kỳ sau', async () => {
  const c = fakeClock();
  const store = openStore(mkdtempSync(join(T, 'sch-')));
  const s = createScheduler({ ...c, store });
  let n = 0;
  s.add('hong', { everyMs: 1000, firstDelayMs: 0, run: async () => { n++; if (n === 1) throw new Error('hỏng thử'); return 'ok'; } });
  await c.advance(0);
  let st = store.readJson('scheduler').jobs.hong;
  assert.equal(st.lastOk, false); assert.equal(st.fails, 1); assert.match(st.lastError, /hỏng thử/);
  await c.advance(1000);
  st = store.readJson('scheduler').jobs.hong;
  assert.equal(st.lastOk, true); assert.equal(st.lastError, null); assert.equal(st.runs, 2);
  s.stop();
});

test('khoá chống chạy chồng: đang chạy thì runNow bị bỏ lượt', async () => {
  const c = fakeClock();
  const s = createScheduler({ ...c });
  let release; let n = 0;
  s.add('cham', { everyMs: 1000, firstDelayMs: 0, run: () => { n++; return new Promise(r => { release = r; }); } });
  await c.advance(0);
  assert.equal(n, 1);
  assert.deepEqual(await s.runNow('cham'), { skipped: true });
  assert.equal(s.snapshot().jobs.cham.skipped, 1);
  assert.equal(s.snapshot().jobs.cham.running, true);
  // Lượt kế chỉ được hẹn sau khi lần đang chạy xong → không có hẹn giờ nào chờ lúc này.
  assert.equal(c.pending(), 0);
  release('xong'); await new Promise(r => setImmediate(r));
  assert.equal(s.snapshot().jobs.cham.running, false);
  assert.equal(c.pending(), 1);
  s.stop();
});

test('tên trùng / thiếu tham số bị từ chối', () => {
  const s = createScheduler(fakeClock());
  s.add('a', { everyMs: 10, run: async () => {} });
  assert.throws(() => s.add('a', { everyMs: 10, run: async () => {} }), /trùng/);
  assert.throws(() => s.add('b', { everyMs: 0, run: async () => {} }), /thiếu/);
  assert.throws(() => s.runNow('khong'), /không có/);
  s.stop();
});

test('setEvery: đổi chu kỳ khi đang chạy, lần kế hẹn lại theo chu kỳ mới tính từ lần xong cuối', async () => {
  let t = 0; const timers = [];
  const s = createScheduler({ now: () => t, setTimer: (fn, d) => { const x = { fn, d }; timers.push(x); return x; }, clearTimer: x => { if (x) x.cleared = true; } });
  s.add('a', { everyMs: 60000, firstDelayMs: 0, run: () => 1 });
  await s.runNow('a');
  t = 10000;
  assert.equal(s.setEvery('a', 30000), true);
  assert.equal(timers.at(-1).d, 20000);
  assert.equal(s.snapshot().jobs.a.everyMin, 0.5);
  assert.equal(s.setEvery('a', 30000), false);
  assert.equal(s.setEvery('khong', 1000), false);
  s.stop();
});

test('running() liệt kê đúng việc đang chạy, xong thì bỏ ra', async () => {
  const c = fakeClock();
  const s = createScheduler({ ...c });
  let release;
  s.add('lau', { everyMs: 1000, firstDelayMs: 0, run: () => new Promise(r => { release = r; }) });
  s.add('nhanh', { everyMs: 1000, firstDelayMs: 5000, run: () => 1 });
  await c.advance(0);
  assert.deepEqual(s.running(), ['lau']);
  release(); await new Promise(r => setImmediate(r));
  assert.deepEqual(s.running(), []);
  s.stop();
});
