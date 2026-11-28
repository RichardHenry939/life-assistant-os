// Chống muộn. Mọi thời điểm là tham số; lõi không đọc đồng hồ.
// Phần riêng trường (mã toà từ tên phòng, bản đồ tâm toà) thuộc gói HUST.
import { type Day, DAY_MIN, TZ_OFFSET_MIN, addDays, dayOfInstant, hmToMin, minToHm } from '../time/clock.ts';
import { type QuietConfig, DEFAULT_QUIET, nightEnd } from '../time/quiet.ts';
import { instantOf } from '../time/instant.ts';

/** Số phút tím trước giờ vào lớp. */
export const PREP_MIN = 15;
/** Buổi trực tiếp đầu ngày bắt đầu trước giờ này thì tím từ giờ dậy. */
export const EARLY_BEFORE = '08:00';

/** Một mục lịch (buổi học, thi, việc...). Chỉ những trường luật này đọc. */
export interface LateEvent {
  id?: string;
  kind?: string;
  /** ISO có giờ (`YYYY-MM-DDTHH:MM:SS+07:00`); chỉ có ngày thì không tính. */
  start?: string;
  end?: string;
  title?: unknown;
  location?: unknown;
  /** Hình thức tham dự đã xác định: 'online' | 'truc_tiep' | khác (= chưa rõ, suy từ chữ). */
  attend?: unknown;
}

/** Chuỗi ISO `YYYY-MM-DDTHH:MM+07:00` (đến phút), như bản cũ trả cho đoạn tím. */
export type IsoMin = string;
export type PrepSpan = [IsoMin, IsoMin];

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Buổi học online? `attend` đã xác định thì theo nó; còn lại suy từ chữ:
 * tiêu đề có "online", hoặc phòng có "online"/"teams" (không phân biệt hoa thường).
 * Ví dụ bản cũ: tiêu đề chứa "Teams" KHÔNG tính là online (chỉ phòng mới xét "teams").
 */
export function isOnline(c: LateEvent): boolean {
  if (c.attend === 'online') return true;
  if (c.attend === 'truc_tiep') return false;
  const title = text(c.title).toLowerCase();
  const loc = text(c.location).toLowerCase();
  return title.includes('online') || loc.includes('online') || loc.includes('teams');
}

/**
 * Buổi học TRỰC TIẾP của ngày `day`, theo giờ bắt đầu.
 * Ngày của buổi = ngày GMT+7 của giờ bắt đầu (bản cũ so 10 ký tự đầu của chuỗi `start`).
 */
export function offlineClasses(day: Day, events: readonly LateEvent[]): LateEvent[] {
  return events
    .filter((e) => {
      const s = typeof e.start === 'string' ? e.start : '';
      return (
        e.kind === 'Class' &&
        s.includes('T') &&
        dayOfInstant(new Date(instant(s))) === day &&
        !text(e.title).includes('NGHỈ') &&
        !isOnline(e)
      );
    })
    .sort((a, b) => instant(a.start as string) - instant(b.start as string));
}

function instant(s: string): number {
  const t = instantOf(s);
  if (Number.isNaN(t)) throw new Error(`thời điểm không hợp lệ: ${s}`);
  return t;
}

/** Số phút (GMT+7, tính từ 00:00 của `day`) → `YYYY-MM-DDTHH:MM+07:00`; âm/≥1440 thì sang ngày khác. */
function isoMin(day: Day, m: number): IsoMin {
  const shift = Math.floor(m / DAY_MIN);
  return `${addDays(day, shift)}T${minToHm(m - shift * DAY_MIN)}+07:00`;
}

/** Phút GMT+7 của thời điểm `s`, tính từ 00:00 ngày `day` (có thể âm hoặc vượt 1440). */
function minuteFrom(day: Day, s: string): number {
  const local = Math.floor(instant(s) / 60000) + TZ_OFFSET_MIN;
  const dayStart = instantOf(`${day}T00:00:00Z`) / 60000;
  return local - dayStart;
}

/**
 * Đoạn tím "chuẩn bị đi học" của ngày `day`: mỗi buổi trực tiếp tím 15 phút trước giờ vào;
 * buổi trực tiếp ĐẦU TIÊN nếu vào trước 08:00 thì tím từ giờ dậy (hoặc từ 15 phút trước, nếu sớm hơn giờ dậy).
 * KHÁC bản cũ: các đoạn CHỒNG nhau gộp thành một. Đoạn chỉ chạm nhau không gộp — màu vẫn liền, chỉ khác lý do hiển thị.
 */
export function prepSpans(day: Day, events: readonly LateEvent[], cfg: QuietConfig = DEFAULT_QUIET): PrepSpan[] {
  const wake = hmToMin(nightEnd(day, cfg));
  const spans: [number, number][] = offlineClasses(day, events).map((c, i) => {
    const s = minuteFrom(day, c.start as string);
    let from = s - PREP_MIN;
    if (i === 0 && s < hmToMin(EARLY_BEFORE)) from = Math.min(from, wake);
    return [from, s];
  });
  const merged: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1];
    if (last && a < last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged.map(([a, b]) => [isoMin(day, a), isoMin(day, b)]);
}
