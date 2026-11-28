// Luật chung nhóm Học tập: quy đổi bậc / hạn chứng chỉ, chọn môn thể chất tự chọn theo cấp, kiểm biểu mẫu kỳ hè.
// Không chứa quy định riêng trường: danh mục chứng chỉ, bảng quy đổi, kho môn thể chất, trần tín kỳ hè, ngày hôm nay là tham số.
import { type Day, toDay } from '../time/clock.ts';

export interface Band { band: string; lv: number; cefr?: string }
/** Một loại chứng chỉ trong danh mục: `bands` (một điểm) hoặc `parts` (mỗi kỹ năng một thang). `months` = 0: không thời hạn. */
export interface CatalogCert { lang: string; name: string; months: number; bands?: Band[]; parts?: Record<string, Band[]> }
export type Muc = 'Đã có' | 'Mục tiêu' | 'Đã hết hạn';

const MS_DAY = 86_400_000;
const utc = (x: Day): number => { const d = toDay(x); return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))); };

/** Cộng tháng như bản cũ (`setUTCMonth`): 31/01 + 1 tháng tràn sang 03/03. */
export function addMonths(day: Day, months: number): Day {
  const d = new Date(utc(day));
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** Số ngày từ `a` tới `b` (âm nếu `b` trước `a`). */
export function daysBetween(a: Day, b: Day): number {
  return Math.round((utc(b) - utc(a)) / MS_DAY);
}

/** Bậc của chứng chỉ: theo band, hoặc kỹ năng thấp nhất khi có `parts`; thiếu band / kỹ năng → null. */
export function certLevel(c: CatalogCert, band: string, parts: Record<string, string> = {}): number | null {
  if (c.parts) {
    const lvs = Object.entries(c.parts).map(([k, bs]) => bs.find((b) => b.band === parts[k])?.lv ?? null);
    return lvs.length && lvs.every((x) => x != null) ? Math.min(...(lvs as number[])) : null;
  }
  return (c.bands || []).find((b) => b.band === band)?.lv ?? null;
}

export interface DatesIn { issued?: string; expiry?: string; forgot?: boolean }
/** Ngày hết hạn: quên ngày cấp → lấy ngày hết hạn gõ tay; có ngày cấp → cấp + `months`; `months` = 0 → không thời hạn. */
export function certExpiry(c: CatalogCert, d: DatesIn): { expiry: Day | null; noExpiry: boolean } {
  if (!c.months) return { expiry: null, noExpiry: true };
  if (d.forgot) return { expiry: d.expiry ? toDay(d.expiry) : null, noExpiry: false };
  return { expiry: d.issued ? addMonths(d.issued, c.months) : null, noExpiry: false };
}

/** Mục hiện tại: chứng chỉ Đã có qua ngày hết hạn tự sang Đã hết hạn; số ngày còn lại (null nếu không rõ / không hạn). */
export function certStatus(muc: Muc, expiry: Day | null, today: Day): { muc: Muc; daysLeft: number | null } {
  if (muc === 'Mục tiêu' || !expiry) return { muc, daysLeft: null };
  const left = daysBetween(today, expiry);
  return { muc: left < 0 ? 'Đã hết hạn' : 'Đã có', daysLeft: left };
}

/* ---------- môn thể chất tự chọn ---------- */
export type PeState = 'passed' | 'taking' | 'chosen' | 'open' | 'locked';
export interface PeItem { code: string; base: string; level?: string; state: PeState; sem?: string; [k: string]: unknown }

const lvOf = (i: PeItem): number => Number(i.level || 0);
const prevOf = (xs: readonly PeItem[], i: PeItem): PeItem | undefined =>
  lvOf(i) > 1 ? xs.find((x) => x.base === i.base && lvOf(x) === lvOf(i) - 1) : undefined;
const nextOf = (xs: readonly PeItem[], i: PeItem): PeItem | undefined =>
  i.level ? xs.find((x) => x.base === i.base && lvOf(x) === lvOf(i) + 1) : undefined;
const has = (i: PeItem | undefined): boolean => !!i && (i.state === 'passed' || i.state === 'taking' || i.state === 'chosen');

/** Mở / khoá lại môn cấp sau theo cấp trước (cấp k > 1 chỉ mở khi cấp k−1 đã đạt / đang học / đã chọn). */
function relock(xs: PeItem[]): PeItem[] {
  return xs.map((i) => {
    if (i.state !== 'open' && i.state !== 'locked') return i;
    const p = prevOf(xs, i);
    return { ...i, state: !p || has(p) ? 'open' : 'locked' };
  });
}

/**
 * Chọn (`sem` ≠ '') hoặc bỏ chọn (`sem` = '') một môn tự chọn → [được, lý do, danh sách mới].
 * `semOrder` = thứ tự các kỳ (để cấp sau không học trước / cùng kỳ với cấp trước).
 */
export function peChoose(items: readonly PeItem[], code: string, sem: string, semOrder: readonly string[]): [boolean, string, PeItem[]] {
  const xs = items.map((i) => ({ ...i }));
  const it = xs.find((i) => i.code === code);
  const no = (m: string): [boolean, string, PeItem[]] => [false, m, items.map((i) => ({ ...i }))];
  if (!it) return no('Không có môn ' + code + '.');
  if (it.state !== 'open' && it.state !== 'chosen') return no(code + ' không chọn được (' + it.state + ').');
  if (!sem) {
    if (it.state !== 'chosen') return no(code + ' chưa được chọn.');
    const n = nextOf(xs, it);
    if (n && (n.state === 'chosen')) return no('Bỏ chọn ' + n.code + ' trước (cấp sau đã chọn).');
    delete it.sem; it.state = 'open';
    return [true, '', relock(xs)];
  }
  const k = semOrder.indexOf(sem);
  if (k < 0) return no('Không có kỳ ' + sem + '.');
  const p = prevOf(xs, it);
  if (p && p.state === 'chosen' && p.sem && semOrder.indexOf(p.sem) >= k) return no(code + ' phải học sau kỳ của cấp trước (' + p.sem + ').');
  const n = nextOf(xs, it);
  if (n && n.state === 'chosen' && n.sem && semOrder.indexOf(n.sem) <= k) return no(code + ' phải học trước kỳ của cấp sau (' + n.sem + ').');
  it.state = 'chosen'; it.sem = sem;
  return [true, '', relock(xs)];
}

/** Số môn đã đạt / đã chọn. */
export function peCount(items: readonly PeItem[]): { passed: number; chosen: number } {
  return { passed: items.filter((i) => i.state === 'passed').length, chosen: items.filter((i) => i.state === 'chosen').length };
}

/* ---------- kỳ hè ---------- */
export interface SummerDraft { choice?: string; company?: string; credits?: string | number; [k: string]: unknown }
/** Kiểm biểu mẫu kỳ hè; `maxCredits` = trần tín học hè (quy định trường, truyền vào). */
export function summerCheck(d: SummerDraft, maxCredits: number): [boolean, string] {
  if (!d.choice) return [false, 'Chọn học hè, nghỉ hay thực tập.'];
  if (d.choice === 'Internship' && !String(d.company ?? '').trim()) return [false, 'Thực tập: điền tên công ty.'];
  if (d.choice === 'Study Summer' && String(d.credits ?? '').trim() !== '') {
    const n = Number(d.credits);
    if (!Number.isInteger(n) || n < 1 || n > maxCredits) return [false, 'Số tín học hè từ 1 đến ' + maxCredits + '.'];
  }
  return [true, ''];
}
