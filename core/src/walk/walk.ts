// Đi bộ: mục tiêu bước, khung đi, xếp lại khung, đợt quân sự. Mọi thời điểm, lịch, số bước, ngày thi là tham số.
// Phần riêng trường (km → bước CTSV, giải 10.000 bước) thuộc gói; `military` nhận `prefix` (gói HUST: 'MIL').
// Luật tự xoá khung đỏ KHÔNG ở đây (ở confirm.ts).
import { type Day } from '../time/clock.ts';
import { iso, type Iso } from '../wallet/wallet.ts';
import { local7, parseIso, pyFalsy, pyRound } from '../time/py.ts';
import { instantOf } from '../time/instant.ts';

export interface WalkConfig {
  start_target_steps: number;
  weekly_increase: number;
  daily_cap_ratio: number;
  final_target_steps: number;
  exam_week_target_steps: number;
  days_to_increase: number;
  steps_per_min: number;
  /** Khung đi (giờ), theo thứ tự ưu tiên; không bao giờ sau 19h. */
  windows: readonly (readonly [number, number])[];
}

export const DEFAULT_WALK: WalkConfig = {
  start_target_steps: 2200,
  weekly_increase: 0.1,
  daily_cap_ratio: 1.3,
  final_target_steps: 10000,
  exam_week_target_steps: 1200,
  days_to_increase: 5,
  steps_per_min: 110,
  windows: [[6, 8], [17, 19]],
};

/** Khung đã qua mà chưa đọc được số bước: quá chừng này phút thì vẫn xếp khung kế. */
export const STALE_MOVE_MIN = 90;
/** Khung sáng lùi tối đa 3 lần; lần 4 không xếp trước 17:00. */
export const MAX_MORNING_MOVES = 3;
export const AFTERNOON_FROM = '17:00';
/** Dải học quân sự cho phép hở tối đa chừng này ngày (cuối tuần). */
export const MILITARY_GAP_DAYS = 3;

/** Lỗi bản cũ giữ nguyên: `pyType` để so với `out.raises`. */
export class WalkError extends Error {
  readonly pyType = 'ValueError';
  constructor(msg: string) {
    super(msg);
    this.name = 'WalkError';
  }
}

/** `str(s or '')[:10]` của bản cũ. */
const d10 = (s: unknown): string => (pyFalsy(s) ? '' : String(s).slice(0, 10));

/** `date.fromisoformat` chặt: chỉ nhận 'YYYY-MM-DD' (ngày tính từ 1970), sai dạng → WalkError. */
function dayNum(s: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new WalkError(`Invalid isoformat string: '${s}'`);
  const t = Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  if (new Date(t).toISOString().slice(0, 10) !== s) throw new WalkError(`day is out of range for month: '${s}'`);
  return t / 86400000;
}
const dayStr = (n: number): Day => new Date(n * 86400000).toISOString().slice(0, 10);
/** Thứ Hai của tuần chứa ngày `n` (số ngày từ 1970; 01/01/1970 là thứ Năm). */
const monday = (n: number): number => n - ((n + 3) % 7);

// ---------- đợt quân sự ----------
export interface TitledEvent {
  title?: string | null;
  start?: string | null;
}
export interface Military {
  active: boolean;
  from: Day | null;
  to: Day | null;
}

/** Các ngày có buổi `prefix` gom thành dải (hở ≤ 3 ngày); dải chứa hôm nay, không thì dải kế tiếp. */
export function military(events: readonly TitledEvent[], today: Day, prefix: string): Military {
  const days = [...new Set(events.filter((e) => (e.title === undefined ? '' : String(e.title)).startsWith(prefix)).map((e) => d10(e.start)))].sort();
  const runs: [Day, Day][] = [];
  let cur: [Day, Day] | null = null;
  for (const d of days) {
    if (cur && dayNum(d) - dayNum(cur[1]) <= MILITARY_GAP_DAYS) cur[1] = d;
    else {
      cur = [d, d];
      runs.push(cur);
    }
  }
  const hit = runs.find((r) => r[0] <= today && today <= r[1]);
  const pick = hit ?? runs.find((r) => r[0] > today);
  return { active: Boolean(hit), from: pick ? pick[0] : null, to: pick ? pick[1] : null };
}

// ---------- mục tiêu bước ----------
/**
 * Mục tiêu bước của ngày `day`. Tuần có thi → mục tiêu tuần thi. Còn lại: từ tuần có số đầu tiên, mỗi tuần đã hết
 * (không có thi) đạt từ `days_to_increase` ngày → tuần sau +10% (làm tròn kiểu Python), trần `final_target_steps`.
 * Ngày thi có kèm giờ: cắt 10 ký tự đầu.
 */
export function targetFor(
  day: Day,
  stepsByDay: Readonly<Record<Day, number>>,
  examDays: readonly (string | null)[],
  c: WalkConfig = DEFAULT_WALK,
): number {
  const wk = monday(dayNum(day));
  // Ngày thi lấy 10 ký tự đầu ở CẢ hai chỗ (tuần thi, luật tăng); bản cũ gọi `fromisoformat` với chuỗi gốc → ném khi có giờ.
  const exams = examDays.map(d10).filter((x) => x !== '');
  if (exams.some((x) => wk <= dayNum(x) && dayNum(x) < wk + 7)) return c.exam_week_target_steps;
  const known = Object.keys(stepsByDay).sort();
  if (known.length === 0) return c.start_target_steps;
  let t = c.start_target_steps;
  for (let w = monday(dayNum(known[0]!)); w < wk; w += 7) {
    const days = Array.from({ length: 7 }, (_, i) => dayStr(w + i));
    if (days.some((d) => exams.includes(d))) continue;
    const met = days.filter((d) => (stepsByDay[d] ?? 0) >= t).length;
    if (met >= c.days_to_increase) t = Math.min(c.final_target_steps, pyRound(t * (1 + c.weekly_increase)));
  }
  return Math.max(c.exam_week_target_steps, Math.min(c.final_target_steps, t));
}

// ---------- khung đi ----------
export interface WalkEvent {
  kind?: string | null;
  start?: string | null;
  end?: string | null;
  /** Buổi bị ghi đè NGHỈ — giờ đó rảnh, khung đi bộ được đặt vào. */
  cancelled?: unknown;
}
export interface WalkSlot {
  /** ISO đến phút `YYYY-MM-DDTHH:MM+07:00`; trong nhà → null. */
  start: string | null;
  end: string | null;
  indoor: boolean;
  /** Bắt đầu lúc 7h hoặc 18h (cao điểm). */
  rush: boolean;
}

const isoMinute = (t: number): string => `${iso(t).slice(0, 16)}+07:00`;

/**
 * Khung đi hôm nay: khoảng đầu tiên đủ `minutes` phút không trùng buổi học / thi, chỉ phần khung còn ở sau `after`.
 * Bắt đầu ở nửa đầu khung được ưu tiên trước giờ sớm hơn. Hết chỗ → gợi ý đi trong nhà.
 */
export function slot(events: readonly WalkEvent[], today: Day, minutes: number, c: WalkConfig = DEFAULT_WALK, after: Date | null = null): WalkSlot {
  const busy: [number, number][] = [];
  for (const e of events) {
    if (d10(e.start) !== today || (e.kind !== 'Class' && e.kind !== 'Exam') || !String(e.start).includes('T') || e.cancelled) continue;
    const a = parseIso(e.start);
    const b = parseIso(e.end || e.start);
    if (!Number.isNaN(a) && !Number.isNaN(b)) busy.push([a, b]);
  }
  busy.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const d0 = instantOf(`${today}T00:00:00+07:00`);
  const need = minutes * 60000;
  const best: [number, number][] = [];
  for (const [h0, h1] of c.windows) {
    const w0 = d0 + h0 * 3600000;
    const w1 = d0 + h1 * 3600000;
    let t = after ? Math.max(w0, after.getTime()) : w0;
    for (const [b0, b1] of busy) {
      if (b1 <= t || b0 >= w1) continue;
      if (b0 - t >= need) break;
      t = Math.max(t, b1);
    }
    if (w1 - t >= need) best.push([t < w0 + (w1 - w0) / 2 ? 0 : 1, t]);
  }
  if (best.length === 0) return { start: null, end: null, indoor: true, rush: false };
  const key = ([half, t]: [number, number]): [number, number, number] => [half, local7(t).h >= 12 ? 1 : 0, t];
  let pick = best[0]!;
  for (const b of best.slice(1)) {
    const [x, y] = [key(b), key(pick)];
    if (x[0] < y[0] || (x[0] === y[0] && (x[1] < y[1] || (x[1] === y[1] && x[2] < y[2])))) pick = b;
  }
  const t = pick[1];
  const h = local7(t).h;
  return { start: isoMinute(t), end: isoMinute(t + need), indoor: false, rush: h === 7 || h === 18 };
}

/** Mốc sớm nhất cho khung kế: đã lùi khung sáng quá 3 lần thì không trước 17:00. */
export function nextAfter(past: readonly { start: string }[], now: Date, today: Day): Iso {
  const moves = past.filter((p) => p.start.slice(11, 13) < '12').length;
  const t = moves > MAX_MORNING_MOVES ? Math.max(now.getTime(), instantOf(`${today}T${AFTERNOON_FROM}:00+07:00`)) : now.getTime();
  return iso(t);
}

/**
 * Có xếp lại khung đi bộ không. Khung đã qua chỉ xếp lại khi đã đọc số bước SAU lúc hết khung (biết chắc chưa đi),
 * hoặc đã hết khung 90 phút. `appAt` không múi giờ coi là GMT+7.
 */
export function needNewSlot(sl: Partial<WalkSlot> | null | undefined, now: Date, appAt: string | null): boolean {
  if (!sl || pyFalsy(sl)) return true;
  if (!sl.end) return false;
  const end = parseIso(sl.end);
  if (Number.isNaN(end)) throw new WalkError(`Invalid isoformat string: '${sl.end}'`);
  if (end >= now.getTime()) return false;
  if (appAt) {
    const a = parseIso(appAt);
    if (Number.isNaN(a)) throw new WalkError(`Invalid isoformat string: '${appAt}'`);
    if (a >= end) return true;
  }
  return now.getTime() >= end + STALE_MOVE_MIN * 60000;
}
