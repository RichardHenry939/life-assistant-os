import { type Day, toDay } from '../time/clock.ts';

export interface Band { band: string; lv: number; cefr?: string }
export interface CatalogCert { lang: string; name: string; months: number; bands?: Band[]; parts?: Record<string, Band[]> }
export type Muc = 'Đã có' | 'Mục tiêu' | 'Đã hết hạn';

const MS_DAY = 86_400_000;
const utc = (x: Day): number => { const d = toDay(x); return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))); };

export function addMonths(day: Day, months: number): Day {
  const d = new Date(utc(day));
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: Day, b: Day): number {
  return Math.round((utc(b) - utc(a)) / MS_DAY);
}

export function certLevel(c: CatalogCert, band: string, parts: Record<string, string> = {}): number | null {
  if (c.parts) {
    const lvs = Object.entries(c.parts).map(([k, bs]) => bs.find((b) => b.band === parts[k])?.lv ?? null);
    return lvs.length && lvs.every((x) => x != null) ? Math.min(...(lvs as number[])) : null;
  }
  return (c.bands || []).find((b) => b.band === band)?.lv ?? null;
}

export interface DatesIn { issued?: string; expiry?: string; forgot?: boolean }
export function certExpiry(c: CatalogCert, d: DatesIn): { expiry: Day | null; noExpiry: boolean } {
  if (!c.months) return { expiry: null, noExpiry: true };
  if (d.forgot) return { expiry: d.expiry ? toDay(d.expiry) : null, noExpiry: false };
  return { expiry: d.issued ? addMonths(d.issued, c.months) : null, noExpiry: false };
}

export function certStatus(muc: Muc, expiry: Day | null, today: Day): { muc: Muc; daysLeft: number | null } {
  if (muc === 'Mục tiêu' || !expiry) return { muc, daysLeft: null };
  const left = daysBetween(today, expiry);
  return { muc: left < 0 ? 'Đã hết hạn' : 'Đã có', daysLeft: left };
}

export type PeState = 'passed' | 'taking' | 'chosen' | 'open' | 'locked';
export interface PeItem { code: string; base: string; level?: string; state: PeState; sem?: string; [k: string]: unknown }

const lvOf = (i: PeItem): number => Number(i.level || 0);
const prevOf = (xs: readonly PeItem[], i: PeItem): PeItem | undefined =>
  lvOf(i) > 1 ? xs.find((x) => x.base === i.base && lvOf(x) === lvOf(i) - 1) : undefined;
const nextOf = (xs: readonly PeItem[], i: PeItem): PeItem | undefined =>
  i.level ? xs.find((x) => x.base === i.base && lvOf(x) === lvOf(i) + 1) : undefined;
const has = (i: PeItem | undefined): boolean => !!i && (i.state === 'passed' || i.state === 'taking' || i.state === 'chosen');

function relock(xs: PeItem[]): PeItem[] {
  return xs.map((i) => {
    if (i.state !== 'open' && i.state !== 'locked') return i;
    const p = prevOf(xs, i);
    return { ...i, state: !p || has(p) ? 'open' : 'locked' };
  });
}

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

export function peCount(items: readonly PeItem[]): { passed: number; chosen: number } {
  return { passed: items.filter((i) => i.state === 'passed').length, chosen: items.filter((i) => i.state === 'chosen').length };
}

export interface SummerDraft { choice?: string; company?: string; credits?: string | number; [k: string]: unknown }
export function summerCheck(d: SummerDraft, maxCredits: number): [boolean, string] {
  if (!d.choice) return [false, 'Chọn học hè, nghỉ hay thực tập.'];
  if (d.choice === 'Internship' && !String(d.company ?? '').trim()) return [false, 'Thực tập: điền tên công ty.'];
  if (d.choice === 'Study Summer' && String(d.credits ?? '').trim() !== '') {
    const n = Number(d.credits);
    if (!Number.isInteger(n) || n < 1 || n > maxCredits) return [false, 'Số tín học hè từ 1 đến ' + maxCredits + '.'];
  }
  return [true, ''];
}
