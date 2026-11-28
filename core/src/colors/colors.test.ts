// Đối chiếu lớp màu với bộ ví dụ bản cũ `vectors/colors.jsonl`; mọi dòng đều được kiểm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OLD_CFG } from '../time/oldcfg.test-util.ts';
import { type ColorEvent, type ColorInput, type WalkSlot, colorNow } from './colors.ts';
import { type HMSpan } from '../time/quiet.ts';

interface Row {
  fn: string;
  now: string;
  in: {
    camp: boolean;
    events: ColorEvent[];
    nap_free: HMSpan[];
    prep: [string, string][];
    sleep_until: string | null;
    walk: { red: boolean; slot: WalkSlot | null };
    walk_active: { start?: string } | null;
  };
  out: [string, string];
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/colors.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

function colorInput(r: Row): ColorInput {
  return {
    events: r.in.events,
    napFree: r.in.nap_free,
    prep: r.in.prep,
    sleepUntil: r.in.sleep_until,
    walk: r.in.walk,
    walkActive: r.in.walk_active,
    camp: r.in.camp,
    quiet: OLD_CFG,
  };
}

test('colors.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const fails: string[] = [];
  for (const [i, r] of rows.entries()) {
    if (r.fn !== 'color_now') throw new Error(`hàm lạ trong colors.jsonl: ${r.fn}`);
    const got = colorNow(new Date(r.now), colorInput(r));
    try {
      assert.deepEqual(got, r.out);
    } catch {
      fails.push(`dòng ${i + 1} ${r.now}: cần ${JSON.stringify(r.out)}, ra ${JSON.stringify(got)} (${r.note})`);
    }
  }
  assert.equal(rows.length, 131, 'số dòng colors.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  console.log(`colors.jsonl: khớp ${rows.length - fails.length}/${rows.length}`);
  assert.deepEqual(fails, [], `${fails.length} dòng lệch:\n${fails.slice(0, 3).join('\n')}`);
});

// Activity chỉ tô xanh biển khi `registered: true`. Dữ liệu tự bịa.
test('câu 57: ngoại khoá chưa đăng ký (không cờ / cờ false) không tô xanh biển', () => {
  const ev = { kind: 'Activity', title: 'Hoạt động mẫu', start: '2026-11-18T15:00:00+07:00', end: '2026-11-18T16:00:00+07:00' };
  const base = { napFree: [], prep: [], sleepUntil: null, walk: { red: false, slot: null }, walkActive: null, camp: false, quiet: OLD_CFG };
  const now = new Date('2026-11-18T15:30:00+07:00');
  assert.deepEqual(colorNow(now, { ...base, events: [{ ...ev, registered: true }] }), ['blue', 'giờ ngoại khoá: Hoạt động mẫu (15:00–16:00)']);
  assert.deepEqual(colorNow(now, { ...base, events: [ev] }), ['white', '']);
  assert.deepEqual(colorNow(now, { ...base, events: [{ ...ev, registered: false }] }), ['white', '']);
  // Buổi học không cần cờ.
  assert.equal(colorNow(now, { ...base, events: [{ ...ev, kind: 'Class' }] })[0], 'blue');
});
