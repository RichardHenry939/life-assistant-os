// Chế độ ngày: Bình thường / Camp / Rest (bảng `day_modes`). Không có bộ ví dụ bản cũ; test là ca tự bịa theo đặc tả.
import { type Day, type DayInput, addDays, toDay } from './clock.ts';

export type DayModeKind = 'normal' | 'camp' | 'rest';

export const CAMP_HOURS_MIN = 1;
export const CAMP_HOURS_MAX = 14;
export const CAMP_HOURS_DEFAULT = 6;
/** Chỉ đặt chế độ cho ngày từ (hôm nay − 7) trở đi. */
export const DAY_MODE_BACK_DAYS = 7;

/** Một dòng `day_modes`: mỗi ngày đặc biệt một dòng; không có dòng = Bình thường. */
export interface DayModeRow {
  date: Day;
  mode: DayModeKind;
  /** Chỉ có nghĩa với Camp (1–14). Bình thường / Rest: null. */
  hours: number | null;
  note?: string;
}

export interface DayMode {
  mode: DayModeKind;
  hours: number | null;
}

/** Chế độ của ngày `x`. Không có dòng → Bình thường. */
export function modeOf(x: DayInput, rows: readonly DayModeRow[]): DayMode {
  const d = toDay(x);
  const r = rows.find((row) => row.date === d);
  if (r === undefined) return { mode: 'normal', hours: null };
  return { mode: r.mode, hours: r.mode === 'camp' ? (r.hours ?? CAMP_HOURS_DEFAULT) : null };
}

export function isCamp(x: DayInput, rows: readonly DayModeRow[]): boolean {
  return modeOf(x, rows).mode === 'camp';
}

export function isRest(x: DayInput, rows: readonly DayModeRow[]): boolean {
  return modeOf(x, rows).mode === 'rest';
}

/**
 * Kiểm và chuẩn hoá một lần đặt chế độ. `today` là ngày hiện tại (tham số, lõi không đọc đồng hồ).
 * Lỗi → ném Error có lời giải thích tiếng Việt.
 */
export function checkDayMode(
  input: { date: DayInput; mode: DayModeKind; hours?: number | null; note?: string },
  today: DayInput,
): DayModeRow {
  const date = toDay(input.date);
  const earliest = addDays(toDay(today), -DAY_MODE_BACK_DAYS);
  if (date < earliest) throw new Error(`chỉ đặt chế độ ngày từ ${earliest} trở đi`);
  if (input.mode !== 'normal' && input.mode !== 'camp' && input.mode !== 'rest') {
    throw new Error(`chế độ ngày không hợp lệ: ${String(input.mode)}`);
  }
  let hours: number | null = null;
  if (input.mode === 'camp') {
    hours = input.hours ?? CAMP_HOURS_DEFAULT;
    if (!Number.isInteger(hours) || hours < CAMP_HOURS_MIN || hours > CAMP_HOURS_MAX) {
      throw new Error(`số giờ Camp phải là số nguyên ${CAMP_HOURS_MIN}–${CAMP_HOURS_MAX}`);
    }
  }
  const row: DayModeRow = { date, mode: input.mode, hours };
  if (input.note !== undefined) row.note = input.note;
  return row;
}
