// Giờ ăn và chế độ ngày. Không có bộ ví dụ bản cũ cho hai luật này; ca tự bịa theo đặc tả.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type DayModeRow, CAMP_HOURS_DEFAULT, checkDayMode, isCamp, isRest, modeOf } from './daymode.ts';
import { type MealConfig, DEFAULT_MEALS, mealAt, mealsOf } from './meals.ts';

// 2030-01-07 là thứ Hai; 2030-01-12 thứ Bảy; 2030-01-13 Chủ nhật.
const MON = '2030-01-07';
const SAT = '2030-01-12';
const SUN = '2030-01-13';
const at = (s: string) => new Date(`${s}+07:00`);

test('giờ ăn: ngày thường, cuối tuần, ngày Camp', () => {
  assert.deepEqual(mealsOf(MON), [
    { meal: 'breakfast', start: '06:30', end: '07:30' },
    { meal: 'lunch', start: '12:00', end: '13:00' },
    { meal: 'dinner', start: '19:00', end: '20:00' },
  ]);
  assert.deepEqual(mealsOf(SAT)[0], { meal: 'breakfast', start: '06:30', end: '08:00' });
  assert.deepEqual(mealsOf(SUN)[0], { meal: 'breakfast', start: '06:30', end: '08:00' });
  assert.deepEqual(mealsOf('2030-01-11')[0], { meal: 'breakfast', start: '06:30', end: '07:30' }); // thứ Sáu
  assert.deepEqual(mealsOf(MON, 'camp')[2], { meal: 'dinner', start: '17:30', end: '18:30' });
  assert.deepEqual(mealsOf(MON, 'rest')[2], { meal: 'dinner', start: '19:00', end: '20:00' });
});

test('giờ ăn: biên đoạn [start, end)', () => {
  assert.equal(mealAt(at('2030-01-07T06:29:59')), null);
  assert.equal(mealAt(at('2030-01-07T06:30:00')), 'breakfast');
  assert.equal(mealAt(at('2030-01-07T07:29:00')), 'breakfast');
  assert.equal(mealAt(at('2030-01-07T07:30:00')), null);
  assert.equal(mealAt(at('2030-01-12T07:45:00')), 'breakfast');
  assert.equal(mealAt(at('2030-01-07T12:59:00')), 'lunch');
  assert.equal(mealAt(at('2030-01-07T13:00:00')), null);
  assert.equal(mealAt(at('2030-01-07T18:00:00')), null);
  assert.equal(mealAt(at('2030-01-07T18:00:00'), 'camp'), 'dinner');
  assert.equal(mealAt(at('2030-01-07T19:30:00'), 'camp'), null);
  // thời điểm có múi giờ khác vẫn quy về GMT+7: 05:00Z = 12:00 GMT+7
  assert.equal(mealAt(new Date('2030-01-07T05:00:00Z')), 'lunch');
});

test('giờ ăn: người dùng đổi giờ', () => {
  const cfg: MealConfig = { ...DEFAULT_MEALS, lunch: { start: '11:30', end: '12:15' } };
  assert.equal(mealAt(at('2030-01-07T11:45:00'), 'normal', cfg), 'lunch');
  assert.equal(mealAt(at('2030-01-07T12:30:00'), 'normal', cfg), null);
  assert.equal(DEFAULT_MEALS.lunch.start, '12:00', 'đổi cài đặt không được sửa mặc định');
});

test('chế độ ngày: không có dòng = Bình thường; Camp mặc định 6 giờ', () => {
  const rows: DayModeRow[] = [
    { date: MON, mode: 'camp', hours: 8 },
    { date: SAT, mode: 'rest', hours: null },
    { date: SUN, mode: 'camp', hours: null },
  ];
  assert.deepEqual(modeOf('2030-01-08', rows), { mode: 'normal', hours: null });
  assert.deepEqual(modeOf(MON, rows), { mode: 'camp', hours: 8 });
  assert.deepEqual(modeOf(SUN, rows), { mode: 'camp', hours: CAMP_HOURS_DEFAULT });
  assert.deepEqual(modeOf(SAT, rows), { mode: 'rest', hours: null });
  assert.equal(isCamp(MON, rows), true);
  assert.equal(isRest(SAT, rows), true);
  assert.equal(isRest(MON, rows), false);
  // thời điểm: 2030-01-06T17:00Z = 07/01 00:00 GMT+7 -> thứ Hai (Camp)
  assert.equal(isCamp(new Date('2030-01-06T17:00:00Z'), rows), true);
  assert.equal(isCamp(new Date('2030-01-06T16:59:00Z'), rows), false);
});

test('chế độ ngày: đặt từ 7 ngày trước trở đi, Camp 1–14 giờ', () => {
  const today = '2030-01-10';
  assert.deepEqual(checkDayMode({ date: '2030-01-03', mode: 'rest' }, today), { date: '2030-01-03', mode: 'rest', hours: null });
  assert.throws(() => checkDayMode({ date: '2030-01-02', mode: 'rest' }, today), /từ 2030-01-03/);
  assert.deepEqual(checkDayMode({ date: '2030-02-01', mode: 'camp' }, today), { date: '2030-02-01', mode: 'camp', hours: 6 });
  assert.deepEqual(checkDayMode({ date: today, mode: 'camp', hours: 1 }, today).hours, 1);
  assert.deepEqual(checkDayMode({ date: today, mode: 'camp', hours: 14 }, today).hours, 14);
  assert.throws(() => checkDayMode({ date: today, mode: 'camp', hours: 0 }, today));
  assert.throws(() => checkDayMode({ date: today, mode: 'camp', hours: 15 }, today));
  assert.throws(() => checkDayMode({ date: today, mode: 'camp', hours: 2.5 }, today));
  assert.equal(checkDayMode({ date: today, mode: 'rest', hours: 9 }, today).hours, null);
  assert.equal(checkDayMode({ date: today, mode: 'normal', note: 'ghi chú' }, today).note, 'ghi chú');
  assert.throws(() => checkDayMode({ date: today, mode: 'nghi' as never }, today));
});
