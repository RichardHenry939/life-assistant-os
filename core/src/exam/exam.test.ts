// Đối chiếu ôn thi với bộ ví dụ bản cũ `vectors/exam.jsonl`; mọi dòng đều được kiểm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type ExamEvent, type ExemptRule, examToday, exempt, review, subject, upcoming } from './exam.ts';
import { hustCounts } from './hust.test-util.ts';

// Luật của gói HUST lúc sinh ví dụ; đặt ở test vì lõi không được ghi cứng mã / tên môn.
// Nguồn: exam_watch.EXEMPT_CODE / EXEMPT_NAME; exam_focus.DEPTS ở hust.test-util.ts.
const HUST_EXEMPT: ExemptRule = {
  code: /^(PE|MIL)\d/i,
  name: /quốc phòng|gdqp|an ninh|thể dục|thể chất|tdtt/iu,
};

interface Row {
  fn: string;
  in: Record<string, any>;
  out: unknown;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/exam.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

function run(r: Row): unknown {
  const i = r.in;
  switch (r.fn) {
    case 'upcoming': return upcoming(i.today, i.evs, hustCounts);
    case 'exam_today': return examToday(i.today, i.evs, hustCounts);
    case 'subject': return subject(i.today, i.evs, hustCounts);
    case 'exempt': return exempt(i.e, HUST_EXEMPT);
    case 'review': return review(i.today, i.fami_exam_events, HUST_EXEMPT);
    default: throw new Error(`hàm lạ trong exam.jsonl: ${r.fn}`);
  }
}

test('exam.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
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
  console.log(`exam.jsonl: khớp ${rows.length - fails.length}/${rows.length} dòng, ${seen.size} hàm`);
  assert.equal(rows.length, 175, 'số dòng exam.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 5, 'phải đủ 5 hàm');
  for (const [fn, k] of seen) assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});

test('exam: không có luật gói thì không miễn môn nào, mọi môn đều tính', () => {
  const e: ExamEvent = { title: 'Thi: Môn mẫu', notes: 'AB1000 · lớp mẫu', start: '2030-01-03T08:00:00+07:00' };
  assert.equal(exempt(e), false);
  assert.equal(upcoming('2030-01-01', [e]).length, 1);
});
