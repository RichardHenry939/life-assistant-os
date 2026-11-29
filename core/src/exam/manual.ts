import { type Day } from '../time/clock.ts';
import { instantOf } from '../time/instant.ts';
import { type ExamEvent, ExamError } from './exam.ts';

export type ManualStatus = 'du_kien' | 'da_thi';

export interface ManualExam {
  id: string;
  code: string;
  name?: string | null;
  kind?: string | null;
  date?: Day | null;
  slot?: string | null;
  room?: string | null;
  format?: string | null;
  score?: string | null;
  expected?: string | null;
  source?: string | null;
}

export interface ManualStatusRow {
  code: string;
  name: string;
  kind: string | null;
  status: ManualStatus;
  date: Day | null;
  slot: string | null;
  room: string | null;
  format: string | null;
  score: string | null;
  note: string;
  source: string;
}

export const DEFAULT_SOURCE = 'lời chủ';
const KIND_VN: Record<string, string> = { GK: 'giữa kỳ', CK: 'cuối kỳ' };

const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim());
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function checkManual(e: ManualExam): ManualExam {
  if (!e || s(e.id) === '') throw new ExamError('thiếu id');
  if (s(e.code) === '') throw new ExamError('thiếu mã học phần');
  const d = s(e.date);
  if (d !== '' && (!DAY_RE.test(d) || Number.isNaN(instantOf(`${d}T00:00+07:00`)))) throw new ExamError(`ngày không hợp lệ: ${d}`);
  return e;
}

export function withSource(items: readonly ManualExam[]): ManualExam[] {
  return items.map((e) => ({ ...e, source: s(e.source) || DEFAULT_SOURCE }));
}

export function mergeManual<T>(digital: readonly T[], manual: readonly ManualExam[], keyOf: (x: T) => [string, string]): (T | ManualExam)[] {
  const known = new Set(digital.map((x) => keyOf(x).join('|')));
  const out: (T | ManualExam)[] = [...digital];
  for (const e of withSource(manual)) {
    const k = `${s(e.code)}|${s(e.date)}`;
    if (s(e.date) !== '' && known.has(k)) continue;
    out.push(e);
    known.add(k);
  }
  return out;
}

const pad = (n: string) => n.padStart(2, '0');

export function manualEvents(items: readonly ManualExam[], today: Day | null = null): (ExamEvent & { kind: 'Exam'; end: string; source: 'manual' })[] {
  const out: (ExamEvent & { kind: 'Exam'; end: string; source: 'manual' })[] = [];
  for (const e of withSource(items)) {
    const day = s(e.date);
    if (!DAY_RE.test(day)) continue;
    const hm = [...s(e.slot).matchAll(/(\d{1,2})h(\d{2})/g)].map((m) => `${pad(m[1]!)}:${m[2]}`);
    const iso = (t: string) => `${day}T${t}:00+07:00`;
    const start = hm.length ? iso(hm[0]!) : day;
    const end = hm.length >= 2 ? iso(hm[hm.length - 1]!) : start;
    const done = today !== null && day < today;
    const extra = [hm.length ? '' : s(e.slot), s(e.format), s(e.score) ? `điểm ${s(e.score)}` : '', done ? 'đã thi' : '', `nguồn: ${s(e.source)}`].filter(Boolean);
    const kind = s(e.kind) || 'GK';
    const tag = kind === 'GK' ? ' GK' : kind === 'CK' ? ' CK' : '';
    out.push({
      kind: 'Exam',
      title: `Thi${tag}: ${s(e.name) || s(e.code)}`,
      start,
      end,
      location: s(e.room),
      notes: `${s(e.code)} · ${kind}` + extra.map((x) => ` · ${x}`).join(''),
      source: 'manual',
    });
  }
  return out;
}

export function manualStatusOf(e: ManualExam, today: Day): ManualStatus | null {
  const d = s(e.date);
  if (d === '') return 'du_kien';
  return d < today ? 'da_thi' : null;
}

export function manualStatus(items: readonly ManualExam[], today: Day): ManualStatusRow[] {
  const rows: ManualStatusRow[] = [];
  for (const e of withSource(items)) {
    const st = manualStatusOf(e, today);
    if (st === null) continue;
    const kind = s(e.kind) || null;
    const lbl = kind ? KIND_VN[kind] ?? kind : '';
    const name = s(e.name) || s(e.code);
    rows.push({
      code: s(e.code),
      name: lbl ? `${name} (${lbl})` : name,
      kind,
      status: st,
      date: s(e.date) || null,
      slot: s(e.slot) || null,
      room: s(e.room) || null,
      format: s(e.format) || null,
      score: s(e.score) || null,
      note: [s(e.expected), s(e.slot), s(e.room), s(e.format), s(e.score) ? `điểm ${s(e.score)}` : ''].filter(Boolean).join('; '),
      source: s(e.source),
    });
  }
  const ord: Record<ManualStatus, number> = { du_kien: 0, da_thi: 1 };
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return rows.sort((a, b) => ord[a.status] - ord[b.status] || cmp(a.date ?? '', b.date ?? '') || cmp(a.code, b.code));
}
