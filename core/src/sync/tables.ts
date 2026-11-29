
export const APPEND_ONLY = ['ledger', 'sessions', 'acks'] as const;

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

export const PER_DEVICE = ['session_state'] as const;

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

export const SOURCED = ['events', 'deadlines'] as const;
export const MANUAL_SOURCE = 'manual';

export function sourceRowId(source: string, externalId: string): string {
  if (source === MANUAL_SOURCE) throw new RangeError('dòng tự nhập dùng ULID, không dùng sourceRowId');
  return `src:${encodeURIComponent(source)}:${encodeURIComponent(externalId)}`;
}

export const TOMBSTONE_KEEP_DAYS = 90;
