import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkProfile, checkSteps, derived, planWorkout, stepsToday, type Exercise } from './fitness.ts';

test('fitness: số bước nhập tay phải là số nguyên 0..100000', () => {
  assert.deepEqual(checkSteps('8500'), [true, 8500]);
  assert.deepEqual(checkSteps(' 0 '), [true, 0]);
  assert.equal(checkSteps('')[0], false);
  assert.equal(checkSteps('-5')[0], false);
  assert.equal(checkSteps('12.5')[0], false);
  assert.equal(checkSteps('100001')[0], false);
  assert.equal(checkSteps('abc')[0], false);
});

test('fitness: bước cả ngày = số lớn nhất trong các nguồn có số', () => {
  assert.equal(stepsToday([6420, 8500, null]), 8500);
  assert.equal(stepsToday([6420, undefined]), 6420);
  assert.equal(stepsToday([null, undefined]), null);
});

test('fitness: số đo — cân nặng, chiều cao bắt buộc; mỡ, cơ, thể trạng tuỳ chọn; ngoài khoảng báo lỗi', () => {
  const [ok, p] = checkProfile({ weight_kg: '60', height_cm: '170', fat_pct: '', muscle_kg: '', type: '' });
  assert.equal(ok, true);
  assert.deepEqual(p, { weight_kg: 60, height_cm: 170, fat_pct: null, muscle_kg: null, type: '' });
  assert.equal(checkProfile({ weight_kg: '', height_cm: '170' })[0], false);
  assert.equal(checkProfile({ weight_kg: '60', height_cm: '40' })[0], false);
  assert.equal(checkProfile({ weight_kg: '60', height_cm: '170', fat_pct: '80' })[0], false);
  assert.equal(checkProfile({ weight_kg: '60', height_cm: '170', type: 'x'.repeat(41) })[0], false);
});

test('fitness: chỉ số suy ra (BMI, kg mỡ, bước chân ~0,415 × chiều cao)', () => {
  const d = derived({ weight_kg: 81, height_cm: 180, fat_pct: 22, muscle_kg: null, type: '' });
  assert.equal(d.bmi, 25);
  assert.equal(d.fat_kg, 17.8);
  assert.equal(d.stride_m, 0.75);
  assert.equal(d.steps_per_km, 1339);
  assert.equal(derived({ weight_kg: 60, height_cm: 170, fat_pct: null, muscle_kg: null, type: '' }).fat_kg, null);
});

const CAT: Exercise[] = [
  { name: 'Khởi động mẫu', part: 'warmup', min: 3, goals: ['giam', 'tang', 'deu'] },
  { name: 'Nhẹ khớp mẫu', part: 'main', min: 4, goals: ['giam', 'deu'] },
  { name: 'Sức cơ mẫu', part: 'main', min: 4, goals: ['tang', 'deu'] },
  { name: 'Bật nhảy mẫu', part: 'main', min: 4, goals: ['deu'] },
  { name: 'Dài mẫu', part: 'main', min: 9, goals: ['giam', 'tang', 'deu'] },
  { name: 'Giãn cơ mẫu', part: 'cooldown', min: 3, goals: ['giam', 'tang', 'deu'] },
];

test('fitness: lập bài — chọn hướng theo BMI / % mỡ, không quá trần phút, mục không vừa vào danh sách bỏ', () => {
  const base = { muscle_kg: null, type: '' };
  const heavy = planWorkout({ ...base, weight_kg: 80, height_cm: 170, fat_pct: 30 }, 20, CAT);
  assert.equal(heavy.goal, 'giam');
  assert.deepEqual(heavy.main.map((x) => x.name), ['Nhẹ khớp mẫu', 'Dài mẫu']);
  assert.equal(heavy.total_min, 19);
  const thin = planWorkout({ ...base, weight_kg: 50, height_cm: 175, fat_pct: null }, 20, CAT);
  assert.equal(thin.goal, 'tang');
  assert.deepEqual(thin.main.map((x) => x.name), ['Sức cơ mẫu', 'Dài mẫu']);
  const even = planWorkout({ ...base, weight_kg: 65, height_cm: 172, fat_pct: 15 }, 20, CAT);
  assert.equal(even.goal, 'deu');
  assert.deepEqual(even.main.map((x) => x.name), ['Nhẹ khớp mẫu', 'Sức cơ mẫu', 'Bật nhảy mẫu']);
  assert.deepEqual(even.dropped, ['Dài mẫu']);
  assert.ok(even.total_min <= 20);
  assert.deepEqual(even.warmup.map((x) => x.name), ['Khởi động mẫu']);
  assert.deepEqual(even.cooldown.map((x) => x.name), ['Giãn cơ mẫu']);
  // Trần quá nhỏ: không đủ khởi động + giãn cơ thì vẫn không vượt trần.
  const tiny = planWorkout({ ...base, weight_kg: 65, height_cm: 172, fat_pct: 15 }, 5, CAT);
  assert.ok(tiny.total_min <= 5);
});
