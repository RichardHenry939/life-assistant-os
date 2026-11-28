// Tab Ví thời gian: mọi luật từ lõi ui/lib (plan, colors, wallet, focusday, confirm). Trạng thái ví, lịch, hạn, bước đọc THẬT qua data.js (chỉ GET).
// Đồng hồ là giờ máy; ?frozen đứng yên ở lúc mở trang (chụp ảnh so sánh).
// Ví do MÁY CHỦ giữ (GET/POST /api/wallet…, nhịp 30 s ở máy chủ): trang chỉ vẽ và gửi lệnh, không tự cộng / chốt phiên. Âm nền chưa phát.
// `st` là bản sao chỉ đọc của data/wallet.json (cần `sessions` để tô xanh lá đồng hồ); `srv` là lần GET /api/wallet gần nhất.
import * as W from './lib/wallet/index.js';
import * as P from './lib/plan/index.js';
import * as FD from './lib/focusday/index.js';
import * as C from './lib/confirm/index.js';
import * as T from './lib/time/index.js';
import * as D from './data.js';

const NOW0 = Date.now();
const FROZEN = new URLSearchParams(location.search).has('frozen');
const nowMs = () => (FROZEN ? NOW0 : Date.now());
let seq = 0;
const ctx = () => ({ now: new Date(nowMs()), newId: () => `trang-${Date.now().toString(36)}-${++seq}` });
// Giờ ngủ / ăn / ngủ trưa lấy từ Cài đặt (/api/settings/khung-ngay); mở trang không qua máy chủ thì dùng mặc định lõi.
let QUIET = T.DEFAULT_QUIET, MEALS, FRAMES = 0;
const TODAY = T.dayOfInstant(new Date(NOW0));   // qua nửa đêm thì tải lại trang

let st = W.empty();
let EVENTS = [];
let NAP_FREE = [['13:00', '15:00']];
const walk = { red: false, slot: null, steps: null, target: 10000 };   // máy chủ UC mới chưa xếp khung đỏ thể dục
const redClears = [];   // các lần tự xoá khung đỏ {date, reason, at} (mỗi ngày một lần)
let mode = 'normal';   // chế độ ngày hôm nay, theo máy chủ
let fday = null;       // ngày tập trung đang bật (theo máy chủ) hay null
let srv = null, srvAt = 0, busyMsg = '';
let DEADLINES = [];
let ITEMS = [];
let SUBJECTS = [];
let LOADED = false;
const HAN_LOAI = { viec: 'Việc của bạn', ctsv: 'CTSV', hoc_bong: 'Học bổng', mooc: 'MOOC', hoc_phi: 'Học phí' };

async function loadData() {
  const at = (d, t) => `${d}T${t}:00+07:00`;
  const [kw, ev, td, fz, L] = await Promise.all([D.kho('wallet'), D.events(at(TODAY, '00:00'), at(TODAY, '23:59')), D.today(), D.fitnessToday(), D.school()]);
  if (kw?.state) st = { ...W.empty(), ...kw.state };
  await refresh();
  EVENTS = (ev?.items ?? []).map((e) => ({ kind: e.kind === 'hoc' ? 'Class' : e.kind === 'thi' ? 'Exam' : 'Event', title: e.title, start: e.start, end: e.end ?? e.start }));
  for (const a of L?.ctsv?.mine ?? []) {
    const s = D.vnIso(a.start), e = D.vnIso(a.end);
    if (s && s.slice(0, 10) === TODAY) EVENTS.push({ kind: 'Activity', registered: true, title: a.name, start: s, end: e && e > s ? e : s });
  }
  EVENTS.sort((x, y) => x.start.localeCompare(y.start));
  DEADLINES = (td?.han ?? []).map((h) => ({ id: h.id, name: h.title, course: HAN_LOAI[h.nguon] ?? '', due: h.due }));
  ITEMS = (td?.viec ?? []).map((x) => ({ name: x.title, h: 0, done: false }));
  walk.steps = fz?.buoc ?? null; walk.target = fz?.muc_tieu ?? walk.target;
  SUBJECTS = Object.values(L?.hoc_phan ?? {}).filter((v) => v.tin_chi > 0).map((v) => v.ten);
  LOADED = !!(kw || ev || td);
  planCache = null;
}

// ---------- máy chủ ----------
async function refresh() {
  try {
    const [a, b] = await Promise.all([fetch('/api/wallet', { cache: 'no-store' }), fetch('/api/data/wallet', { cache: 'no-store' })]);
    if (a.ok) { srv = await a.json(); srvAt = Date.now(); }
    if (b.ok) { const k = (await b.json()).value; if (k?.state) st = { ...W.empty(), ...k.state }; }
  } catch { /* máy chủ tắt: giữ bản cũ, các nút báo lỗi khi bấm */ }
  if (srv) { mode = srv.che_do?.[TODAY] ?? 'normal'; fday = srv.ngay_tap_trung ?? null; }
  planCache = null;
}
async function send(path, body) {
  busyMsg = '';
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) busyMsg = r.status === 403 ? 'Từ xác nhận chưa đúng.' : `Chưa làm được: ${j.error || r.status}`;
  } catch { busyMsg = 'Không gọi được máy chủ LifeAOS.'; }
  await refresh(); renderAll();
  return !busyMsg;
}
// Tiến độ phiên: bản chụp của máy chủ, đếm lùi tại chỗ giữa hai lần đọc (không tự chốt khối).
function prog() {
  const p = srv?.tien_do; if (!p) return null;
  const gone = srv.dang_chay?.paused_at ? 0 : Math.floor((nowMs() - srvAt) / 1000);
  return { ...p, left_s: Math.max(0, p.left_s - gone) };
}

// ---------- tiện ích ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = (n) => String(n).padStart(2, '0');
const hm = (iso) => iso.slice(11, 16);
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const mmss = (s) => `${p2(Math.floor(s / 60))}:${p2(Math.floor(s % 60))}`;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} giờ ${p2(m % 60)} phút` : `${m} phút`);
const minOf = (ms) => T.minuteOfDay(new Date(ms));
const hmMin = T.hmToMin;
const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;   // bộ sinh ngẫu nhiên ở vỏ, lõi chỉ nhận hàm
const DAY0 = Date.parse(`${TODAY}T00:00:00+07:00`);
const DOW = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const dowOf = (d) => DOW[new Date(`${d}T12:00:00Z`).getUTCDay()];

function colorInput() {
  return { events: EVENTS, napFree: NAP_FREE, prep: [], sleepUntil: null, walk: { red: walk.red, slot: walk.slot }, walkActive: null, camp: mode === 'camp', quiet: QUIET, meals: MEALS };
}

// ---------- đồng hồ 24 giờ ----------
const LAYER = { blue: 'c-cl', yellow: 'c-sleep', red: 'c-redp', purple: 'c-life-p' };
let planCache = null;   // dựng lại khi chế độ ngày / khung đỏ đổi
function dayPlan() {
  const k = [mode, walk.red, FRAMES].join('|');
  if (!planCache || planCache.k !== k) planCache = { k, spans: P.dayPlan(TODAY, colorInput()) };
  return planCache.spans;
}

function clkBuild(el) {
  const R = 100;
  const pt = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [(R + r * Math.cos(a)).toFixed(2), (R + r * Math.sin(a)).toFixed(2)]; };
  let t = '';
  for (let i = 0; i < 96; i++) {
    const h = i % 4 === 0, [x0, y0] = pt(i * 3.75, h ? 82 : 87), [x1, y1] = pt(i * 3.75, 92);
    t += `<line class="c-tick${h ? ' h' : ''}" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`;
  }
  for (let h = 0; h < 24; h++) { const [x, y] = pt(h * 15, 71); t += `<text class="c-num${h % 6 === 0 ? ' k' : ''}" x="${x}" y="${y}">${h}</text>`; }
  // Thứ tự lớp như bản cũ: xám < ngày tập trung (định sẵn) < xanh lá < tím < vàng < đỏ < xanh biển.
  el.innerHTML = '<svg viewBox="0 0 200 200" role="img" aria-label="Đồng hồ 24 giờ"><circle class="c-face" cx="100" cy="100" r="96"/>' +
    '<path class="c-waste"/><g class="c-plan"></g><g class="c-focus"></g><g class="c-life"></g><g class="c-yel"></g><g class="c-red"></g><g class="c-cls"></g>' + t +
    '<line class="c-hh" x1="100" y1="100" x2="100" y2="48"/><line class="c-mm" x1="100" y1="100" x2="100" y2="24"/><line class="c-ss" x1="100" y1="112" x2="100" y2="16"/><circle class="c-hub" cx="100" cy="100" r="4"/></svg>' +
    '<div class="c-side"><div class="c-dig" aria-live="off"></div><p class="c-msg"></p><div class="c-key"></div></div>';
  el._arc = (d0, d1, r) => {
    const [x0, y0] = pt(d0, r), [x1, y1] = pt(d1, r);
    return `M${R} ${R}L${x0} ${y0}A${r} ${r} 0 ${(d1 - d0) % 360 > 180 ? 1 : 0} 1 ${x1} ${y1}Z`;
  };
}

// Chú giải: cùng các màu bản cũ; mô tả theo luật bản mới. Giờ ngủ / giờ ăn đọc từ lõi time.
function clkKey() {
  const s = T.nightStart(TODAY, QUIET), w = T.nightEnd(TODAY, QUIET);
  const ml = T.mealsOf(TODAY, mode === 'camp' ? 'camp' : 'normal', MEALS)
    .map((m) => `${m.meal === 'breakfast' ? 'ăn sáng' : m.meal === 'lunch' ? 'ăn trưa' : 'ăn tối'} ${m.start}–${m.end}`).join(', ');
  return `<span><i class="k-waste"></i>Đã lãng phí<em>Giờ thức (từ ${w}) đã trôi qua mà không học, không tập trung, không vận động</em></span>` +
    '<span><i class="k-cls"></i>Lịch học · ngoại khoá<em>Buổi học (cả online), thi, hoạt động ngoại khoá đã đăng ký. Đè mọi màu khác</em></span>' +
    `<span><i class="k-red"></i>Thể dục<em>Khung đi bộ LifeAOS xếp khi còn thiếu bước. Tự xoá được mỗi ngày một lần, kèm lý do từ ${C.REASON_MIN_WORDS} chữ</em></span>` +
    '<span><i class="k-fz"></i>Tập trung<em>Thời gian bật chế độ tập trung ở Ví (đã trừ lúc tạm dừng). Không đè giờ ngủ, giờ học, giờ ăn / đi bộ</em></span>' +
    `<span><i class="k-sleep"></i>Giờ ngủ ${s}–${w} · ngủ trưa<em>Ngủ trưa ${NAP_FREE.map(([a, b]) => `${a}–${b}`).join(', ')}; có buổi học / thi chen vào thì dời sang chỗ trống gần nhất</em></span>` +
    `<span><i class="k-life"></i>Sinh hoạt cá nhân<em>${esc(ml)}, đi học (15 phút trước buổi trực tiếp) — không tính là lãng phí</em></span>` +
    '<span><i class="k-left"></i>Chưa tới<em>Phần còn lại của hôm nay trước giờ ngủ</em></span>';
}

function clkTick() {
  const el = $('w-clk'); if (!el) return;
  if (!el.firstChild) clkBuild(el);
  const now = nowMs(), sod = (now - DAY0) / 1000, d = sod / 240;   // 360 độ = 86400 giây
  const rot = (c, deg) => el.querySelector(c).setAttribute('transform', `rotate(${deg.toFixed(2)} 100 100)`);
  const v = new Date(now + 7 * 36e5), h = v.getUTCHours(), m = v.getUTCMinutes(), s = v.getUTCSeconds();
  rot('.c-hh', d); rot('.c-mm', (m * 60 + s) / 10); rot('.c-ss', s * 6);
  const arc = (a, b, cls) => (b - a > 0.05 ? `<path class="${cls}" d="${el._arc(a, b, 94)}"/>` : '');
  const degMs = (t) => Math.max(0, Math.min(d, (t - DAY0) / 240000));   // cắt tại bây giờ
  const key = el.querySelector('.c-key');
  if (key.dataset.k !== mode + FRAMES) { key.dataset.k = mode + FRAMES; key.innerHTML = clkKey(); }
  // Lớp màu cả ngày từ lõi (plan.dayPlan → colors.colorNow); xanh biển chỉ tô phần đã qua như bản cũ.
  const by = { blue: '', yellow: '', red: '', purple: '' };
  for (const sp of dayPlan()) {
    if (sp.color === 'white') continue;
    const a = (Date.parse(sp.start) - DAY0) / 240000, b = (Date.parse(sp.end) - DAY0) / 240000;
    by[sp.color] += sp.color === 'blue' ? arc(a, Math.min(b, d), LAYER.blue) : arc(a, b, LAYER[sp.color]);
  }
  el.querySelector('.c-yel').innerHTML = by.yellow;
  el.querySelector('.c-red').innerHTML = by.red;
  el.querySelector('.c-life').innerHTML = by.purple;
  el.querySelector('.c-cls').innerHTML = by.blue;
  const wake = hmMin(T.nightEnd(TODAY, QUIET)) / 4, sleep = hmMin(T.nightStart(TODAY, QUIET)) / 4;
  el.querySelector('.c-waste').setAttribute('d', !T.noGray(TODAY, QUIET) && d > wake + 0.05 ? el._arc(wake, Math.min(d, sleep), 94) : '');
  const fz = W.spansToday(st, ctx());
  el.querySelector('.c-focus').innerHTML = fz.map(([a, b]) => arc(degMs(Date.parse(a)), degMs(Date.parse(b)), 'c-fz')).join('');
  // Ngày tập trung: khung học tô xanh định sẵn, khung giải trí vàng nhạt, chỉ phần CHƯA tới.
  const fut = (sp, c) => sp.map(([a, b]) => arc(Math.max(hmMin(a) / 4, d), hmMin(b) / 4, c)).join('');
  el.querySelector('.c-plan').innerHTML = fday && !fday.off ? fut(fday.study, 'c-pl') + fut(fday.fun ?? [], 'c-pf') : '';
  el.querySelector('.c-dig').textContent = `${p2(h)}:${p2(m)}:${p2(s)}`;
  const msg = el.querySelector('.c-msg');
  const night = T.isNight(new Date(now), QUIET), toSleep = Math.max(0, sleep * 240 - sod);
  const hmTxt = (x) => `${Math.floor(x / 3600)} giờ ${p2(Math.floor((x % 3600) / 60))} phút`;
  msg.className = `c-msg${night ? ' night' : ''}`;
  const fs = fz.reduce((t, [a, b]) => t + (Date.parse(b) - Date.parse(a)) / 1000, 0);
  msg.innerHTML = (night ? '<b>Đã tới giờ ngủ.</b> Hôm nay đã hết; để việc còn lại cho sáng mai.'
    : `Còn <b>${hmTxt(toSleep)}</b> trước giờ ngủ (${T.nightStart(TODAY, QUIET)}). Hôm nay đã trôi qua ${Math.round(sod / 864)}%.`) +
    ` Đã tập trung <b class="c-fsum">${fs >= 60 ? hmTxt(fs).replace(/^0 giờ /, '') : 'chưa phút nào'}</b>.`;
}

// ---------- thẻ thể dục (tự xoá khung đỏ) ----------
let clearOpen = false;
function renderWalk() {
  const el = $('w-walk'); if (!el) return;
  const k = [walk.red, clearOpen, redClears.length, walk.steps, walk.target].join('|');
  if (el.dataset.k === k) return;
  el.dataset.k = k;
  const nf = (n) => n.toLocaleString('vi-VN');
  const steps = walk.steps ?? 0, pct = Math.min(100, Math.round((steps / Math.max(1, walk.target)) * 100));
  const left = Math.max(0, walk.target - steps);
  const used = redClears.find((c) => c.date === TODAY);
  let html = `<span class="wl">Nhiệm vụ hôm nay · thể dục</span><strong>${walk.steps == null ? '–' : nf(walk.steps)} <small>/ ${nf(walk.target)} bước</small></strong>` +
    `<div class="wbar"><i style="width:${pct}%"></i></div><p>` +
    (walk.red ? `LifeAOS xếp đi lúc ${hm(walk.slot.start)}–${hm(walk.slot.end)}. Tới giờ, phiên tập trung tự tạm dừng để bạn đi tập. `
      : used ? `Bạn đã tự xoá khung thể dục hôm nay lúc ${hm(used.at)}. Số bước vẫn được ghi. ` : '') +
    (walk.steps == null ? `${D.WAIT}: chưa có số bước hôm nay (app điện thoại hoặc nhập tay ở Fitness).</p>` : `Còn ${nf(left)} bước (≈ ${(left / 1385).toFixed(1).replace('.', ',')} km).</p>`);
  if (walk.red && !clearOpen) {
    html += `<p><button class="ghost" id="w-red-open"${used ? ' disabled' : ''}>Tự xoá khung thể dục hôm nay</button> <small class="wnote">Mỗi ngày một lần, kèm lý do từ ${C.REASON_MIN_WORDS} chữ (vd đau chân, ốm).</small></p>`;
  } else if (walk.red) {
    html += `<div class="wform w-red-form"><label>Lý do (từ ${C.REASON_MIN_WORDS} chữ trở lên)<textarea id="w-red-why" rows="4" placeholder="Viết rõ vì sao hôm nay không đi bộ được…"></textarea></label></div>` +
      '<p class="wnote" id="w-red-n" aria-live="polite"></p>' +
      '<div class="row"><button class="primary" id="w-red-go" disabled>Xoá khung đỏ hôm nay</button> <button class="ghost" id="w-red-no">Huỷ</button></div>';
  }
  el.innerHTML = html;
  $('w-red-open')?.addEventListener('click', () => { clearOpen = true; renderWalk(); $('w-red-why')?.focus(); });
  $('w-red-no')?.addEventListener('click', () => { clearOpen = false; renderWalk(); });
  const ta = $('w-red-why');
  if (!ta) return;
  const upd = () => {
    const [ok, why] = C.canClearRed(TODAY, ta.value, redClears);
    $('w-red-go').disabled = !ok;
    $('w-red-n').textContent = ok ? `${C.wordCount(ta.value)} chữ — đủ.` : why;
  };
  ta.addEventListener('input', upd); upd();
  $('w-red-go').addEventListener('click', () => {
    if (!C.canClearRed(TODAY, ta.value, redClears)[0]) return;
    redClears.push({ date: TODAY, reason: ta.value.trim(), at: W.iso(nowMs()) });
    walk.red = false; clearOpen = false;
    renderWalk(); clkTick();
  });
}

// ---------- ví, phiên tập trung (gõ lại từ ngẫu nhiên) ----------
let word = C.pickWord(rnd);
const SOUNDS = [['off', 'Tắt'], ['brown', 'Tiếng ồn nâu'], ['yt', 'Nhạc YouTube (phát ẩn)']];
let sound = 'brown';
const soundOpts = () => SOUNDS.map(([v, n]) => `<option value="${v}"${v === sound ? ' selected' : ''}>${n}</option>`).join('');
const soundNote = '<p class="wnote">Phiên do máy chủ LifeAOS giữ (đóng trang vẫn chạy). Âm nền chọn được nhưng chưa phát tiếng.</p>';

function renderPurse() {
  const a = srv?.dang_chay ?? null;
  const fun = a && a.type === 'fun';
  $('w-bal').textContent = !srv ? '–' : fun ? mmss(Math.max(0, a.cap * 60 - (nowMs() - Date.parse(a.start)) / 1000)) : fmtMin(srv.so_du);
  $('w-bal-sub').textContent = fun ? 'đang giải trí · còn lại' : 'phút giải trí đang có';
  const b = $('w-fun');
  const [gate, miss] = fun ? [true, 0] : [!!srv?.giai_tri?.duoc || (srv?.so_du ?? 0) <= 0, srv?.giai_tri?.thieu_khoi ?? 0];
  b.textContent = fun ? 'Dừng giải trí' : gate ? 'Bắt đầu giải trí' : `Tích luỹ thêm ${miss} phút`;
  b.disabled = !srv || (!fun && (srv.so_du <= 0 || !gate));
  b.title = !gate ? `Lần giải trí trước dùng nhiều: tập trung thêm ${miss} phút mới mở lần mới (luật: cần 1/2 số phút lần trước)`
    : a && a.type === 'focus' ? `Tạm dừng phiên tập trung để giải trí, tối đa ${W.FUN_MAX} phút; hết giải trí phiên tự tiếp và chặn lại` : `Mỗi lần tối đa ${W.FUN_MAX} phút`;
}

function renderFocus() {
  const f = $('w-focus'), a = srv?.dang_chay ?? null, p = prog(), held = srv?.giu ?? null;
  word = srv?.tu_xac_nhan ?? '';
  const key = !srv ? 'wait' : held ? 'held' : a && a.type === 'focus' && p ? [a.id, p.phase, p.index, p.paused, p.blocks_done, busyMsg].join('|') : `idle|${word}|${busyMsg}`;
  if (f.dataset.key === key && f.firstChild) {
    const clock = $('w-clock'); if (clock && p) clock.textContent = mmss(p.left_s);
    return;
  }
  f.dataset.key = key;
  if (!srv) { f.innerHTML = '<h2>Phiên tập trung</h2>' + D.waitHTML('Máy chủ LifeAOS chưa trả trạng thái ví (/api/wallet).'); return; }
  if (held) {
    f.innerHTML = '<h2>Phiên tập trung đang giữ</h2>' + (held.subject ? `<p class="wnote">${esc(held.subject)}</p>` : '') +
      '<p class="wnote">Đang giải trí nên đã gỡ chặn, phút này không tính vào tập trung. Hết giải trí (hết giờ hoặc bấm Dừng giải trí) ' +
      (held.paused_by === 'fun' ? 'phiên tự tiếp và chặn lại.' : 'phiên về lại trạng thái đang dừng như trước.') + '</p>';
    return;
  }
  if (!a || a.type !== 'focus' || !p) {
    const opt = (n, v) => `<option value="${v}"${v === 50 ? ' selected' : ''}>${n}</option>`;
    const subj = [...new Set([...SUBJECTS, ...DEADLINES.filter((x) => x.due > W.iso(nowMs())).map((x) => x.name)])];
    f.innerHTML = '<h2>Phiên tập trung</h2><p class="wnote">Chọn tổng thời gian; LifeAOS chia khối 25 phút tập trung + 5 phút nghỉ. <b>Đã bắt đầu thì không huỷ được</b>: phiên tự kết thúc khi hết giờ, trong lúc đó mạng xã hội, trang YouTube và game bị chặn (nhạc YouTube chỉ phát ẩn ngay trong LifeAOS).</p>' +
      `<div class="wform"><label>Tổng thời gian<select id="w-total">${opt('25 phút · 1 khối', 25)}${opt('50 phút · 2 khối', 50)}${opt('1 giờ 30 · 3 khối', 85)}${opt('2 giờ · 4 khối', 115)}${opt('3 giờ · 6 khối', 175)}</select></label>` +
      `<label>Gắn với môn / hạn<input id="w-subj" list="w-subj-l" placeholder="không bắt buộc"><datalist id="w-subj-l">${subj.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>` +
      `<label>Âm nền<select id="w-sound">${soundOpts()}</select></label></div>` +
      `<div class="wform"><label><span>Gõ lại từ <b class="w-word">${esc(word)}</b> để xác nhận</span><input id="w-word" autocomplete="off" spellcheck="false" maxlength="20"></label></div>` +
      '<button class="primary wgo" id="w-start" disabled>Bắt đầu tập trung</button>' + (busyMsg ? `<p class="wnote err">${esc(busyMsg)}</p>` : '') + soundNote;
    $('w-sound').onchange = (e) => { sound = e.target.value; };
    const wi = $('w-word');
    wi.oninput = () => { $('w-start').disabled = !C.checkWord(word, wi.value); };
    $('w-start').onclick = () => {
      if (!C.checkWord(word, wi.value)) return;
      $('w-start').disabled = true;
      send('/api/wallet/focus', { action: 'start', total: Number($('w-total').value), subject: $('w-subj').value || undefined, tu: wi.value.trim() });
    };
    return;
  }
  const isF = p.phase === 'focus', nth = Math.min(p.focus_count, Math.floor(p.index / 2) + 1);
  const why = a.paused_at ? (a.paused_by === 'user' ? ' · bạn đang dừng, chặn vẫn giữ' : ` · LifeAOS đã dừng${a.forced ? ` (${esc(a.forced)})` : ''}, đã gỡ chặn`) : '';
  f.innerHTML = `<h2>${isF ? `Tập trung · khối ${nth}/${p.focus_count}` : `Nghỉ ${p.phase_min} phút`}${why}</h2>` +
    (a.subject ? `<p class="wnote">${esc(a.subject)}</p>` : '') +
    `<div class="wclock${isF ? '' : ' brk'}" id="w-clock">${mmss(p.left_s)}</div>` +
    `<p class="wnote">Đã trọn ${p.blocks_done} khối (+${p.blocks_done * W.BLOCK_REWARD} phút) · tổng ${a.total} phút</p>` + (busyMsg ? `<p class="wnote err">${esc(busyMsg)}</p>` : '') +
    `<div class="row"><button class="ghost" id="w-pause">${a.paused_at ? (a.paused_by === 'user' ? '▶ Tiếp tục' : 'Tiếp tục') : 'Tạm dừng'}</button>` +
    `<label class="wsnd">Âm nền <select id="w-sound">${soundOpts()}</select></label></div>` +
    '<p class="wnote">Không huỷ được phiên. Bạn tự bấm dừng thì chặn vẫn giữ; LifeAOS tự dừng (giờ học, giờ ngủ, thể dục) thì gỡ chặn. Tiếp tục thì chặn chạy lại, giờ kết thúc lùi theo.</p>' + soundNote;
  $('w-sound').onchange = (e) => { sound = e.target.value; };
  $('w-pause').onclick = () => { $('w-pause').disabled = true; send('/api/wallet/focus', { action: a.paused_at ? 'resume' : 'pause' }); };
}

// ---------- ngày tập trung (ngày DD/MM/YY + từ hai lần) ----------
let fdWord = C.pickWord(rnd), fdOpen = false;
function fdBusy() {   // các đoạn đã có màu trong ngày (học, ngủ, ăn, thể dục) để focusday.plan chừa ra
  return dayPlan().filter((s) => s.color !== 'white').map((s) => [hm(s.start), s.end.slice(0, 10) > TODAY ? '24:00' : hm(s.end)]);
}
function renderFocusDay() {
  const el = $('w-fday'); if (!el) return;
  const can = !!srv?.bat_ngay_tap_trung?.duoc, why = srv ? srv.bat_ngay_tap_trung?.ly_do ?? '' : D.WAIT;
  fdWord = srv?.tu_xac_nhan ?? '';
  const key = [fday ? JSON.stringify(fday) : '', can, why, fdOpen, fdWord, busyMsg].join('|');
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  const sp = (a) => (a || []).map((x) => `${x[0]}–${x[1]}`).join(', ') || 'không còn';
  if (fday && !fday.off) {
    el.innerHTML = '<h2>Ngày tập trung · đang bật</h2>' +
      `<p class="wnote"><b>Học:</b> ${esc(sp(fday.study))} (25 phút học + 5 phút nghỉ, tự chạy và tự chặn). <b>Giải trí:</b> ${esc(sp(fday.fun))}. Ăn, ngủ trưa, thể dục, buổi học đã được chừa. Ví vẫn dùng được, chỉ tạm dừng phiên.</p>`;
    return;
  }
  el.innerHTML = `<h2>Ngày tập trung</h2><p class="wnote">Lịch cố định: học ${esc(sp(FD.STUDY))}; giải trí ${esc(sp(FD.FUN))}. Ăn, ngủ trưa, thể dục giữ nguyên. Hai ngày cuối trước thi LifeAOS tự bật.</p>` +
    (can ? '' : `<p class="wnote">${esc(why)}</p>`) +
    `<button class="ghost" id="w-fd-open"${can ? '' : ' disabled'}${fdOpen ? ' hidden' : ''}>Bật ngày tập trung hôm nay</button>` +
    `<div id="w-fd-form"${fdOpen ? '' : ' hidden'}><div class="wform"><label>Ngày hiện tại (DD/MM/YY)<input id="w-fd-date" autocomplete="off" maxlength="8" placeholder="DD/MM/YY"></label>` +
    `<label><span>Gõ từ <b class="w-word">${esc(fdWord)}</b></span><input id="w-fd-w1" autocomplete="off" spellcheck="false" maxlength="20"></label>` +
    '<label>Gõ lại từ đó<input id="w-fd-w2" autocomplete="off" spellcheck="false" maxlength="20"></label></div>' +
    '<p class="wnote" id="w-fd-msg" aria-live="polite"></p><button class="primary wgo" id="w-fd-go">Xác nhận bật</button></div>';
  $('w-fd-open').onclick = () => { fdOpen = true; renderFocusDay(); $('w-fd-date')?.focus(); };
  $('w-fd-go').onclick = async () => {
    const [ok, msg] = C.checkFocusDay(TODAY, $('w-fd-date').value, fdWord, $('w-fd-w1').value, $('w-fd-w2').value);
    if (!ok) { $('w-fd-msg').textContent = msg; return; }
    if (await send('/api/wallet/ngay-tap-trung', { ngay: $('w-fd-date').value.trim(), tu: $('w-fd-w1').value.trim(), tu2: $('w-fd-w2').value.trim() })) fdOpen = false;
    else { const m = $('w-fd-msg'); if (m) m.textContent = busyMsg; }
    renderAll();
  };
}

// ---------- thống kê (thẻ), sổ ví ----------
function renderStats() {
  const s = srv?.thong_ke; if (!s) return;
  const card = (r, n) => `<div class="stat"><span>${n}</span><strong>${fmtMin(r.focus_min)}</strong><em>${r.blocks} khối · +${r.earned} / −${r.spent} phút ví</em></div>`;
  const html = card(s.ngay, 'Tập trung hôm nay') + card(s.tuan, 'Tập trung tuần này') + card(s.thang, 'Tập trung tháng này');
  if ($('w-stats').innerHTML !== html) $('w-stats').innerHTML = html;
}
const KIND_VI = { focus: 'Tập trung', deadline: 'Hoàn tất hạn', fun: 'Giải trí', revoke: 'Thu hồi' };
function renderLog() {
  const html = [...(srv?.so ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 12)
    .map((x) => `<li><b class="${x.min < 0 ? 'neg' : 'pos'}">${x.min > 0 ? '+' : '−'}${Math.abs(x.min)}</b> ${esc(KIND_VI[x.kind] || x.kind)}${x.note ? ` · ${esc(x.note)}` : ''}<small>${hm(x.at)} ${dm(x.at)}</small></li>`)
    .join('') || '<li class="note">Chưa có gì.</li>';
  if ($('w-log').innerHTML !== html) $('w-log').innerHTML = html;
}

// ---------- mục "Hôm nay" dưới sổ ví ----------
const MODES = [['normal', 'Bình thường', '☀️'], ['camp', 'Camp', '⛺'], ['rest', 'Rest', '💤']];
function renderDay() {
  const body = $('w-day-body'); if (!body) return;
  $('w-day-title').textContent = `Hôm nay · ${dowOf(TODAY)} ${TODAY.slice(8, 10)}/${TODAY.slice(5, 7)}`;
  const done = ITEMS.filter((x) => x.done).length, wk = srv?.thong_ke?.tuan ?? { focus_min: 0, sessions: 0, blocks: 0 };
  const nowIso = W.iso(nowMs());
  const left = (due) => { const m = Math.round((Date.parse(due) - nowMs()) / 60000); return m < 0 ? 'quá hạn' : m >= 2880 ? `còn ${Math.floor(m / 1440)} ngày` : m >= 120 ? `còn ${Math.floor(m / 60)} giờ` : `còn ${m} phút`; };
  body.innerHTML = '<div class="modebar"><div class="seg" role="group" aria-label="Chế độ hôm nay">' +
    MODES.map(([k, n, ic]) => `<button data-wm="${k}" data-m="${n}" aria-pressed="${mode === k}">${ic} ${n}</button>`).join('') + '</div>' +
    `<span class="msg">${mode === 'camp' ? `Camp: ăn tối dời sớm, mục tiêu ${T.CAMP_HOURS_DEFAULT} giờ.` : mode === 'rest' ? 'Rest: ngày nghỉ, không bắt buộc làm đủ.' : ''}</span></div>` +
    '<div class="stats">' +
    `<div class="stat"><strong>${done}/${ITEMS.length}</strong><span>việc hôm nay</span><em>${mode === 'rest' ? 'ngày nghỉ' : ITEMS.length ? 'từ danh sách việc của bạn' : 'chưa có việc nào'}</em></div>` +
    `<div class="stat"><strong>${fmtMin(wk.focus_min)}</strong><span>tập trung tuần này</span><em>${wk.sessions} phiên · ${wk.blocks} khối</em></div>` +
    `<div class="stat"><strong>${DEADLINES.length}</strong><span>hạn trong 14 ngày</span><em>${DEADLINES.length ? `gần nhất ${dm(DEADLINES[0].due)}` : 'không có hạn nào'}</em></div></div>` +
    (ITEMS.length ? `<ul class="tasks">${ITEMS.map((x, i) => `<li class="${x.done ? 'done' : ''}"><button class="chk" data-wi="${i}" aria-label="Đánh dấu ${esc(x.name)}">${x.done ? '✓' : ''}</button><div><span class="tname">${esc(x.name)}</span></div><span class="h"></span></li>`).join('')}</ul>`
      : '<p class="dc-empty">Hôm nay chưa có việc nào trong danh sách việc. Thêm việc qua Trợ lý.</p>') +
    '<h3 style="font-size:15px;margin:0 0 8px">Hạn sắp tới</h3>' +
    (!DEADLINES.length ? `<p class="dc-empty">${LOADED ? 'Không có hạn nào trong 14 ngày tới.' : D.WAIT}</p>` : '') +
    `<ul class="tasks dls">${DEADLINES.filter((x) => x.due >= nowIso).map((x) => `<li class="${Date.parse(x.due) - nowMs() < 864e5 ? 'soon' : ''}"><span></span><div><span class="tname">${esc(x.name)}</span><small>${x.course ? `${esc(x.course)} · ` : ''}hạn ${hm(x.due)} ${dm(x.due)}</small></div><span class="h">${left(x.due)}</span></li>`).join('')}</ul>`;
  body.querySelectorAll('[data-wm]').forEach((b) => { b.onclick = () => { if (b.dataset.wm !== mode) send('/api/wallet/che-do', { ngay: TODAY, che_do: b.dataset.wm }); }; });
  body.querySelectorAll('[data-wi]').forEach((b) => { b.onclick = () => { const it = ITEMS[Number(b.dataset.wi)]; it.done = !it.done; renderDay(); }; });
}

// ---------- cột phải "Hôm nay" (tờ lịch xé + lịch trong ngày + hai ô đếm) ----------
function renderRail() {
  const d = $('w-today-date'); if (!d) return;
  d.innerHTML = `<span class="bloc-dow">${dowOf(TODAY)}</span><span class="bloc-n">${Number(TODAY.slice(8, 10))}</span><span class="bloc-m">Tháng ${Number(TODAY.slice(5, 7))} · ${TODAY.slice(0, 4)}</span>`;
  const evs = EVENTS.filter((e) => e.start?.slice(0, 10) === TODAY && e.kind !== 'Deadline');
  $('w-slots').innerHTML = evs.length ? evs.map((e) => `<li class="slot${Date.parse(e.end) < nowMs() ? ' past' : ''}"><time>${hm(e.start)}</time><div>${esc(e.title)}</div></li>`).join('')
    : '<li class="empty">Hôm nay không có tiết nào.</li>';
  const nowIso = W.iso(nowMs()), in7 = W.iso(nowMs() + 7 * 864e5);
  $('w-n-late').textContent = String(DEADLINES.filter((x) => x.due < nowIso).length);
  $('w-n-due').textContent = String(DEADLINES.filter((x) => x.due >= nowIso && x.due <= in7).length);
}

// ---------- vòng chạy ----------
function renderAll() {
  renderPurse(); renderFocus(); renderFocusDay(); renderStats(); renderLog(); renderWalk(); clkTick(); renderDay();
}
function tick() {
  try {
    // Máy chủ cộng khối / chốt phiên; trang đọc lại mỗi 30 s, hoặc ngay khi đồng hồ phiên về 0.
    const p = prog(), fun = srv?.dang_chay?.type === 'fun' && Date.now() - Date.parse(srv.dang_chay.start) > srv.dang_chay.cap * 60000;
    if (Date.now() - srvAt > 30000 || (p && p.left_s === 0) || fun) { srvAt = Date.now(); refresh().then(renderAll); }
    renderPurse(); renderFocus(); renderFocusDay(); renderStats(); renderLog(); clkTick();
  } catch (e) { showErr(e); }
}
function showErr(e) {
  const err = $('w-err');
  err.hidden = false;
  err.textContent = `Lỗi khi dựng tab Ví: ${e && e.message ? e.message : e}`;
}

try {
  $('w-fun').onclick = () => {
    try {
      send('/api/wallet/giai-tri', { action: srv?.dang_chay?.type === 'fun' ? 'end' : 'start' });
    } catch (e) { alert(e.message); }
  };
  $('wal-exams').innerHTML = '';
  renderAll(); renderRail();
  loadData().catch(() => {}).then(() => { try { renderAll(); renderRail(); } catch (e) { showErr(e); } });
  // Tab Ví là tab mở sẵn: bỏ .on-cal để hiện cột phải "Hôm nay" như bản cũ (nav.js lo khi chuyển tab).
  if ($('p-wallet')?.classList.contains('on') && document.querySelector('.app > .rail')) document.querySelector('.app')?.classList.remove('on-cal');
  if (!FROZEN) setInterval(tick, 1000);
} catch (e) {
  showErr(e);
}

async function loadFrames() {
  try {
    const r = await fetch('/api/settings/khung-ngay');
    if (!r.ok) return;
    const f = await r.json(), k = JSON.stringify(f);
    if (k === loadFrames.k) return;
    loadFrames.k = k; QUIET = f.quiet; MEALS = f.meals; NAP_FREE = [f.nap]; FRAMES++;
    clkTick();
  } catch { /* trang mở không qua máy chủ LifeAOS: giữ mặc định */ }
}
loadFrames(); setInterval(loadFrames, 60000);
