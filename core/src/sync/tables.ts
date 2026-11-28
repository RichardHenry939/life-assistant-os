// Phân loại bảng theo luật gộp; một nơi duy nhất định nghĩa bảng nào gộp kiểu gì.

/** Bảng chỉ thêm: hợp theo `id`, trùng `id` = cùng một dòng, không xoá. */
export const APPEND_ONLY = ['ledger', 'sessions', 'acks'] as const;

/** Bảng một dòng mỗi khoá: HLC lớn hơn thắng, theo từng dòng.
 *  Đi tắt: `walk_overrides` không có trong đặc tả gộp, xếp tạm vào nhóm này (khoá = ngày), còn chờ chủ trả lời. */
export const LWW = [
  'settings',
  'day_modes',
  'events',
  'deadlines',
  'walk_days',
  'walk_overrides',
  'nap_state',
  'files',
] as const;

/** Mỗi máy một dòng (khoá = mã máy); chỉ chính máy đó được ghi dòng của nó. */
export const PER_DEVICE = ['session_state'] as const;

/** KHÔNG đồng bộ: mỗi máy tự giữ. Dòng sổ trỏ tới các bảng này bị bỏ khi gộp. */
export const LOCAL_ONLY = ['sources', 'file_moves', 'plan_cache', 'scheduled_notifs', 'oplog', 'meta'] as const;

export type AppendOnlyTable = (typeof APPEND_ONLY)[number];
export type LwwTable = (typeof LWW)[number];
export type PerDeviceTable = (typeof PER_DEVICE)[number];
export type SyncedTable = AppendOnlyTable | LwwTable | PerDeviceTable;

export type MergeKind = 'append' | 'lww' | 'device';

export function mergeKind(table: string): MergeKind | null {
  if ((APPEND_ONLY as readonly string[]).includes(table)) return 'append';
  if ((LWW as readonly string[]).includes(table)) return 'lww';
  if ((PER_DEVICE as readonly string[]).includes(table)) return 'device';
  return null;
}

/** Bảng có cột `source`: nguồn chỉ ghi đè dòng của chính nó. */
export const SOURCED = ['events', 'deadlines'] as const;
export const MANUAL_SOURCE = 'manual';

/** Mã dòng của một mục đến từ nguồn trường: xác định theo (source, external_id), để hai máy cùng đọc một nguồn
 *  ra CÙNG một dòng thay vì hai dòng trùng. Khác đặc tả ("id là ULID"): chỉ dòng tự nhập dùng ULID. */
export function sourceRowId(source: string, externalId: string): string {
  if (source === MANUAL_SOURCE) throw new RangeError('dòng tự nhập dùng ULID, không dùng sourceRowId');
  return `src:${encodeURIComponent(source)}:${encodeURIComponent(externalId)}`;
}

/** Xoá trong bảng đồng bộ: giữ dấu xoá 90 ngày. */
export const TOMBSTONE_KEEP_DAYS = 90;
