// Ghi đè lịch NGHỈ / DỜI. Dữ liệu tự bịa (mã MAU1xx). Kiểm luật + các luật lõi đọc lịch bỏ buổi NGHỈ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TzError } from '../time/instant.ts';
import { blueOf } from '../nap/nap.ts';
import { offlineClasses } from '../late/late.ts';
import { inClass } from '../nudge/nudge.ts';
import { DEFAULT_WALK, slot } from '../walk/walk.ts';
import { colorNow } from '../colors/colors.ts';
import {
  type ClassOverride,
  type OverridableEvent,
  OverrideError,
  activeEvents,
  addOverride,
  applyOverrides,
  checkOverride,
  isCancelled,
  matches,
  removeOverrides,
} from './overrides.ts';

const D = '2026-11-18';
const at = (d: string, hm: string) => `${d}T${hm}:00+07:00`;
const EVS: OverridableEvent[] = [
  { kind: 'Class', title: 'MAU101 · Môn mẫu A · LT', start: at(D, '06:45'), end: at(D, '09:10'), location: 'P-101', notes: 'GV Mẫu' },
  { kind: 'Class', title: 'MAU102 · Môn mẫu B · BT', start: at(D, '13:00'), end: at(D, '14:30'), location: 'P-202' },
  { kind: 'Class', title: 'MAU102 · Môn mẫu B · BT', start: at(D, '15:00'), end: at(D, '16:30'), location: 'P-202' },
  { kind: 'Exam', title: 'Thi: Môn mẫu B', start: at(D, '17:00'), end: at(D, '18:00') },
  { kind: 'Class', title: 'MAU103 · Môn mẫu C', start: at('2026-11-19', '13:00'), end: at('2026-11-19', '14:30') },
];
const NGHI: ClassOverride = { id: 'o1', date: D, code: 'mau102', hm: '13:00', action: 'nghi', reason: 'GV báo nghỉ', source: 'lời chủ' };

test('ghi đè: NGHỈ giữ buổi tại chỗ, thêm nhãn + cancelled, không sửa danh sách gốc', () => {
  const before = JSON.stringify(EVS);
  const out = applyOverrides(EVS, [NGHI]);
  assert.equal(JSON.stringify(EVS), before);
  assert.equal(out.length, EVS.length);
  const e = out[1]!;
  assert.equal(e.title, 'MAU102 · Môn mẫu B · BT · ❌ NGHỈ (GV báo nghỉ)');
  assert.deepEqual(e.cancelled, { reason: 'GV báo nghỉ', source: 'lời chủ' });
  assert.equal(e.notes, 'NGHỈ: GV báo nghỉ — nguồn: lời chủ');
  assert.equal(e.start, EVS[1]!.start);
  assert.equal(out[2], EVS[2]); // khác giờ → không đụng
  assert.equal(out[3], EVS[3]); // Exam không bị ghi đè
  // áp lại vẫn vậy
  assert.deepEqual(applyOverrides(out, [NGHI]), out);
  assert.ok(isCancelled(e) && !isCancelled(out[2]!));
  assert.equal(activeEvents(out).length, EVS.length - 1);
});

test('ghi đè: không mã + không giờ = mọi buổi học trong ngày; lý do trống', () => {
  const out = applyOverrides(EVS, [{ id: 'o2', date: D, action: 'nghi' }]);
  assert.deepEqual(out.map((e) => Boolean(e.cancelled)), [true, true, true, false, false]);
  assert.equal(out[0]!.title, 'MAU101 · Môn mẫu A · LT · ❌ NGHỈ (không ghi lý do)');
  assert.equal(out[0]!.notes, 'NGHỈ: không ghi lý do · GV Mẫu');
});

test('ghi đè: DỜI giữ thời lượng, đổi phòng, ghi giờ cũ', () => {
  const o: ClassOverride = { id: 'o3', date: D, code: 'MAU101', action: 'doi', newStart: '2026-11-21T08:00+07:00', newLocation: 'P-909', reason: 'GV bận', source: 'Teams' };
  const e = applyOverrides(EVS, [o])[0]!;
  assert.equal(e.start, '2026-11-21T08:00:00+07:00');
  assert.equal(e.end, '2026-11-21T10:25:00+07:00'); // 2 giờ 25 phút như buổi gốc
  assert.equal(e.location, 'P-909');
  assert.equal(e.title, 'MAU101 · Môn mẫu A · LT · ↪ DỜI (từ 18/11 06:45)');
  assert.deepEqual(e.moved, { from: at(D, '06:45'), fromLocation: 'P-101', reason: 'GV bận', source: 'Teams' });
  // có giờ kết thúc mới; múi giờ khác vẫn quy về +07:00
  const e2 = applyOverrides(EVS, [{ ...o, newStart: '2026-11-21T01:00Z', newEnd: '2026-11-21T02:00Z', newLocation: null }])[0]!;
  assert.equal(e2.start, '2026-11-21T08:00:00+07:00');
  assert.equal(e2.end, '2026-11-21T09:00:00+07:00');
  assert.equal(e2.location, 'P-101');
  // buổi gốc thiếu giờ kết thúc → 90 phút
  const e3 = applyOverrides([{ ...EVS[0]!, end: null }], [o])[0]!;
  assert.equal(e3.end, '2026-11-21T09:30:00+07:00');
  // chỉ đổi phòng
  const e4 = applyOverrides(EVS, [{ id: 'o4', date: D, code: 'MAU101', action: 'doi', newLocation: 'P-1' }])[0]!;
  assert.equal(e4.start, EVS[0]!.start);
  assert.equal(e4.location, 'P-1');
});

test('ghi đè: kiểm dữ liệu khi thêm; thêm thay cùng id; gỡ theo id / theo ngày + mã', () => {
  assert.throws(() => checkOverride({ id: '', date: D, action: 'nghi' }), OverrideError);
  assert.throws(() => checkOverride({ id: 'x', date: '2026-02-30', action: 'nghi' }), OverrideError);
  assert.throws(() => checkOverride({ id: 'x', date: D, hm: '25:00', action: 'nghi' }), OverrideError);
  assert.throws(() => checkOverride({ id: 'x', date: D, action: 'huy' as never }), OverrideError);
  assert.throws(() => checkOverride({ id: 'x', date: D, action: 'doi' }), OverrideError);
  assert.throws(() => checkOverride({ id: 'x', date: D, action: 'doi', newStart: '2026-11-21T08:00' }), TzError);
  assert.throws(() => checkOverride({ id: 'x', date: D, action: 'doi', newStart: '2026-11-21T08:00+07:00', newEnd: '2026-11-21T07:00+07:00' }), OverrideError);
  let items = addOverride([], NGHI);
  items = addOverride(items, { ...NGHI, reason: 'sửa lý do' });
  assert.equal(items.length, 1);
  assert.equal(items[0]!.reason, 'sửa lý do');
  items = addOverride(items, { id: 'o9', date: '2026-11-19', code: 'MAU103', action: 'nghi' });
  const [k1, g1] = removeOverrides(items, { ids: ['o1'] });
  assert.deepEqual([k1.map((x) => x.id), g1.map((x) => x.id)], [['o9'], ['o1']]);
  const [k2, g2] = removeOverrides(items, { date: '2026-11-19', code: 'mau103' });
  assert.deepEqual([k2.map((x) => x.id), g2.map((x) => x.id)], [['o1'], ['o9']]);
  // gỡ hết → lịch về như cũ
  assert.deepEqual(applyOverrides(EVS, k2.filter((x) => x.id !== 'o1')), EVS);
});

test('ghi đè: xem trước chỉ trả buổi chưa có ghi đè', () => {
  assert.equal(matches(EVS, D, 'MAU102').length, 2);
  assert.equal(matches(applyOverrides(EVS, [NGHI]), D, 'MAU102').length, 1);
  assert.equal(matches(EVS, D, null, '06:45').length, 1);
});

test('ghi đè: các luật lõi đọc lịch bỏ buổi NGHỈ (nap, late, nudge, walk, colors)', () => {
  const out = applyOverrides(EVS, [NGHI]);
  // nap: buổi 13:00 không còn chen vào giờ ngủ trưa
  assert.deepEqual(blueOf(D, EVS as never).map((b) => b[0]), ['06:45', '13:00', '15:00', '17:00']);
  assert.deepEqual(blueOf(D, out as never).map((b) => b[0]), ['06:45', '15:00', '17:00']);
  // late: không nhắc chuẩn bị đi học buổi nghỉ
  assert.equal(offlineClasses(D, EVS as never).length, 3);
  assert.equal(offlineClasses(D, out as never).length, 2);
  // nudge: giờ buổi nghỉ không tính là đang học
  const t = new Date(at(D, '13:30'));
  assert.equal(inClass(EVS as never, t), true);
  assert.equal(inClass(out as never, t), false);
  // walk: giờ buổi nghỉ đặt được khung đi bộ
  const cfg = { ...DEFAULT_WALK, windows: [[13, 14.5]] as const };
  assert.equal(slot(EVS as never, D, 30, cfg).indoor, true);
  assert.equal(slot(out as never, D, 30, cfg).start, '2026-11-18T13:00+07:00');
  // colors: 13:30 hết xanh biển
  const inp = { napFree: [], prep: [], sleepUntil: null, walk: { red: false, slot: null }, walkActive: null, camp: false };
  assert.equal(colorNow(t, { ...inp, events: EVS as never })[0], 'blue');
  assert.notEqual(colorNow(t, { ...inp, events: out as never })[0], 'blue');
});
