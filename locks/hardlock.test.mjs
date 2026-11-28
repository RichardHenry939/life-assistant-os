// Chạy: node --test locks/hardlock.test.mjs. Ghi vào thư mục tạm, không đụng data/locks thật.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { setHardLock, clearHardLock, HARDLOCK_FILE } from './hardlock.mjs';

const base = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.tmp', 'test-locks');
mkdirSync(base, { recursive: true });
const NOW = new Date('2026-11-27T00:00:00Z'); // 07:00 +07
const read = (d) => JSON.parse(readFileSync(join(d, HARDLOCK_FILE), 'utf8'));

test('setHardLock ghi đúng dạng, cắt ngoại lệ lạ, trần 3 giờ', () => {
  const dir = mkdtempSync(join(base, 'js-'));
  setHardLock({ until: new Date(NOW.getTime() + 9 * 3600e3), reason: 'đi học', allow: ['uc', 'claude', 'tailscale', 'uc'] }, { dir, now: NOW });
  const d = read(dir);
  assert.equal(d.on, true);
  assert.equal(d.at, '2026-11-27T07:00:00+07:00');
  assert.equal(d.until, '2026-11-27T10:00:00+07:00');
  assert.deepEqual(d.allow, ['uc', 'tailscale']);
  assert.deepEqual(readdirSync(dir), [HARDLOCK_FILE]); // không sót tệp tạm
});

test('until đã qua = gỡ; clearHardLock ghi on:false; thiếu dir thì ném', () => {
  const dir = mkdtempSync(join(base, 'js-'));
  setHardLock({ until: new Date(NOW.getTime() - 1000) }, { dir, now: NOW });
  assert.equal(read(dir).on, false);
  setHardLock({ until: '2026-11-27T07:30:00+07:00' }, { dir, now: NOW });
  assert.equal(read(dir).on, true);
  clearHardLock('tới nơi', { dir, now: NOW });
  assert.deepEqual(read(dir), { on: false, at: '2026-11-27T07:00:00+07:00', until: null, reason: 'tới nơi' });
  assert.throws(() => setHardLock({ until: NOW }));
  assert.throws(() => setHardLock({ until: 'xx' }, { dir }));
});
