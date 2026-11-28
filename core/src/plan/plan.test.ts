// Bản kế hoạch ngày. Không có bộ ví dụ bản cũ: ngày mẫu tự bịa.
// Kiểm: phủ kín 00:00–24:00, không chồng, không hở, đoạn kề khác nhau; màu + lý do từng phút khớp `colorNow`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type ColorInput, colorNow } from '../colors/colors.ts';
import { DEFAULT_QUIET } from '../time/quiet.ts';
import { type PlanSpan, dayPlan } from './plan.ts';

const DAY = '2026-11-18'; // thứ Tư (giờ ăn sáng ngày thường)

const SAMPLE: ColorInput = {
  events: [
    { kind: 'Class', title: 'Môn mẫu A', start: `${DAY}T09:00:00+07:00`, end: `${DAY}T10:30:00+07:00` },
    { kind: 'Exam', title: 'Môn mẫu B', start: `${DAY}T15:30:00+07:00`, end: `${DAY}T17:00:00+07:00` },
    { kind: 'Class', title: 'NGHỈ Môn mẫu C', start: `${DAY}T10:45:00+07:00`, end: `${DAY}T11:30:00+07:00` },
    { kind: 'Activity', title: 'Hoạt động mẫu', start: `${DAY}T20:00:00+07:00`, end: `${DAY}T21:00:00+07:00`, registered: true },
    // buổi học chen giờ đêm: xanh biển thắng vàng
    { kind: 'Class', title: 'Môn mẫu D', start: `${DAY}T21:30:00+07:00`, end: `${DAY}T22:30:00+07:00` },
  ],
  napFree: [['13:00', '14:30']],
  prep: [[`${DAY}T08:45:00+07:00`, `${DAY}T09:00:00+07:00`]],
  sleepUntil: null,
  walk: { red: true, slot: { start: `${DAY}T17:30:00+07:00`, end: `${DAY}T18:15:00+07:00` } },
  walkActive: null,
  camp: false,
  quiet: DEFAULT_QUIET,
};

const T0 = Date.parse(`${DAY}T00:00:00+07:00`);
const T1 = Date.parse('2026-11-19T00:00:00+07:00');

function checkCover(spans: PlanSpan[], inp: ColorInput): void {
  assert.ok(spans.length > 0);
  assert.equal(Date.parse(spans[0]!.start), T0, 'đoạn đầu bắt đầu 00:00');
  assert.equal(Date.parse(spans.at(-1)!.end), T1, 'đoạn cuối kết thúc 24:00');
  let total = 0;
  for (const [i, s] of spans.entries()) {
    const a = Date.parse(s.start);
    const b = Date.parse(s.end);
    assert.ok(a < b, `đoạn ${i} rỗng hoặc ngược`);
    total += b - a;
    const next = spans[i + 1];
    if (next) {
      assert.equal(Date.parse(next.start), b, `đoạn ${i} và ${i + 1} hở hoặc chồng`);
      assert.ok(next.color !== s.color || next.reason !== s.reason, `đoạn ${i} và ${i + 1} cùng màu, chưa gộp`);
    }
    for (let t = a; t < b; t += 60000) {
      assert.deepEqual([s.color, s.reason], colorNow(new Date(t), inp), `phút ${new Date(t).toISOString()} lệch colorNow`);
    }
  }
  assert.equal(total, 24 * 3600000, 'tổng độ dài = 24 giờ');
}

test('plan: ngày mẫu phủ kín 24 giờ, không chồng đoạn, màu khớp colorNow', () => {
  const spans = dayPlan(DAY, SAMPLE);
  checkCover(spans, SAMPLE);
  assert.deepEqual(new Set(spans.map((s) => s.color)), new Set(['white', 'blue', 'yellow', 'red', 'purple']));
  // vàng = commit, đỏ = friction, tím = remind, xanh biển / trắng = none.
  const LV = { yellow: 'commit', red: 'friction', purple: 'remind', blue: 'none', white: 'none' } as const;
  for (const s of spans) assert.equal(s.block_level, LV[s.color], `mức chặn của ${s.color}`);
  const at = (hm: string) => spans.find((s) => Date.parse(s.start) <= Date.parse(`${DAY}T${hm}:00+07:00`) && Date.parse(`${DAY}T${hm}:00+07:00`) < Date.parse(s.end));
  assert.equal(at('05:59')?.color, 'yellow');
  assert.equal(at('06:30')?.reason, 'giờ ăn sáng (06:30–07:30)');
  assert.equal(at('08:50')?.reason, 'giờ đi học (08:45–09:00)');
  assert.equal(at('09:00')?.reason, 'giờ học: Môn mẫu A (09:00–10:30)');
  assert.equal(at('11:00')?.color, 'white', 'buổi NGHỈ không xanh biển');
  assert.equal(at('13:15')?.reason, 'giờ ngủ trưa (13:00–14:30)');
  assert.equal(at('17:45')?.reason, 'giờ thể dục (17:30–18:15)');
  assert.equal(at('20:30')?.color, 'blue', 'ngoại khoá đã đăng ký tô xanh biển (câu 9, 57)');
  assert.equal(at('22:15')?.color, 'blue', 'xanh biển thắng giờ đêm');
  assert.equal(at('22:30')?.reason, 'giờ ngủ đêm (22:00–06:00)');
});

test('plan: ngày trống, Camp, có ngủ bù tối nay — vẫn phủ kín', () => {
  const inp: ColorInput = {
    events: [],
    napFree: [],
    prep: [],
    sleepUntil: `${DAY}T20:30:30+07:00`,
    walk: { red: false, slot: null },
    walkActive: null,
    camp: true,
    quiet: DEFAULT_QUIET,
  };
  const spans = dayPlan(DAY, inp);
  checkCover(spans, inp);
  // ngủ bù tới 20:30:30 → cả ngày từ 06:00 tới giờ đêm là vàng (trừ phút 20:30 có mốc lẻ giây: tính theo đầu phút)
  assert.equal(spans.find((s) => s.reason === 'ngủ bù tối nay')?.end, `${DAY}T20:31:00+07:00`);
});
