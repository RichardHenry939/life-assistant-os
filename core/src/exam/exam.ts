import { type Day } from '../time/clock.ts';

export interface ExamEvent {
  title?: string | null;
  notes?: string | null;
  start: string;
  location?: string | null;
}

export const DAYS_BEFORE: readonly number[] = [1, 2];

const str = (x: unknown): string => (x === null || x === undefined || x === '' ? '' : String(x));

export function examCode(e: ExamEvent): string {
  return str(e.notes).split(' · ')[0]!.trim();
}

export function examName(e: ExamEvent): string {
  return str(e.title).replace(/^Thi( GK)?:\s*/u, '').trim();
}

export type ExamCounts = (e: ExamEvent) => boolean;
const ALL: ExamCounts = () => true;

export interface ExemptRule {
  code?: RegExp;
  name?: RegExp;
}

export class ExamError extends Error {
  readonly pyType = 'ValueError';
  constructor(msg: string) {
    super(msg);
    this.name = 'ExamError';
  }
}

function dayNum(s: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ExamError(`ngày không hợp lệ: ${s}`);
  const t = Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  if (new Date(t).toISOString().slice(0, 10) !== s) throw new ExamError(`ngày không hợp lệ: ${s}`);
  return t / 86400000;
}

const byStart = (a: ExamEvent, b: ExamEvent) => {
  const x = str(a.start);
  const y = str(b.start);
  return x < y ? -1 : x > y ? 1 : 0;
};

export function upcoming(today: Day, evs: readonly ExamEvent[], counts: ExamCounts = ALL): ExamEvent[] {
  const d0 = dayNum(today);
  let near: number | null = null;
  const out: ExamEvent[] = [];
  for (const e of evs.filter(counts).sort(byStart)) {
    const day = dayNum(str(e.start).slice(0, 10));
    if (!DAYS_BEFORE.includes(day - d0)) continue;
    if (near === null) near = day;
    if (day === near) out.push(e);
  }
  return out;
}

export function examToday(today: Day, evs: readonly ExamEvent[], counts: ExamCounts = ALL): boolean {
  return evs.filter(counts).some((e) => str(e.start).slice(0, 10) === today);
}

export function subject(today: Day, evs: readonly ExamEvent[], counts: ExamCounts = ALL): string | null {
  const ex = upcoming(today, evs, counts);
  if (ex.length === 0) return null;
  const names = [...new Set(ex.map(examName))];
  const s = str(ex[0]!.start);
  return `Ôn thi: ${names.join(', ')} (${s.slice(8, 10)}/${s.slice(5, 7)})`;
}

export function exempt(e: ExamEvent, rule: ExemptRule = {}): boolean {
  return Boolean((rule.code && rule.code.test(examCode(e))) || (rule.name && rule.name.test(examName(e))));
}

export interface ReviewTask {
  kind: 'Review';
  title: string;
  start: Day;
  exam: string;
  examLocation: string;
  course: string;
  locked: true;
}

export function review(today: Day, evs: readonly ExamEvent[], rule: ExemptRule = {}): ReviewTask[] {
  const first = new Map<string, ExamEvent>();
  for (const e of evs.filter((x) => !exempt(x, rule)).sort(byStart)) {
    if (str(e.start).slice(0, 10) < today) continue;
    const k = examCode(e) || examName(e);
    if (!first.has(k)) first.set(k, e);
  }
  return [...first.values()].sort(byStart).map((e) => {
    const code = examCode(e);
    return {
      kind: 'Review',
      title: `Ôn thi định kỳ hằng ngày môn ${examName(e)}` + (code ? ` (${code})` : ''),
      start: today,
      exam: e.start,
      examLocation: str(e.location),
      course: code,
      locked: true,
    };
  });
}
