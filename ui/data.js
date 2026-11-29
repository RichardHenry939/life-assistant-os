const memo = {};
const get = (url) => (memo[url] ??= fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));

export const WAIT = 'Đang chờ dữ liệu';
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const waitHTML = (why, title = WAIT) => `<div class="uc-wait" role="status"><b>${escH(title)}</b>${why ? `<span>${escH(why)}</span>` : ''}</div>`;

export const school = async () => (await get('/api/data/school-latest'))?.value ?? null;
export const kho = async (name) => (await get(`/api/data/${name}`))?.value ?? null;
export const today = () => get('/api/phone/today');
export const classesWeek = () => get('/api/phone/classes');
export const fitnessToday = () => get('/api/phone/fitness');
export const hocKy = () => get('/api/settings/hoc-ky');
export const truong = () => get('/api/settings/truong');
export const events = (from, to) => get(`/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);

const p2 = (n) => String(n).padStart(2, '0');
export function kipHm(kip) {
  const m = String(kip ?? '').match(/(\d{1,2})h(\d{2})?\s*-\s*(\d{1,2})h(\d{2})?/);
  return m ? [`${p2(m[1])}:${m[2] ?? '00'}`, `${p2(m[3])}:${m[4] ?? '00'}`] : null;
}
export const vnIso = (s) => (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(String(s ?? '')) ? `${String(s).slice(0, 10)}T${String(s).slice(11, 16)}:00+07:00` : null);

export const anhList = async () => (await get('/api/anh'))?.loai ?? null;
export const anhUrl = (loai, luc) => `/api/anh/${loai}?v=${encodeURIComponent(luc ?? '')}`;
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
export const forget = (prefix) => { for (const k of Object.keys(memo)) if (k.startsWith(prefix)) delete memo[k]; };
