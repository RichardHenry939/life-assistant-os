
import { decode } from './hlc.ts';
import { MANUAL_SOURCE, SOURCED, TOMBSTONE_KEEP_DAYS, mergeKind } from './tables.ts';

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type JsonObject = { [k: string]: Json };

export const OP_FORMAT_V = 1;

export interface Op {
  readonly op_id: string;
  readonly device: string;
  readonly hlc: string;
  readonly table: string;
  readonly row_id: string;
  readonly op: 'put' | 'del';
  readonly payload: JsonObject | null;
  readonly v: number;
}

export interface RowState {
  hlc: string;
  op_id: string;
  deleted: boolean;
  data: JsonObject;
}

export interface SyncState {
  ops: Map<string, Op>;
  tables: Map<string, Map<string, RowState>>;
}

export function emptyState(): SyncState {
  return { ops: new Map(), tables: new Map() };
}

export function checkOp(op: Op): void {
  if (typeof op.op_id !== 'string' || op.op_id.length === 0) throw new TypeError('op_id rỗng');
  if (typeof op.row_id !== 'string' || op.row_id.length === 0) throw new TypeError(`row_id rỗng (${op.op_id})`);
  if (op.op !== 'put' && op.op !== 'del') throw new TypeError(`op không hợp lệ (${op.op_id})`);
  if (!Number.isInteger(op.v) || op.v < 1) throw new TypeError(`v không hợp lệ (${op.op_id})`);
  const h = decode(op.hlc);
  if (h.device !== op.device) throw new TypeError(`hlc không thuộc máy ${op.device} (${op.op_id})`);
  if (op.op === 'put' && (op.payload === null || typeof op.payload !== 'object' || Array.isArray(op.payload))) {
    throw new TypeError(`put thiếu payload (${op.op_id})`);
  }
}

export function applicable(op: Op): boolean {
  if (op.v > OP_FORMAT_V) return false;
  const kind = mergeKind(op.table);
  if (kind === null) return false;
  if (kind === 'append' && op.op === 'del') return false;
  if (kind === 'device' && op.row_id !== op.device) return false;
  if ((SOURCED as readonly string[]).includes(op.table) && op.op === 'put') {
    const src = op.payload?.['source'];
    if (typeof src !== 'string') return false;
    if (op.row_id.startsWith('src:')) {
      const end = op.row_id.indexOf(':', 4);
      if (end < 0) return false;
      let owner: string;
      try {
        owner = decodeURIComponent(op.row_id.slice(4, end));
      } catch {
        return false;
      }
      if (src !== owner) return false;
    } else if (src !== MANUAL_SOURCE) return false;
  }
  return true;
}

function wins(op: Op, cur: RowState): boolean {
  if (op.hlc !== cur.hlc) return op.hlc > cur.hlc;
  return op.op_id > cur.op_id;
}

export function applyOp(state: SyncState, op: Op): boolean {
  checkOp(op);
  const seen = state.ops.get(op.op_id);
  if (seen !== undefined) {
    if (stableStringify(seen as unknown as Json) !== stableStringify(op as unknown as Json)) {
      throw new Error(`op_id trùng nhưng nội dung khác: ${op.op_id}`);
    }
    return false;
  }
  state.ops.set(op.op_id, op);
  if (!applicable(op)) return true;

  let rows = state.tables.get(op.table);
  if (rows === undefined) {
    rows = new Map();
    state.tables.set(op.table, rows);
  }
  const cur = rows.get(op.row_id);
  const kind = mergeKind(op.table);
  if (kind === 'append') {
    if (cur === undefined || !wins(op, cur)) {
      rows.set(op.row_id, { hlc: op.hlc, op_id: op.op_id, deleted: false, data: op.payload ?? {} });
    }
    return true;
  }
  if (cur === undefined || wins(op, cur)) {
    rows.set(op.row_id, {
      hlc: op.hlc,
      op_id: op.op_id,
      deleted: op.op === 'del',
      data: op.op === 'del' ? {} : (op.payload ?? {}),
    });
  }
  return true;
}

export function fromOps(ops: Iterable<Op>): SyncState {
  const s = emptyState();
  for (const op of ops) applyOp(s, op);
  return s;
}

export function mergeStates(a: SyncState, b: SyncState): SyncState {
  const s = fromOps(a.ops.values());
  for (const op of b.ops.values()) applyOp(s, op);
  return s;
}

export function missingOps(state: SyncState, known: ReadonlySet<string>): Op[] {
  const out: Op[] = [];
  for (const op of state.ops.values()) if (!known.has(op.op_id)) out.push(op);
  out.sort((x, y) => (x.hlc !== y.hlc ? (x.hlc < y.hlc ? -1 : 1) : x.op_id < y.op_id ? -1 : x.op_id > y.op_id ? 1 : 0));
  return out;
}

export function liveRows(state: SyncState, table: string): Array<{ id: string; data: JsonObject }> {
  const rows = state.tables.get(table);
  if (rows === undefined) return [];
  return [...rows.entries()]
    .filter(([, r]) => !r.deleted)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, r]) => ({ id, data: r.data }));
}

export function compactTombstones(state: SyncState, now: number): SyncState {
  const limit = now - TOMBSTONE_KEEP_DAYS * 24 * 3600 * 1000;
  const drop = new Set<string>();
  for (const [table, rows] of state.tables) {
    for (const [id, r] of rows) if (r.deleted && decode(r.hlc).wall < limit) drop.add(`${table}\u0000${id}`);
  }
  const s = emptyState();
  for (const op of state.ops.values()) if (!drop.has(`${op.table}\u0000${op.row_id}`)) applyOp(s, op);
  return s;
}

export function stableStringify(v: Json): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const keys = Object.keys(v).sort();
  return `{${keys
    .filter((k) => v[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k] as Json)}`)
    .join(',')}}`;
}

export function serialize(state: SyncState): string {
  const ops = [...state.ops.values()]
    .sort((x, y) => (x.op_id < y.op_id ? -1 : x.op_id > y.op_id ? 1 : 0))
    .map((o) => o as unknown as Json);
  const tables: JsonObject = {};
  for (const t of [...state.tables.keys()].sort()) {
    const rows = state.tables.get(t)!;
    const obj: JsonObject = {};
    for (const id of [...rows.keys()].sort()) {
      const r = rows.get(id)!;
      obj[id] = { hlc: r.hlc, op_id: r.op_id, deleted: r.deleted, data: r.data };
    }
    tables[t] = obj;
  }
  return stableStringify({ ops, tables });
}
