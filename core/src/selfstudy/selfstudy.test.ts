// Ca tự bịa cho kế hoạch tự học; chưa có bộ ví dụ bản cũ (`study_plan.py` chưa được phép đọc).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STUDY, StudyError, foldLine, freeGaps, planStudy, targetMinutes, toIcs } from './selfstudy.ts';
import { hmToMin } from '../time/clock.ts';

const MON = '2026-11-16';
const BUSY = [
  { weekday: 0, start: '06:45', end: '09:10' },
  { weekday: 1, start: '09:20', end: '11:45' },
  { weekday: 2, start: '12:30', end: '14:55' },
];
const C = [
  { code: 'MAU101', name: 'Môn mẫu A', hoursPerWeek: 6, info: '3(2-1-0-6)' },
  { code: 'MAU102', name: 'Môn mẫu B', hoursPerWeek: 4 },
];

test('targetMinutes làm tròn 30 phút và kiểm đầu vào', () => {
  assert.equal(targetMinutes(8, 100), 480);
  assert.equal(targetMinutes(8, 75), 360);
  assert.equal(targetMinutes(5, 75), 240); // 225 phút = 7,5 nửa giờ -> làm tròn lên 8
});

test('freeGaps trừ buổi học (kèm đệm) và giờ ăn', () => {
  const g = freeGaps(MON, 0, BUSY);
  // 07:30–21:30, bận 06:35–09:20, ăn 06:30–07:30 / 12:00–13:00 / 19:00–20:00
  assert.deepEqual(g.map(([a, b]) => [a, b]), [[hmToMin('09:20'), hmToMin('12:00')], [hmToMin('13:00'), hmToMin('19:00')], [hmToMin('20:00'), hmToMin('21:30')]]);
});

test('planStudy xếp đủ, không chồng buổi học / giờ ăn / nhau, rải đều các thứ', () => {
  const p = planStudy(C, BUSY, MON, 100);
  assert.deepEqual(p.missing, []);
  assert.deepEqual(p.summary.map((s) => s.placedMin), [360, 240]);
  const days = new Set(p.blocks.map((b) => b.weekday));
  assert.equal(days.size, 7); // 10 khối, 7 thứ: mỗi thứ ít nhất một khối
  for (const w of [0, 1, 2, 3, 4, 5, 6]) {
    const free = freeGaps(`2026-11-${16 + w}`, w, BUSY);
    const bs = p.blocks.filter((b) => b.weekday === w).map((b) => [hmToMin(b.start), hmToMin(b.end)] as const);
    for (const [a, b] of bs) assert.ok(free.some(([x, y]) => x <= a && b <= y), `khối ${a}-${b} thứ ${w} nằm ngoài giờ trống`);
    const s = [...bs].sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < s.length; i++) assert.ok(s[i]![0] >= s[i - 1]![1] + DEFAULT_STUDY.gapMin);
  }
});

test('planStudy báo thiếu khi không đủ giờ trống', () => {
  const cfg = { ...DEFAULT_STUDY, days: [3], dayStart: '08:00', dayEnd: '10:00' };
  const p = planStudy([{ code: 'X', name: 'X', hoursPerWeek: 5 }], [], MON, 100, cfg);
  assert.deepEqual(p.missing, [{ code: 'X', minutes: 300 - 60 }]);
  assert.equal(p.blocks.length, 1);
});

test('planStudy pct 0 -> không có khối', () => {
  assert.deepEqual(planStudy(C, BUSY, MON, 0).blocks, []);
  assert.throws(() => planStudy(C, BUSY, MON, 120), StudyError);
});

test('toIcs: CRLF, RRULE, giờ địa phương, dòng gập ≤ 75 byte', () => {
  const p = planStudy(C, BUSY, MON, 100);
  const s = toIcs(p, { weekStart: MON, weeks: 10, stamp: new Date('2026-11-15T03:30:00Z') });
  assert.ok(s.startsWith('BEGIN:VCALENDAR\r\n') && s.endsWith('END:VCALENDAR\r\n'));
  assert.equal((s.match(/BEGIN:VEVENT/g) || []).length, p.blocks.length);
  assert.ok(s.includes('RRULE:FREQ=WEEKLY;COUNT=10'));
  assert.ok(s.includes('DTSTAMP:20261115T033000Z'));
  const b0 = p.blocks[0]!;
  assert.ok(s.includes(`DTSTART;TZID=Asia/Ho_Chi_Minh:20261116T${b0.start.replace(':', '')}00`));
  for (const line of s.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  assert.throws(() => toIcs(p, { weekStart: MON, weeks: 0, stamp: new Date(0) }), StudyError);
});

test('foldLine không cắt giữa ký tự nhiều byte', () => {
  const long = 'SUMMARY:' + 'Tự học '.repeat(20);
  const f = foldLine(long);
  assert.equal(f.split('\r\n ').join(''), long);
});
