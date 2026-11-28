// Đối chiếu chống muộn với `vectors/late.jsonl`; mọi dòng đều được kiểm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OLD_CFG } from '../time/oldcfg.test-util.ts';
import { type LateEvent, isOnline, offlineClasses, prepSpans } from './late.ts';

interface Row {
  fn: string;
  in: { c?: LateEvent; day?: string; events?: LateEvent[] };
  out: unknown;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/late.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

function run(r: Row): unknown {
  const i = r.in;
  switch (r.fn) {
    case 'online': return isOnline(i.c ?? {});
    case 'offline_classes': return offlineClasses(i.day as string, i.events ?? []);
    case 'prep_spans': return prepSpans(i.day as string, i.events ?? [], OLD_CFG);
    default: throw new Error(`hàm lạ trong late.jsonl: ${r.fn}`);
  }
}

test('late.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const seen = new Map<string, number>();
  const fails: string[] = [];
  for (const [n, r] of rows.entries()) {
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    try {
      assert.deepEqual(JSON.parse(JSON.stringify(run(r))), r.out);
    } catch (e) {
      const m = e instanceof Error ? e.message.split('\n').slice(0, 20).join('\n') : String(e);
      fails.push(`dòng ${n + 1} ${r.fn} (${r.note}):\n${m}`);
    }
  }
  console.log(`late.jsonl: ${rows.length - fails.length}/${rows.length} dòng khớp, ${seen.size} hàm`);
  assert.equal(rows.length, 116, 'số dòng late.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 3, 'phải đủ 3 hàm');
  for (const [fn, k] of seen) assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});
