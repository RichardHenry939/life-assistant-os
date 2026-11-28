// Đối chiếu ngày tập trung với `vectors/focusday.jsonl`; mọi dòng đều được kiểm, cả trạng thái ví sau `enforce`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OLD_CFG } from '../time/oldcfg.test-util.ts';
import { type HMSpan } from '../time/quiet.ts';
import { type WalletCtx, type WalletState } from '../wallet/wallet.ts';
import { type FdExam, type FocusDay, eligible, enforce, plan, subtract } from './focusday.ts';
import { type ExamEvent } from '../exam/exam.ts';
import { hustCounts } from '../exam/hust.test-util.ts';

interface Row {
  fn: string;
  in: { wins?: HMSpan[]; cuts?: HMSpan[]; busy?: HMSpan[]; today?: string; st?: WalletState };
  state_in: Record<string, unknown> | null;
  now: string | null;
  out: unknown;
  state_out: { st: WalletState } | null;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/focusday.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

// Dùng ĐÚNG bộ lọc của exam.test.ts; tự cắt theo '·' và so tiền tố chữ hoa sẽ lệch ở 'it3000' và 'MI'.
const hustExam = (e: FdExam): boolean => hustCounts(e as ExamEvent);

const plain = (x: unknown): unknown => (x === undefined ? null : JSON.parse(JSON.stringify(x)));

function run(r: Row): { ret: unknown; st?: WalletState } {
  const i = r.in;
  switch (r.fn) {
    case 'subtract': return { ret: subtract(i.wins ?? [], i.cuts ?? []) };
    case 'plan': return { ret: plan(i.today as string, i.busy ?? [], OLD_CFG) };
    case 'enforce': {
      if (!i.st || !r.now || !r.state_in) throw new Error('thiếu st/now/state_in');
      const st = structuredClone(i.st);
      const ctx: WalletCtx = { now: new Date(r.now), newId: () => '0000000000', signals: [], quiet: OLD_CFG };
      const ret = enforce(st, (r.state_in.focus_day as FocusDay | null) ?? null, ctx);
      return { ret, st };
    }
    case 'eligible': {
      if (!r.now || !r.state_in) throw new Error('thiếu now/state_in');
      const s = r.state_in as never as {
        events: never[];
        exams: FdExam[];
        extracurricular: null;
        focus_day: FocusDay | null;
      };
      return {
        ret: eligible({
          now: new Date(r.now),
          quiet: OLD_CFG,
          events: s.events,
          exams: s.exams,
          extracurricular: s.extracurricular,
          focusDay: s.focus_day,
          countsExam: hustExam,
        }),
      };
    }
    default: throw new Error(`hàm lạ trong focusday.jsonl: ${r.fn}`);
  }
}

test('focusday.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const seen = new Map<string, number>();
  const fails: string[] = [];
  for (const [n, r] of rows.entries()) {
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    try {
      const got = run(r);
      assert.deepEqual(plain(got.ret), r.out);
      if (r.fn === 'enforce') assert.deepEqual(plain(got.st), r.state_out?.st);
    } catch (e) {
      const m = e instanceof Error ? e.message.split('\n').slice(0, 30).join('\n') : String(e);
      fails.push(`dòng ${n + 1} ${r.fn} (${r.note}):\n${m}`);
    }
  }
  console.log(`focusday.jsonl: ${rows.length - fails.length}/${rows.length} dòng khớp, ${seen.size} hàm`);
  assert.equal(rows.length, 151, 'số dòng focusday.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 4, 'phải đủ 4 hàm');
  for (const [fn, k] of seen) assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});

// Tự bịa, biên MIN_LEFT = 10: khung cuối 20:00–21:30, ngày thường 02/12/2026, giờ ngủ mặc định 22:00.
test('eligible: cần còn ít nhất 10 phút khung học (câu 10)', () => {
  const at = (hm: string) =>
    eligible({ now: new Date(`2026-12-02T${hm}:00+07:00`), events: [], exams: [], extracurricular: null, focusDay: null });
  assert.deepEqual(at('21:20'), [true, '']);
  assert.deepEqual(at('21:21'), [false, 'Hôm nay không còn khung học nào.']);
  assert.deepEqual(at('17:25'), [true, '']); // 5 phút khung chiều + 90 phút khung tối
});
