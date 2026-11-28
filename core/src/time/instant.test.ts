// MỘT hàm đọc thời điểm `instantOf` cho cả lõi; thiếu múi giờ → TzError. Dữ liệu tự bịa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TzError, instantOf } from './instant.ts';
import { offlineClasses } from '../late/late.ts';
import { colorNow } from '../colors/colors.ts';

test('instantOf: có múi giờ đọc đúng; thiếu múi giờ ném TzError; sai dạng NaN', () => {
  assert.equal(instantOf('2026-11-30T06:20:30+07:00'), Date.UTC(2026, 10, 29, 23, 20, 30));
  assert.equal(instantOf('2026-11-30T06:20:30.5-01:30'), Date.UTC(2026, 10, 30, 7, 50, 30, 500));
  assert.equal(instantOf('2026-11-30T00:00:00Z'), Date.UTC(2026, 10, 30));
  assert.throws(() => instantOf('2026-11-30T06:20:30'), TzError);
  assert.throws(() => instantOf('2026-11-30'), TzError);
  for (const bad of ['30/11/2026', 'Mon, 30 Nov 2026 06:20:30 GMT', '2026-02-30T00:00:00Z', '2026-11-30T24:00:00Z', '']) {
    assert.ok(Number.isNaN(instantOf(bad)), bad);
  }
});

test('instantOf được dùng thật: chống muộn và màu báo TzError khi thiếu múi giờ', () => {
  assert.throws(() => offlineClasses('2026-12-02', [{ kind: 'Class', start: '2026-12-02T07:00:00', title: 'X' }]), TzError);
  assert.equal(offlineClasses('2026-12-02', [{ kind: 'Class', start: '2026-12-02T07:00:00+07:00', title: 'X' }]).length, 1);
  const inp = { events: [], napFree: [], sleepUntil: '2026-12-02T23:00:00' } as unknown as Parameters<typeof colorNow>[1];
  assert.throws(() => colorNow(new Date(Date.UTC(2026, 11, 2, 8)), inp), TzError);
});

test('lõi không còn Date.parse (ngoài chú thích)', () => {
  const src = fileURLToPath(new URL('..', import.meta.url));
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') && !e.name.includes('.test') ? [join(d, e.name)] : [],
    );
  const bad: string[] = [];
  for (const f of walk(src)) {
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
        if (/\bDate\.parse\s*\(|new\s+Date\s*\(\s*['"`]/.test(code)) bad.push(`${f}:${i + 1}`);
      });
  }
  assert.deepEqual(bad, []);
});
