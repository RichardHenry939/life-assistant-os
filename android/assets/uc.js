'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0');
let TZ = 'Asia/Ho_Chi_Minh', TZF = null;
function setTZ(z) { try { TZF = new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); TZ = z; return true; } catch (e) { return false; } }
setTZ(TZ);
const tzOff = ms => { const q = {}; TZF.formatToParts(new Date(ms)).forEach(x => q[x.type] = x.value); return Date.UTC(+q.year, q.month - 1, +q.day, +q.hour % 24, +q.minute, +q.second) - Math.floor(ms / 1000) * 1000; };
const loc = ms => new Date(ms + tzOff(ms));
const midnight = date => { const g = Date.parse(date + 'T00:00:00Z'); return g - tzOff(g); };
const vnDate = ms => loc(ms).toISOString().slice(0, 10);
const vnHM = iso => { const t = Date.parse(iso); if (isNaN(t)) return ''; const d = loc(t); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); };
const hDM = iso => { const t = Date.parse(iso); if (isNaN(t)) return ''; const d = loc(t); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1); };
const nf = n => Number(n || 0).toLocaleString('vi-VN');
const leftTxt = m => m < 0 ? 'quá hạn' : m >= 2880 ? 'còn ' + Math.floor(m / 1440) + ' ngày' : m >= 120 ? 'còn ' + Math.floor(m / 60) + ' giờ' : 'còn ' + m + ' phút';
const minsTo = iso => Math.round((Date.parse(iso) - Date.now()) / 6e4);
let NODATA = '<p class="nodata">Chưa có dữ liệu.</p>';
const DOWS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const DOW2 = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const P = {
  health: '/api/health', sched: '/api/data/scheduler', lecture: '/api/lecture', cloud: '/api/data/cloud-sync', weather: '/api/data/weather',
  today: '/api/phone/today', classes: '/api/phone/classes', focus: '/api/phone/focus', fitness: '/api/phone/fitness', wake: '/api/phone/wake',
  punctual: '/api/phone/punctual', lock: '/api/phone/lock', nk: '/api/phone/ngoai-khoa', settings: '/api/phone/settings', wallet: '/api/phone/wallet',
  suggest: '/api/phone/suggest', study: '/api/phone/study', certs: '/api/phone/certs', schol: '/api/phone/scholarships', admin: '/api/phone/admin',
  calendar: '/api/phone/calendar', inbox: '/api/phone/inbox', ngusom: '/api/phone/ngu-som', baothuc: '/api/phone/wake/alarms', reclist: '/api/phone/lecture/list', attend: '/api/phone/attend',
};
const D = {}, OK = {}, WHY = {}, SRC = {};
const CLOUD = { get: path => null };
const cfg = () => { try { return JSON.parse(UC.config() || '{}'); } catch (e) { return {}; } };
const d = k => D[P[k] || k];
const online = () => OK[P.health] === true;

window.onApi = (path, raw) => {
  let r; try { r = JSON.parse(raw); } catch (e) { r = { code: 0 }; }
  if (r.code === 200 && r.body) { D[path] = r.body; OK[path] = true; WHY[path] = ''; SRC[path] = 'may-chu'; }
  else {
    OK[path] = false;
    WHY[path] = r.code === 401 ? 'Mã thiết bị sai hoặc đã đổi.' : r.code === 404 ? 'Máy chủ chưa có dữ liệu này.' : r.code === 0 ? 'Không tới được laptop.' : 'Lỗi ' + r.code;
    const c = CLOUD.get(path);
    if (c) { D[path] = c; SRC[path] = 'may'; }
    else if (r.code !== 404 && !D[path]) { try { const s = UC.cached(path); if (s) { D[path] = JSON.parse(s); SRC[path] = 'luu'; } } catch (e) {} }
    if (r.code === 404) delete D[path];
  }
  later();
};
const POSTCB = {};
window.onPost = (path, raw) => {
  let r; try { r = JSON.parse(raw); } catch (e) { r = { code: 0, msg: 'Lỗi app' }; }
  const f = POSTCB[path]; delete POSTCB[path];
  if (f) f(r); else postNote(r);
  ucbar();
};
function postNote(r) {
  if (r.queued) alert(r.msg);
  else if (r.code === 404 || r.code === 501) alert('Máy tính chưa hỗ trợ thao tác này (chỉ làm được trên máy tính).');
  else if (r.code !== 200) alert(r.msg || 'Chưa làm được (mã ' + r.code + ').');
}
function post(path, body, cb) { if (cb) POSTCB[path] = cb; UC.post(path, JSON.stringify(body || {})); }
function load() { Object.values(P).forEach(p => UC.get(p)); try { UC.flush(); } catch (e) {} }
Object.values(P).forEach(p => { try { const s = UC.cached(p); if (s) { D[p] = JSON.parse(s); SRC[p] = 'luu'; } } catch (e) {} });

$('.app').insertAdjacentHTML('beforebegin', '<div class="ucbar" id="ucbar" hidden></div>');
function ucbar() {
  const b = $('#ucbar'); if (!b) return;
  let ob = {}; try { ob = JSON.parse(UC.outbox() || '{}'); } catch (e) {}
  const c = cfg(), parts = [];
  if (OK[P.health] === false && c.server) { const at = c.cachedAt ? new Date(c.cachedAt).toISOString() : ''; parts.push('Laptop đang tắt' + (at ? ' · dữ liệu lần cuối ' + vnHM(at) + ' ngày ' + vnDate(Date.parse(at)).slice(8) + '/' + vnDate(Date.parse(at)).slice(5, 7) : '')); }
  if (ob.cho) parts.push('Đang chờ gửi ' + ob.cho + ' việc');
  b.hidden = !parts.length;
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20M3 3l18 18"/></svg><span>' + parts.map(esc).join(' · ') + '</span>' + (parts.length ? '<button class="ghost" id="ucbar-rl">Tải lại</button>' : '');
  const rl = $('#ucbar-rl'); if (rl) rl.onclick = () => { rl.textContent = 'Đang tải…'; load(); };
  let fb = $('#fo-float'); if (!fb) { document.body.insertAdjacentHTML('beforeend', '<button class="fo-float" id="fo-float" hidden>⏱ Tập trung (laptop tắt)</button>'); fb = $('#fo-float'); fb.onclick = () => show('wallet'); }
  fb.hidden = !(OK[P.health] === false) || TAB === 'wallet';
}
const IMG = {}, IMG_ASKED = {};
function img(url) {
  const p = String(url || '').replace(/^https?:\/\/[^/]+/, '');
  if (!/^\/api\/phone\/(anh\/[a-z-]{1,20}|ngoai-khoa\/anh\/[0-9]{1,12})$/.test(p)) return '';
  if (!IMG_ASKED[p]) { IMG_ASKED[p] = 1; try { UC.image(p); } catch (e) {} }
  return IMG[p] || '';
}
window.onImage = (p, u) => { if (u && IMG[p] !== u) { IMG[p] = u; later(); } };
function header() {
  const s = d('settings') || {}, an = s.anh || {};
  const lg = img(an.logo), tn = img(an.ten_truong), hero = img(an.hero);
  const L = $('#tn-logo'); if (lg && s.logo_bat !== false) { if (L.src !== lg) L.src = lg; L.hidden = false; } else L.hidden = true;
  const sc = $('#tn-school');
  if (tn) { if (!sc.querySelector('img') || sc.querySelector('img').src !== tn) sc.innerHTML = '<img class="tn-hust" alt="' + esc(s.ten_truong || '') + '" src="' + tn + '">'; }
  else sc.textContent = s.ten_truong || '';
  tnFit();
  const lk = s.lien_ket || {}, la = $$('#dd-help a.dd-i');
  [lk.notion_home, lk.notion_ban_tin].forEach((u, i) => { const a = la[i]; if (!a) return; a.hidden = !u; if (u) a.href = u; });
  const H = $('#hero-img'); if (H) { if (hero) { if (H.src !== hero) H.src = hero; H.hidden = false; } else H.hidden = true; }
  const al = (d('today') || {}).canh_bao || [];
  ['#bell-n', '#bell-n-m'].forEach(k => { const n = $(k); if (n) { n.hidden = !al.length; n.textContent = al.length; } });
  $('#alerts').innerHTML = al.map(a => '<div class="alert' + (a.muc === 'do' ? '' : ' amber') + '">' + esc(a.tieu_de) +
    (a.con_gio != null ? ' <small>' + leftTxt(Math.round(a.con_gio * 60)) + '</small>' : a.luc ? ' <small>' + vnHM(a.luc) + ' ' + hDM(a.luc) + '</small>' : '') + '</div>').join('');
  $('#notif-empty').hidden = !!al.length;
  ucbar();
}
function tnFit() {
  const b = $('.tn-name b'), sc = $('#tn-school'); if (!b || !sc) return;
  const r = document.createRange(); r.selectNodeContents(b); const w = r.getBoundingClientRect().width; if (!w) return;
  const im = sc.querySelector('img');
  if (im) { im.style.height = 'auto'; im.style.width = (2 * w).toFixed(1) + 'px'; return; }
  if (!sc.textContent) return;
  sc.style.fontSize = ''; const r2 = document.createRange(); r2.selectNodeContents(sc); const w2 = r2.getBoundingClientRect().width;
  if (w2) sc.style.fontSize = (parseFloat(getComputedStyle(sc).fontSize) * 2 * w / w2).toFixed(1) + 'px';
}
addEventListener('resize', tnFit); if (document.fonts) document.fonts.ready.then(tnFit);
document.addEventListener('load', e => { if (e.target && e.target.classList && e.target.classList.contains('tn-hust')) tnFit(); }, true);
['#bell', '#bell-m'].forEach(k => { const b = $(k); if (b) b.onclick = () => { const n = $('#notif'); n.hidden = !n.hidden; }; });
$('#notif-x').onclick = () => { $('#notif').hidden = true; };

const PANEL = { home: 'p-home', cal: 'p-cal', alarm: 'p-alarm', wallet: 'p-wallet', sg: 'p-wallet', sem: 'p-sem', pe: 'p-sem', lang: 'p-lang', grad: 'p-grad',
  extra: 'p-extra', schol: 'p-schol', admin: 'p-admin', ib: 'p-ib', rec: 'p-rec', chat: 'p-chat', about: 'p-about', srv: 'p-srv', set: 'p-set' };
let TAB = 'home';
try { TAB = localStorage.getItem('uc-tab') || 'home'; } catch (e) {}
{ const h = /#tab=([a-z]{2,8})$/.exec(location.hash); if (h) TAB = h[1]; }
if (!PANEL[TAB]) TAB = 'home';
function closeDD() { $$('.gnav .dd').forEach(x => x.hidden = true); $$('.gbtn').forEach(x => x.setAttribute('aria-expanded', 'false')); }
function show(name, sub) {
  if (!PANEL[name]) name = 'home';
  TAB = name; try { localStorage.setItem('uc-tab', name); } catch (e) {}
  closeDD();
  $('.app').classList.toggle('on-home', name === 'home');
  $('.app').classList.toggle('on-cal', name === 'cal');
  $$('.panel').forEach(p => p.classList.toggle('on', p.id === PANEL[name]));
  $$('.topnav .tab[aria-controls]').forEach(t => t.setAttribute('aria-selected', t.id === 't-' + name));
  const tb = $('#t-' + name), grp = tb && tb.closest('.grp');
  $$('.gnav .grp').forEach(g => g.classList.toggle('on', g === grp));
  if (name === 'extra' && sub) exTab = sub;
  if (name === 'pe') { $('.app').classList.add('r-open'); peTab = sub || 'su'; }
  render();
  if (name === 'sg') setTimeout(() => { const s = $('.sg-box'); if (s) s.scrollIntoView(); }, 50); else scrollTo(0, 0);
}
$$('.gbtn').forEach(b => b.onclick = e => {
  e.stopPropagation();
  const dd = $('#' + b.getAttribute('aria-controls')), open = dd.hidden;
  closeDD(); dd.hidden = !open; b.setAttribute('aria-expanded', String(open));
});
$$('.topnav .tab[aria-controls]').forEach(t => t.onclick = () => show(t.id.slice(2)));
const tpe = $('#t-pe'); if (tpe) tpe.onclick = () => show('sem');
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); const [n, s] = g.dataset.go.split(':'); show(n === 'pe' ? 'pe' : n, s); return; }
  if (!e.target.closest('.gnav')) closeDD();
  const a = e.target.closest('a[href^="http"]');
  if (a) { e.preventDefault(); UC.open(a.href); }
});
$('#go-home').onclick = () => show('home');
const peX = $('#pe-close'); if (peX) peX.onclick = () => $('.app').classList.remove('r-open');
window.back = () => {
  if ($$('.gnav .dd').some(x => !x.hidden)) { closeDD(); return true; }
  if (!$('#notif').hidden) { $('#notif').hidden = true; return true; }
  if ($('.app').classList.contains('r-open')) { $('.app').classList.remove('r-open'); return true; }
  if (TAB !== 'home') { show('home'); return true; }
  return false;
};

let rt = 0;
function later() { clearTimeout(rt); rt = setTimeout(render, 60); }
function render() {
  uiFromServer(); uiApply();
  header();
  const f = { home: renderHome, cal: renderCal, alarm: renderAlarm, wallet: renderWallet, sg: renderWallet, sem: renderSem, pe: renderSem, lang: renderLang,
    grad: renderGrad, extra: renderExtra, schol: renderSchol, admin: renderAdmin, ib: renderInbox, rec: renderRec, chat: renderChat, about: renderAbout,
    srv: renderSrv, set: renderSet }[TAB];
  try { f && f(); } catch (e) { console.log('render ' + TAB + ' ' + e); }
  if (TAB === 'pe' || $('.app').classList.contains('r-open')) renderPe();
}

function events() {
  const cal = d('calendar'), c = d('classes') || {}, t = d('today') || {}, out = [];
  const buoi = (cal && cal.buoi) || c.buoi || [];
  const xm = {}; for (const b of c.buoi || []) xm[b.mon + '|' + b.bat_dau] = b.tuan_xac_minh;
  for (const b of buoi) out.push({ kind: 'Class', unv: (b.tuan_xac_minh ?? xm[b.mon + '|' + b.bat_dau]) === false, start: b.bat_dau, end: b.ket_thuc, title: (b.ten_mon || b.mon) + (b.loai ? ' (' + b.loai + ')' : ''),
    location: b.phong || '', online: b.online === true || /online/i.test(b.phong || ''), tuan: b.tuan });
  for (const x of c.thi || []) out.push({ kind: 'Exam', start: x.start, end: x.end, title: 'Thi ' + (x.name || x.code), location: x.room || '' });
  for (const h of (cal && cal.han) || t.han || []) out.push({ kind: 'Deadline', start: h.due, title: h.title, dlKind: h.nguon, course: h.mon });
  const nk = d('nk') || {};
  for (const x of nk.cua_toi || []) if (x.bat_dau) out.push({ kind: 'Event', xk: 1, start: x.bat_dau, end: x.ket_thuc || new Date(Date.parse(x.bat_dau) + 2 * 36e5).toISOString(), title: x.ten, location: x.dia_diem || '' });
  return out.filter(e => e.start && !isNaN(Date.parse(e.start))).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
const evDay = e => vnDate(Date.parse(e.start));
function dayLi(e, dl, now) {
  const past = Date.parse(e.end || e.start) < now;
  const where = e.online ? '💻 Online' : e.location;
  const t = vnHM(e.start) + (!dl && e.end ? '–' + vnHM(e.end) : '');
  return '<li class="' + (past ? 'past ' : '') + (e.unv ? 'unv ' : '') + (e.kind === 'Exam' ? 'ex' : '') + '"><time>' + (dl ? 'Hạn ' : '') + t + '</time>' + esc(e.title) +
    (e.unv ? UNV() : '') + (dl && e.dlKind ? '<small>' + esc(NGUON[e.dlKind] || e.dlKind) + (e.course ? ' · ' + esc(e.course) : '') + '</small>' : where ? '<small>' + esc(where) + '</small>' : '') + '</li>';
}
const NGUON = { viec: 'Việc', hoc_bong: 'Học bổng', ctsv: 'Ngoại khoá · CTSV', mooc: 'Môn học · MOOC', hoc_phi: 'Học phí' };
function blocHTML(date, label) {
  const dt = new Date(date + 'T00:00:00Z');
  return '<span class="bloc-dow">' + DOWS[dt.getUTCDay()] + (label ? ' · ' + label : '') + '</span><span class="bloc-n">' + dt.getUTCDate() +
    '</span><span class="bloc-m">Tháng ' + (dt.getUTCMonth() + 1) + ' · ' + dt.getUTCFullYear() + '</span>';
}

const hm2h = s => +s.slice(0, 2) + +s.slice(3, 5) / 60;
function qSleep() { const n = d('ngusom') || {}, s = d('settings') || {}; return n.bat ? (n.gio_ngu || '21:00') : ((s.gio_ngu || {}).ngu || '22:00'); }
function qWake() { const s = d('settings') || {}; return (s.gio_ngu || {}).day || '06:00'; }
function meals() {
  const s = d('settings') || {};
  if (Array.isArray(s.bua_an) && s.bua_an.length) return s.bua_an.map(b => [hm2h(b.bat_dau), hm2h(b.ket_thuc)]);
  const dow = loc(Date.now()).getUTCDay();
  return [[6.5, [6, 0].includes(dow) ? 8 : 7.5], [12, 13], [19, 20]];
}
function napSpans() { const l = d('lock'), s = d('settings'); return (l && l.ngu_trua) || (s && s.ngu_trua) || [['13:00', '15:00']]; }
function clk24Build(el) {
  const R = 100, Pt = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [(R + r * Math.cos(a)).toFixed(2), (R + r * Math.sin(a)).toFixed(2)]; };
  const arc = (d0, d1, r) => { const [x0, y0] = Pt(d0, r), [x1, y1] = Pt(d1, r); return 'M' + R + ' ' + R + 'L' + x0 + ' ' + y0 + 'A' + r + ' ' + r + ' 0 ' + ((d1 - d0) % 360 > 180 ? 1 : 0) + ' 1 ' + x1 + ' ' + y1 + 'Z'; };
  let t = '';
  for (let i = 0; i < 96; i++) { const h = i % 4 === 0, [x0, y0] = Pt(i * 3.75, h ? 82 : 87), [x1, y1] = Pt(i * 3.75, 92); t += '<line class="c-tick' + (h ? ' h' : '') + '" x1="' + x0 + '" y1="' + y0 + '" x2="' + x1 + '" y2="' + y1 + '"/>'; }
  for (let h = 0; h < 24; h++) { const [x, y] = Pt(h * 15, 71); t += '<text class="c-num' + (h % 6 === 0 ? ' k' : '') + '" x="' + x + '" y="' + y + '">' + h + '</text>'; }
  el.innerHTML = '<svg viewBox="0 0 200 200" role="img" aria-label="Đồng hồ 24 giờ"><circle class="c-face" cx="100" cy="100" r="96"/>' +
    '<path class="c-waste"/><g class="c-focus"></g><g class="c-life"></g><g class="c-nap"></g><g class="c-night"></g><g class="c-red"></g><g class="c-cls"></g>' + t +
    '<line class="c-hh" x1="100" y1="100" x2="100" y2="48"/><line class="c-mm" x1="100" y1="100" x2="100" y2="24"/><line class="c-ss" x1="100" y1="112" x2="100" y2="16"/><circle class="c-hub" cx="100" cy="100" r="4"/></svg>' +
    '<div class="c-side"><div class="c-dig" aria-live="off"></div><p class="c-msg"></p><div class="c-key"></div></div>';
  el._arc = arc;
}
function clk24Key() {
  const s = qSleep(), w = qWake();
  return '<span><i class="k-waste"></i>Đã lãng phí<em>Giờ thức (từ ' + w + ') đã trôi qua mà không học, không tập trung</em></span>' +
    '<span><i class="k-cls"></i>Lịch học · ngoại khoá<em>Buổi học (cả online), hoạt động ngoại khoá đã đăng ký</em></span>' +
    '<span><i class="k-red"></i>Thể dục<em>Khung đi bộ LifeAOS xếp</em></span>' +
    '<span><i class="k-fz"></i>Tập trung<em>Thời gian bật chế độ tập trung ở Ví</em></span>' +
    '<span><i class="k-sleep"></i>Giờ ngủ ' + s + '–' + w + ' · ngủ trưa<em>Phần vàng là phần bị khoá mạng xã hội và game.</em></span>' +
    '<span><i class="k-life"></i>Sinh hoạt cá nhân<em>Giờ ăn — không phải giờ ngủ, không tính là lãng phí</em></span>' +
    '<span><i class="k-left"></i>Chưa tới<em>Phần còn lại của hôm nay trước giờ ngủ</em></span>';
}
function lockTxt() {
  const l = d('lock') || (d('focus') || {}).khoa; if (!l) return '';
  const ly = l.ly_do || '', m = l.muc;
  const t = ly === 'ngu_som' ? 'ngủ sớm' : /^toi_bac_/.test(ly) ? 'khoá tối bậc ' + ly.slice(8) : { night: 'khoá đêm', nap: 'khoá trưa', focus: 'khoá tập trung' }[m] || '';
  return t ? t + ' (theo lịch)' : '';
}
function clk24Tick() {
  const v = loc(Date.now()), h = v.getUTCHours(), m = v.getUTCMinutes(), s = v.getUTCSeconds();
  const sod = h * 3600 + m * 60 + s, SL = hm2h(qSleep()), WK = hm2h(qWake()), nowMs = Date.now(), today = vnDate(nowMs);
  const hm = x => Math.floor(x / 3600) + ' giờ ' + p2(Math.floor(x % 3600 / 60)) + ' phút';
  const cls = events().filter(e => evDay(e) === today && !e.unv && (e.kind === 'Class' || (e.kind === 'Event' && e.xk)) && e.end).map(e => [Date.parse(e.start), Date.parse(e.end)]);
  const fit = d('fitness') || {}, kw = fit.khung_di_bo;
  const red = kw && kw.bat_dau ? [[Date.parse(kw.bat_dau), Date.parse(kw.ket_thuc)]] : [];
  const wal = d('wallet') || {}, focus = d('focus') || {};
  const fz = (wal.spans || []).map(x => [Date.parse(x[0]) || x[0], Date.parse(x[1]) || x[1]]);
  $$('[data-clk24]').forEach(el => {
    if (!el.firstChild) clk24Build(el);
    const g = (c, deg) => el.querySelector(c).setAttribute('transform', 'rotate(' + deg.toFixed(2) + ' 100 100)');
    g('.c-hh', sod / 240); g('.c-mm', (m * 60 + s) / 10); g('.c-ss', s * 6);
    const dg = sod / 240, day0 = nowMs - sod * 1000;
    const deg = t => Math.max(0, Math.min(dg, (t - day0) / 240000));
    const paths = (spans, c) => spans.map(sp => { const d0 = deg(sp[0]), d1 = deg(sp[1]); return d1 - d0 > .05 ? '<path class="' + c + '" d="' + el._arc(d0, d1, 94) + '"/>' : ''; }).join('');
    const k = qSleep() + qWake(), key = el.querySelector('.c-key');
    if (key.dataset.k !== k) { key.dataset.k = k; key.innerHTML = clk24Key();
      el.querySelector('.c-night').innerHTML = [[0, WK], [SL, 24]].map(x => '<path class="c-sleep" d="' + el._arc(x[0] * 15, x[1] * 15, 94) + '"/>').join(''); }
    el.querySelector('.c-waste').setAttribute('d', dg > WK * 15 + .05 ? el._arc(WK * 15, Math.min(dg, SL * 15), 94) : '');
    el.querySelector('.c-life').innerHTML = meals().map(x => '<path class="c-life-p" d="' + el._arc(x[0] * 15, x[1] * 15, 94) + '"/>').join('');
    el.querySelector('.c-nap').innerHTML = napSpans().map(x => '<path class="c-sleep" d="' + el._arc(hm2h(x[0]) * 15, hm2h(x[1]) * 15, 94) + '"/>').join('');
    el.querySelector('.c-red').innerHTML = red.map(x => '<path class="c-redp" d="' + el._arc((x[0] - day0) / 240000, (x[1] - day0) / 240000, 94) + '"/>').join('');
    el.querySelector('.c-cls').innerHTML = paths(cls, 'c-cl');
    el.querySelector('.c-focus').innerHTML = paths(fz, 'c-fz');
    el.querySelector('.c-dig').textContent = p2(h) + ':' + p2(m) + ':' + p2(s);
    const toSleep = SL * 3600 - sod, fm = focus.phut_hom_nay || 0, lk = lockTxt();
    el.querySelector('.c-msg').innerHTML = (toSleep > 0 && sod >= WK * 3600 ? 'Còn <b>' + hm(toSleep) + '</b> trước giờ ngủ (' + qSleep() + '). ' : 'Đang trong giờ ngủ (' + qSleep() + '–' + qWake() + '). ') +
      'Hôm nay đã trôi qua ' + Math.round(sod / 864) + '%. Đã tập trung <b class="c-fzt">' + (fm ? fm + ' phút' : 'chưa phút nào') + '</b>.' + (lk ? ' Điện thoại: ' + esc(lk) + '.' : '');
  });
}
setInterval(clk24Tick, 1000);

let homeW = 'today';
function exCard(x) {
  const t = x.bat_dau || x.han_dk, w = t ? { d: +vnDate(Date.parse(t)).slice(8), m: +vnDate(Date.parse(t)).slice(5, 7), y: vnDate(Date.parse(t)).slice(0, 4), hm: vnHM(t) } : null;
  return '<article class="xcard">' + (x.url ? '<a class="xlink" href="' + esc(x.url) + '" aria-label="' + esc(x.ten) + '"></a>' : '') +
    '<h3>' + esc(x.ten) + '</h3>' + (x.anh && /^\d+$/.test(String(x.id)) && img('/api/phone/ngoai-khoa/anh/' + x.id) ? '<div class="ximg"><img alt="" src="' + img('/api/phone/ngoai-khoa/anh/' + x.id) + '"></div>' : '<div class="ximg none"></div>') + '<div class="xfoot">' + (w ? '<div class="xdate"><b>' + w.d + '</b><span>Tháng ' + w.m + '</span><span>' + w.y + '</span></div>' : '') +
    '<div class="xmeta">' + (x.don_vi ? '<span class="xtype">' + esc(x.don_vi) + '</span>' : '') + (x.dia_diem ? '<span>📍 ' + esc(x.dia_diem) + '</span>' : '') +
    (x.bat_dau ? '<span>🕒 ' + vnHM(x.bat_dau) + '</span>' : '') + (x.han_dk ? '<span class="xhan">Hạn đăng ký ' + vnHM(x.han_dk) + ' ' + hDM(x.han_dk) + '</span>' : '') + '</div></div></article>';
}
function taskLi(name, sub, right, cls) { return '<li class="' + (cls || '') + '"><span class="chk" aria-hidden="true"></span><div><span class="tname">' + esc(name) + '</span>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div><span class="h">' + esc(right || '') + '</span></li>'; }
function renderHome() {
  const now = Date.now(), today = vnDate(now);
  $('#ht-bloc').innerHTML = blocHTML(today, 'Hôm nay');
  const ev = events(), t = d('today');
  const exams = ev.filter(e => e.kind === 'Exam' && Date.parse(e.end || e.start) > now);
  let sch = ev.filter(e => evDay(e) === today && (e.kind === 'Class' || e.kind === 'Event'));
  while (sch.length > 4 && Date.parse(sch[0].end || sch[0].start) < now) sch.shift();
  sch = sch.slice(0, 4);
  const kw = (d('fitness') || {}).khung_di_bo;
  const walkLi = kw && kw.bat_dau && vnDate(Date.parse(kw.bat_dau)) === today ? '<li class="walkli"><time>' + vnHM(kw.bat_dau) + '–' + vnHM(kw.ket_thuc) + '</time>🚶 Đi bộ (thể dục)</li>' : '';
  const todo = ev.filter(e => e.kind === 'Deadline' && Date.parse(e.start) > now);
  const td = todo.filter(e => evDay(e) === today), more = todo.filter(e => evDay(e) !== today).slice(0, Math.max(0, 6 - td.length));
  const viec = ((t || {}).viec || []).map(x => '<li><time>' + (x.due ? 'Hạn ' + vnHM(x.due) : 'Hôm nay') + '</time>' + esc(x.title) + '</li>').join('');
  $('#ht-lists').innerHTML = !t && !d('classes') ? NODATA :
    (exams.length ? '<section class="ht-exams"><h3>Lịch thi <span>' + exams.length + '</span></h3><ul class="dc-list dc-exams">' + exams.map(e => dayLi(e, false, now)).join('') + '</ul></section>' : '') +
    '<section><h3>Lịch trong ngày <span>' + (sch.length + (walkLi ? 1 : 0)) + '</span></h3>' + (sch.length || walkLi ? '<ul class="dc-list">' + sch.map(e => dayLi(e, false, now)).join('') + walkLi + '</ul>' : '<p class="dc-empty">Hôm nay không có buổi học hay sự kiện.</p>') + '</section>' +
    '<section><h3>Việc cần làm hôm nay <span>' + (td.length + more.length + ((t || {}).viec || []).length) + '</span></h3>' +
    (viec || td.length || more.length ? '<ul class="dc-list dl">' + viec + td.map(e => dayLi(e, true, now)).join('') + more.map(e => dayLi(e, true, now).replace('<time>Hạn ', '<time>Hạn ' + hDM(e.start) + ' ')).join('') + '</ul>' : '<p class="dc-empty">Hôm nay không có việc nào có hạn.</p>') + '</section>';
  campusMaps(ev);
  const nk = d('nk');
  const mo = ((nk && nk.mo) || []).filter(x => Date.parse(x.ket_thuc || x.bat_dau || x.han_dk || 0) >= now - 864e5).slice(0, 4);
  $('#home-ev').innerHTML = !nk ? NODATA : mo.length ? '<div class="xgrid">' + mo.map(exCard).join('') + '</div>' : '<p class="note">Chưa có sự kiện ngoại khoá sắp tới.</p>';
  $$('#home-work [data-w]').forEach(b => { b.setAttribute('aria-selected', b.dataset.w === homeW); b.onclick = () => { homeW = b.dataset.w; renderHome(); }; });
  let wk = '';
  if (!t) wk = NODATA;
  else if (homeW === 'today') wk = (t.viec || []).map(x => taskLi(x.title, x.due ? 'hạn ' + vnHM(x.due) : '', x.due ? leftTxt(minsTo(x.due)) : '')).join('') +
    td.concat(more).map(e => taskLi(e.title, (NGUON[e.dlKind] || '') + (evDay(e) !== today ? (NGUON[e.dlKind] ? ' · ' : '') + 'hạn ' + hDM(e.start) : ''), leftTxt(minsTo(e.start)), evDay(e) === today ? 'soon' : '')).join('');
  else if (homeW === 'course') wk = t.han_mon ? t.han_mon.map(x => taskLi(x.title, x.mon, leftTxt(minsTo(x.due)), minsTo(x.due) < 1440 ? 'soon' : '')).join('') : (t.han || []).filter(x => x.nguon === 'mooc').map(x => taskLi(x.title, NGUON[x.nguon], leftTxt(minsTo(x.due)))).join('');
  else wk = (t.han || []).filter(x => x.nguon === 'ctsv').map(x => taskLi(x.title, NGUON[x.nguon], leftTxt(minsTo(x.due)))).join('');
  $('#home-wk').innerHTML = !t ? NODATA : wk ? '<ul class="tasks">' + wk + '</ul>' : '<p class="note">Không có việc nào.</p>';
  const sc = d('schol'), hb = sc ? sc.mo || [] : ((t || {}).han || []).filter(x => x.nguon === 'hoc_bong').map(x => ({ ten: x.title, han: x.due }));
  $('#home-sl').innerHTML = hb.length ? hb.slice(0, 5).map(x => '<li>' + (x.url ? '<a href="' + esc(x.url) + '">' : '<span>') + esc(x.ten) + (x.han ? ' <small>hạn ' + hDM(x.han) + '</small>' : '') + (x.url ? '</a>' : '</span>') + '</li>').join('') : '<li class="note">Chưa đọc được danh sách học bổng.</li>';
  const st = d('study');
  renderHomeAI();
  $('#home-pg').innerHTML = gradHTML(st, now);
  const he = $('.h-hero-btn'); if (he) he.onclick = e => { e.preventDefault(); alert('Đổi ảnh nền làm ở máy tính.'); };
}

function semNow(now) { const x = new Date(now + 7 * 3600e3), y = x.getUTCFullYear(), m = x.getUTCMonth() + 1; return m >= 8 ? y * 10 + 1 : (y - 1) * 10 + 2; }
function gradSems(st) {
  if (st && Array.isArray(st.semesters) && st.semesters.length) return st.semesters.map(x => String(x.label || x.ma || x));
  const main = ((st && st.ky) || []).map(k => String(k.ma)).filter(k => /^\d{4}[12]$/.test(k)).sort();
  let c = main.length ? +main[0] : null;
  if (!c) return [];
  const out = []; for (let i = 0; i < 8; i++) { out.push(String(c)); c = c % 10 === 1 ? c + 1 : (Math.floor(c / 10) + 1) * 10 + 1; }
  return out;
}
function gradHTML(st, now) {
  if (!st) return NODATA;
  const sems = gradSems(st), cur = String(st.ky_hien_tai || semNow(now)), idx = sems.indexOf(cur);
  const min = (st.khung && st.khung.tu) || st.tong_tin || null, earned = st.tin_tich_luy;
  const year = idx >= 0 ? Math.floor(idx / 2) + 1 : null, need = earned == null || !min ? null : Math.max(0, min - earned);
  const enough = min && earned != null && earned >= min, pct = earned == null || !min ? 0 : Math.max(0, Math.min(100, earned / min * 100));
  const miss = [earned == null ? 'điểm các môn đã đạt' : '', !min ? 'tổng tín của khung chương trình' : '', !sems.length ? 'danh sách môn theo kỳ' : ''].filter(Boolean);
  const stt = enough ? 'Đủ tín' : idx >= 0 ? 'Còn ' + (sems.length - idx) + ' kỳ' : 'chưa có';
  return '<div class="hp-top"><div><strong>' + (earned == null ? '–' : earned) + '<small>' + (min ? '/' + min : '') + ' tín</small></strong></div><span class="hp-st' + (enough ? ' ok' : '') + '">' + esc(stt) + '</span></div>' +
    (min ? '<div class="hp-bar" role="meter" aria-label="Tín chỉ tích luỹ" aria-valuemin="0" aria-valuemax="' + min + '" aria-valuenow="' + (earned || 0) + '"><i style="width:' + pct + '%"></i></div>' : '') +
    '<p class="hp-cap">' + (min ? 'Tín chỉ tích luỹ trên tổng ' + min + ' tín tối thiểu để tốt nghiệp.' : 'Tín chỉ đã tích luỹ.') + (miss.length ? ' Chưa có: ' + miss.join(', ') + '.' : '') + '</p>' +
    (sems.length ? '<ol class="hp-lv" aria-label="Các kỳ học">' + sems.map((x, i) => '<li class="' + (i < idx ? 'done' : i === idx ? 'cur' : '') + '"' + (i === idx ? ' aria-current="step"' : '') + '><span>' + (i + 1) + '</span>' + esc(x) + '</li>').join('') + '</ol>' : '') +
    '<dl class="hp-facts"><div><dt>Bạn đang là</dt><dd>' + (year ? 'Sinh viên năm ' + year : 'chưa có') + '</dd></div>' +
    '<div><dt>Kỳ hiện tại</dt><dd>' + (idx >= 0 ? esc(cur) + ', kỳ ' + (idx + 1) + ' trên ' + sems.length : esc(cur)) + '</dd></div>' +
    '<div><dt>Còn thiếu</dt><dd>' + (need == null ? 'chưa có' : need ? need + ' tín' : 'Không thiếu tín nào') + '</dd></div>' +
    '<div><dt>Sau kỳ này</dt><dd>' + (idx >= 0 ? (sems.length - idx - 1 ? 'Còn ' + (sems.length - idx - 1) + ' kỳ nữa' : 'Đây là kỳ cuối') : 'chưa có') + '</dd></div></dl>';
}

let calMon = mondayOf(Date.now()), calSel = vnDate(Date.now()), calMonth = vnDate(Date.now()).slice(0, 7);
function mondayOf(ms) { const d0 = midnight(vnDate(ms)), wd = (loc(ms).getUTCDay() + 6) % 7; return d0 - wd * 864e5; }
function exHTML() {
  const ex = (d('classes') || {}).thi || [];
  if (!ex.length) return '';
  return '<h2 class="exhead">Lịch thi</h2><ul class="tasks dls exams">' + ex.map(r => '<li class="exam"><span class="exmark" aria-hidden="true">Thi</span><div><span class="tname">Thi: ' + esc(r.name || r.code) + '</span>' +
    '<small>' + esc(r.code) + ' · ' + DOWS[loc(Date.parse(r.start)).getUTCDay()] + ' ' + hDM(r.start) + ' · ' + vnHM(r.start) + (r.room ? ' · phòng ' + esc(r.room) : '') + '</small></div><span class="h">' + leftTxt(minsTo(r.start)) + '</span></li>').join('') + '</ul>';
}
function renderCal() {
  setTimeout(() => campusMaps(events()), 0);
  $('#cal-exams').innerHTML = exHTML();
  const now = Date.now(), ev = events(), c = d('classes') || {};
  const wkFrom = vnDate(calMon), wkTo = vnDate(calMon + 6 * 864e5);
  const inWk = ev.filter(e => evDay(e) >= wkFrom && evDay(e) <= wkTo);
  $('#cal-stats').innerHTML = '<div class="stat"><strong>' + inWk.filter(e => e.kind === 'Class' && !e.unv).length + '</strong><span>buổi học tuần này</span></div>' +
    '<div class="stat"><strong>' + inWk.filter(e => e.kind === 'Deadline').length + '</strong><span>hạn tuần này</span></div>' +
    '<div class="stat"><strong>' + ev.filter(e => e.kind === 'Exam' && Date.parse(e.start) > now).length + '</strong><span>lịch thi sắp tới</span></div>';
  $('#cal-wk').innerHTML = (c.tuan_hoc && calMon === mondayOf(now) ? 'Tuần ' + c.tuan_hoc + ' ' : '') + '<small>' + wkFrom.slice(8) + '/' + wkFrom.slice(5, 7) + ' – ' + wkTo.slice(8) + '/' + wkTo.slice(5, 7) + '/' + wkTo.slice(0, 4) + '</small>';
  $('#cal-prev').onclick = () => { calMon -= 7 * 864e5; renderCal(); };
  $('#cal-next').onclick = () => { calMon += 7 * 864e5; renderCal(); };
  $('#cal-now').onclick = () => { calMon = mondayOf(Date.now()); calSel = vnDate(Date.now()); renderCal(); };
  const body = $('#cal-body');
  if (!d('classes') && !d('calendar')) body.innerHTML = NODATA;
  else body.innerHTML = weekGrid(ev, now);
  body.querySelectorAll('[data-d]').forEach(x => x.onclick = () => { calSel = x.dataset.d; renderCal(); });
  const covered = d('calendar') ? '' : '<p class="cal-sync">Máy chủ mới trả lịch 7 ngày tới' + (c.loc_tuan ? '' : ', chưa lọc theo tuần học (tuần nghỉ vẫn hiện buổi)') + '.</p>';
  $('#cal-sync').innerHTML = covered;
  const sel = ev.filter(e => evDay(e) === calSel);
  $('#cal-daycard').innerHTML = '<div class="bloc' + (calSel === vnDate(now) ? ' is-today' : '') + '">' + blocHTML(calSel, calSel === vnDate(now) ? 'Hôm nay' : '') + '</div>' +
    (sel.length ? '<ul class="dc-list">' + sel.map(e => dayLi(e, e.kind === 'Deadline', now)).join('') + '</ul>' : '<p class="dc-empty">Không có lịch trong ngày này.</p>');
  renderMonth(ev, now);
  $('#cal-mprev').onclick = () => { const [y, m] = calMonth.split('-').map(Number); calMonth = m === 1 ? (y - 1) + '-12' : y + '-' + p2(m - 1); renderCal(); };
  $('#cal-mnext').onclick = () => { const [y, m] = calMonth.split('-').map(Number); calMonth = m === 12 ? (y + 1) + '-01' : y + '-' + p2(m + 1); renderCal(); };
  $('#cal-mnow').onclick = () => { calMonth = vnDate(Date.now()).slice(0, 7); renderCal(); };
  $('#plan-go').onclick = () => { planPath = '/api/phone/study-plan?pct=' + $('#plan-pct').value; $('#plan-out').innerHTML = '<p class="skeleton">Đang lập kế hoạch…</p>'; UC.get(planPath); };
  ['#plan-ics', '#plan-xlsx'].forEach(k => { $(k).onclick = () => { $('#plan-out').insertAdjacentHTML('beforeend', '<p class="note">' + (d(planPath) ? 'Xuất tệp .ics / Excel: làm trên máy tính (điện thoại chưa tải tệp được).' : 'Chưa có dữ liệu: bấm Lập kế hoạch tự học trước.') + '</p>'); }; });
  if (planPath) renderPlan();
}
let planPath = '';
const gio = m => m == null ? '' : (Math.round(m / 6) / 10) + ' giờ';
function renderPlan() {
  const out = $('#plan-out'), x = d(planPath);
  if (!x) { if (OK[planPath] === false) out.innerHTML = NODATA; return; }
  if (x.error) { out.innerHTML = '<p>Chưa lập được: ' + esc(x.error) + '</p>'; return; }
  let h = '<table class="plan-t"><tr><th>Môn</th><th>Khối lượng</th><th>Tự học / tuần</th><th>Mục tiêu</th><th>Đã xếp</th></tr>';
  for (const s of x.summary || []) h += '<tr><td>' + esc(s.code + ' ' + (s.name || '')) + '</td><td>' + esc(s.info || '') + '</td><td>' + gio(s.requiredMin) + '</td><td>' + gio(s.targetMin) + '</td><td>' + gio(s.placedMin) + '</td></tr>';
  h += '</table>';
  const by = {}; for (const b of x.blocks || []) { const k = DOWS[(b.weekday + 1) % 7]; (by[k] = by[k] || []).push(esc(b.start + '–' + b.end + ' ' + (b.name || b.code))); }
  if ((x.missing || []).length) h += '<p class="warn">Không đủ giờ trống cho: ' + x.missing.map(m => esc(m.code || m.name || JSON.stringify(m))).join(', ') + '.</p>';
  if (x.tu_ngay) h = '<p class="note">Từ ' + esc(x.tu_ngay) + (x.so_tuan ? ' · ' + x.so_tuan + ' tuần' : '') + '</p>' + h;
  h += '<ul class="plan-week">' + Object.entries(by).map(([t, xs]) => '<li><b>' + esc(t) + ':</b> ' + xs.join(' · ') + '</li>').join('') + '</ul>';
  if ((x.ghi_chu || []).length) h += '<p class="warn">' + x.ghi_chu.map(esc).join('<br>') + '</p>';
  out.innerHTML = h;
}
const UNV = () => '<small class="unv-tag">' + T('Chưa xác minh tuần') + '</small>';
function evCls(e) { return (e.unv ? 'unv ' : '') + (e.kind === 'Deadline' ? 'dl' : e.kind === 'Exam' ? 'ex' : e.xk ? 'xk' : e.online ? 'on' : 'off'); }
function weekGrid(ev, now) {
  const today = vnDate(now), days = Array.from({ length: 7 }, (_, i) => ({ date: vnDate(calMon + i * 864e5), items: [] }));
  for (const e of ev) { const x = days.find(y => y.date === evDay(e)); if (x) x.items.push(e); }
  const mins = s => { const t = vnHM(s); if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  let h0 = 6, h1 = 24;
  for (const x of days) for (const e of x.items) { const a = mins(e.start); if (a == null) continue; h0 = Math.min(h0, Math.floor(a / 60)); }
  const HR = 52, H = (h1 - h0) * HR + 34, y = m => (m - h0 * 60) / 60 * HR, nowMin = mins(new Date(now).toISOString());
  let html = '<div class="wgrid-wrap"><div class="wgrid" style="--h:' + H + 'px"><div class="wg-corner"></div>';
  html += days.map((x, i) => '<button class="wg-head' + (x.date === today ? ' today' : '') + (x.date === calSel ? ' sel' : '') + '" data-d="' + x.date + '"><b>' + DOW2[i] + (x.date === today ? ' · Hôm nay' : '') + '</b><span>' + x.date.slice(8) + '/' + x.date.slice(5, 7) + '</span></button>').join('');
  html += '<div class="wg-axis">' + Array.from({ length: h1 - h0 }, (_, k) => '<i style="top:' + (k * HR) + 'px">' + p2(h0 + k) + ':00</i>').join('') + '</div>';
  html += days.map(x => {
    const timed = x.items.filter(e => e.kind !== 'Deadline'), laneEnd = [];
    const lanes = timed.map(e => { const a = mins(e.start); let k = laneEnd.findIndex(t => t <= a); if (k < 0) k = laneEnd.length; laneEnd[k] = Math.max(mins(e.end) ?? a + 30, a + 30); return k; });
    const n = Math.max(1, laneEnd.length);
    let col = timed.map((e, j) => {
      const a = mins(e.start), b = Math.max(mins(e.end) ?? a + 30, a + 30), hh = Math.max(22, y(b) - y(a) - 2), past = Date.parse(e.end || e.start) < now;
      return '<div class="ev wev ' + evCls(e) + (past ? ' past' : '') + '" style="top:' + y(a) + 'px;height:' + hh + 'px;left:calc(' + lanes[j] + ' * 100% / ' + n + ');width:calc(100% / ' + n + ' - 4px)">' +
        '<time>' + vnHM(e.start) + (e.end ? '–' + vnHM(e.end) : '') + '</time><b>' + esc(e.title) + '</b>' + (e.unv ? UNV() : '') + (hh >= 60 ? '<span class="md">' + esc(e.online ? 'Online' : e.location || '') + '</span>' : '') + '</div>';
    }).join('');
    col += x.items.filter(e => e.kind === 'Deadline').map(e => '<div class="wdl' + (Date.parse(e.start) < now ? ' past' : '') + '" style="top:' + y(Math.min(Math.max(mins(e.start), h0 * 60), h1 * 60 - 1)) + 'px"><span>Hạn ' + vnHM(e.start) + ' · ' + esc(e.title) + '</span></div>').join('');
    if (x.date === today && nowMin != null) col += '<div class="wnow" style="top:' + y(nowMin) + 'px"></div>';
    return '<div class="wg-col day' + (x.date === today ? ' today' : '') + (x.date === calSel ? ' sel' : '') + '" data-d="' + x.date + '">' + col + '</div>';
  }).join('');
  return html + '</div></div>';
}
function renderMonth(ev, now) {
  const [yy, mm] = calMonth.split('-').map(Number);
  $('#cal-mtitle').textContent = 'Tháng ' + mm + '/' + yy;
  const first = midnight(calMonth + '-01'), start = mondayOf(first), lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const end = midnight(calMonth + '-' + p2(lastDay)), weeks = Math.ceil((end - start) / (7 * 864e5) + 1 / 7), today = vnDate(now);
  const wkFrom = vnDate(calMon), wkTo = vnDate(calMon + 6 * 864e5), by = {};
  for (const e of ev) (by[evDay(e)] = by[evDay(e)] || []).push(e);
  let html = '<div class="mgrid">' + DOW2.map(x => '<div class="dow">' + x + '</div>').join('');
  for (let i = 0; i < weeks * 7; i++) {
    const dd = vnDate(start + i * 864e5), items = by[dd] || [];
    const cl = ['mcell', dd.slice(0, 7) !== calMonth ? 'out' : '', dd === today ? 'today' : '', dd >= wkFrom && dd <= wkTo ? 'inweek' : '', dd === calSel ? 'sel' : ''].filter(Boolean).join(' ');
    html += '<button class="' + cl + '" data-d="' + dd + '"><span class="dn"><b>' + Number(dd.slice(8)) + '</b></span>' +
      items.slice(0, 4).map(e => '<div class="mi ' + evCls(e) + '">' + (e.kind === 'Deadline' ? 'Hạn: ' : '<time>' + vnHM(e.start) + '</time>') + esc(e.title) + '</div>').join('') +
      (items.length > 4 ? '<span class="mmore">+' + (items.length - 4) + ' mục</span>' : '') + (items.length ? '<span class="cnt">' + items.length + ' mục</span>' : '') + '</button>';
  }
  $('#cal-month').innerHTML = html + '</div>';
  $('#cal-month').querySelectorAll('[data-d]').forEach(x => x.onclick = () => { calSel = x.dataset.d; renderCal(); });
}

const PERM = [['notif', 'Thông báo'], ['fsi', 'Toàn màn hình khi gọi dậy'], ['exact', 'Báo thức đúng giờ'], ['camera', 'Camera (nhiệm vụ, nhảy)'],
  ['loc', 'Vị trí chính xác'], ['loc_bg', 'Vị trí cả khi đóng app ("Cho phép mọi lúc")'], ['battery', 'Không tối ưu pin'],
  ['activity', 'Đếm bước (cảm biến)'], ['usage', 'Đo lượt chạy iCTSV ("Truy cập dữ liệu sử dụng")']];
function permsHTML() {
  let s = {}; try { s = JSON.parse(UC.perms() || '{}'); } catch (e) {}
  return '<ul class="kv">' + PERM.map(([k, n]) => '<li><span>' + n + '</span>' + (s[k] ? '<span class="ok">có</span>' : '<button class="ghost" onclick="UC.ask(\'' + k + '\')">Cấp</button>') + '</li>').join('') + '</ul>';
}
window.onPerms = () => { $$('[data-perms]').forEach(x => x.innerHTML = permsHTML()); };
const kvLi = (k, v, sub, cls) => '<li><span>' + esc(k) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><span class="' + (cls || '') + '">' + v + '</span></li>';
function renderAlarm() {
  const w = d('wake'), s = d('punctual'), l = Object.assign({}, d('ngusom') || {}); l.ngu_som = d('ngusom') ? !!l.bat : null;
  const PH = { chua_ngu: ['Chưa tới giờ ngủ', ''], ngu: ['Đang ngủ', ''], mo_som: ['Được dậy sớm', 'wait'], goi_day: ['Quá giờ tối đa — chuông reo', 'bad'], xong: ['Đã chứng minh dậy', 'ok'] };
  let h = '<section class="wcard"><h2>Ngủ sớm</h2><div class="sw"><p class="wnote" style="margin:0">Bật: giờ ngủ hôm nay lùi về 21:00, khoá vào ngay từ 21:00. Tắt trước 22:00 thì về lịch thường; từ 22:00 tắt không mở được khoá.</p>' +
    (l.ngu_som == null ? '<span class="pend">Chưa có dữ liệu</span>' : '<button class="' + (l.ngu_som ? 'primary' : 'ghost') + '" id="al-ns">' + (l.ngu_som ? 'Đang bật · Tắt' : 'Bật ngủ sớm') + '</button>') + '</div><p class="pend" id="al-ns-m"></p></section>';
  h += '<section class="wcard"><h2>Gọi dậy</h2>';
  if (!w) h += NODATA;
  else {
    const v = w.window || {}, pr = w.proof || {}, sd = v.lich_sang_dau, ph = PH[w.phase] || [w.phase || '—', ''];
    h += '<ul class="kv">' + kvLi('Trạng thái', esc(ph[0]), '', ph[1]) +
      (v.bedtime ? kvLi('Đi ngủ', vnHM(v.bedtime), hDM(v.bedtime)) : '') +
      (v.min_wake && v.max_wake ? kvLi('Khung dậy', vnHM(v.min_wake) + '–' + vnHM(v.max_wake), { ca_sang_645: 'có ca sáng 6:45', cuoi_tuan_khong_lich_sang: 'cuối tuần, không có lịch sáng', ngay_thuong_khong_hoc_sang: 'ngày thường, không học sáng' }[v.ly_do] || v.ly_do || '') : '') +
      (v.min_wake ? kvLi('Được dậy từ', vnHM(v.min_wake), hDM(v.min_wake)) : '') +
      (v.max_wake ? kvLi('Chuông to lúc', vnHM(v.max_wake), hDM(v.max_wake), 'bad') : '') + (v.bao_thuc && v.bao_thuc.gio ? kvLi('Báo thức tuỳ chỉnh', esc(v.bao_thuc.gio), v.bao_thuc.kep ? 'chuông to tính theo báo thức (sớm hơn khung)' : '') : '') +
      (sd ? kvLi('Lịch sáng đầu', esc(sd.start), sd.title) : '') +
      kvLi('Chứng minh dậy', pr.done ? 'xong' : 'chưa', 'nhiệm vụ ' + (pr.task ? 'đã làm' : 'chưa') + ' · nhảy ' + (pr.jump ? 'đã làm' : 'chưa'), pr.done ? 'ok' : '') + '</ul>';
    if (w.phase === 'mo_som' || w.phase === 'goi_day') h += '<button class="primary" onclick="UC.openFull(\'wake\')">Mở màn gọi dậy</button>';
  }
  h += '</section><section class="wcard" data-alarms></section><section class="wcard"><h2>Đúng giờ</h2>';
  if (!s) h += NODATA;
  else {
    const list = Object.values(s.plans || {}).filter(e => Date.parse(e.start) > Date.now() - 30 * 6e4).sort((x, y) => Date.parse(x.start) - Date.parse(y.start)), e = list[0];
    h += e ? '<ul class="kv">' + kvLi('Hẹn kế', vnHM(e.start) + ' ' + hDM(e.start), e.title + (e.di_phut != null ? ' · đường đi ~' + e.di_phut + ' phút' : '')) + kvLi('Rời đi lúc', vnHM(e.nhac_luc), s.locked ? 'laptop đang khoá đúng giờ' : '', s.locked ? 'bad' : 'wait') + '</ul>' : '<p class="note">Không có hẹn có địa điểm.</p>';
    if (s.locked) h += '<button class="ghost" onclick="UC.openFull(\'punctual\')">Xem màn đúng giờ</button>';
  }
  h += '</section><section class="wcard"><h2>Quyền cho gọi dậy · đúng giờ</h2><p class="wnote">Gọi dậy chiếm toàn màn hình, chuông ở luồng báo thức, nhảy trước camera; vị trí chỉ gửi khi sắp có hẹn / đang khoá.</p><div data-perms>' + permsHTML() + '</div></section>';
  $('#al-body').innerHTML = h; renderAlarms(true);
  const ns = $('#al-ns');
  if (ns) ns.onclick = () => {
    const on = !l.ngu_som;
    if (!on && l.tat_duoc === false) { alert('Đã qua giờ ngủ thường: tắt không mở được khoá.'); return; } if (!on && !confirm('Tắt ngủ sớm? Từ 22:00 tắt không mở được khoá.')) return;
    if (on && !confirm('Bật ngủ sớm? Giờ ngủ hôm nay là 21:00, khoá vào ngay từ 21:00.')) return;
    ns.disabled = true;
    post('/api/phone/ngu-som', { bat: on }, r => { $('#al-ns-m').textContent = r.queued ? r.msg : r.code === 200 ? 'Đã gửi. Trạng thái hiện theo máy chủ.' : r.code === 409 ? 'Đã qua giờ ngủ thường: tắt không mở được khoá.' : r.code === 404 || r.code === 501 ? 'Máy tính chưa hỗ trợ thao tác này.' : (r.msg || 'Lỗi ' + r.code); UC.get(P.ngusom); UC.get(P.lock); UC.get(P.wake); });
  };
}

function renderWallet() {
  const f = d('focus') || {}, w = d('wallet') || {}, a = f.dang_chay, fit = d('fitness') || {};
  const kw = fit.khung_di_bo, wk = $('#w-walk');
  wk.hidden = !kw; wk.style.display = kw ? '' : 'none';
  if (kw) { const pct = Math.min(100, Math.round((fit.buoc || 0) / Math.max(1, fit.muc_tieu || 10000) * 100));
    wk.innerHTML = '<span class="wl">Nhiệm vụ hôm nay · thể dục</span><strong>' + nf(fit.buoc) + ' <small>/ ' + nf(fit.muc_tieu) + ' bước</small></strong><div class="wbar"><i style="width:' + pct + '%"></i></div><p>LifeAOS xếp đi lúc ' + vnHM(kw.bat_dau) + '–' + vnHM(kw.ket_thuc) + '.</p>'; }
  const bal = w.so_du ?? (f.co_du_lieu ? f.so_du_vi : null), fun = a && a.loai === 'fun';
  $('#w-bal').textContent = bal == null ? '–' : bal + ' phút';
  $('#w-bal-sub').textContent = fun ? 'đang giải trí' : 'phút giải trí đang có';
  const fb = $('#w-fun'); fb.textContent = fun ? 'Dừng giải trí' : 'Bắt đầu giải trí'; fb.disabled = !fun && !(bal > 0);
  fb.onclick = () => { if (!confirm(fun ? 'Dừng giải trí?' : 'Bắt đầu giải trí? Phiên tập trung (nếu có) tạm dừng, tối đa 20 phút.')) return; fb.disabled = true; post('/api/phone/wallet/giai-tri', { action: fun ? 'end' : 'start' }, r => { postNote(r); UC.get(P.focus); UC.get(P.wallet); }); };
  const fc = $('#w-focus'), lk = lockTxt();
  let fo = {}; try { fo = JSON.parse(UC.focusOffState()); } catch (e) {}
  if (OK[P.health] === false || fo.active) {
    fc.dataset.k = 'off';
    const ql = (fo.cho_gui ? '<p class="wnote">Đang chờ gửi ' + fo.cho_gui + ' phiên lên máy tính.</p>' : '') + (fo.tin ? '<p class="wnote">' + esc(fo.tin) + '</p>' : '');
    if (fo.active) {
      const mm = Math.floor(fo.left_s / 60), ss = fo.left_s % 60;
      fc.innerHTML = '<h2>' + (fo.phase === 'focus' ? 'Tập trung' : 'Nghỉ') + ' (laptop tắt)' + (fo.subject ? ' · ' + esc(fo.subject) : '') + '</h2><div class="wclock' + (fo.phase === 'focus' ? '' : ' brk') + '">' + p2(mm) + ':' + p2(ss) + '</div>' +
        '<p class="wnote">Đã trọn ' + fo.blocks + ' khối · tổng ' + fo.total + ' phút. Laptop tắt nên không khoá được app; phiên ghi trên điện thoại, chưa xác nhận MSSV, gửi lên máy tính khi bật lại.</p>' + ql +
        '<div class="row"><button class="ghost" id="fo-stop">Kết thúc</button></div>';
      $('#fo-stop').onclick = () => { if (confirm('Kết thúc phiên tập trung trên điện thoại?')) { UC.focusOffStop(); renderWallet(); } };
      clearTimeout(window.__foT); window.__foT = setTimeout(() => { if (TAB === 'wallet') renderWallet(); }, 1000);
    } else {
      const sel = (n, v) => '<option value="' + v + '"' + (v === 50 ? ' selected' : '') + '>' + n + '</option>';
      fc.innerHTML = '<h2>⏱ Tập trung (laptop tắt)</h2><p class="wnote">Laptop đang tắt: bắt đầu được ngay trên điện thoại, không cần MSSV. Không khoá được app; phiên được gửi lên máy tính khi bật lại.</p>' +
        '<div class="wform"><label>Tổng thời gian<select id="fo-total">' + sel('25 phút · 1 khối', 25) + sel('50 phút · 2 khối', 50) + sel('1 giờ 30 · 3 khối', 85) + sel('2 giờ · 4 khối', 115) + sel('3 giờ · 6 khối', 175) + '</select></label>' +
        '<label>Gắn với môn / hạn<input id="fo-subj" placeholder="không bắt buộc"></label></div>' + ql + '<button class="primary wgo" id="fo-go">Bắt đầu tập trung</button><p class="wnote" id="fo-msg"></p>';
      $('#fo-go').onclick = () => { const e = UC.focusOffStart(+$('#fo-total').value, $('#fo-subj').value); if (e) $('#fo-msg').textContent = e; else renderWallet(); };
    }
  }
  if (OK[P.health] !== false && !fo.active && fo.tin) { const n = $('#w-fo-tin') || (fc.insertAdjacentHTML('afterend', '<p class="wnote" id="w-fo-tin"></p>'), $('#w-fo-tin')); n.textContent = fo.tin; }
  if (OK[P.health] === false || fo.active) {  } else if (a && a.loai !== 'fun') {
    fc.innerHTML = '<h2>Tập trung' + (a.mon ? ' · ' + esc(a.mon) : '') + (a.tam_dung ? ' · đang dừng' : '') + '</h2><div class="wclock">' + vnHM(a.bat_dau) + '</div><p class="wnote">Bắt đầu lúc ' + vnHM(a.bat_dau) + (a.tong ? ' · tổng ' + a.tong + ' phút' : '') + '</p>' +
      '<div class="row"><button class="ghost" id="w-pause">' + (a.tam_dung ? 'Tiếp tục' : 'Tạm dừng') + '</button></div>' + (lk ? '<p class="wnote">Điện thoại: ' + esc(lk) + '.</p>' : '');
    $('#w-pause').onclick = () => post('/api/phone/wallet/focus', { action: a.tam_dung ? 'resume' : 'pause' }, r => { postNote(r); UC.get(P.focus); });
  } else if (fc.dataset.k !== 'form') {
    fc.dataset.k = 'form';
    const sel = (n, v) => '<option value="' + v + '"' + (v === 50 ? ' selected' : '') + '>' + n + '</option>';
    fc.innerHTML = '<h2>Phiên tập trung</h2><p class="wnote">Chọn tổng thời gian; LifeAOS chia khối 25 phút tập trung + 5 phút nghỉ. <b>Đã bắt đầu thì không huỷ được</b>: phiên tự kết thúc khi hết giờ, trong lúc đó mạng xã hội, trang YouTube và game bị chặn.</p>' +
      '<div class="wform"><label>Tổng thời gian<select id="w-total">' + sel('25 phút · 1 khối', 25) + sel('50 phút · 2 khối', 50) + sel('1 giờ 30 · 3 khối', 85) + sel('2 giờ · 4 khối', 115) + sel('3 giờ · 6 khối', 175) + '</select></label>' +
      '<label>Gắn với môn / hạn<input id="w-subj" placeholder="không bắt buộc"></label></div>' +
      '<div class="wform"><label>Nhập lại MSSV để xác nhận<input id="w-mssv" type="password" inputmode="numeric" autocomplete="off" maxlength="9" placeholder="8–9 chữ số"></label></div>' +
      '<button class="primary wgo" id="w-start" disabled>Bắt đầu tập trung</button><p class="wnote" id="w-fmsg"></p>' + (lk ? '<p class="wnote">Điện thoại: ' + esc(lk) + '.</p>' : '');
    const mi = $('#w-mssv');
    mi.oninput = () => { $('#w-start').disabled = !/^\d{8,9}$/.test(mi.value.trim()); };
    $('#w-start').onclick = () => { const v = mi.value.trim(); mi.value = ''; $('#w-start').disabled = true;
      if (!online()) { $('#w-fmsg').textContent = 'Bắt đầu tập trung cần laptop đang bật (phải đối chiếu MSSV).'; return; }
      post('/api/phone/wallet/focus', { action: 'start', total: Number($('#w-total').value), subject: $('#w-subj').value, mssv: v }, r => { $('#w-fmsg').textContent = r.code === 200 ? 'Đã bắt đầu.' : r.code === 403 ? 'MSSV không khớp.' : r.code === 409 || r.code === 400 ? 'Chưa bắt đầu được: ' + ((r.body || {}).error || 'mã ' + r.code) : r.code === 404 ? 'Máy chủ chưa có chức năng này.' : (r.msg || 'Lỗi ' + r.code); fc.dataset.k = ''; UC.get(P.focus); }); };
  }
  const fd = w.ngay_tap_trung;
  const fdb = $('#w-fday');
  if (fd && (fd.bat || fd.on)) fdb.innerHTML = '<h2>Ngày tập trung · đang bật</h2>' + (fd.lich || fd.study || []).map(x => '<p class="wnote">' + esc(x.tu || x[0]) + '–' + esc(x.den || x[1]) + ' ' + esc(x.loai || '') + '</p>').join('');
  else if (fdb.dataset.k !== 'form') {
    fdb.dataset.k = 'form';
    fdb.innerHTML = '<h2>Ngày tập trung</h2><p class="wnote">Lịch học cố định cả ngày tới 22:00, có nghỉ trưa, bữa ăn và giải trí vừa đủ. Chỉ bật được ngày không có lịch.</p>' +
      '<div class="wform"><label>Ngày hôm nay (DD/MM/YY)<input id="fd-ngay" inputmode="numeric" autocomplete="off" placeholder="dd/mm/yy"></label></div>' +
      '<div class="wform"><label>MSSV<input id="fd-m1" type="password" inputmode="numeric" autocomplete="off" maxlength="9"></label><label>Nhập lại MSSV<input id="fd-m2" type="password" inputmode="numeric" autocomplete="off" maxlength="9"></label></div>' +
      '<button class="primary wgo" id="fd-go">Bật ngày tập trung</button><p class="wnote" id="fd-msg"></p>';
    $('#fd-go').onclick = () => {
      const ngay = $('#fd-ngay').value.trim(), m1 = $('#fd-m1').value.trim(), m2 = $('#fd-m2').value.trim();
      $('#fd-m1').value = ''; $('#fd-m2').value = '';
      if (!online()) { $('#fd-msg').textContent = 'Cần laptop đang bật (phải đối chiếu MSSV).'; return; }
      post('/api/phone/wallet/ngay-tap-trung', { ngay, mssv: m1, mssv2: m2 }, r => {
        $('#fd-msg').textContent = r.code === 200 ? 'Đã bật.' : r.code === 403 ? 'MSSV không khớp.' : r.code === 400 ? 'Ngày chưa đúng (DD/MM/YY của hôm nay).' : r.code === 409 ? 'Hôm nay không bật được (đang có lịch).' : (r.msg || 'Lỗi ' + r.code);
        if (r.code === 200) { fdb.dataset.k = ''; UC.get(P.wallet); }
      });
    };
  }
  $('#w-stats').innerHTML = !d('focus') ? '' : '<div class="stat"><strong>' + (f.phut_hom_nay || 0) + '</strong><span>phút tập trung hôm nay</span></div><div class="stat"><strong>' + (f.khoi || 0) + '</strong><span>khối 25 phút</span></div><div class="stat"><strong>+' + (f.kiem_hom_nay || 0) + ' / −' + (f.tieu_hom_nay || 0) + '</strong><span>ví hôm nay</span></div>';
  $('#wal-exams').innerHTML = exHTML();
  $('#w-log').innerHTML = (w.so || []).map(x => '<li>' + vnHM(x.luc) + ' ' + hDM(x.luc) + ' · ' + (x.phut > 0 ? '+' : '') + esc(x.phut) + ' phút · ' + esc(x.ly_do) + '</li>').join('') || '<li class="note">Chưa có dữ liệu.</li>';
  renderDay();
  renderSuggest();
}
function renderDay() {
  const t = d('today'), today = vnDate(Date.now());
  $('#day-title').textContent = 'Hôm nay · ' + DOWS[loc(Date.now()).getUTCDay()] + ' ' + hDM(new Date().toISOString());
  if (!t) { $('#day-body').innerHTML = NODATA; return; }
  const CD = (d('wallet') || {}).che_do || t.che_do_ngay, toM = v => ({ normal: 'binh_thuong', camp: 'camp', rest: 'rest' }[v] || v || 'binh_thuong');
  const mode = toM((CD || {})[today]), MV = { binh_thuong: 'Bình thường', camp: '⛺ Camp', rest: '💤 Rest' };
  let h = '<div class="modebar"><div class="seg" role="group" aria-label="Chế độ hôm nay">' + Object.keys(MV).map(m => '<button data-mode="' + m + '" data-m="' + { binh_thuong: 'Bình thường', camp: 'Camp', rest: 'Rest' }[m] + '" aria-pressed="' + (mode === m) + '">' + MV[m] + '</button>').join('') + '</div><span class="msg" id="day-msg"></span></div>';
  h += '<h2 style="font-size:17px;margin:0 0 8px">Việc cần làm hôm nay</h2><ul class="tasks">' + ((t.viec || []).map(x => taskLi(x.title, x.due ? 'hạn ' + vnHM(x.due) : '', '')).join('') || '<span class="empty">Chưa có việc nào cho hôm nay.</span>') + '</ul>';
  const mon = t.han_mon || (t.han || []).filter(x => x.nguon !== 'ctsv' && x.nguon !== 'hoc_bong');
  h += '<h2 style="font-size:17px;margin:0 0 8px">Hạn môn học</h2><ul class="tasks dls">' + (mon.map(x => taskLi(x.title, (x.mon ? x.mon + ' · ' : '') + (NGUON[x.nguon] || '') + ' · hạn ' + vnHM(x.due) + ' ' + hDM(x.due), leftTxt(minsTo(x.due)), minsTo(x.due) < 1440 ? 'soon' : '')).join('') || '<span class="empty">Không có hạn môn học nào.</span>') + '</ul>';
  h += '<h2 style="font-size:17px;margin:0 0 8px">Lịch ôn tập</h2>' + (t.on_tap ? '<ul class="tasks dls">' + (t.on_tap.map(x => taskLi(x.mon, x.ngay, '')).join('') || '<span class="empty">Không có lịch ôn tập.</span>') + '</ul>' : NODATA);
  h += '<h2 style="font-size:17px;margin:0 0 4px">Chế độ 2 tuần</h2>';
  if (!CD) h += NODATA;
  else { h += '<div class="strip">';
    for (let i = 0; i < 14; i++) { const dd = vnDate(mondayOf(Date.now()) + i * 864e5), m = toM(CD[dd]);
      h += (i === 0 ? '<div class="lab">Tuần này</div>' : i === 7 ? '<div class="lab">Tuần sau</div>' : '') + '<button class="dcell ' + ({ camp: 'Camp', rest: 'Rest' }[m] || '') + (dd === today ? ' today' : '') + (dd < today ? ' past' : '') + '" data-dd="' + dd + '"' + (dd < today ? ' disabled' : '') + '><b>' + DOW2[i % 7] + ' ' + dd.slice(8) + '/' + dd.slice(5, 7) + '</b><em>' + (m === 'binh_thuong' ? '' : MV[m]) + '</em></button>'; }
    h += '</div>'; }
  $('#day-body').innerHTML = h;
  const setMode = (date, m) => { if (!confirm('Đặt ' + MV[m] + ' cho ' + date.slice(8) + '/' + date.slice(5, 7) + '?')) return; post('/api/phone/camp-rest', { ngay: date, che_do: m === 'binh_thuong' ? 'normal' : m }, r => { postNote(r); UC.get(P.today); UC.get(P.wallet); }); };
  $$('#day-body [data-mode]').forEach(b => b.onclick = () => setMode(today, b.dataset.mode));
  $$('#day-body [data-dd]').forEach(b => b.onclick = () => { const m = prompt('Chế độ cho ' + b.dataset.dd + ': gõ camp, rest hoặc binh_thuong', 'camp'); if (m && MV[m]) setMode(b.dataset.dd, m); });
}
function renderSuggest() {
  const s = d('suggest'), box = $('#sg-list');
  if (!s) { box.innerHTML = NODATA; return; }
  box.innerHTML = (s.nhom || []).map(g => '<section class="group' + (g.ten === 'Gấp hôm nay' ? ' urgent' : '') + '"><h2>' + esc(g.ten) + '</h2><div class="rows">' +
    (g.muc || []).map((m, i) => '<button class="row" data-sg="' + esc(m.id || m.title) + '"><b>' + esc(m.title) + '</b>' + (m.ly_do ? '<small>' + esc(m.ly_do) + '</small>' : '') + '</button>').join('') + '</div></section>').join('') || '<p class="note">Không có gợi ý.</p>';
  $$('#sg-list [data-sg]').forEach(b => b.onclick = () => { if (confirm('Nhờ Copilot làm: ' + b.textContent + '?')) post('/api/phone/suggest/run', { id: b.dataset.sg }); });
}

let peTab = 'su';
function renderSem() {
  const st = d('study');
  $('#school-bar').innerHTML = '';
  if (!st) { $('#sem-body').innerHTML = NODATA; return; }
  let h = '<div class="overall"><div class="stat"><strong>' + esc(st.cpa ?? '–') + '</strong><span>CPA</span></div><div class="stat"><strong>' + esc(st.gpa ?? '–') + '</strong><span>GPA kỳ này</span></div>' +
    '<div class="stat"><strong>' + esc(st.tin_tich_luy ?? '–') + '</strong><span>tín tích luỹ</span></div><div class="stat"><strong>' + (st.gdtc ? st.gdtc.dat + '/' + st.gdtc.can : '–') + '</strong><span>GDTC tự chọn</span></div></div>';
  for (const k of st.ky || []) h += '<div class="semhead"><h2>Học kỳ ' + esc(k.ten || k.ma) + '</h2><span class="st">' + esc(k.trang_thai || '') + '</span></div><table class="ctable"><thead><tr><th>Môn</th><th>Tín</th><th>Điểm</th></tr></thead><tbody>' +
    (k.mon || []).map(m => '<tr><td>' + esc(m.ma + ' ' + (m.ten || '')) + '</td><td>' + esc(m.tin) + '</td><td>' + esc(m.diem ?? '') + '</td></tr>').join('') + '</tbody></table>';
  $('#sem-body').innerHTML = h;
  const c = $('#c-pe'); if (c && st.gdtc) c.textContent = st.gdtc.dat + '/' + st.gdtc.can;
}
function renderPe() {
  const st = d('study');
  $$('#side-pe [data-st]').forEach(b => { b.setAttribute('aria-selected', b.dataset.st === peTab); b.onclick = () => { peTab = b.dataset.st; renderPe(); }; });
  $('#sp-su').hidden = peTab !== 'su'; $('#sp-rt').hidden = peTab !== 'rt';
  const HE = { 'Study Summer': 'Học hè', Relax: 'Nghỉ', Internship: 'Thực tập' };
  $('#su-body').innerHTML = !st ? NODATA : [2, 4, 6].map(k => { const cur = (st.he || []).find(x => +x.k === k);
    return '<div class="gsec"><b>Hè sau học kỳ ' + k + '</b> · ' + esc(cur ? HE[cur.choice] || cur.choice : 'chưa chọn') + '<br>' + Object.keys(HE).map(o => '<button class="ghost" data-he="' + k + '" data-o="' + o + '">' + HE[o] + '</button>').join(' ') + '</div>'; }).join('');
  $('#rt-body').innerHTML = st && st.hoc_lai ? (st.hoc_lai.map(x => '<p>' + esc(x.ma + ' ' + (x.ten || '')) + ' · ' + esc(x.ky || '') + '</p>').join('') || '<p class="note">Không có môn học lại.</p>') : NODATA;
  const im = $('#im-body'); if (im) im.innerHTML = NODATA;
  $$('#su-body [data-he]').forEach(b => b.onclick = () => { if (confirm('Xác nhận chọn ' + b.textContent + ' cho hè ' + b.dataset.he + '?')) post('/api/phone/summer', { k: Number(b.dataset.he), choice: b.dataset.o, confirm: true }, r => { postNote(r); UC.get(P.study); }); });
}
function renderLang() {
  const c = d('certs');
  if (!c) { $('#lang-body').innerHTML = NODATA; return; }
  const col = (t, xs) => '<div class="ccol"><h2>' + t + '<span>' + xs.length + '</span></h2>' + (xs.map(x => '<div class="ccard"><b>' + esc(x.ten) + '</b><small>' + esc([x.ngon_ngu, x.diem, x.bac, x.het_han ? 'hết hạn ' + x.het_han : ''].filter(Boolean).join(' · ')) + '</small></div>').join('') || '<div class="empty">Không có.</div>') + '</div>';
  const all = c.chung_chi || [];
  $('#lang-body').innerHTML = '<div class="ccols">' + col('Nhắm tới', all.filter(x => x.nhom === 'nham')) + col('Đang có', all.filter(x => !['nham', 'het'].includes(x.nhom))) + col('Đã hết hạn', all.filter(x => x.nhom === 'het')) + '</div>';
}
function renderGrad() {
  const st = d('study');
  if (!st) { $('#grad-body').innerHTML = NODATA; return; }
  const need = (st.khung || {}).tu || 128, ok = (st.tin_tich_luy || 0) >= need;
  $('#grad-body').innerHTML = '<section class="gsec"><h2>Tín tích luỹ</h2><p><b>' + esc(st.tin_tich_luy) + '</b> / ' + need + '</p><div class="wbar"><i style="width:' + Math.min(100, Math.round(100 * (st.tin_tich_luy || 0) / need)) + '%"></i></div></section>' +
    '<section class="gsec' + (ok ? '' : ' locked') + '"><h2>1 · Chuẩn ngoại ngữ đầu ra</h2>' + (d('certs') ? '<p>Xem tab Ngoại ngữ.</p>' : NODATA) + '</section>' +
    '<section class="gsec' + (ok ? '' : ' locked') + '"><h2>2 · CPA</h2><p>CPA hiện tại: ' + esc(st.cpa ?? '–') + '</p></section>';
}

let exTab = 'act', drlAsk = null;
function renderDrl() {
  const nk = d('nk'), el = $('#ex-drl'), r = nk && nk.drl;
  if (!r) { el.innerHTML = '<p class="note">Chưa đọc được điểm rèn luyện.</p>'; return; }
  const pct = Math.max(0, Math.min(100, r.diem));
  el.innerHTML = '<div class="drl-top"><div><span class="wl">Điểm rèn luyện kỳ này (bạn tự chấm, đã lưu)</span><strong>' + esc(r.diem ?? '–') + '<small>/' + esc(r.toi_da || 100) + '</small></strong></div><button class="ghost" id="drl-re">Chấm lại</button></div>' +
    '<div class="drl-bar"><i style="width:' + pct + '%"></i></div><p class="wnote">Bấm Chấm lại: LifeAOS chấm thử và cho xem tổng mới; chỉ lưu khi bạn Xác nhận.</p>' + (drlAsk ? '<div class="sask" id="drl-ask">' + drlAsk + '</div>' : '');
  $('#drl-re').onclick = () => {
    drlAsk = 'Đang chấm thử trên CTSV, chưa lưu gì…'; renderDrl();
    post('/api/phone/drl/cham-lai', { action: 'preview' }, x => {
      const b = x.body || {};
      drlAsk = x.queued ? esc(x.msg) : x.code !== 200 ? 'Không chấm thử được' + (x.code === 404 ? ': máy chủ chưa có chức năng này.' : '.') :
        '<b>Tổng mới: ' + esc(b.new) + '</b> (đang lưu ' + esc(b.saved_sv) + '). Lưu lên CTSV? <button class="primary" id="drl-ok">Xác nhận lưu</button> <button class="ghost" id="drl-no">Huỷ</button>';
      renderDrl();
      const ok = $('#drl-ok'), no = $('#drl-no');
      if (no) no.onclick = () => { drlAsk = null; renderDrl(); };
      if (ok) ok.onclick = () => { drlAsk = 'Đang lưu trên CTSV…'; renderDrl(); post('/api/phone/drl/cham-lai', { action: 'save', confirmed: true }, y => { drlAsk = y.code === 200 ? null : y.queued ? esc(y.msg) : 'Chưa lưu được.'; renderDrl(); UC.get(P.nk); }); };
    });
  };
}
const TT = { cho_xac_nhan: 'Chờ xác nhận', da_tham_gia: 'Đã tham gia', vang: 'Vắng', khac: 'Khác' };
function renderExtra() {
  renderDrl();
  $$('#p-extra [data-x]').forEach(b => { b.setAttribute('aria-selected', b.dataset.x === exTab); b.onclick = () => { exTab = b.dataset.x; renderExtra(); }; });
  const body = $('#ex-body'), nk = d('nk'), now = Date.now();
  if (exTab === 'act') {
    if (!nk) { body.innerHTML = NODATA; return; }
    const mo = (nk.mo || []).filter(x => Date.parse(x.ket_thuc || x.bat_dau || x.han_dk || 0) >= now - 864e5);
    body.innerHTML = '<h2 class="xsec">Đang mở <small>' + mo.length + '</small></h2>' + (mo.length ? '<div class="xgrid">' + mo.map(exCard).join('') + '</div>' : '<p class="note">Không có hoạt động đang mở.</p>');
  } else if (exTab === 'mine') {
    if (!nk) { body.innerHTML = NODATA; return; }
    const m = (nk.cua_toi || []).slice().sort((a, b) => (a.trang_thai === 'cho_xac_nhan' ? 0 : 1) - (b.trang_thai === 'cho_xac_nhan' ? 0 : 1));
    const mc = m.filter(x => x.han_minh_chung);
    body.innerHTML = (nk.co_du_lieu_cua_toi === false ? '<p class="note">Chưa đọc được "Hoạt động của tôi"' + (nk.loi_cua_toi ? ': ' + esc(nk.loi_cua_toi) : '') + '.</p>' : '') +
      (mc.length ? '<h2 class="xsec">Hạn nộp minh chứng <small>' + mc.length + '</small></h2><ul class="xrows">' + mc.map(x => '<li><span>' + esc(x.ten) + '</span><span class="xhan">' + hDM(x.han_minh_chung) + '</span><span></span><span></span></li>').join('') + '</ul>' : '') +
      '<h2 class="xsec">Hoạt động đã đăng ký trên CTSV <small>chờ xác nhận ở trên, đã xác nhận ở cuối</small></h2><ul class="xrows">' +
      (m.map(x => '<li><span>' + esc(x.ten) + (x.dia_diem ? '<small> · 📍 ' + esc(x.dia_diem) + '</small>' : '') + '</span><span>' + (x.bat_dau ? hDM(x.bat_dau) : '') + '</span><span>' + esc(TT[x.trang_thai] || x.trang_thai || '') + '</span><span></span></li>').join('') || '<li><span class="note">Chưa có hoạt động.</span></li>') + '</ul>';
  } else if (exTab === 'schol') body.innerHTML = scholHTML();
  else if (exTab === 'adm') body.innerHTML = admHTML(false);
  else if (exTab === 'run') body.innerHTML = runHTML();
  else { exTab = 'act'; renderExtra(); }
  $('#ex-sync').textContent = nk && nk.at ? 'Đọc lúc ' + vnHM(nk.at) + ' ' + hDM(nk.at) : '';
}
function runHTML() {
  const f = d('fitness'), wx = d('weather');
  if (!f) return NODATA;
  const v = wx && (wx.value || wx);
  let h = '<section class="wxtop">' + (v && v.current ? '<div class="wxgrid"><div><b>' + esc(v.current.temperature_2m) + '°</b><span>nhiệt độ</span></div></div>' : '<p class="note">Thời tiết: ' + (v && v.status === 'tat' ? 'đang tắt' : 'chưa có dữ liệu') + '.</p>') + '</section>';
  h += '<section class="runhero"><span>Giải chạy sinh viên · iCTSV</span><h2>' + esc(f.giai || 'Giải 10000 bước chân vì sức khoẻ mỗi ngày') + '</h2></section>';
  const pct = Math.min(100, Math.round((f.buoc || 0) / Math.max(1, f.muc_tieu || 10000) * 100));
  h += f.co_du_lieu ? '<section class="wcard"><span class="wl">Hôm nay</span><strong>' + nf(f.buoc) + ' <small>/ ' + nf(f.muc_tieu) + ' bước</small></strong><div class="wbar"><i style="width:' + pct + '%"></i></div>' + (f.khung_di_bo ? '<p class="wnote">Khung đi bộ ' + vnHM(f.khung_di_bo.bat_dau) + '–' + vnHM(f.khung_di_bo.ket_thuc) + '</p>' : '') + '</section>' : '<p class="note">Chưa có dữ liệu Fitness hôm nay.</p>';
  h += '<div class="runstats"><div class="stat"><strong>' + (f.km_ctsv != null ? esc(f.km_ctsv) : '–') + '</strong><span>km CTSV</span></div><div class="stat"><strong>' + pct + '%</strong><span>mục tiêu</span></div></div>';
  if (f.bai_tap) h += '<h2 class="xsec">Bài tập tại chỗ</h2><ul class="xrows">' + f.bai_tap.map(x => '<li><span>' + esc(x.ten) + '</span><span>' + esc(x.phut ? x.phut + ' phút' : '') + '</span><span>' + esc(x.lieu || '') + '</span><span></span></li>').join('') + '</ul>';
  h += '<h2 class="xsec">Thành tích theo ngày</h2>' + (f.lich_su ? '<ul class="xrows">' + f.lich_su.map(x => '<li><span>' + esc(x.ngay) + '</span><span>' + nf(x.buoc) + ' bước</span><span>' + esc(x.km ?? '') + '</span><span></span></li>').join('') + '</ul>' : NODATA);
  h += '<h2 class="xsec">Từng lượt đi</h2>' + (f.luot ? '<ul class="xrows">' + f.luot.map(x => '<li><span>' + vnHM(x.bat_dau) + '</span><span>' + esc(x.km) + ' km</span><span>' + esc(x.phut) + ' phút</span><span></span></li>').join('') + '</ul>' : NODATA);
  h += '<h2 class="xsec">Bảng xếp hạng</h2>' + (f.bxh ? '<ul class="xrows">' + f.bxh.map(x => '<li><span>#' + esc(x.hang) + ' ' + esc(x.ten_an_danh) + '</span><span>' + esc(x.km) + ' km</span><span></span><span></span></li>').join('') + '</ul>' : NODATA);
  return h;
}

function scholHTML() {
  const s = d('schol');
  if (!s) return NODATA;
  const card = (x, open) => '<article class="xcard plain' + (open ? '' : ' off') + '">' + (x.url ? '<a class="xlink" href="' + esc(x.url) + '" aria-label="' + esc(x.ten) + '"></a>' : '') + '<h3>' + esc(x.ten) + '</h3><div class="xfoot">' +
    (x.han ? '<div class="xdate' + (open ? ' red' : '') + '"><b>' + +vnDate(Date.parse(x.han)).slice(8) + '</b><span>Tháng ' + +vnDate(Date.parse(x.han)).slice(5, 7) + '</span><span>' + vnDate(Date.parse(x.han)).slice(0, 4) + '</span></div>' : '') +
    '<div class="xmeta">' + (x.don_vi ? '<span>' + esc(x.don_vi) + '</span>' : '') + '</div></div></article>';
  return '<h2 class="xsec">Đang mở <small>' + (s.mo || []).length + '</small></h2>' + ((s.mo || []).length ? '<div class="xgrid">' + s.mo.map(x => card(x, true)).join('') + '</div>' : '<p class="note">Không có học bổng nào đang nhận hồ sơ.</p>') +
    ((s.het_han || []).length ? '<h2 class="xsec">Hết hạn <small>' + s.het_han.length + '</small></h2><div class="xgrid">' + s.het_han.map(x => card(x, false)).join('') + '</div>' : '');
}
function renderSchol() { $('#schol').innerHTML = scholHTML(); }
function admHTML(full) {
  const a = d('admin');
  if (!a) return NODATA;
  const rows = (xs, f) => xs && xs.length ? '<ul class="xrows">' + xs.map(f).join('') + '</ul>' : '<p class="note">Không có.</p>';
  const mail = x => '<li><span>' + (x.url ? '<a href="' + esc(x.url) + '">' + esc(x.tieu_de) + '</a>' : esc(x.tieu_de)) + '</span><span>' + (x.luc ? hDM(x.luc) : '') + '</span><span></span><span></span></li>';
  let h = '<h2 class="xsec">Vé sự kiện của bạn</h2>' + rows(a.ve, x => '<li><span>' + esc(x.ten) + '</span><span>' + (x.luc ? hDM(x.luc) : '') + '</span><span></span><span></span></li>') +
    '<h2 class="xsec">Đang mở đặt vé</h2>' + rows(a.ve_mo, x => '<li><span>' + esc(x.ten) + '</span><span></span><span></span><span></span></li>') +
    '<h2 class="xsec">Giấy tờ, thủ tục bạn đã xin</h2>' + rows(a.giay_to, x => '<li><span>' + esc(x.ten) + '</span><span>' + esc(x.trang_thai || '') + '</span><span></span><span></span></li>') +
    '<h2 class="xsec">Thủ tục có thể xin</h2>' + rows(a.thu_tuc, x => '<li><span>' + esc(x.ten) + '</span><span></span><span></span><span></span></li>');
  if (full) h += '<h2 style="font-size:17px">Công nợ</h2><p class="note">Trang công nợ của CTSV có mã xác minh, nên LifeAOS không tự tra.</p>' +
    '<h2 style="font-size:17px">Thông báo CTSV gửi bạn</h2>' + rows(a.thong_bao, mail) + '<h2 style="font-size:17px">Thư hành chính</h2>' + rows(a.thu_hanh_chinh, mail) + '<h2 style="font-size:17px">Thông báo chung</h2>' + rows(a.thu_chung, mail);
  return h;
}
function renderAdmin() {
  const a = d('admin'), hp = a && a.hoc_phi;
  $('#fee').innerHTML = hp ? '<div class="stats"><div class="stat"><strong>' + nf(hp.con_phai_dong) + ' đ</strong><span>còn phải đóng</span><em>tổng ' + nf(hp.tong) + ' đ' + (hp.han ? ' · hạn ' + esc(hp.han) : '') + '</em></div></div>' : NODATA;
  $('#adm').innerHTML = admHTML(true);
}

let ibMon = '', ibMuc = '', ibQ = '', ibTu = 0;
function renderInbox() {
  const ib = d(ibPath()) || d('inbox');
  $('#zalo-source').textContent = '';
  const fi = $('#file');
  fi.onclick = e => { e.preventDefault(); UC.pickUpload(); };
  $('#drop').onclick = e => { if (e.target !== fi) { e.preventDefault(); UC.pickUpload(); } };
  if (!ib) { $('#ib-mons').innerHTML = ''; $('#ib-cats').innerHTML = ''; $('#files').innerHTML = NODATA; $('#ib-sum').textContent = ''; }
  else {
    $('#ib-mons').innerHTML = '<button class="ib-chip' + (ibMon ? '' : ' on') + '" data-mon=""><b>Mới nhận</b></button>' + (ib.mon || []).map(m => '<button class="ib-chip' + (ibMon === m.ma ? ' on' : '') + '" data-mon="' + esc(m.ma) + '" title="' + esc(m.ten || '') + '"><b>' + esc(m.ten || m.ma) + '</b><span class="n">' + esc(m.so ?? '') + '</span></button>').join('');
    $('#ib-cats').innerHTML = (ib.muc || []).map(c => '<button class="ib-chip' + (ibMuc === (c.ma || c) ? ' on' : '') + '" data-muc="' + esc(c.ma || c) + '">' + esc(c.ten || c.ma || c) + (c.so != null ? '<span class="n">' + esc(c.so) + '</span>' : '') + '</button>').join('');
    $('#ib-title').textContent = ibMon || 'Mới nhận';
    $('#ib-sum').textContent = (ib.tep || []).length + ' tệp';
    $('#files').innerHTML = ibFiles().map(f => '<article class="file"><div class="file-top"><span class="file-name">' + (f.drive_url ? '<a href="' + esc(f.drive_url) + '">' + esc(f.ten) + '</a>' : esc(f.ten)) + '</span>' + (f.muc ? '<span class="badge">' + esc(f.muc) + '</span>' : '') + '</div><div class="meta">' + esc([f.mon, f.luc ? hDM(f.luc) : ''].filter(Boolean).join(' · ')) + '</div></article>').join('') || '<p class="note">Không có tệp.</p>';
    const last = ibLast(); $('#ib-more').hidden = !(last && last.con);
    $('#ib-more').onclick = () => { ibTu += 50; $('#ib-more').textContent = 'Đang tải…'; UC.get(ibPath(ibTu)); };
    $('#ib-more').textContent = 'Xem thêm';
    $('#ib-sum').textContent = ibFiles().length + (ib.tong != null ? ' / ' + ib.tong : '') + ' tệp';
    $$('#ib-mons [data-mon]').forEach(b => b.onclick = () => { ibMon = b.dataset.mon; ibMuc = ''; ibTu = 0; UC.get(ibPath()); renderInbox(); });
    $$('#ib-cats [data-muc]').forEach(b => b.onclick = () => { ibMuc = b.dataset.muc; ibTu = 0; UC.get(ibPath()); renderInbox(); });
  }
  const q = $('#ib-q'); q.onchange = () => { ibQ = q.value.trim(); ibTu = 0; UC.get(ibPath()); };
  const trq = $('#tr-q'), nlq = $('#nlm-q');
  trq.onchange = () => { ibQ = trq.value.trim(); ibTu = 0; UC.get(ibPath()); };
  nlq.onchange = () => { ibQ = nlq.value.trim(); ibTu = 0; UC.get(ibPath()); };
  const res = (box, kind) => { const fs = ((d(ibPath()) || {}).tep || []).filter(f => kind !== 'tr' || /\.pdf$/i.test(f.ten)).slice(0, 20);
    box.innerHTML = fs.length ? fs.map(f => '<label class="nlm-it"><input type="checkbox" value="' + esc(f.duong_dan || f.ten) + '"> ' + esc(f.ten) + '</label>').join('') : '<p class="note">' + (d(ibPath()) ? 'Không thấy tệp.' : 'Chưa có dữ liệu.') + '</p>'; };
  res($('#tr-res'), 'tr'); res($('#nlm-res'), 'nlm');
  $('#tr-go').disabled = false; $('#nlm-add').disabled = false;
  $('#nlm-nb').innerHTML = '<option value="">Notebook mới</option>'; $('#nlm-new').hidden = false;
  $('#tr-go').onclick = () => { const xs = $$('#tr-res input:checked').map(i => i.value); if (!xs.length) return alert('Chọn ít nhất một PDF.'); post('/api/phone/translate', { tep: xs, tu: $('#tr-lang').value }); };
  $('#nlm-add').onclick = () => { const xs = $$('#nlm-res input:checked').map(i => i.value); if (!xs.length) return alert('Chọn ít nhất một tài liệu.'); post('/api/phone/nlm/add', { tep: xs, notebook: $('#nlm-nb').value, ten_moi: $('#nlm-new').value }); };
}
window.onUpload = j => {
  let r = {}; try { r = JSON.parse(j); } catch (e) {}
  const n = $('#zalo-source'); if (!n) return;
  n.textContent = r.loi ? (r.ten ? r.ten + ': ' : '') + r.loi : r.xong ? 'Đã gửi ' + r.ten + ' vào Inbox.' : 'Đang gửi ' + (r.ten || '') + '… ' + (r.da || 0) + '/' + (r.tong || '?') + ' khúc';
  if (r.xong) { ibTu = 0; UC.get(ibPath()); }
};
function ibPath(tu) { const q = [ibMon && 'mon=' + encodeURIComponent(ibMon), ibMuc && 'muc=' + encodeURIComponent(ibMuc), ibQ && 'q=' + encodeURIComponent(ibQ), tu && 'tu=' + tu].filter(Boolean).join('&'); return P.inbox + (q ? '?' + q : ''); }
function ibFiles() { const out = []; for (let k = 0; k <= ibTu; k += 50) { const x = d(ibPath(k)); if (!x) break; out.push(...(x.tep || [])); } return out; }
function ibLast() { let x = null; for (let k = 0; k <= ibTu; k += 50) { const y = d(ibPath(k)); if (!y) break; x = y; } return x; }
function upload(files) {
  return Promise.all(files.map(f => new Promise(res => {
    if (f.size > 10 * 1024 * 1024) { alert(f.name + ': tối đa 10 MB khi tải từ điện thoại.'); return res(); }
    const r = new FileReader();
    r.onload = () => { post('/api/phone/inbox/upload', { ten: f.name, kieu: f.type, b64: String(r.result).split(',')[1] || '' }, x => { postNote(x); if (x.code === 200) alert('Đã gửi ' + f.name + ' vào Inbox.'); UC.get(ibPath()); }); res(); };
    r.onerror = () => { alert('Không đọc được ' + f.name); res(); };
    r.readAsDataURL(f);
  })));
}
function renderRec() {
  const l = d('lecture'), ls = d('reclist');
  if (!l) $('#rec-card').innerHTML = NODATA;
  else {
    const m = l.cuoi && l.cuoi.meta;
    $('#rec-card').className = 'ticket' + (l.dangGhi ? ' live' : '');
    $('#rec-card').innerHTML = '<h2>' + (l.dangGhi ? '● Đang ghi' : 'Không ghi') + '</h2>' + (m ? '<p class="meta">Phiên cuối ' + vnHM(m.batDau) + ' ' + hDM(m.batDau) + (m.boXuLy ? ' · ' + esc(m.boXuLy) : '') + '</p>' : '') +
      '<button class="' + (l.dangGhi ? 'ghost' : 'primary') + '" id="rec-go">' + (l.dangGhi ? 'Dừng' : 'Bắt đầu ghi') + '</button><p class="wnote" id="rec-m"></p>';
    $('#rec-go').onclick = () => { if (!confirm(l.dangGhi ? 'Dừng ghi trên laptop?' : 'Bắt đầu ghi trên laptop?')) return; post('/api/phone/lecture/' + (l.dangGhi ? 'stop' : 'start'), { confirm: true }, r => { $('#rec-m').textContent = r.code === 200 ? 'Đã gửi.' : r.queued ? r.msg : r.code === 404 ? 'Máy chủ chưa có chức năng này.' : 'Lỗi ' + r.code; UC.get(P.lecture); }); };
  }
  $('#rec-pipe').innerHTML = ls && ls.pipeline ? '<ul class="kv">' + ls.pipeline.map(x => kvLi(x.buoc, x.ok ? 'ổn' : 'lỗi', x.luc ? vnHM(x.luc) : '', x.ok ? 'ok' : 'bad')).join('') + '</ul>' : NODATA;
  $('#rec-list').innerHTML = ls && ls.phien ? ls.phien.map(x => '<div class="file">' + (x.ghi_chu_url ? '<a href="' + esc(x.ghi_chu_url) + '">' : '<b>') + esc(x.mon || 'Buổi ghi') + (x.ghi_chu_url ? '</a>' : '</b>') + '<small>' + vnHM(x.bat_dau) + ' ' + hDM(x.bat_dau) + ' · ' + esc(x.trang_thai || '') + '</small></div>').join('') || '<p class="note">Chưa có buổi ghi.</p>' : NODATA;
}

let CHAT = [];
try { CHAT = JSON.parse(localStorage.getItem('uc-chat') || '[]'); } catch (e) {}
function renderChat() {
  const inner = $('#chat-inner');
  $('#hello').hidden = CHAT.length > 0;
  let box = $('#msgs'); if (!box) { inner.insertAdjacentHTML('beforeend', '<div class="msgs" id="msgs"></div>'); box = $('#msgs'); }
  box.innerHTML = CHAT.map(m => '<div class="msg ' + (m.me ? 'me' : 'bot') + '"><div class="bubble">' + esc(m.t) + '</div>' + (m.pend ? '<div class="pend">' + esc(m.pend) + '</div>' : '') + '</div>').join('');
  const inp = $('#input'), send = $('#send');
  inp.oninput = () => { send.disabled = !inp.value.trim(); };
  $('#attach').onclick = () => alert('Gửi tài liệu: dùng mục Inbox tài liệu.');
  $('#form').onsubmit = e => {
    e.preventDefault();
    const t = inp.value.trim(); if (!t) return;
    inp.value = ''; send.disabled = true;
    const me = { me: 1, t, pend: '' }; CHAT.push(me); saveChat(); renderChat();
    post('/api/phone/chat', { text: t }, r => {
      if (r.code === 200 && r.body) { const rs = (r.body.replies || []).map(x => (x.name ? x.name + ': ' : '') + (x.text || '')).filter(Boolean);
        if (rs.length) rs.forEach(x => CHAT.push({ t: x })); else me.pend = r.body.stopped === 'khong_ai' ? 'Phòng họp chưa có ghế AI trả lời (máy tính chưa chọn mô hình).' : 'Chưa có trả lời.'; }
      else me.pend = r.queued ? 'Đang chờ gửi (laptop chưa tới được).' : r.code === 404 ? 'Máy chủ chưa có trợ lý cho điện thoại.' : (r.msg || 'Lỗi ' + r.code);
      saveChat(); renderChat();
    });
  };
}
function renderHomeAI() {
  const log = $('#hai-log'); if (!log) return;
  log.innerHTML = QCHAT.slice(-4).map(m => '<div class="msg ' + (m.me ? 'me' : 'bot') + '"><div class="bubble">' + esc(m.t) + '</div>' + (m.pend ? '<div class="pend">' + esc(m.pend) + '</div>' : '') + '</div>').join('') || '<p class="note">Hỏi nhanh về lịch, hạn, việc hôm nay. Muốn chi tiết thì mở Trợ lý đầy đủ.</p>';
  const inp = $('#hai-in'), send = $('#hai-send');
  inp.oninput = () => { send.disabled = !inp.value.trim(); };
  $('#hai-form').onsubmit = e => { e.preventDefault(); const t = inp.value.trim(); if (!t) return; inp.value = ''; send.disabled = true; chatSend(t, renderHomeAI); };
}
let QCHAT = [];
function chatSend(t, after) {
  const me = { me: 1, t, pend: '' }; QCHAT.push(me); QCHAT = QCHAT.slice(-8); after();
  post('/api/phone/ai/nhanh', { text: t }, r => {
    if (r.code === 200 && r.body && r.body.text) QCHAT.push({ t: (r.body.name ? r.body.name + ': ' : '') + r.body.text });
    else me.pend = r.queued ? 'Đang chờ gửi (laptop chưa tới được).' : r.code === 503 ? 'Chưa có mô hình AI trên máy tính (chủ cần chọn mô hình LM Studio).' : r.code === 502 ? 'Ghế AI trên máy tính đang lỗi.' : r.code === 404 || r.code === 501 ? 'Máy tính chưa hỗ trợ.' : (r.msg || 'Lỗi ' + r.code);
    after();
  });
}
function saveChat() { try { localStorage.setItem('uc-chat', JSON.stringify(CHAT.slice(-60))); } catch (e) {} }
function renderAbout() {
  let v = ''; try { v = UC.version(); } catch (e) {}
  const lead = $('#p-about .lead'); if (lead) lead.textContent = 'App điện thoại LifeAOS ' + v + '. Trợ lý hành chính cho sinh viên: gom lịch, hạn, thông báo và tài liệu từ các trang của trường về một chỗ.';
  const a = d('attend');
  $('#offline-body').innerHTML = a ? (a.buoi || []).map(x => '<p>' + esc(x.ngay) + ' · ' + esc(x.mon) + ' · ' + (x.truc_tiep ? '🏫 Trực tiếp' : '💻 Online') + '</p>').join('') || '<p class="note">Không có buổi nào.</p>' : NODATA;
  $('#offline-re').onclick = () => UC.get(P.attend);
}

const STV = { tot: ['tốt', 'ok'], cho_thu_lai: ['chờ', 'wait'], hong: ['HỎNG', 'bad'] };
const stv = s => (STV[s] || [s || '—', ''])[0], stc = s => (STV[s] || ['', ''])[1];
function renderSrv() {
  const c = cfg(), h = d('health');
  let o = '<section class="gsec"><h2>Kết nối</h2><ul class="kv">' + kvLi(c.server || 'Chưa nhập địa chỉ máy chủ', online() ? 'tốt' : 'không tới được', online() ? 'đang nối' : (WHY[P.health] || 'chưa thử') + (h ? ' · đang hiện bản lưu cuối' : ''), online() ? 'ok' : 'bad') + '</ul></section>';
  o += '<section class="gsec"><h2>Tình trạng</h2>' + (!h ? NODATA : '<ul class="kv">' + kvLi('Tổng thể', stv(h.status), [h.version, 'RAM ' + (h.mem_mb ?? '?') + ' MB', 'chạy từ ' + vnHM(h.startedAt) + ' ' + hDM(h.startedAt)].filter(Boolean).join(' · '), stc(h.status)) +
    Object.entries(h.components || {}).map(([k, x]) => kvLi(k, stv(x.status), x.detail ? String(x.detail).slice(0, 120) : '', stc(x.status))).join('') + '</ul>') + '</section>';
  const sc = d('sched'), jobs = sc ? (sc.value || sc).jobs || {} : null;
  o += '<section class="gsec"><h2>Việc nền</h2>' + (!jobs ? NODATA : '<ul class="kv">' + Object.entries(jobs).map(([k, j]) => kvLi(k.replace(/_/g, ' '), j.lastOk === false ? 'lỗi' : 'ổn', 'lần tới ' + vnHM(j.nextAt), j.lastOk === false ? 'bad' : 'ok')).join('') + '</ul>') + '</section>';
  const l = d('lecture'), cs = d('cloud'), we = d('weather');
  o += '<section class="gsec"><h2>Ghi bài giảng</h2>' + (!l ? NODATA : '<ul class="kv">' + kvLi(l.dangGhi ? 'Đang ghi' : 'Không ghi', l.dangGhi ? 'có' : '—', '', l.dangGhi ? 'wait' : '') + '</ul>') + '</section>';
  o += '<section class="gsec"><h2>Đồng bộ cloud · thời tiết</h2>' + (!cs && !we ? NODATA : '<ul class="kv">' + (cs ? (v => kvLi('Cloud', v.ok ? 'ổn' : 'lỗi', v.ok ? v.tuoi_giay + ' s trước' : '', v.ok ? 'ok' : 'bad'))(cs.value || cs) : '') +
    (we ? (v => kvLi('Thời tiết', v.status === 'tat' ? 'đang tắt' : esc(v.status || ''), v.ly_do || '', ''))(we.value || we) : '') + '</ul>') + '</section>';
  let ob = {}; try { ob = JSON.parse(UC.outbox() || '{}'); } catch (e) {}
  let last = []; try { last = JSON.parse(ob.gan_nhat || '[]'); } catch (e) {}
  o += '<section class="gsec"><h2>Thao tác chờ gửi</h2><ul class="kv">' + kvLi('Đang chờ', String(ob.cho || 0), 'gửi khi laptop tới được', ob.cho ? 'wait' : '') +
    (ob.viec || []).map(x => kvLi(String(x.path).replace('/api/phone/', ''), x.can_may_tinh ? 'cần máy tính' : 'đang chờ', 'từ ' + vnHM(new Date(x.at).toISOString()) + ' · bỏ sau 24 giờ', 'wait')).join('') +
    last.map(x => kvLi(x.path.replace('/api/phone/', ''), x.code === 200 ? 'đã gửi' : x.code === 404 ? 'máy chủ chưa có' : x.code === -1 ? 'hết hạn: máy tính tắt quá 24 giờ' : 'mã ' + x.code, vnHM(new Date(x.at).toISOString()), x.code === 200 ? 'ok' : 'bad')).join('') + '</ul></section>';
  $('#srv-body').innerHTML = o;
}
function renderSet() {
  const box = $('#set-body');
  if (box.querySelector('#sv')) { box.querySelector('[data-perms]').innerHTML = permsHTML(); renderUiSet(); renderAlarms(); $('#logo-set').innerHTML = logoHTML(); bindLogo(); return; }
  let v = ''; try { v = UC.version(); } catch (e) {}
  box.innerHTML = '<section class="gsec setf"><h2>Kết nối laptop</h2><p>Trên laptop chạy <b>node tools/the-dien-thoai.mjs</b> trong thư mục LifeAOS: mã thiết bị được chép vào clipboard và máy in địa chỉ máy chủ. Dán vào đây một lần. Ô bỏ trống = giữ giá trị cũ.</p>' +
    '<label for="sv">Địa chỉ máy chủ</label><input id="sv" placeholder="http://100.x.y.z:8420" inputmode="url" autocomplete="off" spellcheck="false">' +
    '<label for="tk">Mã thiết bị</label><input id="tk" type="password" autocomplete="off" placeholder="(dán mã)">' +
    '<label for="tp">Kênh thông báo ntfy riêng của LifeAOS (tuỳ chọn)</label><input id="tp" type="password" autocomplete="off" spellcheck="false" placeholder="8–64 ký tự">' +
    '<div class="row"><button class="primary" id="save">Lưu và tải dữ liệu</button><button class="ghost" id="clip">Dán từ clipboard</button><button class="ghost" id="clr">Xoá hết</button></div><p class="note" id="msg"></p></section>' +
    '<section class="gsec" data-alarms></section><section class="gsec" id="logo-set"></section><section class="gsec" id="ui-set"></section><section class="gsec"><h2>Quyền</h2><div data-perms>' + permsHTML() + '</div></section>' + (v ? '<p class="note">Phiên bản ' + esc(v) + '</p>' : '');
  const c = cfg();
  $('#sv').value = c.server || ''; $('#tk').placeholder = c.hasToken ? '(đã có mã — dán để thay)' : '(dán mã)'; $('#tp').placeholder = c.topic ? '(đã có kênh — dán để thay)' : '8–64 ký tự';
  const done = () => { const n = cfg(); if (n.server && n.hasToken) { $('#msg').textContent = 'Đã lưu. Đang tải…'; load(); } };
  $('#save').onclick = () => { const e = UC.save($('#sv').value.trim(), $('#tk').value.trim(), $('#tp').value.trim()); $('#tk').value = ''; $('#tp').value = ''; if (e) { $('#msg').textContent = e; return; } $('#msg').textContent = 'Đã lưu.'; done(); };
  $('#clip').onclick = () => { let r = {}; try { r = JSON.parse(UC.pasteClip()); } catch (e) { r = { msg: 'Không đọc được clipboard.' }; } $('#msg').textContent = r.msg || ''; if (r.ok) { $('#sv').value = cfg().server || ''; done(); } };
  $('#clr').onclick = () => { if (confirm('Xoá địa chỉ, mã thiết bị và kênh thông báo khỏi app?')) { UC.clear(); for (const k in D) delete D[k]; for (const k in OK) delete OK[k]; box.innerHTML = ''; renderSet(); } };
  renderUiSet(); renderAlarms(); $('#logo-set').innerHTML = logoHTML(); bindLogo();
}

const ALARM_WHY = { trong_khung_dem_chi_som_hon: 'Trong khung đêm chỉ đặt sớm hơn.', hen_som_qua_0630: 'Báo thức "khi có hẹn trước 7h" không quá 06:30.' };
const DOW_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], DOW_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const AL_DEF = [
  { id: 'a1', gio: '08:00', ten: 'Cuối tuần', bat: true, lap: { kieu: 'thu', thu: [6, 7] }, am: { ten: 'Homecoming', nguon: 'may', bat: true }, rung: true },
  { id: 'a2', gio: '07:00', ten: 'Ngày học', bat: true, lap: { kieu: 'thu', thu: [1, 2, 3, 4, 5] }, am: { ten: 'Homecoming', nguon: 'may', bat: true }, rung: true },
  { id: 'a3', gio: '06:00', ten: 'Hẹn 6h45', bat: true, lap: { kieu: 'hen_som' }, am: { ten: 'Homecoming', nguon: 'may', bat: true }, rung: true }];
let AL_EDIT = null, AL_HC = null;
const alNorm = a => a.lap ? a : Object.assign({ id: 'o' + String(a.gio).replace(':', ''), ten: '', am: { ten: 'Homecoming', nguon: 'may', bat: true }, rung: true }, a,
  { lap: (a.thu || []).length && a.thu.length < 7 ? { kieu: 'thu', thu: a.thu.map(x => x === 0 ? 7 : x) } : { kieu: 'hang_ngay' } });
function lapTxt(l) {
  const en = UI.ngon_ngu === 'en', D = en ? DOW_EN : DOW_VI;
  if (!l) return '';
  if (l.kieu === 'hang_ngay') return en ? 'Every day' : 'Hàng ngày';
  if (l.kieu === 'mot_lan') return (en ? 'Once' : 'Một lần') + (l.ngay ? ' · ' + l.ngay.slice(8) + '/' + l.ngay.slice(5, 7) : '');
  if (l.kieu === 'hen_som') return en ? 'When there is an appointment before 7 AM' : 'Khi có lịch hẹn trước 7h sáng';
  return (l.thu || []).slice().sort().map(x => D[x - 1]).join(' ');
}
function renderAlarms(force) {
  $$('[data-alarms]').forEach(box => {
    const b = d('baothuc'), raw = b && Array.isArray(b.bao_thuc) ? b.bao_thuc.map(alNorm) : null;
    const saved = raw && raw.length > 0 && !b.mac_dinh, list = raw && raw.length ? raw : AL_DEF.map(x => JSON.parse(JSON.stringify(x)));
    if (AL_HC === null) { try { AL_HC = JSON.parse(UC.initTones(list.filter(x => (x.am || {}).nguon !== 'tep').map(x => x.id).join(','), 'Homecoming')).found; } catch (e) { AL_HC = false; } }
    let h = '<h2>' + T('Báo thức tuỳ chỉnh') + '</h2><p class="wnote">Mỗi báo thức là giờ dậy tối đa. Không có báo lại (snooze). Trong khung đêm 22:00–06:00 chỉ đặt sớm hơn; máy tính quyết định.</p>';
    if (!raw) h += '<p class="nodata">' + (OK[P.baothuc] === false ? 'Máy tính chưa hỗ trợ báo thức tuỳ chỉnh. Dưới đây là 3 báo thức mặc định (chưa lưu).' : 'Chưa có dữ liệu.') + '</p>';
    else if (!saved) h += '<p class="pend">3 báo thức mặc định — chưa lưu trên máy tính. <button class="ghost" data-alsave>Lưu</button></p>';
    if (!AL_HC) h += '<p class="pend">Không thấy Homecoming, đang dùng âm mặc định.</p>';
    h += btCardHTML(b);
    h += '<ul class="al-list">' + list.map((a, i) => '<li' + (a.bat ? '' : ' class="off"') + '><button class="al-row" data-aledit="' + i + '"><b class="al-time">' + esc(a.gio) + '</b><small>' + esc([lapTxt(a.lap), a.ten].filter(Boolean).join(' · ')) + '</small>' +
      '<small class="al-tone">' + esc((a.am || {}).bat === false ? 'Tắt âm' : (UC.toneName(a.id) || (a.am || {}).ten || 'Âm mặc định')) + '</small></button>' +
      '<label class="al-sw"><input type="checkbox" data-altog="' + i + '"' + (a.bat ? ' checked' : '') + (raw ? '' : ' disabled') + '><i></i></label></li>').join('') + '</ul>';
    h += '<div class="row"><button class="ghost" data-aladd' + (raw ? '' : ' disabled') + '>+ Thêm báo thức</button></div><p class="pend" data-am></p>';
    box.innerHTML = h;
    const say = r => { const m = box.querySelector('[data-am]'), s2 = $('#al-msg'); const e = r.body || {}; const tu = e.ap_dung_tu || e.ap_dung || e.tu_dem;
      const txt = r.code === 200 ? 'Máy tính đã nhận. ' + (tu ? 'Áp dụng từ đêm ' + tu + '.' : 'Áp dụng từ đêm bắt đầu sau lúc đặt.') : r.queued ? r.msg : r.code === 404 || r.code === 501 ? 'Máy tính chưa hỗ trợ.'
        : e.ly_do || ALARM_WHY[e.error] || (Array.isArray(e.errors) ? e.errors.join('; ') : e.error) || r.msg || 'Máy tính từ chối (mã ' + r.code + ').';
      if (r.code === 200) { alClose(); UC.get(P.baothuc); if (m) m.textContent = txt; } else if (s2) s2.textContent = txt; else if (m) m.textContent = txt; };
    const send = arr => post(P.baothuc, { bao_thuc: arr }, say);
    const sv = box.querySelector('[data-alsave]'); if (sv) sv.onclick = () => send(list);
    const bc = box.querySelector('[data-btopen]'); if (bc) bc.onclick = () => btOpen(list, b, say);
    const bs = box.querySelector('[data-btsw]'); if (bs) bs.onchange = () => { const g = btGet(b); g.bat = bs.checked; post(P.baothuc, { bao_thuc: list, gio_ngu: btOut(g) }, say); };
    box.querySelectorAll('[data-altog]').forEach(x => x.onchange = () => send(list.map((a, i) => i === +x.dataset.altog ? Object.assign({}, a, { bat: x.checked }) : a)));
    box.querySelectorAll('[data-aledit]').forEach(x => x.onclick = () => alOpen(+x.dataset.aledit, JSON.parse(JSON.stringify(list[+x.dataset.aledit])), list, send, !!raw));
    const add = box.querySelector('[data-aladd]');
    if (add) add.onclick = () => { if (list.length >= (b.toi_da_moc || 10)) { say({ code: 400, body: { ly_do: 'Tối đa ' + (b.toi_da_moc || 10) + ' báo thức.' } }); return; }
      const goiY = ((d('wake') || {}).window || {}).max_wake, a = { id: 'a' + Date.now().toString(36).slice(-7), gio: goiY ? vnHM(goiY) : '06:00', ten: '', bat: true, lap: { kieu: 'hang_ngay' }, am: { ten: 'Homecoming', nguon: 'may', bat: true } };
      try { UC.initTones(a.id, 'Homecoming'); } catch (e) {} alOpen(-1, a, list, send, true); };
  });
}
function alRung(id, v) { let m = {}; try { m = JSON.parse(UC.prefGet('rung') || '{}'); } catch (e) {} if (v === undefined) return m[id] !== false; m[id] = v; try { UC.prefSet('rung', JSON.stringify(m)); } catch (e) {} }
function alClose() { AL_EDIT = null; const s = $('#al-sheet'); if (s) s.remove(); }
function alWheel(el, n, val, onPick) {
  const H = 72; el.innerHTML = '<div class="al-pad"></div>' + Array.from({ length: n }, (_, i) => '<div class="al-n" data-v="' + i + '">' + p2(i) + '</div>').join('') + '<div class="al-pad"></div>';
  const mark = () => { const v = Math.max(0, Math.min(n - 1, Math.round(el.scrollTop / H))); el.querySelectorAll('.al-n').forEach(x => x.classList.toggle('on', +x.dataset.v === v)); return v; };
  el.scrollTop = val * H; mark();
  let t = 0; el.onscroll = () => { mark(); clearTimeout(t); t = setTimeout(() => onPick(mark()), 120); };
  el.querySelectorAll('.al-n').forEach(x => x.onclick = () => el.scrollTo({ top: +x.dataset.v * H, behavior: 'smooth' }));
  return v => { el.scrollTop = v * H; mark(); };
}
function alOpen(idx, a, list, send, canSend) {
  alClose(); AL_EDIT = { i: idx, a };
  const en = UI.ngon_ngu === 'en', D = en ? DOW_EN : DOW_VI;
  document.body.insertAdjacentHTML('beforeend', '<div id="al-sheet" class="al-sheet" role="dialog" aria-label="Sửa báo thức"><div class="al-wheels"><div class="al-col" id="al-h"></div><b class="al-colon">:</b><div class="al-col" id="al-m"></div></div>' +
    '<div class="al-card"><div class="al-rep"><span id="al-rept"></span><button class="al-cal" id="al-cal" aria-label="Chọn ngày (chỉ 1 lần)"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg></button><input type="date" id="al-date" class="al-hide"></div>' +
    '<div class="al-days">' + D.map((x, i) => '<button data-ald="' + (i + 1) + '">' + x + '</button>').join('') + '</div>' +
    '<button class="al-chip" id="al-hen">' + (en ? 'When there is an appointment before 7 AM' : 'Khi có lịch hẹn trước 7h sáng') + '</button>' +
    '<input class="al-name" id="al-name" maxlength="40" placeholder="' + (en ? 'Alarm name' : 'Tên báo thức') + '" value="' + esc(a.ten || '') + '">' +
    '<div class="al-line"><button class="al-txt" id="al-tone"><span>' + (en ? 'Sound' : 'Âm báo') + '</span><small id="al-tonen"></small></button><label class="al-sw"><input type="checkbox" id="al-ama"' + (a.am.bat !== false ? ' checked' : '') + '><i></i></label></div>' +
    '<div class="al-pick" id="al-pick" hidden><button class="ghost" id="al-pm">' + (en ? 'Phone sounds' : 'Âm có sẵn của máy') + '</button><button class="ghost" id="al-pf">' + (en ? 'Audio file' : 'Tệp âm trong máy') + '</button></div>' +
    '<div class="al-line"><span class="al-txt"><span>' + (en ? 'Vibration' : 'Rung') + '</span><small>' + (en ? 'Vibrate with the alarm' : 'Rung kèm chuông') + '</small></span><label class="al-sw"><input type="checkbox" id="al-vib"' + ((a.rung !== undefined ? a.rung : alRung(a.id)) ? ' checked' : '') + '><i></i></label></div>' +
    '<p class="pend" id="al-msg"></p>' + (idx >= 0 ? '<button class="ghost al-del" id="al-del">' + (en ? 'Delete alarm' : 'Xoá báo thức') + '</button>' : '') + '</div>' +
    '<div class="al-bar"><button id="al-no">' + (en ? 'Cancel' : 'Huỷ') + '</button><i></i><button id="al-ok">' + (en ? 'Save' : 'Lưu') + '</button></div></div>');
  const S = $('#al-sheet'), q = s => S.querySelector(s), msg = t => { q('#al-msg').textContent = t; };
  let hh = +a.gio.slice(0, 2), mm = +a.gio.slice(3, 5);
  const clamp = () => { if (a.lap.kieu === 'hen_som' && hh * 60 + mm > 390) { hh = 6; mm = 30; setH(6); setM(30); msg(en ? 'Max 06:30 for this repeat.' : 'Báo thức "khi có hẹn trước 7h" không quá 06:30.'); } };
  const setH = alWheel(q('#al-h'), 24, hh, v => { hh = v; clamp(); }), setM = alWheel(q('#al-m'), 60, mm, v => { mm = v; clamp(); });
  const paint = () => {
    const k = a.lap.kieu, th = a.lap.thu || [];
    q('#al-rept').textContent = lapTxt(a.lap);
    S.querySelectorAll('[data-ald]').forEach(x => x.classList.toggle('on', k === 'hang_ngay' || (k === 'thu' && th.includes(+x.dataset.ald))));
    q('#al-hen').classList.toggle('on', k === 'hen_som');
    q('#al-tonen').textContent = q('#al-ama').checked ? (UC.toneName(a.id) || a.am.ten || (en ? 'Default alarm' : 'Âm mặc định')) : (en ? 'Off' : 'Tắt');
  };
  S.querySelectorAll('[data-ald]').forEach(x => x.onclick = () => {
    const v = +x.dataset.ald; let th = a.lap.kieu === 'hang_ngay' ? [1, 2, 3, 4, 5, 6, 7] : a.lap.kieu === 'thu' ? (a.lap.thu || []).slice() : [];
    th = th.includes(v) ? th.filter(y => y !== v) : th.concat([v]).sort();
    a.lap = th.length === 7 ? { kieu: 'hang_ngay' } : th.length ? { kieu: 'thu', thu: th } : { kieu: 'mot_lan', ngay: vnDate(Date.now() + 864e5) };
    paint();
  });
  q('#al-hen').onclick = () => { a.lap = a.lap.kieu === 'hen_som' ? { kieu: 'hang_ngay' } : { kieu: 'hen_som' }; clamp(); paint(); };
  q('#al-cal').onclick = () => { const di = q('#al-date'); di.value = a.lap.ngay || vnDate(Date.now() + 864e5); try { di.showPicker(); } catch (e) { di.click(); } };
  q('#al-date').onchange = e => { if (e.target.value) { a.lap = { kieu: 'mot_lan', ngay: e.target.value }; paint(); } };
  q('#al-tone').onclick = () => { const pk = q('#al-pick'); pk.hidden = !pk.hidden; };
  q('#al-pm').onclick = () => UC.pickTone(a.id, false);
  q('#al-pf').onclick = () => UC.pickTone(a.id, true);
  q('#al-ama').onchange = paint;
  q('#al-no').onclick = alClose;
  const del = q('#al-del'); if (del) del.onclick = () => { if (confirm(en ? 'Delete this alarm?' : 'Xoá báo thức này?')) send(list.filter((x, i) => i !== idx)); };
  q('#al-ok').onclick = () => {
    a.gio = p2(hh) + ':' + p2(mm); a.ten = q('#al-name').value.trim(); a.am.bat = q('#al-ama').checked;
    if (a.lap.kieu === 'hen_som' && a.gio > '06:30') { msg('Báo thức "khi có hẹn trước 7h" không quá 06:30.'); return; }
    a.rung = q('#al-vib').checked; alRung(a.id, a.rung);
    if (!canSend) { msg('Máy tính chưa hỗ trợ báo thức tuỳ chỉnh.'); return; }
    const out = JSON.parse(JSON.stringify(a)); if (out.lap.kieu !== 'thu') delete out.lap.thu; if (out.lap.kieu !== 'mot_lan') delete out.lap.ngay;
    const tn = UC.toneName(a.id); if (tn) out.am.ten = tn;
    if (out.am.bat === false) out.am.nguon = 'tat'; else if (out.am.nguon === 'tat') out.am.nguon = 'may';
    send(idx < 0 ? list.concat([out]) : list.map((x, i) => i === idx ? out : x));
  };
  paint();
}
window.onTone = (id, j) => { let r = {}; try { r = JSON.parse(j); } catch (e) {} if (AL_EDIT && AL_EDIT.a.id === id && r.ok) { AL_EDIT.a.am.ten = r.ten; AL_EDIT.a.am.nguon = r.nguon; const t = $('#al-tonen'); if (t) t.textContent = r.ten; const pk = $('#al-pick'); if (pk) pk.hidden = true; } renderAlarms(true); };
function logoHTML() {
  const s = d('settings') || {}, on = s.logo_bat !== false;
  return '<h2>' + T('Logo trường') + '</h2><div class="sw"><span class="wnote">' + (on ? 'Đang hiện logo trên thanh trên và trang chủ.' : 'Logo đang ẩn.') + '</span><button class="ghost" id="logo-sw">' + (on ? 'Tắt logo' : 'Bật logo (chọn ảnh)') + '</button></div><p class="pend" id="logo-m"></p>';
}
function bindLogo() {
  const b = $('#logo-sw'); if (!b) return;
  const on = (d('settings') || {}).logo_bat !== false;
  b.onclick = () => {
    if (!on) { $('#logo-m').textContent = 'Bật logo cần chọn ảnh: máy tính chưa hỗ trợ tải ảnh logo từ điện thoại.'; return; }
    post('/api/phone/settings', { logo_bat: false }, r => { $('#logo-m').textContent = r.code === 200 ? 'Đã tắt logo.' : r.queued ? r.msg : r.code === 404 || r.code === 501 ? 'Máy tính chưa hỗ trợ.' : ((r.body || {}).error || 'Mã ' + r.code); UC.get(P.settings); });
  };
}

const btBed = () => { const g = (d('baothuc') || {}).gio_ngu; if (g && g.ngu) return g.ngu; const n = d('ngusom') || {}; return n.bat ? (n.gio_ngu || '21:00') : '22:00'; };
const btRange = () => { const k = ((d('baothuc') || {}).gio_ngu || {}).khoang_day; return Array.isArray(k) && k.length === 2 ? [BT.toMin(k[0]), BT.toMin(k[1])] : [BT.WAKE_MIN, BT.WAKE_MAX]; };
const btOut = g => ({ bat: g.bat, gio_day: g.gio_day, thu: g.thu, bao_thuc_bat: g.bao_thuc_bat, am: g.am, rung: g.rung });
function btGet(b) {
  const g = b && b.gio_ngu ? JSON.parse(JSON.stringify(b.gio_ngu)) : null, mw = ((d('wake') || {}).window || {}).max_wake;
  return Object.assign({ bat: false, gio_day: '07:00', thu: [1, 2, 3, 4, 5], bao_thuc_bat: true, am: { ten: 'Homecoming', nguon: 'may', bat: true }, rung: true }, g || {});
}
const SUN = '<svg class="bt-ic sun" viewBox="0 0 24 24"><circle cx="12" cy="15" r="4.5"/><path d="M12 5v3M4.5 9.5l2 1.5M19.5 9.5l-2 1.5M3 15h2M19 15h2"/></svg>';
const MOON = '<svg class="bt-ic moon" viewBox="0 0 24 24"><path d="M15.5 3.5a8.5 8.5 0 1 0 5 15.4A7 7 0 0 1 15.5 3.5z"/></svg>';
function btCardHTML(b) {
  const g = btGet(b), en = UI.ngon_ngu === 'en', D = en ? DOW_EN : DOW_VI;
  return '<div class="bt-card"><button class="bt-top" data-btopen><span>' + MOON + '<b>' + btBed() + '</b></span><span>' + SUN + '<b>' + esc(g.gio_day) + '</b></span></button>' +
    '<div class="bt-foot"><span class="bt-days">' + D.map((x, i) => '<i class="' + ((g.thu || []).includes(i + 1) ? 'on' : '') + '">' + x + '</i>').join('') + '</span>' +
    '<label class="al-sw"><input type="checkbox" data-btsw' + (g.bat ? ' checked' : '') + (b ? '' : ' disabled') + '><i></i></label></div></div>';
}
function btOpen(list, b, say) {
  alClose();
  const g = btGet(b), en = UI.ngon_ngu === 'en', D = en ? DOW_EN : DOW_VI, bed = btBed();
  AL_EDIT = { i: -2, a: { id: 'gio_ngu', am: g.am } };
  const R = 120, C = 150, pt = (min, r) => { const a = (min / 1440 * 360 - 90) * Math.PI / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
  let ticks = ''; for (let i = 0; i < 96; i++) { const [x0, y0] = pt(i * 15, i % 4 ? 95 : 90), [x1, y1] = pt(i * 15, 100); ticks += '<line x1="' + x0 + '" y1="' + y0 + '" x2="' + x1 + '" y2="' + y1 + '" class="bt-tk' + (i % 4 ? '' : ' h') + '"/>'; }
  const nums = [[0, '0'], [360, '6'], [720, '12'], [1080, '18']].map(([m, s]) => { const [x, y] = pt(m, 80); return '<text x="' + x + '" y="' + (y + 5) + '" class="bt-num">' + s + '</text>'; }).join('');
  document.body.insertAdjacentHTML('beforeend', '<div id="al-sheet" class="al-sheet" role="dialog" aria-label="Giờ ngủ"><svg id="bt-ring" class="bt-ring" viewBox="0 0 300 300">' +
    '<circle cx="150" cy="150" r="' + R + '" class="bt-track"/><path id="bt-arc" class="bt-arc"/>' + ticks + nums +
    '<g id="bt-bed" class="bt-knob"><circle r="17"/><text y="5">🛏</text></g><g id="bt-wake" class="bt-knob drag"><circle r="17"/><text y="5">⏰</text></g>' +
    '<text x="150" y="140" class="bt-c">🛏 ' + bed + '</text><text x="150" y="176" class="bt-c big" id="bt-wt"></text></svg>' +
    '<p class="bt-sleep" id="bt-sleep"></p><p class="pend" style="text-align:center">' + (en ? 'Bedtime is fixed at ' : 'Giờ ngủ cố định ') + bed + (d('ngusom') && d('ngusom').bat ? (en ? ' (early sleep on)' : ' (đang bật Ngủ sớm)') : '') + '</p>' +
    '<div class="al-card"><div class="al-days">' + D.map((x, i) => '<button data-btd="' + (i + 1) + '">' + x + '</button>').join('') + '</div>' +
    '<div class="al-line"><span class="al-txt"><span>' + (en ? 'Wake-up alarm' : 'Báo thức dậy') + '</span><small>' + (en ? 'Off = sound only, still locked until you wake' : 'Tắt = chỉ bỏ tiếng, vẫn khoá tới khi dậy') + '</small></span><label class="al-sw"><input type="checkbox" id="bt-ab"' + (g.bao_thuc_bat ? ' checked' : '') + '><i></i></label></div>' +
    '<div class="al-line"><button class="al-txt" id="al-tone"><span>' + (en ? 'Sound' : 'Âm báo') + '</span><small id="al-tonen"></small></button><label class="al-sw"><input type="checkbox" id="al-ama"' + (g.am.bat !== false ? ' checked' : '') + '><i></i></label></div>' +
    '<div class="al-pick" id="al-pick" hidden><button class="ghost" id="al-pm">' + (en ? 'Phone sounds' : 'Âm có sẵn của máy') + '</button><button class="ghost" id="al-pf">' + (en ? 'Audio file' : 'Tệp âm trong máy') + '</button></div>' +
    '<div class="al-line"><span class="al-txt"><span>' + (en ? 'Vibration' : 'Rung') + '</span></span><label class="al-sw"><input type="checkbox" id="al-vib"' + (g.rung !== false ? ' checked' : '') + '><i></i></label></div>' +
    '<p class="pend" id="al-msg"></p></div><div class="al-bar"><button id="al-no">' + (en ? 'Cancel' : 'Huỷ') + '</button><i></i><button id="al-ok">' + (en ? 'Save' : 'Lưu') + '</button></div></div>');
  const S = $('#al-sheet'), q = s => S.querySelector(s), svg = q('#bt-ring');
  let wake = BT.toMin(g.gio_day);
  const draw = () => {
    const b0 = BT.toMin(bed), [bx, by] = pt(b0, R), [wx, wy] = pt(wake, R), span = BT.sleepMin(bed, BT.toHM(wake));
    q('#bt-arc').setAttribute('d', 'M' + bx + ' ' + by + ' A' + R + ' ' + R + ' 0 ' + (span > 720 ? 1 : 0) + ' 1 ' + wx + ' ' + wy);
    q('#bt-bed').setAttribute('transform', 'translate(' + bx + ' ' + by + ')'); q('#bt-wake').setAttribute('transform', 'translate(' + wx + ' ' + wy + ')');
    q('#bt-wt').textContent = '⏰ ' + BT.toHM(wake); q('#bt-sleep').textContent = BT.sleepTxt(bed, BT.toHM(wake), en);
  };
  const ang = ev => { const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * 300 - C, y = (ev.clientY - r.top) / r.height * 300 - C; return (Math.atan2(y, x) * 180 / Math.PI + 90 + 360) % 360; };
  let drag = false;
  q('#bt-wake').addEventListener('pointerdown', e => { drag = true; svg.setPointerCapture(e.pointerId); e.preventDefault(); });
  svg.addEventListener('pointermove', e => { if (drag) { const [lo, hi] = btRange(); wake = BT.angleToWake(ang(e), lo, hi); draw(); } });
  svg.addEventListener('pointerup', () => { drag = false; });
  let th = (g.thu || []).slice();
  const paint = () => { S.querySelectorAll('[data-btd]').forEach(x => x.classList.toggle('on', th.includes(+x.dataset.btd))); q('#al-tonen').textContent = q('#al-ama').checked ? (UC.toneName('gio_ngu') || g.am.ten || 'Âm mặc định') : (en ? 'Off' : 'Tắt'); };
  S.querySelectorAll('[data-btd]').forEach(x => x.onclick = () => { const v = +x.dataset.btd; th = th.includes(v) ? th.filter(y => y !== v) : th.concat([v]).sort(); paint(); });
  q('#al-tone').onclick = () => { const pk = q('#al-pick'); pk.hidden = !pk.hidden; };
  q('#al-pm').onclick = () => UC.pickTone('gio_ngu', false);
  q('#al-pf').onclick = () => UC.pickTone('gio_ngu', true);
  q('#al-ama').onchange = paint;
  q('#al-no').onclick = alClose;
  q('#al-ok').onclick = () => {
    const out = { bat: g.bat !== false, gio_day: BT.toHM(wake), thu: th, bao_thuc_bat: q('#bt-ab').checked, rung: q('#al-vib').checked,
      am: { ten: UC.toneName('gio_ngu') || g.am.ten || 'Homecoming', nguon: q('#al-ama').checked ? (g.am.nguon === 'tat' ? 'may' : g.am.nguon || 'may') : 'tat', bat: q('#al-ama').checked } };
    if (!th.length) { q('#al-msg').textContent = en ? 'Pick at least one day.' : 'Chọn ít nhất một thứ.'; return; }
    if (!b) { q('#al-msg').textContent = 'Máy tính chưa hỗ trợ.'; return; }
    post(P.baothuc, { bao_thuc: list, gio_ngu: out }, say);
  };
  draw(); paint();
}

const HOME_BLOCKS = [['home-welcome', 'Chào mừng'], ['home-time', 'Lịch và thời gian'], ['home-ai', 'Trò chuyện nhanh với AI'], ['home-events', 'Sự kiện'],
  ['home-work', 'Công việc'], ['home-services', 'Dịch vụ sinh viên'], ['home-two', 'Học bổng · Đường tới tốt nghiệp']];
const UI_DEF = { ngon_ngu: 'vi', mui_gio: 'Asia/Ho_Chi_Minh', khoi_dai_hoc: true, thu_tu_trang_chu: HOME_BLOCKS.map(x => x[0]) };
let UI = JSON.parse(JSON.stringify(UI_DEF)), UI_SYNC = '', UI_KEY = '';
function uiLoad() { try { const s = UC.prefGet('cfg'); if (s) Object.assign(UI, JSON.parse(s)); UI_SYNC = UC.prefGet('cfg_sync') || ''; } catch (e) {} }
function uiFromServer() {
  const g = (d('settings') || {}).giao_dien;
  if (g && UI_SYNC !== 'cho') { Object.assign(UI, g, { thu_tu_trang_chu: (g.thu_tu_trang_chu || []).length ? g.thu_tu_trang_chu : UI.thu_tu_trang_chu }); UI_SYNC = 'ok'; try { UC.prefSet('cfg', JSON.stringify(UI)); UC.prefSet('cfg_sync', 'ok'); } catch (e) {} }
  else if (g && UI_SYNC === 'cho' && !window.__uiRetry) { window.__uiRetry = 1; post('/api/phone/settings', { giao_dien: UI }, r => { if (r.code === 200) { UI_SYNC = 'ok'; try { UC.prefSet('cfg_sync', 'ok'); } catch (e) {} renderUiSet(); } }); }
}
function uiSave() {
  try { UC.prefSet('cfg', JSON.stringify(UI)); UC.prefSet('cfg_sync', 'cho'); } catch (e) {}
  UI_SYNC = 'cho'; UI_KEY = ''; render();
  post('/api/phone/settings', { giao_dien: UI }, r => {
    if (r.code === 200) { UI_SYNC = 'ok'; try { UC.prefSet('cfg_sync', 'ok'); } catch (e) {} }
    renderUiSet();
  });
}
const EN = { 'Thời khoá biểu': 'Timetable', 'Ví thời gian': 'Time wallet', 'Học tập': 'Study', 'Ngoại khoá': 'Activities', 'Học bổng & Hành chính': 'Scholarships & Admin',
  'Tài liệu': 'Documents', 'Trợ lý': 'Assistant', 'Cài đặt': 'Settings', 'Thời khoá biểu toàn kỳ': 'Semester timetable', 'Gợi ý': 'Suggestions', 'Học kỳ': 'Semester',
  'Ngoại ngữ': 'Languages', 'ĐK tốt nghiệp': 'Graduation', 'GDTC': 'PE', 'Hè': 'Summer', 'Học lại': 'Retakes', 'Sự kiện & hoạt động': 'Events & activities',
  'Hoạt động của tôi': 'My activities', 'Điểm rèn luyện': 'Conduct score', 'Học bổng': 'Scholarships', 'Hành chính & đặt vé': 'Admin & tickets', 'Hành chính': 'Administration',
  'Inbox tài liệu': 'Document inbox', 'Ghi bài giảng · họp': 'Lecture recorder', 'Chatbot hỗ trợ': 'Chatbot', 'Giới thiệu': 'About', 'Máy chủ': 'Server',
  'Lịch và thời gian': 'Calendar & time', 'Trò chuyện nhanh với AI': 'Quick AI chat', 'Discipline Alarm': 'Discipline Alarm', 'Báo thức tuỳ chỉnh': 'Custom alarms', 'Logo trường': 'School logo', 'Sự kiện': 'Events', 'Công việc': 'Tasks', 'Dịch vụ sinh viên': 'Student services',
  'Danh sách học bổng': 'Scholarships', 'Đường tới tốt nghiệp': 'Road to graduation', 'Hôm nay': 'Today', 'Môn học': 'Courses', 'Hoạt động ngoại khoá': 'Extracurricular activities',
  'Chứng chỉ ngoại ngữ': 'Language certificates', 'Điều kiện tốt nghiệp': 'Graduation requirements', 'Chưa có dữ liệu.': 'No data yet.', 'Chưa xác minh tuần': 'Week not verified', 'Home Dashboard trong Notion': 'Notion home dashboard',
  'Bản tin sáng và tối': 'Morning & evening briefing', 'Chào mừng': 'Welcome', 'Giao diện': 'Interface', 'Ngôn ngữ': 'Language', 'Múi giờ': 'Time zone',
  'Khối Đại học (ngoại khoá, điều kiện tốt nghiệp, chương trình học)': 'University block (activities, graduation, curriculum)', 'Thứ tự khối trang chính': 'Home block order',
  'Đã đồng bộ máy tính': 'Synced with computer', 'Chưa đồng bộ máy tính (đang lưu trên điện thoại)': 'Not synced with computer (saved on phone)', 'Lưu': 'Save' };
const T = s => UI.ngon_ngu === 'en' ? (EN[s] || s) : s;
function uiApply() {
  const k = JSON.stringify(UI); if (k === UI_KEY) return; UI_KEY = k;
  if (!setTZ(UI.mui_gio)) setTZ('Asia/Ho_Chi_Minh');
  NODATA = '<p class="nodata">' + T('Chưa có dữ liệu.') + '</p>';
  document.documentElement.lang = UI.ngon_ngu === 'en' ? 'en' : 'vi';
  $$('.gbtn > span:not(.gcount), .dd .tl, .panel h1, .h-title, .xtabs button, .h-pills button').forEach(el => {
    if (el.dataset.vi == null) el.dataset.vi = el.textContent.trim(); el.textContent = T(el.dataset.vi); });
  const off = !UI.khoi_dai_hoc, hide = (el, h) => { if (el) el.style.display = h ? 'none' : ''; };
  hide($('.gnav .grp[data-g="extra"]'), off);
  ['#t-sem', '#t-pe', '#t-grad', '[data-go="pe:su"]', '[data-go="pe:rt"]', '#home-events', '#home-progress', '#home-work [data-w="extra"]'].forEach(s => hide($(s), off));
  if (off && ['extra', 'sem', 'pe', 'grad'].includes(TAB)) setTimeout(() => show('home'), 0);
  const body = $('#p-home .h-body'), two = $('#p-home .h-two'); if (two && !two.id) two.id = 'home-two';
  for (const id of UI.thu_tu_trang_chu || []) { const el = document.getElementById(id); if (el && el.parentNode === body) body.appendChild(el); }
}
const TZS = ['Asia/Ho_Chi_Minh', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Shanghai', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'UTC'];
function renderUiSet() {
  const box = $('#ui-set'); if (!box) return;
  const ord = (UI.thu_tu_trang_chu || []).filter(id => HOME_BLOCKS.some(b => b[0] === id)).concat(HOME_BLOCKS.map(b => b[0]).filter(id => !(UI.thu_tu_trang_chu || []).includes(id)));
  box.innerHTML = '<h2>' + T('Giao diện') + '</h2><p class="' + (UI_SYNC === 'ok' ? 'note' : 'pend') + '">' + T(UI_SYNC === 'ok' ? 'Đã đồng bộ máy tính' : 'Chưa đồng bộ máy tính (đang lưu trên điện thoại)') + '</p>' +
    '<div class="setf"><label for="ui-lang">' + T('Ngôn ngữ') + '</label><select id="ui-lang"><option value="vi">Tiếng Việt</option><option value="en">English</option></select>' +
    '<label for="ui-tz">' + T('Múi giờ') + '</label><select id="ui-tz">' + TZS.concat(TZS.includes(UI.mui_gio) ? [] : [UI.mui_gio]).map(z => '<option value="' + esc(z) + '">' + esc(z) + '</option>').join('') + '</select>' +
    '<label class="sw" style="margin-top:12px"><span>' + T('Khối Đại học (ngoại khoá, điều kiện tốt nghiệp, chương trình học)') + '</span><input type="checkbox" id="ui-dh" style="width:auto"' + (UI.khoi_dai_hoc ? ' checked' : '') + '></label>' +
    '<label>' + T('Thứ tự khối trang chính') + '</label><ul class="kv">' + ord.map((id, i) => '<li><span>' + esc(T(HOME_BLOCKS.find(b => b[0] === id)[1])) + '</span><span><button class="ghost" data-up="' + i + '"' + (i ? '' : ' disabled') + '>↑</button> <button class="ghost" data-dn="' + i + '"' + (i < ord.length - 1 ? '' : ' disabled') + '>↓</button></span></li>').join('') + '</ul></div>';
  $('#ui-lang').value = UI.ngon_ngu; $('#ui-tz').value = UI.mui_gio;
  $('#ui-lang').onchange = e => { UI.ngon_ngu = e.target.value; uiSave(); renderUiSet(); };
  $('#ui-tz').onchange = e => { UI.mui_gio = e.target.value; uiSave(); renderUiSet(); };
  $('#ui-dh').onchange = e => { UI.khoi_dai_hoc = e.target.checked; uiSave(); renderUiSet(); };
  const mv = (i, j) => { const a = ord.slice(); [a[i], a[j]] = [a[j], a[i]]; UI.thu_tu_trang_chu = a; uiSave(); renderUiSet(); };
  box.querySelectorAll('[data-up]').forEach(b => b.onclick = () => mv(+b.dataset.up, +b.dataset.up - 1));
  box.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => mv(+b.dataset.dn, +b.dataset.dn + 1));
}

uiLoad();
const c0 = cfg();
if (!c0.server || !c0.hasToken) show('set'); else { show(TAB); load(); }
setInterval(() => { if (document.visibilityState === 'visible' && cfg().hasToken) load(); }, 5 * 6e4);
clk24Tick();