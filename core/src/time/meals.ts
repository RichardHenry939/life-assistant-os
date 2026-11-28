// Giờ ăn — chỉ định nghĩa Ở ĐÂY (bản cũ chép ở 3 nơi); luật khác (màu, ngủ trưa, ngày tập trung...) phải import từ tệp này.
// Không có bộ ví dụ bản cũ riêng cho giờ ăn; test là ca tự bịa theo đặc tả.
import { type DayInput, type HM, dayOfInstant, hmToMin, minuteOfDay, toDay, weekday } from './clock.ts';
import { type DayModeKind } from './daymode.ts';

export type MealName = 'breakfast' | 'lunch' | 'dinner';

export interface MealWindow {
  start: HM;
  end: HM;
}

export interface MealConfig {
  breakfast: MealWindow;
  /** Bữa sáng thứ Bảy, Chủ nhật. */
  breakfastWeekend: MealWindow;
  lunch: MealWindow;
  dinner: MealWindow;
  /** Bữa tối ngày Camp. */
  dinnerCamp: MealWindow;
}

/** Mặc định theo đặc tả. Người dùng đổi trong cài đặt. */
export const DEFAULT_MEALS: MealConfig = {
  breakfast: { start: '06:30', end: '07:30' },
  breakfastWeekend: { start: '06:30', end: '08:00' },
  lunch: { start: '12:00', end: '13:00' },
  dinner: { start: '19:00', end: '20:00' },
  dinnerCamp: { start: '17:30', end: '18:30' },
};

export interface MealSpan extends MealWindow {
  meal: MealName;
}

/** Ba bữa của ngày `x`, theo thứ tự trong ngày. Đoạn là [start, end). */
export function mealsOf(x: DayInput, mode: DayModeKind = 'normal', cfg: MealConfig = DEFAULT_MEALS): MealSpan[] {
  const d = toDay(x);
  const weekend = weekday(d) >= 5;
  const b = weekend ? cfg.breakfastWeekend : cfg.breakfast;
  const dn = mode === 'camp' ? cfg.dinnerCamp : cfg.dinner;
  return [
    { meal: 'breakfast', start: b.start, end: b.end },
    { meal: 'lunch', start: cfg.lunch.start, end: cfg.lunch.end },
    { meal: 'dinner', start: dn.start, end: dn.end },
  ];
}

/**
 * Bữa đang diễn ra lúc `at` (null nếu không phải giờ ăn). `mode` là chế độ của ngày chứa `at`.
 * Đi tắt: biên [start, end) là giả định (chưa có ví dụ bản cũ cho giờ ăn); lệch biên thì sửa ở đây, không chép giờ ăn sang chỗ khác.
 */
export function mealAt(at: Date, mode: DayModeKind = 'normal', cfg: MealConfig = DEFAULT_MEALS): MealName | null {
  const m = minuteOfDay(at);
  for (const s of mealsOf(dayOfInstant(at), mode, cfg)) {
    if (hmToMin(s.start) <= m && m < hmToMin(s.end)) return s.meal;
  }
  return null;
}
