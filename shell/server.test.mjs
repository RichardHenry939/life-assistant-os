import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync } from 'node:fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
process.env.UC_DATA_DIR = mkdtempSync(join(T, 'srv-'));
const { resolveUi } = await import('./server.mjs');
const UI = join(ROOT, 'ui');

test('đường dẫn ui hợp lệ', () => {
  assert.equal(resolveUi('/', UI), join(UI, 'index.html'));
  assert.equal(resolveUi('/nav.js', UI), join(UI, 'nav.js'));
  assert.equal(resolveUi('/lib/index.js', UI), join(UI, 'lib', 'index.js'));
});

test('chặn đi ngược thư mục, cả dạng mã hoá', () => {
  for (const bad of ['/../AGENTS.md', '/%2e%2e/AGENTS.md', '/%2E%2E%2FAGENTS.md', '/lib/../../AGENTS.md',
    '/..%5cAGENTS.md', '/%5c..%5cAGENTS.md', '/a%00b', '/%E0%A4%A', '/..']) {
    assert.equal(resolveUi(bad, UI), null, bad);
  }
});
