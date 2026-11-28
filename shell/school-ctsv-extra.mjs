// CTSV phần thêm, CHỈ ĐỌC: điểm rèn luyện đã lưu (/cham-diem-ren-luyen) + đặt vé sự kiện (/dat-ve, bknexus/Event).
// Không bấm "Chấm tự động" / "Lưu lại" / "Đăng ký"; chỉ bấm mục menu "Đặt Vé" (đổi trang trong SPA, không đổi gì trên tài khoản).
import { js } from './school-browser.mjs';

const CTSV = 'https://ctsv.hust.edu.vn';
export const EVERY_MIN = 60;
const STATE = { last: 0, data: null };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PROBE = () => ({ url: location.href });
const DRL_PAGE = () => {
  const t = document.body?.innerText ?? '';
  return { url: location.href, ready: document.readyState, pass: !!document.querySelector('input[type=password]'), text: /Tổng SV/.test(t) ? t.slice(0, 20000) : '' };
};
// Bắt phản hồi bknexus/Event mà trang /dat-ve tự gọi (UC không tự dựng yêu cầu / mã phiên); cài trước khi đổi trang trong SPA.
const VE_HOOK = () => {
  window.__ucVe = [];
  const keep = (u, t) => { if (/bknexus\/Event/i.test(String(u))) window.__ucVe.push(String(t).slice(0, 300000)); };
  if (!window.__ucVeHooked) {
    window.__ucVeHooked = true;
    const of = window.fetch;
    window.fetch = async (u, o) => { const r = await of(u, o); try { r.clone().text().then(t => keep(typeof u === 'string' ? u : u?.url, t)); } catch {} return r; };
    const op = XMLHttpRequest.prototype.open, sd = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u) { this.__ucU = u; return op.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () { this.addEventListener('load', () => { try { keep(this.__ucU, this.responseText); } catch {} }); return sd.apply(this, arguments); };
  }
  const a = [...document.querySelectorAll('a,li,span')].find(e => e.children.length === 0 && e.innerText?.trim() === 'Đặt Vé');
  if (a) a.click();
  return { url: location.href, bam: !!a };
};
const VE_PAGE = () => {
  const t = document.body?.innerText ?? '';
  const tb = [...document.querySelectorAll('table')].find(x => /SỰ KIỆN/i.test(x.querySelector('thead')?.innerText ?? ''));
  return { url: location.href, cap: window.__ucVe ?? [],
    can365: /đăng nhập bằng tài khoản iCTSV|chỉ khả dụng với tài khoản Office 365/i.test(t),
    rong: /chưa có sự kiện nào đang mở đăng ký/i.test(t),
    rows: tb ? [...tb.querySelectorAll('tbody tr')].map(r => [...r.cells].map(c => c.innerText.trim())).filter(r => r.length > 2 && r.some(Boolean)).slice(0, 100) : [] };
};

/** "Bảng điểm chi tiết (Tổng SV: 28 - GV: 0)" + từng mục "Tên (Tối đa: N)\nX đ". Trang đổi chữ → null (không đoán). */
export function parseDrl(text) {
  const m = String(text ?? '').match(/Tổng SV:\s*(\d+)\s*-\s*GV:\s*(\d*)/);
  if (!m) return null;
  const muc = [...String(text).matchAll(/([^\n]+?)\s*\(Tối đa:\s*(\d+)\)\s*\n\s*(\d+)\s*đ/g)]
    .map(x => ({ ten: x[1].trim().slice(0, 200), toi_da: +x[2], diem: +x[3] })).slice(0, 80);
  return { sv: +m[1], gv: m[2] === '' ? null : +m[2], toi_da: 100, muc };
}

/** bknexus/Event/GetEvents: Id, Title, Location, StartTime, EndTime, OpenTime, CloseTime, Capacity, Registered, IsOpen, MyTicket{SeatNo,TicketCode,CheckedIn}. */
export function parseTickets(j) {
  const lst = Array.isArray(j) ? j : (j && typeof j === 'object' ? Object.values(j).find(Array.isArray) : null) ?? [];
  return lst.filter(x => x && typeof x === 'object').map(x => {
    const t = x.MyTicket && typeof x.MyTicket === 'object' ? x.MyTicket : null;
    return { id: x.Id ?? null, ten: String(x.Title ?? '').trim(), bat_dau: x.StartTime ?? null, ket_thuc: x.EndTime ?? null,
      mo_dang_ky: x.OpenTime ?? null, dong_dang_ky: x.CloseTime ?? null, dia_diem: x.Location ?? null,
      cho: x.Capacity ?? null, da_dang_ky: x.Registered ?? null, dang_mo: !!x.IsOpen,
      ve_cua_toi: t ? { ghe: t.SeatNo ?? null, ma: t.TicketCode ?? null, da_soat: t.CheckedIn ?? null } : null };
  });
}

function veFrom(v) {
  const evs = [];
  let got = false;
  for (const s of v?.cap ?? []) { try { evs.push(...parseTickets(JSON.parse(s))); got = true; } catch {} }
  if (got) return { trang_thai: 'ok', nguon: 'bknexus', su_kien: [...new Map(evs.map(e => [e.id ?? e.ten, e])).values()] };
  if (v?.can365) return { trang_thai: 'can_dang_nhap_365', ly_do: 'Đặt vé chỉ mở với phiên Office 365; Chrome hồ sơ trường đang đăng nhập iCTSV bằng tài khoản riêng', su_kien: [] };
  if (v?.rong) return { trang_thai: 'ok', nguon: 'trang', su_kien: [] };
  // Đi tắt: cột bảng /dat-ve chưa thấy lúc có sự kiện thật (26/11 trang rỗng) — giữ chữ thô từng ô, chưa tách giờ / chỗ.
  if (v?.rows?.length) return { trang_thai: 'ok', nguon: 'bang', su_kien: v.rows.map(r => ({ ten: r[0], thoi_gian_dia_diem: r[1], cho: r[2], ve_cua_toi: r[3] || null })) };
  return null;
}

export function extraNews(x) {
  const tin = [];
  if (x.drl?.trang_thai === 'ok') tin.push({ tieu_de: `Điểm rèn luyện đã lưu: SV ${x.drl.sv}/100${x.drl.gv ? `, GV ${x.drl.gv}` : ''}`, luc: null, link: `${CTSV}/cham-diem-ren-luyen` });
  for (const e of x.ve?.su_kien ?? []) {
    if (!e.dang_mo && !e.ve_cua_toi) continue;
    const con = e.cho != null && e.da_dang_ky != null ? ` · còn ${Math.max(0, e.cho - e.da_dang_ky)}/${e.cho} chỗ` : '';
    tin.push(e.ve_cua_toi
      ? { tieu_de: `Bạn có vé: ${e.ten}`, noi_dung: [e.bat_dau, e.dia_diem, e.ve_cua_toi.ghe && `ghế ${e.ve_cua_toi.ghe}`].filter(Boolean).join(' · '), luc: e.bat_dau, link: `${CTSV}/dat-ve` }
      : { tieu_de: `Mở đặt vé: ${e.ten}`, noi_dung: [e.bat_dau, e.dia_diem].filter(Boolean).join(' · ') + con, luc: e.bat_dau, link: `${CTSV}/dat-ve`, quan_trong: true });
  }
  return tin;
}

async function poll(cdp, id, mark, fn, done, { tries, ms, sleepFn }) {
  let v = null;
  for (let i = 0; i < tries; i++) {
    v = await cdp.evaluate(id, js(mark, fn)).catch(() => null);
    if (v && done(v)) return v;
    await sleepFn(ms);
  }
  return v;
}

/**
 * Gọi trong bộ đọc ctsv (tab CTSV đang mở = tabId). Trả { drl, ve } để gộp vào ctsv, đẩy tin mới vào `tin`.
 * Chưa tới nhịp → bản lần trước (không mở cửa sổ). Lỗi ở đây không làm hỏng lượt ctsv.
 */
export async function ctsvExtra(cdp, tabId, opt = {}, tin = [], { now = Date.now, state = STATE, everyMin = EVERY_MIN } = {}) {
  if (state.data && now() - state.last < everyMin * 60e3 - 30e3) return state.data;
  // Tab CTSV không trả lời (hoặc CDP giả không biết bước này) → bỏ lượt, giữ bản cũ.
  if (!(await cdp.evaluate(tabId, js('ctsvx.probe', PROBE)).catch(() => null))) return state.data ?? {};
  const { sleepFn = sleep, ms = 2000 } = opt;
  const at = new Date(now()).toISOString();
  const out = { drl: null, ve: null };
  let id = null;
  try {
    id = await cdp.open(`${CTSV}/cham-diem-ren-luyen`, { newWindow: true });
    const d = await poll(cdp, id, 'ctsvx.drl', DRL_PAGE, x => parseDrl(x.text)?.muc.length > 0 || x.pass || /login/i.test(x.url), { tries: 12, ms, sleepFn });
    // Trang vẽ "Tổng SV: 0" trước khi tải bảng điểm: chỉ tin khi đã có mục (mục 0 đ vẫn hiện "0 đ").
    const p = parseDrl(d?.text)?.muc.length ? parseDrl(d.text) : null;
    out.drl = p ? { trang_thai: 'ok', ...p, luc: at } : { trang_thai: 'loi', loi: d?.pass || /login/i.test(d?.url ?? '') ? 'trang chấm điểm đòi đăng nhập' : 'không thấy "Tổng SV" trên trang chấm điểm', luc: at };
    const h = await cdp.evaluate(id, js('ctsvx.vehook', VE_HOOK)).catch(() => null);
    if (!h?.bam) await cdp.evaluate(id, `location.href=${JSON.stringify(`${CTSV}/dat-ve`)}`).catch(() => null);
    await sleepFn(ms);
    const v = await poll(cdp, id, 'ctsvx.ve', VE_PAGE, x => x.cap.length > 0 || x.can365 || x.rong || x.rows.length > 0, { tries: 8, ms, sleepFn });
    out.ve = { ...(veFrom(v) ?? { trang_thai: 'loi', loi: 'trang đặt vé không hiện danh sách', su_kien: [] }), luc: at };
  } catch (e) {
    const loi = String(e?.message ?? e).slice(0, 160);
    out.drl ??= { trang_thai: 'loi', loi, luc: at };
    out.ve ??= { trang_thai: 'loi', loi, su_kien: [], luc: at };
  } finally { if (id) await cdp.closeTab(id); }
  const prev = state.data ?? {};
  // Lượt lỗi giữ số đọc được lần trước (kèm lỗi mới), không xoá dữ liệu tốt.
  const keep = (k) => out[k].trang_thai === 'ok' || !prev[k] || prev[k].trang_thai !== 'ok' ? out[k] : { ...prev[k], loi_moi: out[k].loi, thu_luc: at };
  const data = { drl: keep('drl'), ve: keep('ve') };
  if (out.drl.trang_thai === 'ok' || out.ve.trang_thai !== 'loi') state.last = now();
  state.data = data;
  tin.push(...extraNews(out));
  return data;
}
