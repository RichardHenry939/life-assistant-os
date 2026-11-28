// Nhắc việc khi việc hôm nay còn dở VÀ phút tập trung < tổng giờ dự kiến; nhắc không khoá gì.
// Mọi thời điểm là tham số; "lần nhắc cuối" do nơi gọi giữ và truyền vào (lõi không lưu trạng thái).
import { TZ_OFFSET_MIN, dayOfInstant, hmToMin } from '../time/clock.ts';
import { type QuietConfig, DEFAULT_QUIET, nightStart } from '../time/quiet.ts';
import { parseIso, pyFalsy, pyRound } from '../time/py.ts';
import { instantOf } from '../time/instant.ts';

/** Khung nhắc [08:00, 21:30). Hằng riêng, KHÔNG suy từ giờ ngủ. */
export const NUDGE_FROM = '08:00';
export const NUDGE_TO = '21:30';
/** Tối đa một lần mỗi chừng này phút. */
export const EVERY_MIN = 60;
/** Tên việc dài quá thì cắt. */
export const TASK_MAX = 80;

export interface NudgeEvent {
  kind?: string;
  start?: string | null;
  end?: string | null;
  /** Buổi bị ghi đè NGHỈ — không tính là đang học (như bản cũ). */
  cancelled?: unknown;
}

/** Đang trong buổi học / thi (có giờ) không: start ≤ now ≤ end (thiếu end thì = start). Buổi NGHỈ không tính. */
export function inClass(classes: readonly NudgeEvent[] | null | undefined, now: Date): boolean {
  const t = now.getTime();
  for (const e of classes ?? []) {
    if ((e.kind !== 'Class' && e.kind !== 'Exam') || !(e.start ?? '').includes('T') || e.cancelled) continue;
    const a = parseIso(e.start);
    const b = parseIso(e.end || e.start);
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    if (a <= t && t <= b) return true;
  }
  return false;
}

/** Giây trong ngày GMT+7 (có phần lẻ). */
function secOfDay(now: Date): number {
  const s = (now.getTime() / 1000 + TZ_OFFSET_MIN * 60) % 86400;
  return s < 0 ? s + 86400 : s;
}

/** Lúc này KHÔNG được nhắc: ngoài khung, đang có phiên, đang học, hoặc vừa nhắc chưa đủ 60 phút (kể cả `last` ở tương lai). */
export function quietNow(now: Date, busy: boolean, inCls: boolean, last: Date | null): boolean {
  const s = secOfDay(now);
  if (!(hmToMin(NUDGE_FROM) * 60 <= s && s < hmToMin(NUDGE_TO) * 60) || busy || inCls) return true;
  return last !== null && now.getTime() - last.getTime() < EVERY_MIN * 60000;
}

export interface DayItem {
  task?: string | null;
  status?: string | null;
  est?: number | string | null;
}

/** Kết quả "việc hôm nay" của chế độ ngày (items, planHours, mode). */
export interface DayView {
  items?: readonly DayItem[] | null;
  planHours?: number | string | null;
  mode?: string | null;
}

/** Một việc chưa xong cần nhắc. */
export interface NudgeTask {
  /** Tên việc (cắt TASK_MAX ký tự); null = chưa đặt tên (vỏ tự ghi chữ). */
  name: string | null;
  /** Giờ dự kiến; null = không ghi. */
  est_h: number | null;
}

/** Dữ liệu nhắc việc; KHÁC bản cũ: lõi không ghép chữ, vỏ tự viết câu (và tự quyết có nói tới chặn hay không). */
export interface Nudge {
  tasks: NudgeTask[];
  /** Phút tập trung hôm nay / mục tiêu (= giờ dự kiến của ngày × 60). */
  focus_min: number;
  target_min: number;
  /** Giờ ngủ hôm nay 'HH:MM' và thời điểm ISO của nó (để vỏ tính "còn ..."). */
  bed: string;
  bed_at: string;
  /** Số phút còn lại tới giờ ngủ (làm tròn xuống; âm = đã qua). */
  left_min: number;
}

const num = (x: unknown): number => (pyFalsy(x) ? 0 : Number(x));

/** Dữ liệu nhắc (các việc chưa xong + phút tập trung / mục tiêu + giờ ngủ), hoặc null nếu không nhắc. */
export function decide(
  now: Date,
  day: DayView | null | undefined,
  focusMin: number,
  busy: boolean,
  inCls: boolean,
  last: Date | null,
  cfg: QuietConfig = DEFAULT_QUIET,
): Nudge | null {
  if (quietNow(now, busy, inCls, last) || !day || pyFalsy(day) || day.mode === 'Rest') return null;
  const open = (day.items ?? []).filter((x) => x.status !== 'Done');
  const target = pyRound(num(day.planHours) * 60);
  if (open.length === 0 || focusMin >= target) return null;
  const today = dayOfInstant(now);
  const sl = nightStart(today, cfg);
  const bedAt = `${today}T${sl}:00+07:00`;
  return {
    tasks: open.map((x) => ({
      name: x.task ? Array.from(x.task).slice(0, TASK_MAX).join('') : null,
      est_h: num(x.est) || null,
    })),
    focus_min: focusMin,
    target_min: target,
    bed: sl,
    bed_at: bedAt,
    left_min: Math.floor((instantOf(bedAt) - now.getTime()) / 60000),
  };
}
