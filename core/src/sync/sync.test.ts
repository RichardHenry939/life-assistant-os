// Ca cụ thể của luật gộp. Dữ liệu tự bịa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clockSuspect,
  compare,
  decode,
  encode,
  receive,
  tick,
  zero,
} from './hlc.ts';
import { compactTombstones, fromOps, liveRows, mergeStates, missingOps, serialize, applyOp, emptyState } from './merge.ts';
import { REVOKE_WRITE_MAX, balance, funBlockedByBalance, mayStartFocus, walletView, writeRevokes, type LedgerRow } from './reconcile.ts';
import { sourceRowId } from './tables.ts';
import { Device, MIN, T0, fakeBlocks, iso } from './testkit.test-util.ts';

test('hlc: mã hoá giữ thứ tự, giải mã ngược lại', () => {
  const a = { wall: 5, count: 2, device: 'A' };
  const b = { wall: 5, count: 10, device: 'A' };
  const c = { wall: 6, count: 0, device: 'A' };
  assert.equal(compare(a, b), -1);
  assert.ok(encode(a) < encode(b) && encode(b) < encode(c));
  assert.deepEqual(decode(encode(b)), b);
  assert.throws(() => decode('xx'));
  assert.throws(() => encode({ wall: 1, count: 0, device: 'a:b' }));
});

test('hlc: đồng hồ máy chạy lùi vẫn cho nhãn tăng; nhận nhãn từ máy khác thì vượt nó', () => {
  let h = tick(zero('A'), 1000);
  const h2 = tick(h, 500); // đồng hồ thực lùi
  assert.equal(compare(h, h2), -1);
  h = receive(h2, { wall: 9000, count: 3, device: 'B' }, 800);
  assert.equal(h.wall, 9000);
  assert.equal(h.count, 4);
  assert.equal(h.device, 'A');
});

test('hlc: lệch quá 2 phút là đáng ngờ, đúng 2 phút thì không', () => {
  assert.equal(clockSuspect(T0 + 2 * MIN, T0), false);
  assert.equal(clockSuspect(T0 + 2 * MIN + 1, T0), true);
  assert.equal(clockSuspect(T0 - 3 * MIN, T0), true);
});

test('một dòng mỗi khoá: HLC lớn hơn thắng theo từng dòng, gộp hai thứ tự bằng nhau', () => {
  const A = new Device('A');
  const B = new Device('B');
  const a1 = A.put(T0, 'settings', 'sleep', { value: '23:00' });
  const a2 = A.put(T0, 'settings', 'wake', { value: '06:00' });
  const b1 = B.put(T0 + 1000, 'settings', 'sleep', { value: '22:30' }); // sau hơn a1
  const sa = fromOps([a1, a2]);
  const sb = fromOps([b1]);
  const ab = mergeStates(sa, sb);
  const ba = mergeStates(sb, sa);
  assert.equal(serialize(ab), serialize(ba));
  const rows = Object.fromEntries(liveRows(ab, 'settings').map((r) => [r.id, r.data['value']]));
  assert.deepEqual(rows, { sleep: '22:30', wake: '06:00' });
});

test('hạn: A đánh dấu xong, B bỏ đánh dấu sau → B thắng; điểm ví không cộng đôi, revoke trỏ đúng dòng', () => {
  const A = new Device('A');
  const B = new Device('B');
  const dl = sourceRowId('pack-demo', 'hw-1');
  const base = A.put(T0, 'deadlines', dl, { name: 'Bài mẫu', status: 'open', source: 'pack-demo' });
  const doneA = A.put(T0 + MIN, 'deadlines', dl, { name: 'Bài mẫu', status: 'done', source: 'pack-demo' });
  const credA = A.put(T0 + MIN, 'ledger', `d:${dl}:1`, { at: iso(T0 + MIN), kind: 'deadline', min: 15, ref: dl, note: '', device: 'A' });
  // B cũng thấy xong (cùng lần 1) lúc mất mạng → cùng id dòng sổ.
  const doneB = B.put(T0 + 2 * MIN, 'deadlines', dl, { name: 'Bài mẫu', status: 'done', source: 'pack-demo' });
  const credB = B.put(T0 + 2 * MIN, 'ledger', `d:${dl}:1`, { at: iso(T0 + 2 * MIN), kind: 'deadline', min: 15, ref: dl, note: '', device: 'B' });
  const undoB = B.put(T0 + 3 * MIN, 'deadlines', dl, { name: 'Bài mẫu', status: 'open', source: 'pack-demo' });
  const revB = B.put(T0 + 3 * MIN, 'ledger', `r:d:${dl}:1`, { at: iso(T0 + 3 * MIN), kind: 'revoke', min: 15, ref: `d:${dl}:1`, note: '', device: 'B' });
  const sa = fromOps([base, doneA, credA]);
  const sb = fromOps([doneB, credB, undoB, revB]);
  const ab = mergeStates(sa, sb);
  assert.equal(serialize(ab), serialize(mergeStates(sb, sa)));
  assert.equal(liveRows(ab, 'deadlines')[0]!.data['status'], 'open');
  const v = walletView(ab, fakeBlocks);
  assert.equal(v.ledger.filter((r) => r.kind === 'deadline').length, 1); // không cộng đôi
  assert.equal(v.balance, 0);
});

test('hai máy cùng tập trung lúc mất mạng: phiên trước giữ, phiên sau bị cắt, dòng khối thừa bị revoke', () => {
  const A = new Device('A');
  const B = new Device('B');
  const sess = (dev: Device, id: string, start: number, end: number) =>
    dev.put(end, 'sessions', id, {
      type: 'focus', start: iso(start), end: iso(end), total: (end - start) / MIN,
      subject: '', focus_min: (end - start) / MIN, blocks: Math.floor((end - start) / MIN / 30),
      pauses: [], cut: 0, day_flag: false, device: dev.id, clock_suspect: false,
    });
  const block = (dev: Device, sid: string, k: number, at: number) =>
    dev.put(at, 'ledger', `f:${sid}:${k}`, { at: iso(at), kind: 'focus', min: 5, ref: sid, note: '', device: dev.id });
  // A: 08:00–10:00 (4 khối); B: 09:00–10:30 (3 khối) → chồng 60 phút → B còn 30 phút = 1 khối.
  const opsA = [sess(A, 'sA', T0, T0 + 120 * MIN), ...[1, 2, 3, 4].map((k) => block(A, 'sA', k, T0 + k * 30 * MIN))];
  const opsB = [sess(B, 'sB', T0 + 60 * MIN, T0 + 150 * MIN), ...[1, 2, 3].map((k) => block(B, 'sB', k, T0 + (60 + k * 30) * MIN))];
  const ab = mergeStates(fromOps(opsA), fromOps(opsB));
  const ba = mergeStates(fromOps(opsB), fromOps(opsA));
  assert.equal(serialize(ab), serialize(ba));
  const v = walletView(ab, fakeBlocks);
  const sB = v.sessions.find((s) => s.id === 'sB')!;
  assert.equal(sB.cut, 60);
  assert.equal(sB.focus_min, 30);
  assert.equal(sB.blocks, 1);
  assert.equal(v.sessions.find((s) => s.id === 'sA')!.cut, 0);
  assert.deepEqual(v.ledger.filter((r) => r.kind === 'revoke').map((r) => r.ref), ['f:sB:2', 'f:sB:3']);
  assert.equal(v.balance, 4 * 5 + 1 * 5);
  assert.deepEqual(walletView(ba, fakeBlocks), v);
});

test('câu 20: dòng thu hồi được GHI vào sổ sau khi gộp; hai máy cùng ghi vẫn ra một dòng; có trần mỗi lần ghi', () => {
  const A = new Device('A');
  const B = new Device('B');
  const sess = (dev: Device, id: string, start: number, end: number) =>
    dev.put(end, 'sessions', id, {
      type: 'focus', start: iso(start), end: iso(end), total: (end - start) / MIN,
      subject: '', focus_min: (end - start) / MIN, blocks: Math.floor((end - start) / MIN / 30),
      pauses: [], cut: 0, day_flag: false, device: dev.id, clock_suspect: false,
    });
  const block = (dev: Device, sid: string, k: number, at: number) =>
    dev.put(at, 'ledger', `f:${sid}:${k}`, { at: iso(at), kind: 'focus', min: 5, ref: sid, note: '', device: dev.id });
  const opsA = [sess(A, 'sA', T0, T0 + 120 * MIN), ...[1, 2, 3, 4].map((k) => block(A, 'sA', k, T0 + k * 30 * MIN))];
  const opsB = [sess(B, 'sB', T0 + 60 * MIN, T0 + 150 * MIN), ...[1, 2, 3].map((k) => block(B, 'sB', k, T0 + (60 + k * 30) * MIN))];
  const before = walletView(mergeStates(fromOps(opsA), fromOps(opsB)), fakeBlocks);
  const writer = (dev: Device, now: number) => (rowId: string, payload: Parameters<Device['put']>[3]) => dev.put(now, 'ledger', rowId, payload);

  // Cả hai máy gộp xong, mỗi máy tự ghi dòng thu hồi (lúc mất mạng với nhau).
  const sa = mergeStates(fromOps(opsA), fromOps(opsB));
  const sb = mergeStates(fromOps(opsB), fromOps(opsA));
  const wa = writeRevokes(sa, fakeBlocks, writer(A, T0 + 200 * MIN));
  const wb = writeRevokes(sb, fakeBlocks, writer(B, T0 + 201 * MIN));
  assert.deepEqual(wa.map((o) => o.row_id), ['r:f:sB:2', 'r:f:sB:3']);
  assert.deepEqual(wb.map((o) => o.row_id), ['r:f:sB:2', 'r:f:sB:3']);
  // Đã nằm trong sổ (bảng ledger), không chỉ suy ra lúc xem.
  assert.deepEqual(liveRows(sa, 'ledger').filter((r) => r.data['kind'] === 'revoke').map((r) => r.id), ['r:f:sB:2', 'r:f:sB:3']);
  // Ghi lại lần nữa: không thêm gì.
  assert.equal(writeRevokes(sa, fakeBlocks, writer(A, T0 + 202 * MIN)).length, 0);
  // Gộp hai máy (mỗi máy một bản dòng thu hồi): hai thứ tự bằng nhau từng byte, cùng một dòng mỗi mã, số dư không đổi.
  const ab = mergeStates(sa, sb);
  assert.equal(serialize(ab), serialize(mergeStates(sb, sa)));
  const v = walletView(ab, fakeBlocks);
  assert.equal(v.ledger.filter((r) => r.kind === 'revoke').length, 2);
  assert.equal(v.balance, before.balance);
  assert.deepEqual(v.ledger.map((r) => [r.id, r.kind, r.min, r.ref]), before.ledger.map((r) => [r.id, r.kind, r.min, r.ref]));

  // Trần: max = 1 → mỗi lần ghi một dòng; phần chưa ghi vẫn được suy ra nên số dư đúng ngay.
  const sc = mergeStates(fromOps(opsA), fromOps(opsB));
  assert.equal(writeRevokes(sc, fakeBlocks, writer(A, T0 + 200 * MIN), 1).length, 1);
  assert.equal(walletView(sc, fakeBlocks).balance, before.balance);
  assert.equal(writeRevokes(sc, fakeBlocks, writer(A, T0 + 201 * MIN), 1).length, 1);
  assert.equal(writeRevokes(sc, fakeBlocks, writer(A, T0 + 202 * MIN), 1).length, 0);
  assert.equal(REVOKE_WRITE_MAX, 200);
});

test('hai máy cùng tiêu ví lúc mất mạng: giữ cả hai dòng fun, số dư được âm, âm thì chặn giải trí mới', () => {
  const A = new Device('A');
  const B = new Device('B');
  const earn = A.put(T0, 'ledger', 'f:s0:1', { at: iso(T0), kind: 'focus', min: 5, ref: 's0', note: '', device: 'A' });
  const funA = A.put(T0 + MIN, 'ledger', 'fun-A-1', { at: iso(T0 + MIN), kind: 'fun', min: 5, ref: null, note: '', device: 'A' });
  const funB = B.put(T0 + MIN, 'ledger', 'fun-B-1', { at: iso(T0 + MIN), kind: 'fun', min: 5, ref: null, note: '', device: 'B' });
  const v = walletView(mergeStates(fromOps([earn, funA]), fromOps([earn, funB])), fakeBlocks);
  assert.equal(v.ledger.filter((r) => r.kind === 'fun').length, 2);
  assert.equal(v.balance, -5);
  assert.equal(funBlockedByBalance(v.balance), true);
  assert.equal(funBlockedByBalance(0), false);
});

test('bảng chỉ thêm: không xoá được; trùng id là một dòng', () => {
  const A = new Device('A');
  const r = A.put(T0, 'acks', 'ack-1', { target: 'x', choice: 'Đã biết', level: 1, at: iso(T0) });
  const d = A.del(T0 + 1, 'acks', 'ack-1');
  const s = fromOps([r, d, r]);
  assert.equal(liveRows(s, 'acks').length, 1);
  assert.equal(s.ops.size, 2); // dòng sổ del vẫn nằm trong sổ (để chuyển tiếp) nhưng không áp
});

test('session_state: mỗi máy một dòng, máy khác không ghi đè được; còn kết nối thì không cho phiên thứ hai', () => {
  const A = new Device('A');
  const B = new Device('B');
  const sa = A.put(T0, 'session_state', 'A', { active: { start: iso(T0) }, held: null });
  const forged = B.put(T0 + 1, 'session_state', 'A', { active: null, held: null }); // B ghi dòng của A → bỏ
  const sb = B.put(T0 + 1, 'session_state', 'B', { active: null, held: null });
  const s = fromOps([sa, forged, sb]);
  assert.deepEqual(liveRows(s, 'session_state').map((r) => r.id), ['A', 'B']);
  assert.notEqual(liveRows(s, 'session_state')[0]!.data['active'], null);
  assert.equal(mayStartFocus(s, 'B', true), false);
  assert.equal(mayStartFocus(s, 'B', false), true);
  assert.equal(mayStartFocus(s, 'A', true), true);
});

test('nguồn trường chỉ ghi dòng của chính nó; dòng tự nhập không bị nguồn đụng tới', () => {
  const A = new Device('A');
  const srcRow = sourceRowId('pack-demo', 'ev-9');
  const ok = A.put(T0, 'events', srcRow, { kind: 'class', title: 'Lớp mẫu', source: 'pack-demo', status: 'active' });
  const wrongSrc = A.put(T0 + 1, 'events', srcRow, { kind: 'class', title: 'Ghi đè', source: 'pack-khac', status: 'active' });
  const manual = A.put(T0 + 2, 'events', 'MANUAL01', { kind: 'personal', title: 'Việc riêng', source: 'manual', status: 'active' });
  const srcOverManual = A.put(T0 + 3, 'events', 'MANUAL01', { kind: 'personal', title: 'Nguồn đè', source: 'pack-demo', status: 'active' });
  const s = fromOps([ok, wrongSrc, manual, srcOverManual]);
  const t = Object.fromEntries(liveRows(s, 'events').map((r) => [r.id, r.data['title']]));
  assert.deepEqual(t, { MANUAL01: 'Việc riêng', [srcRow]: 'Lớp mẫu' });
  assert.throws(() => sourceRowId('manual', 'x'));
});

test('xoá: thành dấu xoá (không mất dòng sổ); put sau hơn làm sống lại; dọn sau 90 ngày', () => {
  const A = new Device('A');
  const p = A.put(T0, 'day_modes', '2026-11-14', { mode: 'camp', hours: 6, note: '' });
  const d = A.del(T0 + MIN, 'day_modes', '2026-11-14');
  const s = fromOps([d, p]); // tới ngược thứ tự
  assert.equal(liveRows(s, 'day_modes').length, 0);
  assert.equal(s.tables.get('day_modes')!.get('2026-11-14')!.deleted, true);
  assert.equal(compactTombstones(s, T0 + 89 * 24 * 3600_000).ops.size, 2);
  assert.equal(compactTombstones(s, T0 + 91 * 24 * 3600_000).ops.size, 0);
  const p2 = A.put(T0 + 2 * MIN, 'day_modes', '2026-11-14', { mode: 'rest', hours: 0, note: '' });
  assert.equal(liveRows(fromOps([p, d, p2]), 'day_modes')[0]!.data['mode'], 'rest');
});

test('dòng sổ phiên bản lạ và bảng không đồng bộ: giữ trong sổ / không áp', () => {
  const A = new Device('A');
  const future = { ...A.put(T0, 'settings', 'x', { value: 1 }), v: 2 };
  const local = A.put(T0 + 1, 'plan_cache', '2026-11-14', { spans: [] });
  const s = fromOps([future, local]);
  assert.equal(s.ops.size, 2);
  assert.equal(liveRows(s, 'settings').length, 0);
  assert.equal(liveRows(s, 'plan_cache').length, 0);
});

test('sổ: trùng op_id khác nội dung là lỗi; missingOps trả đúng phần thiếu theo thứ tự hlc', () => {
  const A = new Device('A');
  const o1 = A.put(T0, 'settings', 'a', { value: 1 });
  const o2 = A.put(T0, 'settings', 'b', { value: 2 });
  const s = emptyState();
  applyOp(s, o2);
  applyOp(s, o1);
  assert.throws(() => applyOp(s, { ...o1, payload: { value: 9 } }));
  assert.deepEqual(missingOps(s, new Set([o2.op_id])).map((o) => o.op_id), [o1.op_id]);
  assert.deepEqual(missingOps(s, new Set()).map((o) => o.op_id), [o1.op_id, o2.op_id]);
  assert.throws(() => applyOp(s, { ...o1, op_id: 'x', device: 'B' })); // hlc không thuộc máy B
});

test('số dư: revoke trỏ tới dòng chưa tới thì chưa tính; hai revoke cùng trỏ một dòng chỉ trừ một lần', () => {
  const row = (id: string, kind: LedgerRow['kind'], min: number, ref: string | null = null): LedgerRow =>
    ({ id, at: iso(T0), kind, min, ref, note: '', device: 'A' });
  assert.equal(balance([row('r:x', 'revoke', 5, 'x')]), 0);
  assert.equal(balance([row('x', 'deadline', 15), row('r:x', 'revoke', 15, 'x'), row('r2', 'revoke', 15, 'x')]), 0);
  assert.equal(balance([row('f', 'fun', 10), row('r:f', 'revoke', 10, 'f')]), 0); // thu hồi một lần giải trí = trả lại
});
