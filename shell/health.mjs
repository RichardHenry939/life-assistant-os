// Một lần kiểm hỏng → chờ RETRY_MS rồi kiểm lại; chỉ báo HỎNG khi hỏng 2 lần liên tiếp. Hàm thuần: giờ là tham số, không đọc đồng hồ.
export const CYCLE_MS = 10 * 60 * 1000; // chu kỳ kiểm thường
export const RETRY_MS = 60 * 1000;      // chờ trước lần thử lại
export const FAILS_TO_BROKEN = 2;

// prev: trạng thái cũ của một thành phần (hoặc undefined). ok: kết quả lần kiểm này. now: ms.
// Trả trạng thái mới: status 'tot' | 'cho_thu_lai' | 'hong'; nextAt = lúc nên kiểm thành phần này lần sau.
export function step(prev, ok, now, detail = null) {
  if (ok) return { status: 'tot', fails: 0, checkedAt: now, lastOkAt: now, nextAt: now + CYCLE_MS, detail };
  const fails = (prev?.fails ?? 0) + 1;
  const broken = fails >= FAILS_TO_BROKEN;
  return {
    status: broken ? 'hong' : 'cho_thu_lai',
    fails,
    checkedAt: now,
    lastOkAt: prev?.lastOkAt ?? null,
    brokenSince: broken ? (prev?.brokenSince ?? now) : null,
    nextAt: now + (broken ? CYCLE_MS : RETRY_MS),
    detail,
  };
}

// Tổng thể: 'hong' nếu có thành phần hỏng; 'cho_thu_lai' nếu có thành phần đang chờ thử lại (CHƯA báo hỏng); còn lại 'tot'.
export function overall(components) {
  const st = Object.values(components).map(c => c.status);
  if (st.includes('hong')) return 'hong';
  if (st.includes('cho_thu_lai')) return 'cho_thu_lai';
  return 'tot';
}

// Thời điểm sớm nhất cần chạy lượt kiểm kế.
export function nextDue(components, now) {
  const xs = Object.values(components).map(c => c.nextAt).filter(Number.isFinite);
  return xs.length ? Math.max(now, Math.min(...xs)) : now;
}
