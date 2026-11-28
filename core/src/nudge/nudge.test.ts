// Đối chiếu nhắc việc với `vectors/nudge.jsonl`; mọi dòng đều được kiểm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OLD_CFG } from '../time/oldcfg.test-util.ts';
import { leftText } from '../marks/marks.ts';
import { pyG } from '../time/py.ts';
import { type Nudge, decide, inClass, quietNow } from './nudge.ts';

interface Row {
  fn: string;
  in: Record<string, any>;
  now: string;
  out: unknown;
  note: string;
  /** Chữ bản cũ sinh, giữ lại khi vá `out` thành dữ liệu. */
  p1s_old?: unknown;
}

/**
 * Vỏ MẪU chỉ để kiểm: ghép lại đúng chữ bản cũ từ dữ liệu lõi trả.
 * Khớp `p1s_old` ở mọi dòng đã vá = dữ liệu lõi đủ để dựng lại tin nhắc cũ.
 */
function oldText(n: Nudge, now: Date): { title: string; text: string }[] {
  const left = `${leftText(new Date(n.bed_at), now)} trước giờ ngủ (${n.bed})`;
  const out = n.tasks.map((t) => {
    const hrs = t.est_h ? `${pyG(t.est_h).replace('.', ',')} giờ` : '';
    return { title: `Việc hôm nay: ${t.name ?? 'chưa đặt tên'}`, text: (hrs ? `Dự kiến ${hrs} · ` : '') + left };
  });
  out.push({
    title: `Hôm nay mới tập trung ${n.focus_min}/${n.target_min} phút`,
    text: 'Mở UC, bật phiên tập trung để làm (bật là khoá mạng xã hội).',
  });
  return out;
}

const rows: Row[] = readFileSync(new URL('../../vectors/nudge.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

const at = (s: string | null) => (s ? new Date(s) : null);

function run(r: Row): unknown {
  const i = r.in;
  const now = new Date(r.now);
  switch (r.fn) {
    case '_quiet': return quietNow(now, i.busy, i.in_cls, at(i.last));
    case 'in_class': return inClass(i.classes, now);
    case 'decide': return decide(now, i.day, i.focus_min, i.busy, i.in_class, at(i.last), OLD_CFG);
    default: throw new Error(`hàm lạ trong nudge.jsonl: ${r.fn}`);
  }
}

test('nudge.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const seen = new Map<string, number>();
  const fails: string[] = [];
  let oldChecked = 0;
  for (const [n, r] of rows.entries()) {
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    try {
      const got = run(r);
      assert.deepEqual(JSON.parse(JSON.stringify(got)), r.out);
      if (r.p1s_old !== undefined) {
        assert.deepEqual(oldText(got as Nudge, new Date(r.now)), r.p1s_old, 'vỏ mẫu không dựng lại được chữ bản cũ');
        oldChecked++;
      }
    } catch (e) {
      const m = e instanceof Error ? e.message.split('\n').slice(0, 20).join('\n') : String(e);
      fails.push(`dòng ${n + 1} ${r.fn} (${r.note}):\n${m}`);
    }
  }
  console.log(`nudge.jsonl: khớp ${rows.length - fails.length}/${rows.length} dòng, ${seen.size} hàm; vỏ mẫu dựng lại chữ cũ ${oldChecked} dòng`);
  assert.ok(oldChecked > 0, 'không còn dòng nào đối chiếu chữ bản cũ (p1s_old)');
  assert.equal(rows.length, 115, 'số dòng nudge.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 3, 'phải đủ 3 hàm');
  for (const [fn, k] of seen) assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});
