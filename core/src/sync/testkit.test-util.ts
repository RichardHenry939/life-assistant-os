// Đồ nghề cho test của sync (không phải test; tên không khớp *.test.ts nên node --test bỏ qua).
import { encode, receive, tick, zero, type Hlc } from './hlc.ts';
import type { JsonObject, Op } from './merge.ts';

/** Một máy giả: đồng hồ HLC + bộ đếm op_id. `now` luôn truyền vào. */
export class Device {
  clock: Hlc;
  private n = 0;
  readonly id: string;
  constructor(id: string) {
    this.id = id;
    this.clock = zero(id);
  }
  put(now: number, table: string, row_id: string, payload: JsonObject): Op {
    this.clock = tick(this.clock, now);
    return { op_id: `${this.id}-${++this.n}`, device: this.id, hlc: encode(this.clock), table, row_id, op: 'put', payload, v: 1 };
  }
  del(now: number, table: string, row_id: string): Op {
    this.clock = tick(this.clock, now);
    return { op_id: `${this.id}-${++this.n}`, device: this.id, hlc: encode(this.clock), table, row_id, op: 'del', payload: null, v: 1 };
  }
  /** Nhận nhãn của máy khác (khi đồng bộ). */
  see(remote: Hlc, now: number): void {
    this.clock = receive(this.clock, remote, now);
  }
}

/** PRNG có hạt giống cố định (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const T0 = Date.UTC(2026, 10, 14, 1, 0, 0); // 14/11/2026 08:00 GMT+7, ngày mẫu tự chọn
export const MIN = 60_000;

export function iso(t: number): string {
  // Giờ GMT+7 có múi giờ.
  const d = new Date(t + 7 * 3600_000);
  return d.toISOString().replace('Z', '+07:00').replace(/\.\d{3}/, '');
}

/** Luật khối giả cho test: mỗi 30 phút tập trung = 1 khối. */
export const fakeBlocks = (s: { focus_min: number }): number => Math.floor(s.focus_min / 30);
