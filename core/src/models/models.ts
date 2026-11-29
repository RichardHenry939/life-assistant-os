
export interface Model {
  id: string;
  quant: string;
  format: string;
  params: string;
  paramsB: number;
  arch: string;
  sizeBytes: number;
  kind: 'llm' | 'embedding';
}

export type Task = 'reader' | 'chat' | 'lecture' | 'night';
export const TASKS: readonly Task[] = ['reader', 'chat', 'lecture', 'night'];
export const TASK_LABEL: Record<Task, string> = {
  reader: 'Đọc việc', chat: 'Ghế chat', lecture: 'Dịch thuật viên ghi bài giảng', night: 'Xử lý đêm',
};
export const DAY_TASKS: readonly Task[] = ['reader', 'chat', 'lecture'];
export const NIGHT_TASKS: readonly Task[] = ['night'];

export type Assignment = Record<Task, string | null>;
export const DEFAULT_ASSIGNMENT: Assignment = {
  reader: 'liquid/lfm2.5-1.2b', chat: 'qwen3-8b', lecture: 'qwen3-8b', night: 'qwen3-14b',
};

export type Frame = 'day' | 'night';

export const GB = 1e9;
export const CTX_TOKENS = 8192;
export const BASE_GB = 2;
export const MAX_ROTATING = 2;
export const CEIL = {
  noAi: 2,
  normal: 3.5,
  day1: 10,
  day2: 16.5,
  night: 13,
} as const;

export const KV_COEF = 0.21;
export const KV_EXP = 0.8;

export function estimateRamGB(m: Model, ctx: number = CTX_TOKENS): number {
  const kv = KV_COEF * Math.pow(Math.max(m.paramsB, 0), KV_EXP) * (ctx / CTX_TOKENS);
  return round2(m.sizeBytes / GB + kv);
}
const round2 = (x: number) => Math.round(x * 100) / 100;

export type Catalog = readonly Model[];
export const find = (cat: Catalog, id: string | null | undefined) => (id ? cat.find((m) => m.id === id) : undefined);

export function ceilingGB(frame: Frame, hasReader: boolean, rotating: number): number {
  if (frame === 'night') return rotating === 0 ? CEIL.noAi : CEIL.night;
  if (rotating === 0) return hasReader ? CEIL.normal : CEIL.noAi;
  return rotating === 1 ? CEIL.day1 : CEIL.day2;
}

export type Verdict =
  | { ok: true; totalGB: number; ceilingGB: number }
  | { ok: false; reason: string; totalGB?: number; ceilingGB?: number };

const fmt = (x: number) => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

export function canLoad(cat: Catalog, frame: Frame, loaded: readonly string[], want: string, readerId: string | null = null): Verdict {
  const m = find(cat, want);
  if (!m) return { ok: false, reason: `Không có mô hình "${want}" trong kho.` };
  if (m.kind !== 'llm') return { ok: false, reason: `${m.id} là mô hình nhúng (embedding), không sinh chữ — không gắn được nhiệm vụ.` };
  const set = [...new Set([...loaded, want])];
  for (const id of set) if (!find(cat, id)) return { ok: false, reason: `Không có mô hình "${id}" trong kho.` };
  if (frame === 'night' && set.length > 1) return { ok: false, reason: 'Đêm chỉ nạp 1 mô hình (đã gỡ đọc việc); gỡ mô hình đang nạp trước.' };
  const hasReader = frame === 'day' && !!readerId && set.includes(readerId);
  const rotating = set.filter((id) => !(frame === 'day' && id === readerId)).length;
  if (frame === 'day' && rotating > MAX_ROTATING) return { ok: false, reason: `Ngày tối đa ${MAX_ROTATING} slot thay phiên ngoài Đọc việc.` };
  const total = round2(BASE_GB + set.reduce((s, id) => s + estimateRamGB(find(cat, id)!), 0));
  const ceil = ceilingGB(frame, hasReader, rotating);
  if (total > ceil) {
    const what = frame === 'night' ? 'trần đêm' : rotating === 0 ? 'trần lúc thường' : `trần ngày khi nạp ${rotating} mô hình thay phiên`;
    return { ok: false, totalGB: total, ceilingGB: ceil,
      reason: `Ước ${fmt(total)} GB vượt ${what} ${fmt(ceil)} GB (gồm UC ${fmt(BASE_GB)} GB; ${m.id} ≈ ${fmt(estimateRamGB(m))} GB).` };
  }
  return { ok: true, totalGB: total, ceilingGB: ceil };
}

export interface Slot { model: string; tasks: Task[]; ramGB: number }
export interface Plan {
  frame: Frame;
  slots: Slot[];
  unassigned: Task[];
  totalGB: number;
  ceilingGB: number;
  ok: boolean;
  reason?: string;
}

export function planFrame(cat: Catalog, frame: Frame, a: Assignment): Plan {
  const tasks = frame === 'day' ? DAY_TASKS : NIGHT_TASKS;
  const slots: Slot[] = [];
  const unassigned: Task[] = [];
  let reason: string | undefined;
  const loaded: string[] = [];
  const readerId = frame === 'day' ? a.reader : null;
  for (const t of tasks) {
    const id = a[t];
    if (!id) { unassigned.push(t); continue; }
    const s = slots.find((x) => x.model === id);
    if (s) { s.tasks.push(t); continue; }
    const v = canLoad(cat, frame, loaded, id, readerId);
    if (!v.ok) { reason ??= `${TASK_LABEL[t]}: ${v.reason}`; }
    const m = find(cat, id);
    slots.push({ model: id, tasks: [t], ramGB: m ? estimateRamGB(m) : 0 });
    loaded.push(id);
  }
  const hasReader = frame === 'day' && !!readerId && loaded.includes(readerId);
  const rotating = loaded.filter((id) => !(frame === 'day' && id === readerId)).length;
  const totalGB = round2(BASE_GB + slots.reduce((s, x) => s + x.ramGB, 0));
  const plan: Plan = { frame, slots, unassigned, totalGB, ceilingGB: ceilingGB(frame, hasReader, Math.min(rotating, MAX_ROTATING)), ok: !reason };
  if (reason) plan.reason = reason;
  return plan;
}

export function tryAssign(cat: Catalog, a: Assignment, task: Task, model: string | null): { ok: true; next: Assignment } | { ok: false; reason: string } {
  const next: Assignment = { ...a, [task]: model };
  for (const f of ['day', 'night'] as const) {
    const tasks = f === 'day' ? DAY_TASKS : NIGHT_TASKS;
    if (!tasks.includes(task)) continue;
    const p = planFrame(cat, f, next);
    if (!p.ok) return { ok: false, reason: p.reason ?? 'Vượt trần.' };
  }
  return { ok: true, next };
}

export const NIGHT_DEFAULT = { start: 22 * 60, end: 6 * 60 } as const;

export function frameAt(minute: number, nightStart: number, nightEnd: number): Frame {
  const inNight = nightStart > nightEnd ? (minute >= nightStart || minute < nightEnd) : (minute >= nightStart && minute < nightEnd);
  return inNight ? 'night' : 'day';
}

export function transition(loaded: readonly string[], target: Plan): { unload: string[]; load: string[] } {
  const want = target.slots.map((s) => s.model);
  return { unload: loaded.filter((id) => !want.includes(id)), load: want.filter((id) => !loaded.includes(id)) };
}

export function tasksOf(a: Assignment, model: string): Task[] {
  return TASKS.filter((t) => a[t] === model);
}
