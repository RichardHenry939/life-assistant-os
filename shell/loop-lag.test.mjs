import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBusy, phanLoai, dongLog, startLoopLag } from './loop-lag.mjs';

test('createBusy: begin/kết thúc, chạy chồng cùng tên đếm đúng, kết thúc hai lần không âm', () => {
  const b = createBusy();
  const e1 = b.begin('lay_mau'), e2 = b.begin('lay_mau'), e3 = b.begin('kiem');
  assert.deepEqual(b.list(), ['lay_mau', 'kiem']);
  e1(); e1();
  assert.deepEqual(b.list(), ['lay_mau', 'kiem']);
  e2(); e3();
  assert.deepEqual(b.list(), []);
});

test('createBusy.wrap: bỏ tên ra cả khi việc ném lỗi', async () => {
  const b = createBusy();
  await assert.rejects(b.wrap('x', async () => { assert.deepEqual(b.list(), ['x']); throw new Error('hong'); }));
  assert.deepEqual(b.list(), []);
});

test('phanLoai: CPU cao = JS tính nặng, CPU thấp = chờ hệ thống', () => {
  assert.equal(phanLoai({ maxMs: 3000, cpuMs: 2900, wallMs: 5000 }), 'js_tinh_nang');
  assert.equal(phanLoai({ maxMs: 3000, cpuMs: 40, wallMs: 5000 }), 'cho_he_thong');
  assert.equal(phanLoai({ maxMs: 3000, cpuMs: 40, wallMs: 0 }), 'khong_ro');
});

test('dongLog có trễ, CPU, loại và tên việc; không việc thì ghi "-"', () => {
  const s = dongLog({ maxMs: 2677.4, meanMs: 30.2, p99Ms: 2600, cpuMs: 12, wallMs: 5003, busy: ['lay_mau_ram', 'quet_tai_lieu'] });
  assert.equal(s, 'tre vong su kien max=2677ms p99=2600ms tb=30ms cpu=12ms/5003ms loai=cho_he_thong viec=lay_mau_ram+quet_tai_lieu');
  assert.match(dongLog({ maxMs: 1500, meanMs: 1, p99Ms: 1, cpuMs: 1, wallMs: 5000 }), / viec=-$/);
});

function fakeMonitor(maxNs) {
  const h = { max: 0, mean: 0, enabled: false, resets: 0, enable() { this.enabled = true; }, disable() { this.enabled = false; },
    reset() { this.resets++; this.max = 0; }, percentile: () => h.max };
  return { h, monitor: () => h, set(ns) { h.max = ns; h.mean = ns / 10; } };
}

test('startLoopLag: chỉ ghi khi vượt ngưỡng, gộp việc lúc đầu và lúc cuối khoảng đo', () => {
  const m = fakeMonitor();
  const lines = [];
  let cpuUs = 0, t = 0, busyNow = ['lay_mau_ram'];
  const lag = startLoopLag({ log: s => lines.push(s), busy: () => busyNow, thresholdMs: 1000, intervalMs: 1e9,
    monitor: m.monitor, cpu: () => ({ user: cpuUs, system: 0 }), clock: () => t });
  assert.equal(m.h.enabled, true);
  m.set(900e6); t = 5000; lag.tick();
  assert.equal(lines.length, 0);
  busyNow = ['thong_bao'];
  m.set(3000e6); cpuUs = 50e3; t = 10000; lag.tick();
  assert.equal(lines.length, 1);
  assert.match(lines[0], /max=3000ms .*cpu=50ms\/5000ms loai=cho_he_thong viec=lay_mau_ram\+thong_bao$/);
  busyNow = ['quet_tai_lieu'];
  m.set(2000e6); cpuUs = 50e3 + 4000e3; t = 15000; lag.tick();
  assert.match(lines[1], /loai=js_tinh_nang viec=thong_bao\+quet_tai_lieu$/);
  assert.equal(m.h.resets, 3);
  lag.stop();
  assert.equal(m.h.enabled, false);
});

test('startLoopLag với bộ đo thật: vòng sự kiện bị chặn 1,2 s thì ghi đúng một dòng', async () => {
  const lines = [];
  const lag = startLoopLag({ log: s => lines.push(s), busy: () => ['chan_thu'], thresholdMs: 1000, intervalMs: 1e9, resolution: 10 });
  await new Promise(r => setTimeout(r, 50));
  const t = Date.now(); while (Date.now() - t < 1200) { /* chặn vòng sự kiện có chủ đích */ }
  await new Promise(r => setTimeout(r, 30));
  lag.tick();
  lag.stop();
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /viec=chan_thu$/);
});
