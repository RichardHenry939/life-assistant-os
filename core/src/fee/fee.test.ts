import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkUnitPrice, PRICE_MIN, PRICE_STEP } from './fee.ts';

test('fee: giá đơn vị là số nguyên, ≥ PRICE_MIN, ≤ PRICE_MAX, bội của PRICE_STEP', () => {
  assert.equal(PRICE_MIN, 50_000);
  assert.equal(PRICE_STEP, 1_000);
  assert.deepEqual(checkUnitPrice('650000'), [true, 650000]);
  assert.deepEqual(checkUnitPrice(' 50000 '), [true, 50000]);
  assert.equal(checkUnitPrice('')[0], false);
  assert.equal(checkUnitPrice('49000')[0], false);
  assert.equal(checkUnitPrice('650500')[0], false);
  assert.equal(checkUnitPrice('650000.5')[0], false);
  assert.equal(checkUnitPrice('6e5')[0], false);
  assert.equal(checkUnitPrice('20000000')[0], false);
  assert.equal(checkUnitPrice('abc')[0], false);
});
