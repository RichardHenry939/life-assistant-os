// Dữ liệu thật cho các tab: chỉ GET các API máy chủ UC đã có (kho data/, /api/events, /api/phone/*). Lỗi / chưa có → null, tab tự hiện "Đang chờ dữ liệu".
// Không đọc trang trường, không ghi gì. Mỗi URL chỉ gọi một lần cho mỗi lần mở trang.
const memo = {};
const get = (url) => (memo[url] ??= fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));

export const WAIT = 'Đang chờ dữ liệu';
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Khối trạng thái rỗng dùng chung: tiêu đề "Đang chờ dữ liệu" + một dòng nói thiếu nguồn nào. */
export const waitHTML = (why, title = WAIT) => `<div class="uc-wait" role="status"><b>${escH(title)}</b>${why ? `<span>${escH(why)}</span>` : ''}</div>`;

/** Bản đọc trang trường gần nhất (data/school-latest.json, do máy chủ ghi khi đồng bộ). */
export const school = async () => (await get('/api/data/school-latest'))?.value ?? null;
/** Một tệp kho data/<name>.json. */
export const kho = async (name) => (await get(`/api/data/${name}`))?.value ?? null;
export const today = () => get('/api/phone/today');
export const classesWeek = () => get('/api/phone/classes');
export const fitnessToday = () => get('/api/phone/fitness');
export const hocKy = () => get('/api/settings/hoc-ky');
export const truong = () => get('/api/settings/truong');
export const events = (from, to) => get(`/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);

const p2 = (n) => String(n).padStart(2, '0');
/** "8h10-8h50" → ['08:10', '08:50'] */
export function kipHm(kip) {
  const m = String(kip ?? '').match(/(\d{1,2})h(\d{2})?\s*-\s*(\d{1,2})h(\d{2})?/);
  return m ? [`${p2(m[1])}:${m[2] ?? '00'}`, `${p2(m[3])}:${m[4] ?? '00'}`] : null;
}
/** "2026-10-24 08:30:00" (giờ VN) → ISO +07:00 */
export const vnIso = (s) => (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(String(s ?? '')) ? `${String(s).slice(0, 10)}T${String(s).slice(11, 16)}:00+07:00` : null);

/** Ảnh người dùng đổi (logo, dòng tên trường, ảnh nền): GET /api/anh → { loai: { co, luc } }; ảnh ở /api/anh/<loại>. */
export const anhList = async () => (await get('/api/anh'))?.loai ?? null;
export const anhUrl = (loai, luc) => `/api/anh/${loai}?v=${encodeURIComponent(luc ?? '')}`;
/** Gửi ảnh lên máy chủ (JSON base64 vì máy chủ chỉ nhận ghi dạng JSON từ 127.0.0.1). Trả [ok, lời báo]. */
export async function anhPut(loai, file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return [false, 'Chỉ nhận ảnh JPG, PNG hoặc WebP.'];
  if (file.size > 5 * 1024 * 1024) return [false, 'Ảnh lớn hơn 5 MB. Chọn ảnh nhỏ hơn.'];
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(file); });
  try {
    const r = await fetch(`/api/anh/${loai}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? [true, 'Đã lưu ảnh.'] : [false, `Chưa lưu được: ${j.error || r.status}${r.status === 404 ? ' (máy chủ LifeAOS chưa nạp bản có mục ảnh)' : ''}.`];
  } catch { return [false, 'Không gọi được máy chủ LifeAOS.']; }
}
export async function anhDel(loai) {
  try { const r = await fetch(`/api/anh/${loai}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } }); return r.ok; } catch { return false; }
}
/** Bỏ bản nhớ của các URL bắt đầu bằng `prefix` (sau khi ghi, để lần đọc kế lấy dữ liệu mới). */
export const forget = (prefix) => { for (const k of Object.keys(memo)) if (k.startsWith(prefix)) delete memo[k]; };
