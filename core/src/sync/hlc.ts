// Đồng hồ lai (HLC) cho sổ đồng bộ: nhãn = thời gian thực (ms) + bộ đếm + mã máy, để biết thay đổi nào sau
// mà không tin đồng hồ thực một mình. Giờ hiện tại luôn truyền vào.

export interface Hlc {
  readonly wall: number; // ms kể từ 1970, số nguyên >= 0
  readonly count: number; // số nguyên >= 0
  readonly device: string; // mã máy, không chứa ':'
}

const WALL_WIDTH = 15; // đủ tới năm ~33658
const COUNT_WIDTH = 6;
export const MAX_COUNT = 10 ** COUNT_WIDTH - 1;

/** Nhãn rỗng: nhỏ hơn mọi nhãn thật. */
export function zero(device: string): Hlc {
  return { wall: 0, count: 0, device };
}

export function compare(a: Hlc, b: Hlc): number {
  if (a.wall !== b.wall) return a.wall < b.wall ? -1 : 1;
  if (a.count !== b.count) return a.count < b.count ? -1 : 1;
  if (a.device === b.device) return 0;
  return a.device < b.device ? -1 : 1;
}

/** Chuỗi sắp xếp được theo thứ tự từ điển, trùng thứ tự với compare(). */
export function encode(h: Hlc): string {
  if (!Number.isInteger(h.wall) || h.wall < 0) throw new RangeError(`hlc.wall không hợp lệ: ${h.wall}`);
  if (!Number.isInteger(h.count) || h.count < 0 || h.count > MAX_COUNT) {
    throw new RangeError(`hlc.count không hợp lệ: ${h.count}`);
  }
  if (h.device.length === 0 || h.device.includes(':')) throw new RangeError(`mã máy không hợp lệ: ${h.device}`);
  return `${String(h.wall).padStart(WALL_WIDTH, '0')}:${String(h.count).padStart(COUNT_WIDTH, '0')}:${h.device}`;
}

export function decode(s: string): Hlc {
  const i = s.indexOf(':');
  const j = s.indexOf(':', i + 1);
  if (i !== WALL_WIDTH || j !== WALL_WIDTH + 1 + COUNT_WIDTH) throw new RangeError(`chuỗi hlc không hợp lệ: ${s}`);
  const h: Hlc = { wall: Number(s.slice(0, i)), count: Number(s.slice(i + 1, j)), device: s.slice(j + 1) };
  if (encode(h) !== s) throw new RangeError(`chuỗi hlc không hợp lệ: ${s}`);
  return h;
}

/** Nhãn cho một thay đổi mới trên máy này. `now` = giờ máy (ms), truyền vào. */
export function tick(prev: Hlc, now: number): Hlc {
  const wall = Math.max(prev.wall, Math.floor(now));
  const count = wall === prev.wall ? prev.count + 1 : 0;
  if (count > MAX_COUNT) throw new RangeError('hlc: bộ đếm tràn');
  return { wall, count, device: prev.device };
}

/** Cập nhật đồng hồ máy này khi nhận một nhãn từ máy khác. */
export function receive(prev: Hlc, remote: Hlc, now: number): Hlc {
  const n = Math.floor(now);
  const wall = Math.max(prev.wall, remote.wall, n);
  let count: number;
  if (wall === prev.wall && wall === remote.wall) count = Math.max(prev.count, remote.count) + 1;
  else if (wall === prev.wall) count = prev.count + 1;
  else if (wall === remote.wall) count = remote.count + 1;
  else count = 0;
  if (count > MAX_COUNT) throw new RangeError('hlc: bộ đếm tràn');
  return { wall, count, device: prev.device };
}

/** Đồng hồ máy lệch máy chủ quá 2 phút lúc đồng bộ → báo người dùng, gắn `clock_suspect`. */
export const CLOCK_SKEW_LIMIT_MS = 2 * 60 * 1000;

export function clockSuspect(deviceNow: number, serverNow: number): boolean {
  return Math.abs(deviceNow - serverNow) > CLOCK_SKEW_LIMIT_MS;
}
