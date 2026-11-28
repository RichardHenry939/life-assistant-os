// Đối chiếu chế độ ngày với `vectors/daymode.jsonl` (sinh bằng `vectors/tools/gen_daymode.py`, Notion giả); mọi dòng đều được kiểm.
// Lõi chỉ có `modeOf` + `checkDayMode`; test dựng lại kết quả bản cũ qua VỎ MẪU bên dưới (như nudge.test.ts).
// Giới hạn: `today_view` chỉ so phần chế độ ngày (hôm nay, giờ, dải 14 ngày); việc hôm nay / tuần / ví / đồng bộ Control không so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type Day, addDays, weekday } from './clock.ts';
import { type DayModeKind, type DayModeRow, CAMP_HOURS_DEFAULT, checkDayMode, modeOf } from './daymode.ts';

type Label = 'Bình thường' | 'Camp' | 'Rest';
interface OldRow { date: Day; mode: Label; hours: number | null; note: string }
interface Row {
  fn: 'mode_of' | 'set_mode' | 'today_view';
  in: Record<string, any>;
  state_in: { today: Day; modes: OldRow[]; control: boolean };
  out: any;
  state_out: { modes: OldRow[] } | null;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/daymode.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

// ---------- vỏ mẫu ----------
const KIND: Record<string, DayModeKind> = { 'Bình thường': 'normal', Camp: 'camp', Rest: 'rest' };
const LABEL: Record<DayModeKind, Label> = { normal: 'Bình thường', camp: 'Camp', rest: 'Rest' };
const DOW = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
/** Nhãn giao diện → loại của lõi; nhãn lạ (vd 'camp' viết thường) thành loại không hợp lệ để lõi báo lỗi. */
const kindOf = (s: string): DayModeKind => KIND[s] ?? (`?${s}` as DayModeKind);
const toCore = (m: OldRow): DayModeRow => ({ date: m.date, mode: KIND[m.mode]!, hours: m.hours, note: m.note });
const toOld = (m: DayModeRow): OldRow => ({ date: m.date, mode: LABEL[m.mode], hours: m.hours, note: m.note ?? '' });
const byDate = (a: OldRow, b: OldRow) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const ddmm = (d: Day) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function modeOfShell(day: Day, modes: OldRow[]): unknown {
  const m = modeOf(day, modes.map(toCore));
  return { mode: LABEL[m.mode], hours: m.hours };
}

/** Kiểm bằng lõi rồi ghi kiểu lớp kho: ngày đã có dòng thì thay; chưa có thì chỉ thêm khi khác Bình thường. */
function setModeShell(r: Row): { out: unknown; modes: OldRow[] } {
  const modes = r.state_in.modes.map(toCore);
  let row: DayModeRow;
  try {
    const hours = r.in.hours === '' ? null : r.in.hours; // ô giờ để trống = không ghi giờ
    row = checkDayMode({ date: r.in.day, mode: kindOf(r.in.mode), hours, note: r.in.note }, r.state_in.today);
  } catch {
    return { out: { ok: false }, modes: modes.map(toOld).sort(byDate) };
  }
  const i = modes.findIndex((m) => m.date === row.date);
  if (i >= 0) modes[i] = row;
  else if (row.mode !== 'normal') modes.push(row);
  const vi = row.mode === 'camp' ? `⛺ Camp ${row.hours} giờ` : row.mode === 'rest' ? '💤 nghỉ (Rest)' : 'bình thường';
  return { out: { ok: true, da_ghi: [`${DOW[weekday(row.date)]} ${ddmm(row.date)}: ${vi}`] }, modes: modes.map(toOld).sort(byDate) };
}

function todayViewShell(st: Row['state_in']): unknown {
  const modes = st.modes.map(toCore);
  const mon = addDays(st.today, -weekday(st.today));
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = addDays(mon, i);
    const m = modeOf(d, modes);
    return { date: d, dow: DOW[weekday(d)], mode: LABEL[m.mode], hours: m.hours, past: d < st.today, today: d === st.today };
  });
  const m = modeOf(st.today, modes);
  // Bản cũ hiện "giờ" của hôm nay = giờ Camp, không phải Camp thì giờ Camp mặc định (vỏ hiển thị).
  return { today: st.today, dow: DOW[weekday(st.today)], mode: LABEL[m.mode], hours: m.hours ?? CAMP_HOURS_DEFAULT, days };
}

/** Phần của kết quả bản cũ mà lõi + vỏ mẫu chịu trách nhiệm. */
function project(r: Row): unknown {
  const o = r.out;
  if (r.fn === 'mode_of') return { mode: o.mode, hours: o.hours };
  if (r.fn === 'set_mode') return o.ok ? { ok: true, da_ghi: o.da_ghi } : { ok: false };
  return {
    today: o.today, dow: o.dow, mode: o.mode, hours: o.hours,
    days: o.days.map((d: any) => ({ date: d.date, dow: d.dow, mode: d.mode, hours: d.hours, past: d.past, today: d.today })),
  };
}

test('daymode.jsonl: khớp 100% bộ ví dụ bản cũ (qua vỏ mẫu)', () => {
  const fails: string[] = [];
  const per: Record<string, number> = {};
  for (const [i, r] of rows.entries()) {
    per[r.fn] = (per[r.fn] ?? 0) + 1;
    try {
      if (r.fn === 'mode_of') assert.deepEqual(modeOfShell(r.in.day, r.state_in.modes), project(r));
      else if (r.fn === 'set_mode') {
        const got = setModeShell(r);
        assert.deepEqual(got.out, project(r));
        assert.deepEqual(got.modes, [...r.state_out!.modes].sort(byDate));
      } else if (r.fn === 'today_view') assert.deepEqual(todayViewShell(r.state_in), project(r));
      else throw new Error(`hàm lạ: ${r.fn}`);
    } catch (e) {
      fails.push(`dòng ${i + 1} ${r.fn} (${r.note}): ${(e as Error).message.split('\n').slice(0, 6).join(' ')}`);
    }
  }
  for (const fn of ['mode_of', 'set_mode', 'today_view']) assert.ok((per[fn] ?? 0) >= 30, `${fn}: dưới 30 ví dụ`);
  console.log(`daymode.jsonl: khớp ${rows.length - fails.length}/${rows.length} (${JSON.stringify(per)})`);
  assert.deepEqual(fails, [], `${fails.length} dòng lệch:\n${fails.slice(0, 3).join('\n')}`);
});
