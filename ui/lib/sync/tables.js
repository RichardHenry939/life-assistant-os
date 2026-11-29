export const APPEND_ONLY = ['ledger', 'sessions', 'acks'];
export const LWW = [
    'settings',
    'day_modes',
    'events',
    'deadlines',
    'walk_days',
    'walk_overrides',
    'nap_state',
    'files',
];
export const PER_DEVICE = ['session_state'];
export const LOCAL_ONLY = ['sources', 'file_moves', 'plan_cache', 'scheduled_notifs', 'oplog', 'meta'];
export function mergeKind(table) {
    if (APPEND_ONLY.includes(table))
        return 'append';
    if (LWW.includes(table))
        return 'lww';
    if (PER_DEVICE.includes(table))
        return 'device';
    return null;
}
export const SOURCED = ['events', 'deadlines'];
export const MANUAL_SOURCE = 'manual';
export function sourceRowId(source, externalId) {
    if (source === MANUAL_SOURCE)
        throw new RangeError('dòng tự nhập dùng ULID, không dùng sourceRowId');
    return `src:${encodeURIComponent(source)}:${encodeURIComponent(externalId)}`;
}
export const TOMBSTONE_KEEP_DAYS = 90;
