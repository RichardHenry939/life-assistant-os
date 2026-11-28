// Đối chiếu ngủ trưa với `vectors/nap.jsonl`; mọi dòng đều được kiểm, kể cả dòng bản cũ ném lỗi (`out.raises`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type HMSpan } from '../time/quiet.ts';
import {
  type NapChoice,
  type NapEvent,
  type NapInput,
  type NapWake,
  canWake,
  napOptions,
  napSpans,
  napWindow,
  wakeMin,
} from './nap.ts';

interface Row {
  fn: string;
  in: {
    today?: string;
    evs?: NapEvent[];
    camp?: boolean | null;
    base?: HMSpan[] | null;
    hm?: string;
    nap_free?: HMSpan[];
    earliest?: string | null;
  };
  state_in: { camp: boolean; choice: NapChoice | null; wake: NapWake | null } | null;
  out: unknown;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/nap.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

function input(r: Row): NapInput {
  const st = r.state_in;
  if (!st || r.in.today === undefined) throw new Error('thiếu today/state_in');
  // in.camp (nếu có, khác null) đè lên giá trị giả `_camp` (state_in.camp) — như lúc sinh ví dụ.
  return { today: r.in.today, events: r.in.evs ?? [], camp: r.in.camp ?? st.camp, choice: st.choice, wake: st.wake };
}

function run(r: Row): unknown {
  switch (r.fn) {
    case 'options': return napOptions(input(r));
    case 'window': return napWindow(input(r));
    case 'spans': return napSpans(input(r), r.in.base ?? null);
    case 'wake_min': return wakeMin(input(r));
    case 'can_wake': return canWake(r.in.hm as string, r.in.nap_free ?? [], r.in.earliest ?? null);
    default: throw new Error(`hàm lạ trong nap.jsonl: ${r.fn}`);
  }
}

test('nap.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const seen = new Map<string, number>();
  const fails: string[] = [];
  for (const [n, r] of rows.entries()) {
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    // Dòng bản cũ ném TypeError (buổi chen tan sang ngày sau) đã vá bằng `vectors/tools/patch_p1s.mjs`.
    const got: unknown = JSON.parse(JSON.stringify(run(r)));
    try {
      assert.deepEqual(got, r.out);
    } catch (e) {
      const msg = e instanceof Error ? e.message.split('\n').slice(0, 20).join('\n') : String(e);
      fails.push(`dòng ${n + 1} ${r.fn} (${r.note}):\n${msg}`);
    }
  }
  console.log(`nap.jsonl: ${rows.length - fails.length}/${rows.length} dòng khớp, ${seen.size} hàm`);
  // 340 dòng gốc + 28 dòng sinh thêm bằng gen_nap.py.
  assert.equal(rows.length, 368, 'số dòng nap.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 5, 'phải đủ 5 hàm');
  for (const [fn, k] of seen) assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});
