import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIRM_WORDS, REASON_MIN_WORDS, canClearRed, checkFocusDay, checkWord, ddmmyy, pickWord, wordCount } from './confirm.ts';

const words = (n: number): string => Array.from({ length: n }, (_, i) => `chữ${i}`).join(' ');

test('confirm: đếm chữ theo từ, không theo ký tự', () => {
  assert.equal(wordCount(''), 0);
  assert.equal(wordCount('  đau   chân  '), 2);
  assert.equal(wordCount('ốm, sốt — 38 độ'), 4);   // gạch ngang đứng riêng không tính
  assert.equal(wordCount('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 1);
});

test('confirm: tự xoá khung đỏ cần 60 chữ, mỗi ngày một lần (Q4)', () => {
  assert.equal(REASON_MIN_WORDS, 60);
  assert.deepEqual(canClearRed('2026-11-15', words(59), []), [false, 'Lý do cần ít nhất 60 chữ (mới có 59).']);
  assert.deepEqual(canClearRed('2026-11-15', words(60), []), [true, '']);
  const used = [{ date: '2026-11-15', reason: words(60) }];
  assert.equal(canClearRed('2026-11-15', words(80), used)[0], false);
  assert.deepEqual(canClearRed('2026-11-16', words(60), used), [true, '']);
});

test('confirm: từ ngẫu nhiên lấy từ bộ sinh truyền vào (Q2)', () => {
  assert.equal(pickWord(() => 0), CONFIRM_WORDS[0]);
  assert.equal(pickWord(() => 0.999999), CONFIRM_WORDS[CONFIRM_WORDS.length - 1]);
  assert.equal(pickWord(() => 0.5, ['a', 'b']), 'b');
  assert.throws(() => pickWord(() => 0, []));
  assert.ok(checkWord('xanh', ' XANH '));
  assert.ok(!checkWord('xanh', 'xanhh'));
  assert.ok(!checkWord('', ''));
});

test('confirm: ngày tập trung = DD/MM/YY + từ hai lần (Q2)', () => {
  assert.equal(ddmmyy('2026-11-15'), '15/11/26');
  assert.deepEqual(checkFocusDay('2026-11-15', '15/11/26', 'mai', 'mai', 'Mai'), [true, '']);
  assert.equal(checkFocusDay('2026-11-15', '15/11/2026', 'mai', 'mai', 'mai')[0], false);
  assert.equal(checkFocusDay('2026-11-15', '15/11/26', 'mai', 'mai', 'cam')[0], false);
  assert.equal(checkFocusDay('2026-11-15', '15/11/26', 'mai', 'hoa', 'mai')[0], false);
});
