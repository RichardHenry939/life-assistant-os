// Đối chiếu ví với `vectors/wallet.jsonl`; mọi dòng đều được kiểm: giá trị trả về (hoặc lỗi + câu báo), tín hiệu chặn,
// trạng thái ví sau khi gọi. Dòng có `p1s` đã vá theo đáp án chủ (`vectors/tools/regen_p1s.ts`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, rows, compute } from './wallet.vec.test-util.ts';
import { empty, mergePhone, plan } from './wallet.ts';

test('wallet.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const seen = new Map<string, number>();
  const fails: string[] = [];
  for (const [n, r] of rows.entries()) {
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    const where = `dòng ${n + 1} ${r.fn} (${r.note})`;
    if (r.fn === 'plan') {
      try {
        assert.deepEqual(plain(plan(r.in.total_min as number)), r.out.ret);
      } catch {
        fails.push(`${where}: plan lệch`);
      }
      continue;
    }
    const got = compute(r);
    try {
      assert.deepEqual(got.out, r.out);
      assert.deepEqual(got.state_out, r.state_out);
    } catch (e) {
      const m = e instanceof Error ? e.message.split('\n').slice(0, 40).join('\n') : String(e);
      fails.push(`${where}:\n${m}`);
    }
  }
  assert.equal(rows.length, 543, 'số dòng wallet.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(seen.size, 17, 'phải đủ 17 hàm');
  for (const [fn, k] of seen) assert.ok(k >= 30, `${fn} chỉ có ${k} ví dụ (< 30)`);
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});

// Tự bịa (bộ ví dụ bản cũ không có ca tổng ngoài 5–480): tổng kẹp vào 5–480.
test('merge_phone: kẹp tổng 5–480 (câu 7)', () => {
  const st = empty();
  const t0 = Date.parse('2026-12-02T09:00:00+07:00');
  const ctx = { now: new Date('2026-12-02T20:00:00+07:00'), newId: () => 'x' };
  const r = mergePhone(st, [
    { id: 'lo', start: t0, end: t0 + 30 * 60000, total: 1 },
    { id: 'hi', start: t0 + 60 * 60000, end: t0 + 600 * 60000, total: 10000 },
  ], ctx);
  assert.deepEqual(r, { ids: ['lo', 'hi'], nhan: 2 });
  assert.deepEqual(st.sessions.map((s) => [s.id, s.total, s.end]), [
    ['plo', 5, '2026-12-02T09:05:00+07:00'],
    ['phi', 480, '2026-12-02T18:00:00+07:00'],
  ]);
});
