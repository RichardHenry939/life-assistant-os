// Chốt: mã lõi (không phải test) không đọc đồng hồ hệ thống, không gọi mạng. tsconfig `types: []` đã chặn `node:*`;
// test này bắt `Date.now()`, `new Date()` không tham số, `fetch`, `performance.now()`.
// Đi tắt: biểu thức chính quy trên văn bản, lừa được bằng gọi gián tiếp (`const D = Date; D.now()`); lõi lớn thì thay bằng lint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const FORBIDDEN: [RegExp, string][] = [
  [/\bDate\.now\s*\(/, 'Date.now()'],
  [/new\s+Date\s*\(\s*\)/, 'new Date() không tham số'],
  [/\bfetch\s*\(/, 'fetch()'],
  [/\bperformance\.now\s*\(/, 'performance.now()'],
  [/\bXMLHttpRequest\b|\bWebSocket\b/, 'mạng'],
];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (e.name.endsWith('.ts') && !e.name.includes('.test')) out.push(p);
  }
  return out;
}

test('lõi không đọc đồng hồ hệ thống, không gọi mạng', () => {
  const files = sources(SRC);
  assert.ok(files.length > 0);
  const bad: string[] = [];
  for (const f of files) {
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, ''); // bỏ chú thích cuối dòng
      for (const [re, what] of FORBIDDEN) if (re.test(code)) bad.push(`${f}:${i + 1} ${what}`);
    });
  }
  assert.deepEqual(bad, []);
});
