// Thời điểm thiếu múi giờ → lõi báo lỗi, không ngầm coi GMT+7. Dữ liệu tự bịa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TzError, parseIso } from './py.ts';

test('parseIso: có múi giờ thì đọc được; thiếu múi giờ thì ném TzError; sai dạng thì NaN', () => {
  assert.equal(parseIso('2026-11-30T06:20:30+07:00'), Date.parse('2026-11-29T23:20:30Z'));
  assert.equal(parseIso('2026-11-30T06:20:30Z'), Date.parse('2026-11-30T06:20:30Z'));
  assert.throws(() => parseIso('2026-11-30T06:20:30'), TzError);
  assert.throws(() => parseIso('2026-11-30 06:20'), TzError);
  assert.throws(() => parseIso('2026-11-30'), TzError, 'chỉ có ngày cũng là thiếu múi giờ');
  assert.ok(Number.isNaN(parseIso('30/11/2026')));
  assert.ok(Number.isNaN(parseIso('2026-02-30T00:00:00+07:00')));
  assert.ok(Number.isNaN(parseIso(null)));
});
