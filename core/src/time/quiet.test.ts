// Đối chiếu giờ đêm với `vectors/quiet.jsonl`; mọi dòng đều được kiểm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type DayInput } from './clock.ts';
import { type QuietConfig, DEFAULT_QUIET, isNight, label, nightEnd, nightStart, noGray, spans, view } from './quiet.ts';

// Đợt duy nhất bản cũ ghi cứng, chép lại đúng như bộ ví dụ cho thấy (để đối chiếu, không phải mặc định của lõi).
// Đây là dữ liệu đã nằm sẵn trong vectors/quiet.jsonl; lõi mặc định không có đợt nào.
const OLD_CFG: QuietConfig = {
  sleep: '22:00',
  wake: '06:00',
  periods: [
    {
      evening: { from: '2026-11-09', to: '2026-11-26' },
      morning: { from: '2026-11-10', to: '2026-11-27' },
      sleep: '21:30',
      wake: '05:00',
      noGray: { from: '2026-11-08', to: '2026-11-27' },
    },
  ],
};

interface Row {
  fn: string;
  in: { d?: string; type?: string; now?: string };
  out: unknown;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/quiet.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

function dayArg(v: { d?: string; type?: string }): DayInput {
  if (v.d === undefined) throw new Error('thiếu d');
  return v.type === 'datetime' ? new Date(v.d) : v.d;
}

function instant(r: Row): Date {
  if (r.in.now === undefined) throw new Error('thiếu now');
  return new Date(r.in.now);
}

test('quiet.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const seen = new Map<string, number>();
  const fails: string[] = [];
  for (const [i, r] of rows.entries()) {
    let got: unknown;
    switch (r.fn) {
      case 'night_start': got = nightStart(dayArg(r.in), OLD_CFG); break;
      case 'night_end': got = nightEnd(dayArg(r.in), OLD_CFG); break;
      case 'no_gray': got = noGray(dayArg(r.in), OLD_CFG); break;
      case 'spans': got = spans(dayArg(r.in), OLD_CFG); break;
      case 'view': got = view(dayArg(r.in), OLD_CFG); break;
      case 'is_night': got = isNight(instant(r), OLD_CFG); break;
      case 'label': got = label(instant(r), OLD_CFG); break;
      case 'messenger_open':
        // Không có trong đặc tả lõi (thuộc phần chặn). Bộ ví dụ cho thấy nó trùng no_gray từng dòng;
        // chỉ kiểm điều đó để mọi dòng của tệp đều được đối chiếu.
        got = noGray(r.in.type === 'str' ? (r.in.now ?? '') : instant(r), OLD_CFG);
        break;
      default:
        throw new Error(`hàm lạ trong quiet.jsonl: ${r.fn}`);
    }
    seen.set(r.fn, (seen.get(r.fn) ?? 0) + 1);
    try {
      assert.deepEqual(got, r.out);
    } catch {
      fails.push(`dòng ${i + 1} ${r.fn} ${JSON.stringify(r.in)}: cần ${JSON.stringify(r.out)}, ra ${JSON.stringify(got)} (${r.note})`);
    }
  }
  assert.equal(rows.length, 618, 'số dòng quiet.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  for (const [fn, n] of seen) assert.ok(n >= 30, `${fn} chỉ có ${n} ví dụ (< 30)`);
  assert.deepEqual(fails, [], `${fails.length} dòng lệch:\n${fails.slice(0, 20).join('\n')}`);
});

test('quiet: mặc định không có đợt — 22:00/06:00 mọi ngày, không bỏ giờ xám', () => {
  assert.equal(DEFAULT_QUIET.periods.length, 0);
  assert.equal(nightStart('2026-11-15'), '22:00');
  assert.equal(nightEnd('2026-11-15'), '06:00');
  assert.equal(noGray('2026-11-15'), false);
  assert.equal(isNight(new Date('2026-11-15T21:59:59+07:00')), false);
  assert.equal(isNight(new Date('2026-11-15T22:00:00+07:00')), true);
  assert.equal(isNight(new Date('2026-11-16T05:59:00+07:00')), true);
  assert.equal(isNight(new Date('2026-11-16T06:00:00+07:00')), false);
  assert.equal(label(new Date('2026-11-16T03:00:00+07:00')), '22:00–06:00');
});

test('quiet: giờ người dùng tự đặt và đợt tự bịa', () => {
  const cfg: QuietConfig = {
    sleep: '23:00',
    wake: '07:00',
    periods: [{ evening: { from: '2030-01-01', to: '2030-01-03' }, morning: { from: '2030-01-02', to: '2030-01-04' }, sleep: '21:00', wake: '04:30' }],
  };
  assert.deepEqual(spans('2030-01-01', cfg), [['00:00', '07:00'], ['21:00', '24:00']]);
  assert.deepEqual(spans('2030-01-04', cfg), [['00:00', '04:30'], ['23:00', '24:00']]);
  assert.equal(label(new Date('2030-01-04T04:00:00+07:00'), cfg), '21:00–04:30');
  assert.equal(label(new Date('2030-01-04T04:30:00+07:00'), cfg), '23:00–07:00');
  assert.equal(noGray('2030-01-02', cfg), false);
  assert.throws(() => nightStart('2030/01/01', cfg));
});
