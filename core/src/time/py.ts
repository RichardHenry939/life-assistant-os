import { TZ_OFFSET_MIN } from './clock.ts';
import { instantOf } from './instant.ts';

export { TzError } from './instant.ts';

export function parseIso(s: unknown): number {
  if (typeof s !== 'string') return Number.NaN;
  return instantOf(s);
}

export function pyRound(x: number): number {
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2);
  return Math.round(x);
}

export function pyG(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  if (x === 0) return '0';
  const strip = (s: string) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
  const [mant, ex] = x.toExponential(5).split('e') as [string, string];
  const e = Number(ex);
  if (e < -4 || e >= 6) return `${strip(mant)}e${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
  return strip(x.toFixed(Math.max(0, 5 - e)));
}

export function local7(ms: number): { h: number; m: number; s: number; day: number; month: number } {
  const d = new Date(ms + TZ_OFFSET_MIN * 60000);
  return { h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), day: d.getUTCDate(), month: d.getUTCMonth() + 1 };
}

export function pyFalsy(x: unknown): boolean {
  if (x === null || x === undefined || x === false || x === 0 || x === '') return true;
  if (Array.isArray(x)) return x.length === 0;
  if (typeof x === 'object') return Object.keys(x as object).length === 0;
  return false;
}
