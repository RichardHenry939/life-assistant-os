// Đối chiếu đi bộ với `vectors/walk.jsonl`; mọi dòng đều được kiểm, kể cả dòng bản cũ ném lỗi (`out.raises`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_WALK, WalkError, military, needNewSlot, nextAfter, slot, targetFor } from './walk.ts';
import { TzError } from '../time/py.ts';

// Gói HUST: buổi quân sự có tiêu đề bắt đầu bằng mã MIL (bản cũ ghi cứng; lõi nhận tham số).
const HUST_MIL = 'MIL';

interface Row {
  fn: string;
  in: Record<string, any>;
  now: string | null;
  out: unknown;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/walk.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

function run(r: Row): unknown {
  const i = r.in;
  switch (r.fn) {
    case 'target_for': return targetFor(i.day, i.steps_by_day, i.exam_days);
    case 'slot': return slot(i.events, i.today, i.minutes, DEFAULT_WALK, i.after ? new Date(i.after) : null);
    case 'next_after': return nextAfter(i.past, new Date(r.now as string), i.today);
    case 'need_new_slot': return needNewSlot(i.sl, new Date(r.now as string), i.app_at);
    case 'military': return military(i.events, i.today, HUST_MIL);
    default: throw new Error(`hàm lạ trong walk.jsonl: ${r.fn}`);
  }
}

test('walk.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const seen = new Map<string, number>();
  const fails: string[] = [];
  for (const [n, r] of rows.entries()) {
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    try {
      let got: unknown;
      try {
        got = run(r);
      } catch (e) {
        // Thời điểm thiếu múi giờ → lõi ném TzError (dòng vá ghi raises = 'TzError').
        if (e instanceof TzError) got = { raises: 'TzError' };
        else if (!(e instanceof WalkError)) throw e;
        else got = { raises: e.pyType };
      }
      assert.deepEqual(JSON.parse(JSON.stringify(got)), r.out);
    } catch (e) {
      const m = e instanceof Error ? e.message.split('\n').slice(0, 20).join('\n') : String(e);
      fails.push(`dòng ${n + 1} ${r.fn} (${r.note}):\n${m}`);
    }
  }
  console.log(`walk.jsonl: khớp ${rows.length - fails.length}/${rows.length} dòng, ${seen.size} hàm`);
  assert.equal(rows.length, 167, 'số dòng walk.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 5, 'phải đủ 5 hàm');
  for (const [fn, k] of seen) assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});
