// Kiểm giá đơn vị học phí người dùng tự sửa; mức học phí thật thuộc gói trường.
// PRICE_MIN, PRICE_STEP theo ô nhập bản cũ; PRICE_MAX tự đặt để chặn gõ thừa số 0.

export const PRICE_MIN = 50_000;
export const PRICE_STEP = 1_000;
export const PRICE_MAX = 10_000_000;

/** Giá đơn vị (đồng / tín chỉ học phí): số nguyên, PRICE_MIN..PRICE_MAX, bội của PRICE_STEP. */
export function checkUnitPrice(raw: unknown): [true, number] | [false, string] {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return [false, 'Nhập giá đơn vị bằng chữ số, không dấu chấm phẩy (vd 650000).'];
  const n = Number(s);
  if (n < PRICE_MIN || n > PRICE_MAX) return [false, 'Giá đơn vị phải từ ' + PRICE_MIN.toLocaleString('vi-VN') + ' tới ' + PRICE_MAX.toLocaleString('vi-VN') + ' đ.'];
  if (n % PRICE_STEP !== 0) return [false, 'Giá đơn vị phải tròn nghìn đồng.'];
  return [true, n];
}
