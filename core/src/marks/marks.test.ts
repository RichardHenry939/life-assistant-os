// Đối chiếu mốc nhắc với `vectors/marks.jsonl`; mọi dòng đều được kiểm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OLD_CFG } from '../time/oldcfg.test-util.ts';
import { type DeadlineKind, MARKS, head, leftText, markAt, markDue, nightAt, nightSlots } from './marks.ts';

interface Row {
  fn: string;
  in: Record<string, any>;
  now: string | null;
  out: unknown;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/marks.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

const at = (s: string) => new Date(s);

function run(r: Row): unknown {
  const i = r.in;
  switch (r.fn) {
    case 'MARKS': return MARKS[i.kind as DeadlineKind];
    case 'mark_at': return markAt(i.marks, i.left, i.grace);
    case 'mark_due': return markDue({ due: i.due, kind: i.kind }, at(r.now as string));
    case 'night_at': return nightAt(i.day, OLD_CFG);
    case 'night_slots': return nightSlots(at(i.w), i.marks, OLD_CFG);
    case 'left': return leftText(at(i.w), at(r.now as string));
    case 'head': return head(i.name, at(i.w), i.what);
    default: throw new Error(`hàm lạ trong marks.jsonl: ${r.fn}`);
  }
}

test('marks.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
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
  console.log(`marks.jsonl: khớp ${rows.length - fails.length}/${rows.length} dòng, ${seen.size} hàm`);
  assert.equal(rows.length, 283, 'số dòng marks.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 7, 'phải đủ 7 hàm');
  // MARKS là bảng hằng 3 dòng; các hàm còn lại phải từ 30 ví dụ.
  for (const [fn, k] of seen) if (fn !== 'MARKS') assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});
