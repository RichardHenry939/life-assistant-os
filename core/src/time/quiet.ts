// Giờ đêm. Bản cũ ghi cứng một đợt; bản mới: giờ ngủ/dậy và danh sách đợt là DỮ LIỆU người dùng (`QuietConfig`).
import { type Day, type DayInput, type HM, addDays, dayOfInstant, hmToMin, minuteOfDay, toDay } from './clock.ts';

/** Khoảng ngày, tính cả hai đầu. */
export interface DayRange {
  from: Day;
  to: Day;
}

/**
 * Một "đợt" có giờ khác (đặc tả: `{tối_từ, tối_đến, sáng_từ, sáng_đến, ngủ, dậy, bỏ_giờ_xám}`).
 * - `evening`: những ngày có giờ ngủ (tối) = `sleep`.
 * - `morning`: những ngày có giờ dậy (sáng) = `wake`.
 * - `noGray`: những ngày không tính giờ xám. Đặc tả ghi `bỏ_giờ_xám` như một cờ; bộ ví dụ bản cũ cho thấy
 *   nó có khoảng ngày riêng (08–27/11, khác cả tối 09–26 lẫn sáng 10–27), nên ở đây là khoảng ngày riêng.
 */
export interface QuietPeriod {
  evening?: DayRange;
  morning?: DayRange;
  sleep?: HM;
  wake?: HM;
  noGray?: DayRange;
}

export interface QuietConfig {
  sleep: HM;
  wake: HM;
  periods: readonly QuietPeriod[];
}

/** Mặc định: ngủ 22:00, dậy 06:00, không có đợt nào. Người dùng đổi trong cài đặt. */
export const DEFAULT_QUIET: QuietConfig = { sleep: '22:00', wake: '06:00', periods: [] };

/** Một đoạn [bắt đầu, kết thúc) trong ngày, dạng 'HH:MM'. */
export type HMSpan = [HM, HM];

export interface QuietView {
  date: Day;
  no_gray: boolean;
  sleep: HM;
  wake: HM;
}

function inRange(d: Day, r: DayRange | undefined): boolean {
  return r !== undefined && r.from <= d && d <= r.to;
}

/** Giờ ngủ (bắt đầu đêm) của tối ngày `x`. Đợt đầu tiên khớp thắng. */
export function nightStart(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): HM {
  const d = toDay(x);
  for (const p of cfg.periods) if (p.sleep !== undefined && inRange(d, p.evening)) return p.sleep;
  return cfg.sleep;
}

/** Giờ dậy (hết đêm) của sáng ngày `x`. */
export function nightEnd(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): HM {
  const d = toDay(x);
  for (const p of cfg.periods) if (p.wake !== undefined && inRange(d, p.morning)) return p.wake;
  return cfg.wake;
}

/** Ngày `x` có bỏ giờ xám không. */
export function noGray(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): boolean {
  const d = toDay(x);
  return cfg.periods.some((p) => inRange(d, p.noGray));
}

/** Hai đoạn đêm trong ngày `x`: [00:00, dậy] và [ngủ, 24:00]. */
export function spans(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): [HMSpan, HMSpan] {
  return [
    ['00:00', nightEnd(x, cfg)],
    [nightStart(x, cfg), '24:00'],
  ];
}

export function view(x: DayInput, cfg: QuietConfig = DEFAULT_QUIET): QuietView {
  const d = toDay(x);
  return { date: d, no_gray: noGray(d, cfg), sleep: nightStart(d, cfg), wake: nightEnd(d, cfg) };
}

/** Thời điểm `at` có trong giờ đêm không (so theo phút, bỏ giây). */
export function isNight(at: Date, cfg: QuietConfig = DEFAULT_QUIET): boolean {
  const d = dayOfInstant(at);
  const m = minuteOfDay(at);
  return m < hmToMin(nightEnd(d, cfg)) || m >= hmToMin(nightStart(d, cfg));
}

/**
 * Nhãn của đêm gần nhất tính theo `at`, dạng 'ngủ–dậy' (gạch ngang dài, như bản cũ).
 * Trước giờ dậy hôm nay → đêm hôm qua; từ giờ dậy trở đi → đêm hôm nay.
 */
export function label(at: Date, cfg: QuietConfig = DEFAULT_QUIET): string {
  const today = dayOfInstant(at);
  const night = minuteOfDay(at) < hmToMin(nightEnd(today, cfg)) ? addDays(today, -1) : today;
  return `${nightStart(night, cfg)}–${nightEnd(addDays(night, 1), cfg)}`;
}
