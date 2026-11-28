// Nhóm "Ngoại khoá" + "Học bổng & Hành chính", dựng theo lớp CSS bản cũ; dữ liệu thật từ kho trường (data.js). Cổng trường / ảnh bìa / chấm ĐRL → nút mờ.
// Đi tắt: số nhập tay (bước, số đo, bài, giá đơn vị) ghi localStorage (KHO; ?reset xoá), luật ở lõi fitness, fee; thay loadStore/saveStore khi vỏ có kho thật.
import { show } from './nav.js';
import * as F from './lib/fitness/index.js';
import * as FEE from './lib/fee/index.js';
import * as D from './data.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HUST = 'gói nguồn trường (M5)';   // không ghi tên trường: tên lấy từ Cài đặt › Trường
const vnHM = (t) => t && String(t).includes('T') ? String(t).slice(11, 16) : '';
const nf = (n) => n == null ? '–' : Number(n).toLocaleString('vi-VN');
const dmy = (t) => t ? String(t).slice(8, 10) + '/' + String(t).slice(5, 7) + '/' + String(t).slice(0, 4) : '';
const OFF = (label) => '<button class="ghost xgo" disabled title="Bản thử: cổng trường thuộc ' + HUST + '">' + label + '</button>';

// ---------- DỮ LIỆU THẬT (fillFromSchool: kho trường data/school-latest + /api/phone/fitness; chỉ đọc) ----------
// Chưa có nguồn: sự kiện / thư từ mail-Teams, ảnh bìa, giải đi bộ của trường, bảng xếp hạng → để trống, hiện "Đang chờ dữ liệu".
const EX = { ctsv_at: null, drl: null, items: [] };
const XSCH = { open: [], closed: [] };
const XADM = { at: null, tickets: [], ticketNote: '', papers: [], procedures: [], messages: [], mailAdmin: [], mailGeneral: [] };
const WALK = { competition: null, stepsPerKm: 1385, steps: null, target: 10000, myRank: null, top100Km: null, at: null, days: [] };
let FEE_REAL = null;
let SCHOOL_OK = false;
// ua của iCTSV (theo UC cũ): 2 = đã xác nhận tham gia; còn lại = chờ xác nhận. Chưa thấy mã "không đạt" trong dữ liệu.
const UA = { 2: 'Đã xác nhận' };
// Sự kiện / thông báo từ mail-Teams + hạn minh chứng: bảng Notion đã nhập (/api/db/hoat_dong_ngoai_khoa). Không hiện cột don_vi: với tin Teams đó là tên + MSSV người đăng.
const DB_LOAI = new Set(['Thông báo (mail/Teams)', 'Sự kiện (mail/Teams)', 'Hạn nộp minh chứng']);
async function fillFromDb() {
  try {
    const r = await fetch('/api/db/hoat_dong_ngoai_khoa?limit=500', { cache: 'no-store' });
    if (!r.ok) return [];
    const j = await r.json();
    const day = (x) => (x ? (String(x).length > 10 ? String(x) : String(x) + 'T23:59:00+07:00') : null);
    return (j.hang ?? []).filter((x) => DB_LOAI.has(x.loai) && x.hoat_dong && (x.loai !== 'Hạn nộp minh chứng' || x.date_han_start))
      .map((x) => ({ name: x.hoat_dong, loai: x.loai, status: x.trang_thai_cua_toi || undefined, start: x.date_bat_dau_start || undefined, end: x.date_ket_thuc_start || undefined,
        han: day(x.date_han_start) || undefined, place: x.dia_diem || undefined, src: x.nguon === 'CTSV' ? 'CTSV' : x.nguon === 'Mail' ? 'mail' : 'teams', nguon: x.nguon, announced: x.created_time || undefined }));
  } catch { return []; }
}
async function fillFromSchool() {
  const [L, fz, dbx] = await Promise.all([D.school(), D.fitnessToday(), fillFromDb()]);
  EX.items.push(...dbx);
  if (fz) { WALK.steps = fz.buoc ?? null; WALK.target = fz.muc_tieu ?? WALK.target; }
  const c = L?.ctsv;
  if (!c) return;
  SCHOOL_OK = true;
  const now = Date.now(), at = L.nguon?.ctsv?.ok_luc ?? L.at ?? null;
  EX.ctsv_at = at;
  if (c.drl?.trang_thai === 'ok' && c.drl.sv != null) EX.drl = { sv: c.drl.sv, at: c.drl.luc ?? at };
  const iso = D.vnIso;
  EX.items = [
    ...dbx,
    ...(c.open ?? []).filter((x) => Date.parse(iso(x.end) ?? iso(x.deadline) ?? 0) >= now)
      .map((x) => ({ name: x.name, loai: 'Đang mở', type: x.type, place: x.place, start: iso(x.start), end: iso(x.end), han: iso(x.deadline), src: 'CTSV' })),
    ...(c.mine ?? []).map((x) => ({ name: x.name, loai: 'Đã đăng ký', status: UA[x.ua] ?? 'Chờ xác nhận', org: x.org, place: x.place, start: iso(x.start), end: iso(x.end), src: 'CTSV' })),
  ];
  const sch = (c.scholarships ?? []).map((x) => ({ name: x.name, price: x.price, type: x.type, quantity: x.quantity, deadline: x.deadline, desc: x.desc, content: x.content, more: x.more,
    applied: !!x.applied, expired: !!x.expired, nguon: 'Cổng sinh viên', announced: x.created }));
  const due = (x) => Date.parse(iso(x.deadline) ?? 0);
  XSCH.open = sch.filter((x) => !x.expired && due(x) >= now).sort((a, b) => due(a) - due(b));
  XSCH.closed = sch.filter((x) => !XSCH.open.includes(x) && due(x) > now - 60 * 864e5).sort((a, b) => due(b) - due(a));
  XADM.at = at;
  XADM.tickets = (c.ve?.su_kien ?? []).map((t) => ({ name: t.ten ?? t.name ?? '', start: t.bat_dau ?? t.start ?? '', place: t.dia_diem ?? t.place ?? '', isOpen: true, seats: t.so_cho ?? 0, taken: t.da_dat ?? 0 }));
  XADM.ticketNote = c.ve?.trang_thai && c.ve.trang_thai !== 'ok' ? (c.ve.ly_do || c.ve.trang_thai) : '';
  XADM.papers = (c.giay_to?.da_xin ?? []).map((x) => ({ name: x.ten, status: x.trang_thai, created: x.luc }));
  XADM.procedures = (c.giay_to?.co_the_xin ?? []).map((x) => ({ name: x.ten }));
  XADM.messages = (c.thong_bao ?? []).map((m) => ({ subject: m.tieu_de, at: m.luc, text: m.noi_dung }));
  const t = L.sis_tuition;
  if (t?.ok) FEE_REAL = { tong: t.tong_hoc_phi, con: t.con_phai_dong, han: t.han, hoc_ky: t.hoc_ky, at: t.at, mon: (t.hoc_phan ?? []).length, don_gia: [...new Set((t.hoc_phan ?? []).map((h) => h.don_gia).filter(Boolean))] };
}
const FIT = { maxMin: 20 };

// ---------- kho cục bộ (số người dùng tự nhập: bước nhập tay, số đo, bài đã lập, giá đơn vị) ----------
const KHO = 'uc-mau-ngoaikhoa-v1';
// Ngày theo GMT+7.
const TODAY = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
let ST = { manual: {}, profile: null, plan: null, price: null, readAt: null };
function loadStore(first) {
  try {
    if (first && /[?&]reset\b/.test(location.search)) localStorage.removeItem(KHO);   // ?reset chỉ xoá lúc mở trang
    const j = JSON.parse(localStorage.getItem(KHO) || 'null');
    if (j && j.v === 1) ST = { manual: j.manual || {}, profile: j.profile || null, plan: j.plan || null, price: j.price || null, readAt: j.readAt || null };
  } catch (e) { /* không có / hỏng kho → giữ trống */ }
}
function saveStore() {
  try { localStorage.setItem(KHO, JSON.stringify({ v: 1, ...ST })); return true; } catch (e) { return false; }
}
const savedMsg = () => saveStore() ? 'Đã ghi (kho trên máy này).' : 'Đã đổi trong trang, nhưng trình duyệt không cho ghi kho — tải lại sẽ mất.';
const hmOf = (iso) => iso ? new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const dec = (v) => String(v).replace('.', ',');
let runMsg = '', fitMsg = '';
loadStore(true);

// ---------- Ngoại khoá ----------
let exTab = 'act';
function exWhen(x) { const t = x.start || x.han; return t ? { d: Number(t.slice(8, 10)), m: Number(t.slice(5, 7)), y: t.slice(0, 4), hm: t.includes('T') && !t.includes('T00:00') ? vnHM(t) : '' } : null; }
function exCard(x) {
  const w = exWhen(x);
  // Khác có chủ đích: không ảnh bìa (ảnh lấy từ cổng trường = gói HUST) -> .ximg.none như khi bản cũ không có ảnh.
  return '<article class="xcard"><h3>' + esc(x.name) + '</h3><div class="ximg none"></div>' +
    '<div class="xfoot">' + (w ? '<div class="xdate"><b>' + w.d + '</b><span>Tháng ' + w.m + '</span><span>' + w.y + '</span></div>' : '') +
    '<div class="xmeta">' + (x.type ? '<span class="xtype">' + esc(x.type) + '</span>' : '') + (x.place ? '<span>📍 ' + esc(x.place) + '</span>' : '') +
    (w && w.hm ? '<span>🕒 ' + w.hm + '</span>' : '') + (x.han && x.loai === 'Đang mở' ? '<span class="xhan">Hạn đăng ký ' + vnHM(x.han) + ' ' + x.han.slice(8, 10) + '/' + x.han.slice(5, 7) + '</span>' : '') +
    (x.src && x.src !== 'CTSV' ? '<span class="xsrc">Nguồn: ' + esc(x.nguon || x.src) + '</span>' : '') + '</div></div></article>';
}
function renderDrl() {
  const d = EX.drl, el = $('#ex-drl'); if (!el) return;
  if (!d) { el.innerHTML = D.waitHTML(SCHOOL_OK ? 'Cổng sinh viên chưa trả điểm rèn luyện kỳ này.' : 'Chưa đọc được cổng sinh viên (kho trường).', 'Điểm rèn luyện: ' + D.WAIT); return; }
  const pct = Math.max(0, Math.min(100, d.sv));
  el.innerHTML = '<div class="drl-top"><div><span class="wl">Điểm rèn luyện kỳ này (bạn tự chấm, đã lưu)</span><strong>' + d.sv + '<small>/100</small></strong></div>' +
    '<button class="ghost" id="drl-re" disabled title="Bản thử: chấm trên cổng trường thuộc ' + HUST + '">Chấm lại</button></div>' +
    '<div class="drl-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + d.sv + '"><i style="width:' + pct + '%"></i></div>' +
    '<p class="wnote">Số này chỉ đổi khi chấm và lưu trên cổng sinh viên của trường. Bấm Chấm lại: LifeAOS chấm thử và cho xem tổng mới; chỉ lưu khi bạn Xác nhận. Đọc lúc ' + esc(vnHM(d.at)) + ' ' + esc(dmy(d.at).slice(0, 5)) + '. Nút Chấm lại chưa nối (' + HUST + ').</p>';
}
const xDate = (t, red) => { if (!t) return ''; const s = String(t).replace(' ', 'T'); return '<div class="xdate' + (red ? ' red' : '') + '"><b>' + Number(s.slice(8, 10)) + '</b><span>Tháng ' + Number(s.slice(5, 7)) + '</span><span>' + s.slice(0, 4) + '</span></div>'; };
const xHM = (t) => t && String(t).includes(':') ? String(t).replace(' ', 'T').slice(11, 16) : '';
let schShowOld = false;
function schCard(x, open) {
  const price = !x.price ? '' : Number.isFinite(Number(x.price)) ? Number(x.price).toLocaleString('vi-VN') + ' đ' : String(x.price);
  const body = [x.content, x.desc && x.desc !== x.content && x.desc.length > 12 ? x.desc : '', x.more].filter(Boolean).join('\n\n');
  return '<article class="xcard plain' + (open ? '' : ' off') + '"><h3>' + esc(x.name) + '</h3>' + (price ? '<div class="xprice">' + esc(price) + '</div>' : '') +
    '<div class="xfoot">' + xDate(x.deadline, open) + '<div class="xmeta">' +
    '<span class="xst ' + (open ? 'ok' : '') + '">' + (open ? 'Đang mở' : 'Hết hạn') + '</span>' + (x.applied ? '<span class="xst ok">Đã nộp hồ sơ</span>' : '') +
    (x.type ? '<span>' + esc(x.type) + '</span>' : '') + (x.quantity ? '<span>' + esc(x.quantity) + ' suất</span>' : '') +
    (x.deadline ? '<span class="' + (open ? 'xhan' : '') + '">Hạn ' + esc(xHM(x.deadline)) + ' ' + esc(String(x.deadline).slice(8, 10) + '/' + String(x.deadline).slice(5, 7)) + '</span>' : '') +
    (x.contact ? '<span>' + esc(x.contact) + '</span>' : '') + (x.nguon && !/^Cổng trường/.test(x.nguon) ? '<span class="xsrc">Nguồn: ' + esc(x.nguon) + '</span>' : '') + '</div></div>' +
    (body ? '<details class="xmore"><summary>Xem chi tiết</summary><p>' + esc(body) + '</p></details>' : '') + '</article>';
}
function renderSchol() {
  const op = XSCH.open, cl = XSCH.closed;
  return '<div class="xbar"><span>' + op.length + ' đang mở · ' + cl.length + ' hết hạn gần đây</span><label><input type="checkbox" id="xs-old"' + (schShowOld ? ' checked' : '') + '> Hiện học bổng đã hết hạn</label>' +
    '<span class="sub">Danh sách trên cổng trường: ' + HUST + '</span></div>' +
    '<h2 class="xsec">Đang mở <small>' + op.length + '</small></h2>' + (op.length ? '<div class="xgrid">' + op.map((x) => schCard(x, true)).join('') + '</div>' : '<p class="note">Không có học bổng nào đang nhận hồ sơ.</p>') +
    (schShowOld && cl.length ? '<h2 class="xsec">Hết hạn <small>' + cl.length + '</small></h2><div class="xgrid">' + cl.map((x) => schCard(x, false)).join('') + '</div>' : '') +
    '<p class="wnote">LifeAOS chỉ hiện thông tin. Nộp hồ sơ trên trang của từng học bổng.</p>';
}
const PST = { 0: ['Chờ tiếp nhận', 'wait'], 1: ['Đang xử lý', 'wait'], 2: ['Đã xong', 'ok'], 3: ['Từ chối', 'bad'] };
function renderAdm() {
  const now = Date.now(), T = (t) => Date.parse(String(t || '').replace(' ', 'T') + '+07:00');
  const tk = XADM.tickets;
  const mineT = tk.filter((t) => t.ticket && !(T(t.end || t.start) < now));
  const openT = tk.filter((t) => !t.ticket && t.isOpen && (!t.start || T(t.start) > now)).sort((a, b) => T(a.start) - T(b.start));
  const tCard = (t, mine) => {
    const left = (t.seats || 0) - (t.taken || 0);
    return '<article class="xcard plain"><h3>' + esc(t.name) + '</h3><div class="xfoot">' + xDate(t.start) + '<div class="xmeta">' +
      (mine ? '<span class="xst ok">Đã có vé' + (t.ticket.seat ? ' · ghế ' + esc(t.ticket.seat) : '') + '</span>' + (t.ticket.checkedIn ? '<span>Đã check-in</span>' : '') :
        '<span class="xst ' + (left > 0 ? 'ok' : 'bad') + '">' + (left > 0 ? 'Còn ' + left + ' chỗ' : 'Hết chỗ') + '</span>') +
      (xHM(t.start) ? '<span>🕒 ' + esc(xHM(t.start)) + '</span>' : '') + (t.place ? '<span>📍 ' + esc(t.place) + '</span>' : '') +
      (!mine && t.close ? '<span class="xhan">Đóng đặt vé ' + esc(xHM(t.close)) + ' ' + esc(String(t.close).slice(8, 10) + '/' + String(t.close).slice(5, 7)) + '</span>' : '') + '</div></div>' +
      OFF(mine ? 'Xem vé trên cổng trường' : 'Đặt vé trên cổng trường') + '</article>';
  };
  const papers = XADM.papers, procs = XADM.procedures;
  return (XADM.ticketNote ? D.waitHTML(XADM.ticketNote, 'Đặt vé: ' + D.WAIT) : '') + '<h2 class="xsec">Vé sự kiện của bạn <small>' + mineT.length + '</small></h2>' + (mineT.length ? '<div class="xgrid">' + mineT.map((t) => tCard(t, true)).join('') + '</div>' : '<p class="note">Không có vé cho sự kiện sắp tới.</p>') +
    '<h2 class="xsec">Đang mở đặt vé <small>' + openT.length + '</small></h2>' + (openT.length ? '<div class="xgrid">' + openT.map((t) => tCard(t, false)).join('') + '</div>' : '<p class="note">Không có sự kiện nào đang mở đặt vé.</p>') +
    '<h2 class="xsec">Giấy tờ, thủ tục bạn đã xin <small>' + papers.length + '</small></h2>' +
    (papers.length ? '<ul class="xrows">' + papers.map((x) => { const s = PST[x.status] || ['Trạng thái ' + x.status, 'wait'];
      return '<li class="' + (x.status === 2 ? 'done' : '') + '"><div><b>' + esc(x.name) + '</b><small>' + esc([x.office, x.note].filter(Boolean).join(' · ')) + '</small></div><span class="xwhen">gửi ' + dmy(x.created) + '</span>' +
        '<span class="xst ' + s[1] + '">' + esc(s[0]) + '</span></li>'; }).join('') + '</ul>' : '<p class="note">Chưa xin giấy tờ nào.</p>') +
    '<h2 class="xsec">Thủ tục có thể xin <small>' + procs.length + '</small></h2>' +
    '<div class="xgrid">' + procs.map((x) => '<article class="xcard plain"><h3>' + esc(x.name) + '</h3><div class="xfoot"><div class="xmeta">' +
      (x.office ? '<span>' + esc(x.office) + '</span>' : '') + (x.service ? '<span>' + esc(x.service) + '</span>' : '') + (x.auto ? '<span class="xst ok">Cấp tự động</span>' : '') + '</div></div>' +
      (x.desc ? '<details class="xmore"><summary>Xem mô tả</summary><p>' + esc(x.desc) + '</p></details>' : '') + OFF('Mở form trên cổng trường') + '</article>').join('') + '</div>' +
    '<p class="wnote">LifeAOS không gửi đơn và không đặt vé thay bạn: các nút trên mở trang của trường để bạn tự làm. Thông báo, thư hành chính và công nợ ở tab Hành chính.</p>';
}
// Fitness: rút gọn runHTML + fitHTML bản cũ (bỏ thời tiết, bảng xếp hạng, từng lượt đi). Số "điện thoại" / "giải" vẫn là MẪU.
function runHTML() {
  const w = WALK, man = ST.manual[TODAY];
  // Bước cả ngày = lớn nhất trong (điện thoại, nhập tay hôm nay); điện thoại đọc /api/phone/fitness.
  const all = F.stepsToday([w.steps, man ? man.n : null]);
  return '<section class="runhero"><span>Đi bộ mỗi ngày</span><h2>Mục tiêu ' + nf(w.target) + ' bước</h2></section>' +
    '<div class="runstats">' +
      '<div><strong>' + nf(all) + '</strong><span>bước cả ngày / mục tiêu ' + nf(w.target) + '</span></div>' +
      '<div><strong>' + nf(w.steps) + '</strong><span>bước từ app điện thoại</span></div>' +
      '<div><strong>' + (man ? nf(man.n) : '–') + '</strong><span>bước nhập tay hôm nay</span></div></div>' +
    '<details class="runman-d"' + (runMsg ? ' open' : '') + '><summary>Nhập tay' + (man ? ' · ' + nf(man.n) + ' bước (lưu ' + hmOf(man.at) + ')' : '') + '</summary>' +
      '<form class="runman" id="run-man" novalidate><label>Tổng bước hôm nay <input type="number" min="0" max="' + F.STEPS_MAX + '" inputmode="numeric" id="run-man-n" value="' + (man ? man.n : '') + '"></label>' +
      '<button class="primary" type="submit">Lưu</button><small>LifeAOS lấy số lớn nhất trong: điện thoại, số nhập tay.</small></form>' +
      (runMsg ? '<p class="note" id="run-msg">' + esc(runMsg) + '</p>' : '') + '</details>' +
    '<h2 class="xsec">Giải đi bộ của trường</h2>' +
    D.waitHTML('Quãng đường giải, thành tích theo ngày và bảng xếp hạng chưa có nguồn đọc ở LifeAOS (' + HUST + ').') +
    '<p class="cal-sync">' + (ST.readAt ? 'Kho trên máy đọc lại lúc ' + hmOf(ST.readAt) + '. ' : '') + '<button class="ghost" id="run-refresh">Đọc lại ngay</button></p>';
}
const fitEx = (x) => '<li>' + esc(x.name) + (x.dose ? ' <small>' + esc(x.dose) + '</small>' : '') + ' <small>~' + x.min + ' phút</small></li>';
function fitHTML() {
  const p = ST.profile, d = p ? F.derived(p) : null;
  const pl = ST.plan && ST.plan.day === TODAY ? ST.plan : null;
  const form = '<details class="runman-d"' + (p && !fitMsg ? '' : ' open') + '><summary>Số đo cơ thể' +
      (p ? ' · ' + dec(p.weight_kg) + ' kg · ' + dec(p.height_cm) + ' cm' + (p.fat_pct != null ? ' · mỡ ' + dec(p.fat_pct) + '%' : '') + (p.muscle_kg != null ? ' · cơ ' + dec(p.muscle_kg) + ' kg' : '') : ' (chưa nhập)') + '</summary>' +
    '<form class="runman" id="fit-prof" novalidate>' +
    [['weight_kg', 'Cân nặng (kg)'], ['height_cm', 'Chiều cao (cm)'], ['fat_pct', '% mỡ'], ['muscle_kg', 'Khối cơ (kg)']].map(([k, l]) =>
      '<label>' + l + ' <input type="number" step="0.1" id="fit-' + k + '" value="' + (p && p[k] != null ? p[k] : '') + '"></label>').join('') +
    '<label>Thể trạng <input type="text" id="fit-type" maxlength="' + F.TYPE_MAX + '" value="' + esc(p ? p.type : '') + '"></label><button class="primary" type="submit">Lưu</button></form>' +
    (d ? '<small>BMI ' + dec(d.bmi) + (d.fat_kg != null ? ' · mỡ ~' + dec(d.fat_kg) + ' kg' : '') + ' · bước chân ~' + dec(d.stride_m) + ' m (~' + nf(d.steps_per_km) + ' bước/km)</small>' : '') + '</details>';
  let body;
  if (!p) body = '<p class="note">Nhập số đo để LifeAOS lập bài tập.</p>';
  else if (!pl) body = '<p class="note">Chưa có bài hôm nay.</p><button class="primary" id="fit-gen">Lập bài hôm nay</button>';
  else body = '<p>' + esc(pl.focus) + ' · tổng ~' + pl.total_min + '/' + FIT.maxMin + ' phút <small class="meta">(lập lúc ' + esc(hmOf(pl.at)) + ')</small></p>' +
    [['warmup', 'Khởi động'], ['main', 'Bài chính'], ['cooldown', 'Giãn cơ']].map(([k, l]) => pl[k].length ? '<h3>' + l + '</h3><ol>' + pl[k].map(fitEx).join('') + '</ol>' : '').join('') +
    (pl.dropped.length ? '<p class="note">Đã bỏ (quá ' + FIT.maxMin + ' phút): ' + esc(pl.dropped.join(', ')) + '</p>' : '') +
    '<button class="ghost" id="fit-gen">Lập lại bài hôm nay</button>';
  // Khác bản cũ: bản cũ có "Khung gợi ý" theo lịch học + nút "Đã tập xong". Bản thử chưa có lịch thật
  // để tìm khung trống.
  return '<h2 class="xsec">Bài tập tại chỗ <small>thảm, sàn, ghế · ≤ ' + FIT.maxMin + ' phút</small></h2>' + form +
    '<p class="cal-sync">Khung gợi ý: chưa tính (cần lịch học thật).</p>' + body + (fitMsg ? '<p class="note" id="fit-msg">' + esc(fitMsg) + '</p>' : '') +
    '<p class="cal-sync">Gợi ý tập luyện chung do LifeAOS lập theo luật đơn giản (không AI), không phải tư vấn y tế. Đau nhói / chóng mặt thì dừng.</p>';
}
// Lỗi kiểm số: hiện ngay dưới biểu mẫu, KHÔNG vẽ lại (giữ số người dùng vừa gõ để sửa).
function sayAfter(form, id, msg) {
  let p = document.getElementById(id);
  if (!p) { p = document.createElement('p'); p.className = 'note'; p.id = id; form.after(p); }
  p.textContent = msg;
}
function runBind() {
  const f = $('#run-man'); if (f) f.onsubmit = (ev) => { ev.preventDefault();
    const [ok, v] = F.checkSteps($('#run-man-n').value);
    if (!ok) { sayAfter(f, 'run-msg', v); return; }
    ST.manual[TODAY] = { n: v, at: new Date().toISOString() }; runMsg = savedMsg(); renderExtra(); };
  const r = $('#run-refresh'); if (r) r.onclick = () => { loadStore(); ST.readAt = new Date().toISOString(); runMsg = ''; saveStore(); renderExtra(); };
  const fp = $('#fit-prof'); if (fp) fp.onsubmit = (ev) => { ev.preventDefault();
    const val = (k) => $('#fit-' + k).value;
    const [ok, v] = F.checkProfile({ weight_kg: val('weight_kg'), height_cm: val('height_cm'), fat_pct: val('fat_pct'), muscle_kg: val('muscle_kg'), type: val('type') });
    if (!ok) { sayAfter(fp, 'fit-msg', v); return; }
    ST.profile = v; ST.plan = null;   // số đo đổi → bài cũ không còn đúng, lập lại
    fitMsg = savedMsg(); renderExtra(); };
  const g = $('#fit-gen'); if (g) g.onclick = () => {
    if (!ST.profile) return;
    ST.plan = { day: TODAY, at: new Date().toISOString(), ...F.planWorkout(ST.profile, FIT.maxMin) };
    fitMsg = savedMsg(); renderExtra(); };
}
function renderExtra() {
  const box = $('#ex-body'); if (!box) return;
  renderDrl();
  if (exTab === 'run') { box.innerHTML = runHTML() + fitHTML(); runBind(); return; }
  const items = EX.items, now = Date.now();
  const endOf = (x) => Date.parse(x.han || x.end || x.start || 0);
  const live = (x) => !(x.han || x.end || x.start) || endOf(x) >= now;
  let html = '';
  if (exTab === 'act') {
    const pool = items.filter((x) => (x.loai === 'Đang mở' || (x.loai === 'Sự kiện (mail/Teams)' && x.status !== 'Đã đăng ký')) && live(x));
    const soon = pool.filter((x) => x.start && Date.parse(x.start) > now).sort((a, b) => a.start.localeCompare(b.start));
    const going = pool.filter((x) => !soon.includes(x)).sort((a, b) => endOf(a) - endOf(b));
    const sec = (t, arr) => arr.length ? '<h2 class="xsec">' + t + ' <small>' + arr.length + '</small></h2><div class="xgrid">' + arr.map(exCard).join('') + '</div>' : '';
    const notes = items.filter((x) => x.loai === 'Thông báo (mail/Teams)' && (!x.announced || Date.parse(x.announced) > now - 21 * 864e5));
    html = (sec('Sắp diễn ra', soon) + sec('Đang diễn ra · còn đăng ký', going)) || (SCHOOL_OK ? '<p class="note">Không có hoạt động nào đang mở.</p>' : D.waitHTML('Chưa đọc được cổng sinh viên.'));
    if (notes.length) html += '<details class="xnotes"><summary>Thông báo từ mail / Teams trong 3 tuần (' + notes.length + ')</summary><ul>' +
      notes.map((x) => '<li>' + esc(x.name) + '<small>' + esc(x.nguon || x.src || '') + '</small></li>').join('') + '</ul></details>';
  } else if (exTab === 'mine') {
    const ctsv = items.filter((x) => x.loai === 'Đã đăng ký');
    const viaMail = items.filter((x) => x.loai === 'Sự kiện (mail/Teams)' && x.status === 'Đã đăng ký');
    const mc = items.filter((x) => x.loai === 'Hạn nộp minh chứng' && live(x));
    const rank = (x) => x.status === 'Đã xác nhận' ? 2 : x.status === 'Không đạt' ? 1 : 0;
    const stale = (x) => rank(x) === 0 && endOf(x) < now - 14 * 864e5;
    const sorted = ctsv.filter((x) => !stale(x)).sort((a, b) => rank(a) - rank(b) || (b.start || '').localeCompare(a.start || ''));
    const old = ctsv.filter(stale);
    const chip = (st) => '<span class="xst ' + (st === 'Đã xác nhận' ? 'ok' : st === 'Không đạt' ? 'bad' : 'wait') + '">' + esc(st || 'Chờ xác nhận') + '</span>';
    const row = (x, cls, st) => '<li class="' + cls + '"><div><b>' + esc(x.name) + '</b><small>' + esc([x.org, x.place, x.src !== 'CTSV' ? 'Nguồn: ' + (x.nguon || x.src) : ''].filter(Boolean).join(' · ')) + '</small></div>' +
      '<span class="xwhen">' + dmy(x.start || x.han) + '</span>' + st +
      // Bản cũ có nút "Chi tiết" khi mục có url trên cổng trường; bản thử: nút mờ (url thuộc gói HUST).
      (x.src === 'CTSV' ? '<button class="ghost" disabled title="Bản thử: cổng trường thuộc ' + HUST + '">Chi tiết</button>' : '') + '</li>';
    const mailUp = viaMail.filter(live), mailPast = viaMail.filter((x) => !live(x));
    html = '<div class="xstats"><div class="xs-all"><b>' + ctsv.length + '</b>Đã đăng ký trên cổng trường</div><div class="xs-ok"><b>' + ctsv.filter((x) => rank(x) === 2).length + '</b>Đã xác nhận</div>' +
      '<div class="xs-wait"><b>' + sorted.filter((x) => rank(x) === 0).length + '</b>Chờ xác nhận</div><div class="xs-bad"><b>' + ctsv.filter((x) => rank(x) === 1).length + '</b>Không đạt</div></div>' +
      (mc.length ? '<h2 class="xsec">Hạn nộp minh chứng <small>' + mc.length + '</small></h2><ul class="xrows">' + mc.sort((a, b) => endOf(a) - endOf(b)).map((x) =>
        '<li class="urgent"><div><b>' + esc(x.name) + '</b><small>Nộp minh chứng trên cổng trường để được tính điểm rèn luyện</small></div><span class="xwhen">hạn ' + x.han.slice(8, 10) + '/' + x.han.slice(5, 7) + '</span>' +
        '<button class="ghost" disabled title="Bản thử: cổng trường thuộc ' + HUST + '">Mở</button></li>').join('') + '</ul>' : '') +
      '<h2 class="xsec">Hoạt động đã đăng ký trên cổng trường <small>chờ xác nhận ở trên, đã xác nhận ở cuối</small></h2><ul class="xrows">' +
      (sorted.map((x) => row(x, rank(x) === 2 ? 'done' : '', chip(x.status))).join('') || '<li><div><small>Chưa có hoạt động nào.</small></div></li>') + '</ul>' +
      (old.length ? '<details class="xnotes"><summary>Đã qua hơn 2 tuần, chưa xác nhận (' + old.length + ')</summary><ul class="xrows">' + old.map((x) => row(x, 'done', chip(x.status))).join('') + '</ul></details>' : '') +
      (mailUp.length ? '<h2 class="xsec">Đăng ký qua mail / Teams <small>không có bước xác nhận trên cổng trường</small></h2><ul class="xrows">' +
        mailUp.map((x) => row(x, '', '<span class="xst wait">Đã đăng ký</span>')).join('') + '</ul>' : '') +
      (mailPast.length ? '<details class="xnotes"><summary>Đăng ký qua mail / Teams, đã qua ngày (' + mailPast.length + ')</summary><ul class="xrows">' +
        mailPast.map((x) => row(x, 'done', '<span class="xst">Đã qua</span>')).join('') + '</ul></details>' : '');
  } else if (exTab === 'schol') html = renderSchol();
  else html = renderAdm();
  box.innerHTML = html;
  const sh = $('#xs-old'); if (sh) sh.onchange = () => { schShowOld = sh.checked; renderExtra(); };
  // Dòng nguồn: giờ đọc cổng sinh viên thật; mail / Teams chưa có bộ đọc ở UC mới.
  $('#ex-sync').textContent = EX.ctsv_at ? 'Cổng sinh viên đọc lúc ' + vnHM(EX.ctsv_at) + ' ' + dmy(EX.ctsv_at).slice(0, 5) + ' · sự kiện từ mail / Teams: chưa có nguồn' : D.WAIT + ': chưa đọc được cổng sinh viên.';
}
function setExTab(k) {
  exTab = k; document.querySelectorAll('.xtabs [data-x]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.x === k))); renderExtra();
}
document.querySelectorAll('.xtabs [data-x]').forEach((b) => b.addEventListener('click', () => setExTab(b.dataset.x)));

// ---------- Tab Học bổng (#p-schol) và Hành chính (#p-admin): danh sách gọn như loadSchol / loadFee / loadAdmin bản cũ ----------
// Định dạng ngày giờ + dòng nguồn như vnFmt / srcLine bản cũ.
const vnFmt = (s) => s ? new Date(String(s).replace(' ', 'T')).toLocaleString('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const srcLine = (nguon, at) => '<span class="meta" style="display:block;margin-top:2px">Nguồn: ' + esc(nguon || '') + (at ? ' · đăng ' + esc(vnFmt(at)) : '') + '</span>';
function loadSchol() {
  const row = (x) => '<li><span class="tname"><b>' + esc(x.name) + '</b>' + (x.desc ? '<details><summary class="meta">Chi tiết</summary><p class="note" style="white-space:pre-wrap">' + esc(x.desc) + '</p></details>' : '') +
    '\n      <span class="meta">' + [x.type, x.quantity ? x.quantity + ' suất' : '', x.price ? 'giá trị ' + (Number.isFinite(Number(x.price)) ? Number(x.price).toLocaleString('vi-VN') + 'đ' : String(x.price)) : '', x.contact].filter(Boolean).map(esc).join(' · ') + '</span>' + srcLine(x.nguon, x.announced) + '</span>' +
    '<span class="h">' + (x.deadline ? 'hạn ' + esc(vnFmt(x.deadline)) : '') + (x.applied ? '<br><span class="badge ok">Đã nộp hồ sơ</span>' : '') + '</span></li>';
  $('#schol').innerHTML = '<h2 style="font-size:17px">Đang nhận hồ sơ <span class="meta">' + XSCH.open.length + '</span></h2><ul class="tasks exlist">' + XSCH.open.map(row).join('') + '</ul>' +
    '<details><summary>Đã hết hạn gần đây (' + XSCH.closed.length + ')</summary><ul class="tasks exlist">' + XSCH.closed.map(row).join('') + '</ul></details>' +
    '<p class="meta">Danh sách học bổng trên cổng trường: ' + HUST + '</p>';
}
// Lưu giá đơn vị: bản cũ hỏi bằng window.confirm rồi gửi /api/tuition/price. Bản thử: kiểm số bằng lõi `fee`, hộp
// Xác nhận ngay trong trang (lớp .sask như nhóm Học tập), Xác nhận mới ghi kho cục bộ.
let feeMsg = '';
function feeBind() {
  const b = $('#fee-save'); if (!b) return;
  b.onclick = () => {
    const [ok, v] = FEE.checkUnitPrice($('#fee-price').value);
    const ask = $('#fee-ask');
    if (!ok) { ask.innerHTML = ''; sayAfter(ask, 'fee-msg', v); return; }
    ask.innerHTML = '<div class="sask" role="alertdialog"><b>Lưu giá đơn vị ' + nf(v) + ' đ / tín chỉ?</b><ul><li>Chỉ ghi vào kho trên máy này, không gửi đi đâu.</li></ul>' +
      '<div class="row"><button class="primary" data-a="ok">Xác nhận</button> <button class="ghost" data-a="no">Hủy</button></div></div>';
    ask.querySelector('[data-a="ok"]').onclick = () => { ST.price = { v, at: new Date().toISOString() }; feeMsg = savedMsg(); loadAdmin(); };
    ask.querySelector('[data-a="no"]').onclick = () => { ask.innerHTML = ''; };
  };
}
function loadAdmin() {
  // Khác có chủ đích: học phí (đơn giá theo quyết định của trường, trang học phí) = gói HUST.
  // Dựng theo nhánh "chưa đọc được trang học phí" của loadFee bản cũ: ghi chú + bảng 3 dòng giá trị "chưa có".
  const R = FEE_REAL;
  $('#fee').innerHTML = (R ? '<div class="stats"><div class="stat"><strong>' + nf(R.tong) + ' đ</strong><span>tổng học phí kỳ ' + esc(R.hoc_ky || '') + '</span><em>' + R.mon + ' học phần · trang học phí SIS</em></div>' +
      '<div class="stat"><strong' + (R.con > 0 ? ' style="color:var(--red)"' : '') + '>' + nf(R.con) + ' đ</strong><span>còn phải đóng</span><em>' + (R.han?.den ? 'hạn ' + esc(R.han.tu ? dmy(R.han.tu).slice(0, 5) + ' – ' : '') + esc(dmy(R.han.den)) : 'chưa có hạn') + '</em></div>' +
      '<div class="stat"><strong>' + (R.don_gia.length ? R.don_gia.map(nf).join(' / ') + ' đ' : '–') + '</strong><span>đơn giá / tín chỉ học phí</span><em>đọc lúc ' + esc(vnFmt(R.at)) + '</em></div></div>'
      : D.waitHTML('Chưa đọc được trang học phí của trường (SIS).')) +
    '<table class="ctable"><tbody>' +
    '<tr><th>Giá đơn vị (tín chỉ học phí)</th><td class="n" id="fee-unit"><b>' + (ST.price ? nf(ST.price.v) + ' đ' : 'chưa có') + '</b></td><td><small>' +
      (ST.price ? 'Bạn tự nhập lúc ' + esc(hmOf(ST.price.at)) + ' ' + esc(new Date(ST.price.at).toLocaleDateString('vi-VN')) + ' (kho trên máy). ' : '') + 'Quyết định học phí của trường: ' + HUST + '</small></td></tr>' +
    '<tr><th>Tín chỉ học phí từng môn</th><td class="n"><b>–</b></td><td><small>Cách tính tín chỉ học phí theo quy định trường: ' + HUST + '</small></td></tr>' +
    '<tr><th>Học phí kỳ này</th><td class="n"><b>chưa có</b></td><td><small>LifeAOS tự tính theo Quyết định (chưa có số của trường để đối chiếu).</small></td></tr></tbody></table>' +
    '<p>' + OFF('Tra và nộp học phí (trang của trường)') + '</p>' +
    '<details id="fee-edit"' + (feeMsg ? ' open' : '') + '><summary>Sửa giá đơn vị</summary><p class="meta">Chỉ khi trường đổi mức học phí. LifeAOS chỉ ghi vào máy bạn, không gửi đi đâu.</p><input type="number" id="fee-price" min="' + FEE.PRICE_MIN + '" max="' + FEE.PRICE_MAX + '" step="' + FEE.PRICE_STEP + '" placeholder="vd 650000" value="' + (ST.price ? ST.price.v : '') + '" style="padding:6px 10px;border-radius:8px;border:1.5px solid var(--line)"> <button id="fee-save">Lưu giá đơn vị</button>' +
    '<div id="fee-ask"></div>' + (feeMsg ? '<p class="note" id="fee-msg">' + esc(feeMsg) + '</p>' : '') + '</details>';
  feeBind();
  const d = XADM, now = Date.now(), week = 7 * 864e5, T = (s) => Date.parse(String(s).replace(' ', 'T') + '+07:00');
  const fmt = vnFmt;
  let h = d.at ? '<p class="meta">Cổng sinh viên đọc lúc ' + esc(fmt(d.at)) + '</p>' : D.waitHTML('Chưa đọc được cổng sinh viên.');
  const mine = d.tickets.filter((t) => t.ticket && !(T(t.end || t.start) < now));
  const up = d.tickets.filter((t) => !t.ticket && t.isOpen && (!t.start || T(t.start) > now));
  h += '<h2 style="font-size:17px">Vé sự kiện của bạn</h2>';
  h += mine.length ? '<ul class="tasks exlist">' + mine.map((t) => '<li><span class="tname"><b>' + esc(t.name) + '</b><br><span class="meta">' + esc(fmt(t.start)) + (t.place ? ' · ' + esc(t.place) : '') + ' · ghế ' + esc(t.ticket.seat) + (t.ticket.checkedIn ? ' · đã check-in' : '') + '</span></span><span class="h">sắp tới</span></li>').join('') + '</ul>' : '<p class="note">Không có vé cho sự kiện sắp tới.</p>';
  h += up.length ? '<p class="meta">Còn mở đăng ký: ' + up.map((t) => esc(t.name) + ' (' + esc(fmt(t.start)) + ', ' + ((t.seats || 0) - (t.taken || 0) > 0 ? 'còn ' + ((t.seats || 0) - (t.taken || 0)) + ' chỗ' : 'hết chỗ') + ')').join(' · ') + '.</p>' : '<p class="meta">Không có sự kiện nào đang mở đặt vé.</p>';
  h += '<h2 style="font-size:17px">Giấy tờ, thủ tục bạn đã xin</h2>';
  h += '<ul class="tasks exlist">' + d.papers.map((x) => '<li><span class="tname"><b>' + esc(x.name) + '</b><br><span class="meta">gửi ' + esc(fmt(x.created)) + (x.office ? ' · ' + esc(x.office) : '') + (x.note ? ' · ' + esc(x.note) : '') + '</span></span><span class="h"><span class="badge ' + (x.status === 2 ? 'ok' : '') + '">' + esc(PST[x.status][0]) + '</span></span></li>').join('') + '</ul>';
  h += '<p class="meta">Theo dõi, xin giấy tờ mới, hỏi phòng công tác sinh viên: ' + HUST + '</p>';
  h += '<details><summary>' + d.procedures.length + ' thủ tục có thể xin trên cổng trường</summary><ul>' + d.procedures.map((x) => '<li>' + esc(x.name) + ' <span class="meta">(mở form đăng ký)</span>' + (x.office ? ' <span class="meta">(' + esc(x.office) + ')</span>' : '') + '</li>').join('') + '</ul></details>';
  h += '<h2 style="font-size:17px">Công nợ</h2><p class="note">Tra công nợ trên trang của trường: ' + HUST + '.</p>';
  const fresh = d.messages.filter((m) => now - T(m.at) < week).length;
  h += '<h2 style="font-size:17px">Thông báo gửi bạn <span class="meta">(' + d.messages.length + (fresh ? ', ' + fresh + ' trong 7 ngày qua' : '') + ')</span></h2>';
  h += d.messages.map((m) => '<details' + (now - T(m.at) < week ? ' open' : '') + '><summary><b>' + esc(m.subject) + '</b> <span class="meta">' + esc(fmt(m.at)) + '</span></summary><p class="note" style="white-space:pre-wrap">' + esc(m.text) + '</p></details>').join('');
  const mails = (arr, empty) => arr.length ? '<ul class="tasks exlist">' + arr.map((m) => '<li><span class="tname"><b>' + esc(m.subject) + '</b>' + (m.tom_tat ? '<br><span class="note">' + esc(m.tom_tat) + '</span>' : '') + srcLine(m.nguon, m.at) + '</span></li>').join('') + '</ul>' : '<p class="note">' + empty + '</p>';
  h += '<h2 style="font-size:17px">Thư hành chính <span class="meta">(' + d.mailAdmin.length + ')</span></h2>' + mails(d.mailAdmin, 'Không có thư hành chính nào.');
  h += '<h2 style="font-size:17px">Thông báo chung <span class="meta">(' + d.mailGeneral.length + ')</span></h2>' + mails(d.mailGeneral, 'Không có thông báo chung nào.');
  h += '<p class="meta">Trang thông báo và danh sách sự kiện của trường: ' + HUST + ' (sự kiện đã vào tab Ngoại khoá)</p>';
  $('#adm').innerHTML = h;
}

// ---------- Điều hướng: tab con 'extra:*' như goTo() bản cũ ----------
function goExtra(sub) {
  const s = sub || 'act';
  if (s !== 'drl') setExTab(s);
  show('extra');
  if (sub === 'adm') document.querySelectorAll('.grp').forEach((g) => g.classList.toggle('on', g.dataset.g === 'schol'));
  if (sub === 'drl') setTimeout(() => { const d = $('#ex-drl'); if (d) { d.scrollIntoView({ block: 'start' }); d.setAttribute('tabindex', '-1'); d.focus({ preventScroll: true }); } }, 60);
}
document.querySelectorAll('[data-go^="extra"]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); goExtra(b.dataset.go.split(':')[1]); }));
$('#t-extra')?.addEventListener('click', () => setExTab('act'));

renderExtra(); loadSchol(); loadAdmin();
fillFromSchool().catch(() => {}).then(() => { renderExtra(); loadSchol(); loadAdmin(); });
