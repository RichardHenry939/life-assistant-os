// Lịch thi nhập tay cho môn chỉ thông báo miệng; ra `ExamEvent` (mã môn đầu `notes`) để dùng chung upcoming / subject / review.
// Chưa rõ ngày: không bịa ngày, chỉ hiện "dự kiến"; ngày đã qua → "đã thi"; còn tới → đi đường lịch thi thường.
// Gộp với nguồn số: nguồn số đã có đúng môn + ngày thì giữ nguồn số, bỏ mục nhập tay.
import { type Day } from '../time/clock.ts';
import { instantOf } from '../time/instant.ts';
import { type ExamEvent, ExamError } from './exam.ts';

export type ManualStatus = 'du_kien' | 'da_thi';

/** Một kỳ thi nhập tay (tên trường bản cũ trong ngoặc). */
export interface ManualExam {
  id: string;
  /** Mã học phần (`ma_hp`). */
  code: string;
  /** Tên học phần (`ten_hp`); trống → dùng mã. */
  name?: string | null;
  /** 'GK' | 'CK' | khác (`loai`). */
  kind?: string | null;
  /** Ngày thi 'YYYY-MM-DD' (`ngay`); trống = chưa rõ ngày. */
  date?: Day | null;
  /** Kíp / giờ bằng chữ (`kip`), vd "8h10-9h40", "buổi tối". */
  slot?: string | null;
  /** Phòng / địa điểm (`phong`). */
  room?: string | null;
  /** Hình thức thi (`hinh_thuc`). */
  format?: string | null;
  /** Điểm thành phần (`diem`), chữ tự do vd "7/10". */
  score?: string | null;
  /** Câu dự kiến khi chưa rõ ngày (`du_kien`). */
  expected?: string | null;
  /** Nguồn (`nguon`); trống → "lời chủ". */
  source?: string | null;
}

/** Dòng bảng trạng thái lịch thi của mục nhập tay (cùng khoá với `exam_status` bản cũ). */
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
  /** Ghi chú gộp: dự kiến; kíp; phòng; hình thức; điểm. */
  note: string;
  source: string;
}

export const DEFAULT_SOURCE = 'lời chủ';
const KIND_VN: Record<string, string> = { GK: 'giữa kỳ', CK: 'cuối kỳ' };

const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim());
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Kiểm một mục trước khi lưu; sai thì ném `ExamError`. Ngày trống được phép (chưa rõ ngày). */
export function checkManual(e: ManualExam): ManualExam {
  if (!e || s(e.id) === '') throw new ExamError('thiếu id');
  if (s(e.code) === '') throw new ExamError('thiếu mã học phần');
  const d = s(e.date);
  if (d !== '' && (!DAY_RE.test(d) || Number.isNaN(instantOf(`${d}T00:00+07:00`)))) throw new ExamError(`ngày không hợp lệ: ${d}`);
  return e;
}

/** Mục nhập tay kèm nguồn mặc định "lời chủ". */
export function withSource(items: readonly ManualExam[]): ManualExam[] {
  return items.map((e) => ({ ...e, source: s(e.source) || DEFAULT_SOURCE }));
}

/**
 * Gộp nguồn số với nhập tay. `digital` là các kỳ thi đã có (khoá = mã + ngày, đọc qua `keyOf`).
 * Mục nhập tay có ngày trùng khoá nguồn số → bỏ (giữ nguồn số); còn lại → thêm vào cuối.
 */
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

/** Mục lịch kiểu `ExamEvent` của các mục nhập tay CÓ ngày. Kíp "8h10-9h40" → giờ bắt đầu / kết thúc; không đọc được → cả ngày. */
export function manualEvents(items: readonly ManualExam[], today: Day | null = null): (ExamEvent & { kind: 'Exam'; end: string; source: 'manual' })[] {
  const out: (ExamEvent & { kind: 'Exam'; end: string; source: 'manual' })[] = [];
  for (const e of withSource(items)) {
    const day = s(e.date);
    if (!DAY_RE.test(day)) continue; // chưa rõ ngày: không bịa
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

/** Trạng thái một mục nhập tay hôm nay: chưa rõ ngày → 'du_kien'; đã qua → 'da_thi'; còn tới → null (đi đường lịch thi thường). */
export function manualStatusOf(e: ManualExam, today: Day): ManualStatus | null {
  const d = s(e.date);
  if (d === '') return 'du_kien';
  return d < today ? 'da_thi' : null;
}

/** Dòng bảng trạng thái cho các mục nhập tay chưa rõ ngày hoặc đã thi, xếp: dự kiến trước, rồi ngày, rồi mã. */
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
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0); // so theo mã ký tự (tất định, không theo locale máy)
  return rows.sort((a, b) => ord[a.status] - ord[b.status] || cmp(a.date ?? '', b.date ?? '') || cmp(a.code, b.code));
}
