// Lớp màu của một thời điểm; thứ tự thắng: xanh biển > vàng > đỏ > tím > trắng. Xanh lá / xám là lớp phủ, không ở đây.
// Mọi nguồn là dữ liệu nơi gọi truyền vào: lõi không đọc tệp, không gọi mạng, không đọc đồng hồ.
// Đi tắt (khớp bản cũ): so giờ bằng 'HH:MM' cắt từ ISO, không quy múi — nguồn khác +07:00 phải quy trước; buổi qua 00:00 không xanh sau nửa đêm.
import { type Day, type HM, dayOfInstant, minToHm, minuteOfDay } from '../time/clock.ts';
import { instantOf } from '../time/instant.ts';
import { type MealConfig, type MealName, DEFAULT_MEALS, mealsOf } from '../time/meals.ts';
import { type HMSpan, type QuietConfig, DEFAULT_QUIET, isNight, label } from '../time/quiet.ts';

export type Color = 'white' | 'blue' | 'yellow' | 'red' | 'purple';

/** Thứ tự thắng, cái đầu thắng; `colorNow` duyệt đúng thứ tự này. */
export const COLOR_ORDER: readonly Color[] = ['blue', 'yellow', 'red', 'purple', 'white'];

export interface ColorEvent {
  start?: string | null;
  end?: string | null;
  /** 'Class' | 'Exam' | 'Activity' | ... */
  kind?: string | null;
  title?: string | null;
  /** Ngoại khoá đã đăng ký; khác `true` = chưa → không tô xanh biển. */
  registered?: boolean | null;
}

export interface WalkSlot {
  start: string;
  end: string;
}

export interface ColorInput {
  events: readonly ColorEvent[];
  /** 'HH:MM' (kết quả `nap.napSpans(...).free`). */
  napFree: readonly HMSpan[];
  /** Khung chuẩn bị đi học (chống muộn), cặp ISO. */
  prep: readonly (readonly [string, string])[];
  /** "Ngủ bù tối nay" đang bật thì tới lúc này (ISO), không bật = null. */
  sleepUntil: string | null;
  /** Khung thể dục hôm nay: `red` = còn thiếu bước. */
  walk: { red: boolean; slot: WalkSlot | null };
  /** Lượt đi bộ đang mở (điện thoại báo về). */
  walkActive: { start?: string | null } | null;
  /** Hôm nay là ngày Camp (đổi giờ ăn tối). */
  camp: boolean;
  quiet?: QuietConfig;
  meals?: MealConfig;
}

const MEAL_LABEL: Record<MealName, string> = { breakfast: 'ăn sáng', lunch: 'ăn trưa', dinner: 'ăn tối' };

const hmOf = (s: string): HM => s.slice(11, 16);

/** Ngoại khoá đã đăng ký tô xanh biển như buổi học. */
const BLUE_KIND: Readonly<Record<string, string>> = { Class: 'học', Exam: 'thi', Activity: 'ngoại khoá' };

/** Lịch có thể chứa cả hoạt động chỉ đang mở đăng ký, nên `Activity` cần cờ `registered: true`. */
function blueEvent(events: readonly ColorEvent[], today: Day, hm: HM): [Color, string] | null {
  for (const e of events) {
    const st = String(e.start ?? '');
    const en = String(e.end ?? e.start ?? '');
    const title = String(e.title ?? '');
    const what = BLUE_KIND[String(e.kind)];
    if (what === undefined) continue;
    if (e.kind === 'Activity' && e.registered !== true) continue;
    if (!st.includes('T') || st.slice(0, 10) !== today) continue;
    if (!(hmOf(st) <= hm && hm < hmOf(en))) continue;
    if (title.includes('NGHỈ')) continue;
    return ['blue', `giờ ${what}: ${title} (${hmOf(st)}–${hmOf(en)})`];
  }
  return null;
}

/** Giống bản cũ: "NGHỈ" phân biệt hoa thường; lượt đi bộ đang mở = đỏ bất kể đã bao lâu. */
export function colorNow(now: Date, inp: ColorInput): [Color, string] {
  const quiet = inp.quiet ?? DEFAULT_QUIET;
  const today = dayOfInstant(now);
  const hm = minToHm(minuteOfDay(now));

  const blue = blueEvent(inp.events, today, hm);
  if (blue) return blue;

  if (isNight(now, quiet)) return ['yellow', `giờ ngủ đêm (${label(now, quiet)})`];
  if (inp.sleepUntil && now.getTime() < instantOf(inp.sleepUntil)) return ['yellow', 'ngủ bù tối nay'];
  for (const [a, b] of inp.napFree) if (a <= hm && hm < b) return ['yellow', `giờ ngủ trưa (${a}–${b})`];

  const act = inp.walkActive;
  if (act && act.start) return ['red', `đang đi bộ (iCTSV, từ ${hmOf(act.start)})`];
  const sl = inp.walk.slot;
  if (inp.walk.red && sl && sl.start && hmOf(sl.start) <= hm && hm < hmOf(sl.end)) {
    return ['red', `giờ thể dục (${hmOf(sl.start)}–${hmOf(sl.end)})`];
  }

  for (const [a, b] of inp.prep) if (hmOf(a) <= hm && hm < hmOf(b)) return ['purple', `giờ đi học (${hmOf(a)}–${hmOf(b)})`];
  for (const m of mealsOf(today, inp.camp ? 'camp' : 'normal', inp.meals ?? DEFAULT_MEALS)) {
    if (m.start <= hm && hm < m.end) return ['purple', `giờ ${MEAL_LABEL[m.meal]} (${m.start}–${m.end})`];
  }
  return ['white', ''];
}
