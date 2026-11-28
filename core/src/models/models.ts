// Mô hình AI: danh mục, ước RAM, luật slot, trần NGÀY / ĐÊM, canLoad, kế hoạch nạp / gỡ. Không đọc tệp, không nạp, không đọc đồng hồ.
// Đi tắt: RAM là ƯỚC theo số tham số, không theo kiến trúc thật; bộ nạp thật phải đo sau khi nạp, vượt trần thì gỡ và báo.
// BASE_GB = 2 là số giả định cho vỏ + lõi + phụ, chưa đo; có số đo thì thay KV_COEF / KV_EXP và BASE_GB.

/** Một mô hình trong kho (chỉ siêu dữ liệu, lấy từ `lms ls`). */
export interface Model {
  id: string;            // khoá mô hình, vd 'qwen3-8b'
  quant: string;         // ký hiệu lượng tử, vd 'Q4_K_M'
  format: string;        // định dạng tệp, vd 'GGUF'
  params: string;        // số tham số như kho ghi, vd '8B', '35B-A3B'
  paramsB: number;       // số tham số tổng (tỉ) để ước KV
  arch: string;
  sizeBytes: number;     // dung lượng tệp
  kind: 'llm' | 'embedding';
}

export type Task = 'reader' | 'chat' | 'lecture' | 'night';
export const TASKS: readonly Task[] = ['reader', 'chat', 'lecture', 'night'];
export const TASK_LABEL: Record<Task, string> = {
  reader: 'Đọc việc', chat: 'Ghế chat', lecture: 'Dịch thuật viên ghi bài giảng', night: 'Xử lý đêm',
};
/** Nhiệm vụ chạy ở khung ngày / đêm. Đọc việc = slot cố định ngày; ghế chat + dịch thuật = 2 slot thay phiên. */
export const DAY_TASKS: readonly Task[] = ['reader', 'chat', 'lecture'];
export const NIGHT_TASKS: readonly Task[] = ['night'];

export type Assignment = Record<Task, string | null>;
export const DEFAULT_ASSIGNMENT: Assignment = {
  reader: 'liquid/lfm2.5-1.2b', chat: 'qwen3-8b', lecture: 'qwen3-8b', night: 'qwen3-14b',
};

export type Frame = 'day' | 'night';

export const GB = 1e9;
export const CTX_TOKENS = 8192;
export const BASE_GB = 2;          // UC không AI (vỏ + lõi + phụ, kể cả ghi bài giảng)
export const MAX_ROTATING = 2;     // tối đa 2 slot thay phiên (ngày)
export const CEIL = {
  noAi: 2,          // không mô hình nào
  normal: 3.5,      // lúc thường: + đọc việc
  day1: 10,         // ngày: + 1 mô hình thay phiên
  day2: 16.5,       // ngày: + 2 mô hình thay phiên
  night: 13,        // đêm: gỡ đọc việc, đúng 1 mô hình
} as const;

// Hệ số ước KV cho 8k token: kv ≈ KV_COEF · P^KV_EXP (GB, P tính bằng tỉ).
// Chọn cho khớp số ước tay: lfm2.5-1.2b ≈ 1,5 GB; qwen3-8b ≈ 6,1–6,4; qwen3-14b ≈ 10,6–10,7.
export const KV_COEF = 0.21;
export const KV_EXP = 0.8;

/** Ước RAM khi nạp (GB): tệp + KV ngữ cảnh `ctx` token (tỉ lệ thuận với ctx). LÀ ƯỚC. */
export function estimateRamGB(m: Model, ctx: number = CTX_TOKENS): number {
  const kv = KV_COEF * Math.pow(Math.max(m.paramsB, 0), KV_EXP) * (ctx / CTX_TOKENS);
  return round2(m.sizeBytes / GB + kv);
}
const round2 = (x: number) => Math.round(x * 100) / 100;

export type Catalog = readonly Model[];
export const find = (cat: Catalog, id: string | null | undefined) => (id ? cat.find((m) => m.id === id) : undefined);

/** Trần tổng RAM UC cho một tổ hợp nạp. */
export function ceilingGB(frame: Frame, hasReader: boolean, rotating: number): number {
  if (frame === 'night') return rotating === 0 ? CEIL.noAi : CEIL.night;
  if (rotating === 0) return hasReader ? CEIL.normal : CEIL.noAi;
  return rotating === 1 ? CEIL.day1 : CEIL.day2;
}

export type Verdict =
  | { ok: true; totalGB: number; ceilingGB: number }
  | { ok: false; reason: string; totalGB?: number; ceilingGB?: number };

const fmt = (x: number) => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/**
 * Có nạp được `want` khi đang nạp `loaded` không (khung `frame`)?
 * `readerId` = mô hình của slot Đọc việc (slot cố định ngày, không tính vào 2 slot thay phiên).
 * Hai nhiệm vụ cùng một mô hình = một bản: `want` đã có trong `loaded` thì không cộng thêm.
 */
export function canLoad(cat: Catalog, frame: Frame, loaded: readonly string[], want: string, readerId: string | null = null): Verdict {
  const m = find(cat, want);
  if (!m) return { ok: false, reason: `Không có mô hình "${want}" trong kho.` };
  if (m.kind !== 'llm') return { ok: false, reason: `${m.id} là mô hình nhúng (embedding), không sinh chữ — không gắn được nhiệm vụ.` };
  const set = [...new Set([...loaded, want])];
  for (const id of set) if (!find(cat, id)) return { ok: false, reason: `Không có mô hình "${id}" trong kho.` };
  // Đêm: đọc việc đã gỡ (planFrame không đưa nó vào), chỉ 1 mô hình.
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
  slots: Slot[];          // mô hình nạp trong khung (mỗi mô hình một bản)
  unassigned: Task[];     // nhiệm vụ của khung chưa có mô hình (UC báo rõ)
  totalGB: number;        // gồm BASE_GB
  ceilingGB: number;
  ok: boolean;
  reason?: string;
}

/** Kế hoạch nạp của một khung: ngày = Đọc việc + Ghế chat + Dịch thuật (lúc cùng chạy); đêm = chỉ Xử lý đêm. */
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
    if (s) { s.tasks.push(t); continue; }   // dùng chung một bản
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

/** Thử gắn `model` cho nhiệm vụ `task`: trả lý do nếu gây vượt trần ở khung có nhiệm vụ đó. */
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

/** Khung đêm mặc định của bộ nạp (phút trong ngày): 22:00–06:00; vỏ và giao diện cùng dùng.
 *  Đi tắt: chưa nối khung đêm tạm / cài đặt giờ ngủ. */
export const NIGHT_DEFAULT = { start: 22 * 60, end: 6 * 60 } as const;

/** Khung theo giờ (phút trong ngày, 0–1439). Đêm từ nightStart tới nightEnd (qua nửa đêm). Giờ là tham số. */
export function frameAt(minute: number, nightStart: number, nightEnd: number): Frame {
  const inNight = nightStart > nightEnd ? (minute >= nightStart || minute < nightEnd) : (minute >= nightStart && minute < nightEnd);
  return inNight ? 'night' : 'day';
}

/** Bước nạp / gỡ để đi từ các mô hình đang nạp sang kế hoạch khung mới (gỡ trước, nạp sau để không chồng RAM). */
export function transition(loaded: readonly string[], target: Plan): { unload: string[]; load: string[] } {
  const want = target.slots.map((s) => s.model);
  return { unload: loaded.filter((id) => !want.includes(id)), load: want.filter((id) => !loaded.includes(id)) };
}

/** Mô hình đang gắn những nhiệm vụ nào (để hiện ĐÃ GẮN / CHƯA GẮN + mục tiêu công việc). */
export function tasksOf(a: Assignment, model: string): Task[] {
  return TASKS.filter((t) => a[t] === model);
}
