// Ghi đè lịch bằng tay: buổi NGHỈ / DỜI kèm lý do + nguồn, gỡ được; chỉ là lớp phủ, không xoá buổi, không sửa danh sách gốc, áp lại vẫn vậy.
// NGHỈ: tên thêm " · ❌ NGHỈ (lý do)" + `cancelled`, mọi luật đọc lịch bỏ buổi đó. DỜI: đổi giờ (giữ thời lượng; thiếu giờ kết thúc gốc → 90 phút) / phòng.
// Khác bản cũ (cố ý): giờ dời mới phải là ISO CÓ múi giờ; mục sai dạng bị `checkOverride` từ chối thay vì lặng lẽ bỏ qua.
import { type Day, type HM } from '../time/clock.ts';
import { instantOf } from '../time/instant.ts';

export type OverrideAction = 'nghi' | 'doi';

/** Một mục ghi đè tay (bản cũ: `school/lich_overrides.json` `items[]`). */
export interface ClassOverride {
  id: string;
  /** Ngày của buổi gốc. */
  date: Day;
  /** Mã môn (vd "MAU101"); không có → mọi buổi học trong ngày. */
  code?: string | null;
  /** Giờ bắt đầu của buổi gốc; không có → mọi giờ. */
  hm?: HM | null;
  action: OverrideAction;
  /** DỜI: giờ bắt đầu mới, ISO có múi giờ. */
  newStart?: string | null;
  /** DỜI: giờ kết thúc mới, ISO có múi giờ; không có → giữ thời lượng gốc. */
  newEnd?: string | null;
  /** DỜI: phòng mới. */
  newLocation?: string | null;
  /** Lý do (bản cũ `ly_do`); trống → "không ghi lý do". */
  reason?: string | null;
  /** Nguồn (bản cũ `nguon`): "lời chủ", "Teams 24/11", ... */
  source?: string | null;
  /** Lúc ghi (ISO có múi giờ). */
  at?: string | null;
  /** Ai ghi: 'user' | 'assistant' | ... */
  by?: string | null;
}

/** Mục lịch tối thiểu mà luật này đọc / ghi. Các trường khác giữ nguyên. */
export interface OverridableEvent {
  kind?: string | null;
  title?: string | null;
  start?: string | null;
  end?: string | null;
  location?: string | null;
  notes?: string | null;
  overrideId?: string;
  cancelled?: { reason: string; source: string };
  moved?: { from: string | null; fromLocation: string | null; reason: string; source: string };
}

/** Thời lượng mặc định khi buổi gốc không có giờ kết thúc (bản cũ `DEFAULT_MIN`). */
export const DEFAULT_MIN = 90;
export const NO_REASON = 'không ghi lý do';

export class OverrideError extends Error {
  override name = 'OverrideError';
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Kiểm một mục ghi đè trước khi lưu; sai thì ném `OverrideError` (lý do bằng tiếng Việt). */
export function checkOverride(o: ClassOverride): ClassOverride {
  if (!o || typeof o.id !== 'string' || o.id.trim() === '') throw new OverrideError('thiếu id');
  if (!DAY_RE.test(str(o.date)) || Number.isNaN(instantOf(`${o.date}T00:00+07:00`))) throw new OverrideError(`ngày không hợp lệ: ${str(o.date)}`);
  if (o.hm && !HM_RE.test(o.hm)) throw new OverrideError(`giờ không hợp lệ: ${o.hm}`);
  if (o.action !== 'nghi' && o.action !== 'doi') throw new OverrideError(`loại không hợp lệ: ${str(o.action)} (chỉ 'nghi' / 'doi')`);
  if (o.action === 'doi') {
    if (!o.newStart && !o.newLocation) throw new OverrideError('DỜI phải có giờ mới hoặc phòng mới');
    if (o.newEnd && !o.newStart) throw new OverrideError('DỜI có giờ kết thúc mới thì phải có giờ bắt đầu mới');
    const a = o.newStart ? instantOf(o.newStart) : 0; // thiếu múi giờ → TzError
    const b = o.newEnd ? instantOf(o.newEnd) : a;
    if (Number.isNaN(a) || Number.isNaN(b)) throw new OverrideError('giờ dời không hợp lệ');
    if (b < a) throw new OverrideError('giờ kết thúc mới trước giờ bắt đầu mới');
  }
  return o;
}

/** Mã môn của buổi: phần trước " · " của tên. */
export function classCode(e: OverridableEvent): string {
  return str(e.title).split(' · ')[0]!.trim();
}

/** Buổi `e` có khớp mục ghi đè `o` không (ngày, mã môn tuỳ chọn, giờ bắt đầu tuỳ chọn). */
export function hit(e: OverridableEvent, o: Pick<ClassOverride, 'date' | 'code' | 'hm'>): boolean {
  const st = str(e.start);
  if (e.kind !== 'Class' || !st.includes('T') || st.slice(0, 10) !== o.date) return false;
  if (o.code && classCode(e).toUpperCase() !== o.code.trim().toUpperCase()) return false;
  if (o.hm && st.slice(11, 16) !== o.hm) return false;
  return true;
}

/** Xem trước: các buổi SẼ bị đánh dấu (chưa có ghi đè nào). Dùng cho bước "xem trước → hỏi xác nhận". */
export function matches<E extends OverridableEvent>(events: readonly E[], date: Day, code?: string | null, hm?: HM | null): E[] {
  return events.filter((e) => hit(e, { date, code: code ?? null, hm: hm ?? null }) && !e.overrideId);
}

/** Thêm (hoặc thay mục cùng id) — trả danh sách mới, không sửa danh sách cũ. */
export function addOverride(items: readonly ClassOverride[], item: ClassOverride): ClassOverride[] {
  checkOverride(item);
  return [...items.filter((x) => x.id !== item.id), item];
}

/** Gỡ theo id, hoặc mọi ghi đè của một ngày (và mã môn nếu có). Trả [còn lại, đã gỡ]. */
export function removeOverrides(
  items: readonly ClassOverride[],
  by: { ids?: readonly string[]; date?: Day | null; code?: string | null },
): [ClassOverride[], ClassOverride[]] {
  const ids = new Set(by.ids ?? []);
  const keep: ClassOverride[] = [];
  const gone: ClassOverride[] = [];
  for (const x of items) {
    const byDay = Boolean(by.date) && x.date === by.date && (!by.code || str(x.code).toUpperCase() === by.code.toUpperCase());
    (ids.has(x.id) || byDay ? gone : keep).push(x);
  }
  return [keep, gone];
}

/** 'YYYY-MM-DDTHH:MM:00+07:00' của một thời điểm. */
function iso7(ms: number): string {
  const d = new Date(ms + 7 * 3600000);
  return `${d.toISOString().slice(0, 16)}:00+07:00`;
}

/**
 * Áp ghi đè lên danh sách mục lịch. Mỗi buổi lấy mục ghi đè ĐẦU TIÊN khớp (thứ tự `items`).
 * Không sửa danh sách gốc; gọi lại nhiều lần vẫn vậy.
 */
export function applyOverrides<E extends OverridableEvent>(events: readonly E[], items: readonly ClassOverride[]): E[] {
  if (items.length === 0) return [...events];
  return events.map((ev) => {
    if (ev.overrideId) return ev;
    const o = items.find((x) => hit(ev, x));
    if (!o) return ev;
    const why = str(o.reason).trim() || NO_REASON;
    const src = str(o.source).trim();
    const tail = (head: string) => head + (src ? ` — nguồn: ${src}` : '') + (ev.notes ? ` · ${ev.notes}` : '');
    const e: E = { ...ev, overrideId: o.id };
    if (o.action === 'doi') {
      const st = str(ev.start);
      const old = `${st.slice(8, 10)}/${st.slice(5, 7)} ${st.slice(11, 16)}`;
      if (o.newStart) {
        const ns = instantOf(o.newStart);
        let dur = DEFAULT_MIN * 60000;
        try {
          const a = instantOf(st);
          const b = ev.end ? instantOf(str(ev.end)) : Number.NaN;
          if (!Number.isNaN(a) && !Number.isNaN(b) && b >= a) dur = b - a;
        } catch {
          /* buổi gốc thiếu múi giờ: dùng thời lượng mặc định */
        }
        const ne = o.newEnd ? instantOf(o.newEnd) : ns + dur;
        e.start = iso7(ns);
        e.end = iso7(ne);
      }
      if (o.newLocation) e.location = o.newLocation;
      e.moved = { from: ev.start ?? null, fromLocation: ev.location ?? null, reason: why, source: src };
      e.title = `${str(ev.title)} · ↪ DỜI (từ ${old})`;
      e.notes = tail(`Dời: ${why}`);
    } else {
      e.cancelled = { reason: why, source: src };
      e.title = `${str(ev.title)} · ❌ NGHỈ (${why})`;
      e.notes = tail(`NGHỈ: ${why}`);
    }
    return e;
  });
}

/** Buổi đã bị đánh dấu NGHỈ (bằng ghi đè hoặc tên có chữ "NGHỈ" như nguồn trường ghi). */
export function isCancelled(e: { title?: unknown; cancelled?: unknown }): boolean {
  return Boolean(e.cancelled) || str(e.title).includes('NGHỈ');
}

/** Lịch thật phải đi: bỏ buổi NGHỈ (cho nơi không muốn hiện buổi nghỉ, vd đẩy lên điện thoại). */
export function activeEvents<E extends OverridableEvent>(events: readonly E[]): E[] {
  return events.filter((e) => !isCancelled(e));
}
