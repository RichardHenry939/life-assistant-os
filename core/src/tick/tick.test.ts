// Đối chiếu luật phiên theo màu với `vectors/tick.jsonl` (`_tick`, `_phase_sync`); mọi dòng đều được kiểm.
// Bản cũ gọi `focus_day.tick` khi không có phiên (vector ghi chuỗi 'focus_day.tick'); lõi trả 'idle'. Dòng có `p1s` đã vá theo đáp án chủ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rows, compute } from './tick.vec.test-util.ts';

test('tick.jsonl: khớp 100% bộ ví dụ bản cũ (_tick, _phase_sync)', () => {
  const seen = new Map<string, number>();
  const ok = new Map<string, number>();
  const fails: string[] = [];
  for (const [n, r] of rows.entries()) {
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    const got = compute(r);
    try {
      assert.deepEqual(got.out, r.out);
      assert.deepEqual(got.state_out, r.state_out);
      ok.set(r.fn, (ok.get(r.fn) ?? 0) + 1);
    } catch (e) {
      const m = e instanceof Error ? e.message.split('\n').slice(0, 30).join('\n') : String(e);
      fails.push(`dòng ${n + 1} ${r.fn} (${r.note}):\n${m}`);
    }
  }
  assert.equal(rows.length, 170, 'số dòng tick.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.get('_tick'), 62);
  assert.equal(seen.get('_phase_sync'), 108);
  console.log(`tick.jsonl: _tick ${ok.get('_tick') ?? 0}/62, _phase_sync ${ok.get('_phase_sync') ?? 0}/108`);
  assert.deepEqual(fails, [], `${fails.length} dòng lệch:\n${fails.slice(0, 3).join('\n')}`);
});
