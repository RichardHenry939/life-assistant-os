import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGiamSat, laMayChu } from './giam-sat.mjs';

const MAY_CHU = { pid: 4242, name: 'node.exe', cmd: '"C:\\node\\node.exe" "X:\\gia\\uc\\shell\\server.mjs"' };

// healthSeq: kết quả checkHealth lần lượt (hết dãy → true). owners: hàm trả danh sách giữ cổng theo trạng thái.
function gia({ healthSeq = [], owners = () => [MAY_CHU], afterStart = { pid: 5151, name: 'node.exe', cmd: MAY_CHU.cmd } } = {}) {
  let t = 0, i = 0, killed = [], started = [], logs = [], alive = true, moi = false;
  const deps = {
    checkHealth: async () => (i < healthSeq.length ? healthSeq[i++] : true),
    findOwners: async () => (moi ? [afterStart] : alive ? owners() : []),
    killPid: async pid => { killed.push(pid); alive = false; },
    startTask: async name => { started.push(name); moi = true; },
    now: () => t,
    sleep: async ms => { t += ms; },
    log: m => logs.push(m),
  };
  return { deps, killed, started, logs, tien: ms => { t += ms; } };
}

test('laMayChu: chỉ node chạy shell\\server.mjs', () => {
  assert.ok(laMayChu(MAY_CHU));
  assert.ok(!laMayChu({ pid: 1, name: 'node.exe', cmd: 'node --test shell/server.test.mjs' }));
  assert.ok(!laMayChu({ pid: 1, name: 'python.exe', cmd: 'python X:\\shell\\server.mjs' }));
  assert.ok(!laMayChu(null));
});

test('máy chủ ổn: không đụng gì', async () => {
  const g = gia();
  const gs = createGiamSat(g.deps);
  for (let k = 0; k < 5; k++) assert.equal(await gs.tick(), 'on');
  assert.deepEqual(g.killed, []); assert.deepEqual(g.started, []);
});

test('treo 2 lần rồi ổn: không cứu, bộ đếm về 0', async () => {
  const g = gia({ healthSeq: [false, false, true, false, false, true] });
  const gs = createGiamSat(g.deps);
  const r = [];
  for (let k = 0; k < 6; k++) r.push(await gs.tick());
  assert.deepEqual(r, ['treo', 'treo', 'on', 'treo', 'treo', 'on']);
  assert.deepEqual(g.killed, []); assert.deepEqual(g.started, []);
});

test('treo 3 lần: dừng đúng PID máy chủ một lần, bật tác vụ, ghi PID cũ/mới', async () => {
  const g = gia({ healthSeq: [false, false, false] });
  const gs = createGiamSat(g.deps);
  const r = [];
  for (let k = 0; k < 4; k++) r.push(await gs.tick());
  assert.deepEqual(r, ['treo', 'treo', 'da_cuu', 'nghi']);
  assert.deepEqual(g.killed, [4242]);
  assert.deepEqual(g.started, ['UC moi - may chu']);
  assert.ok(g.logs.some(m => /PID cu 4242/.test(m)));
  assert.ok(g.logs.some(m => /PID moi 5151/.test(m)));
});

test('không tiến trình nào giữ cổng: không dừng, không bật', async () => {
  const g = gia({ healthSeq: [false, false, false], owners: () => [] });
  const gs = createGiamSat(g.deps);
  for (let k = 0; k < 2; k++) await gs.tick();
  assert.equal(await gs.tick(), 'khong_ai_giu');
  assert.deepEqual(g.killed, []); assert.deepEqual(g.started, []);
});

test('cổng do tiến trình khác giữ: không dừng', async () => {
  const g = gia({ healthSeq: [false, false, false], owners: () => [{ pid: 7, name: 'python.exe', cmd: 'python app.py' }] });
  const gs = createGiamSat(g.deps);
  for (let k = 0; k < 2; k++) await gs.tick();
  assert.equal(await gs.tick(), 'khong_phai_may_chu');
  assert.deepEqual(g.killed, []);
});

test('đang nghỉ sau lần cứu: không cứu lại dù vẫn treo; hết nghỉ mới đếm lại', async () => {
  const g = gia({ healthSeq: Array(200).fill(false) });
  const gs = createGiamSat(g.deps, { nghiMs: 5 * 60e3 });
  for (let k = 0; k < 3; k++) await gs.tick();
  assert.equal(g.killed.length, 1);
  for (let k = 0; k < 10; k++) { assert.equal(await gs.tick(), 'nghi'); g.tien(20e3); }
  assert.equal(g.killed.length, 1);
  g.tien(5 * 60e3);
  assert.equal(await gs.tick(), 'treo');
  assert.equal(g.killed.length, 1);
});
