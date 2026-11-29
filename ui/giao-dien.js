import * as I18N from './i18n.js';
import * as D from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BLOCKS = [['chao', 'Lời chào và lối tắt', '.h-welcome-1'], ['lich', 'Lịch và thời gian', '#home-time'], ['hoi-ai', 'Hỏi nhanh AI', '.h-ai'],
  ['dung-gio', 'Đúng giờ và dậy', '.h-p6'], ['su-kien', 'Sự kiện', '#home-events'], ['cong-viec', 'Công việc', '#home-work'],
  ['dich-vu', 'Dịch vụ', '#home-services'], ['hoc-bong', 'Học bổng và tốt nghiệp', '#home-two']];
const UNI = ['.grp[data-g="extra"]', '#t-grad', '#t-sem', '#t-pe'];
let gd = null, tr = null;

const getJ = async (u) => { try { const r = await fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(15000) }); return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) }; } catch { return { ok: false, status: 0, j: {} }; } };
const sendJ = async (method, u, body) => { try { const r = await fetch(u, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }); return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) }; } catch { return { ok: false, status: 0, j: {} }; } };

function applyHome() {
  const body = document.querySelector('#p-home .h-body'); if (!body || !gd) return;
  const order = [...(gd.thu_tu_trang_chu ?? []), ...BLOCKS.map((b) => b[0])].filter((v, i, a) => a.indexOf(v) === i);
  for (const id of order) {
    const b = BLOCKS.find((x) => x[0] === id); const el = b && body.querySelector(b[2]);
    if (!el) continue;
    body.append(el); el.hidden = (gd.an_khoi ?? []).includes(id);
  }
}
function applyUni() {
  const off = gd && gd.khoi_dai_hoc === false;
  for (const s of UNI) document.querySelectorAll(s).forEach((el) => { el.hidden = off; });
  document.querySelectorAll('#p-home [data-uni]').forEach((el) => el.classList.toggle('uni-off', !!off));
}
function applyLogo() {
  const off = tr && tr.logo_bat === false;
  document.querySelectorAll('.tn-logo').forEach((el) => { el.style.display = off ? 'none' : ''; });
}
async function loadAll() {
  const [a, b] = await Promise.all([getJ('/api/settings/giao-dien'), getJ('/api/settings/truong')]);
  gd = a.ok ? a.j.values : null; tr = b.ok ? b.j.values : null;
  applyHome(); applyUni(); applyLogo();
  if (gd?.ngon_ngu === 'en') { I18N.apply('en'); document.addEventListener('uc-show', () => I18N.apply('en')); }
  renderHomeEd();
}

function section(id, title) {
  let s = $(id); if (s) return s;
  const list = $('set-list'); if (!list) return null;
  s = document.createElement('section'); s.className = 'gsec gd-sec'; s.id = id;
  s.innerHTML = `<div class="sec-h"><h2>${esc(title)}</h2></div><div class="gd-body"></div><p class="mt-note gd-msg" role="status"></p>`;
  list.before(s);
  return s;
}
const bodyOf = (s) => s.querySelector('.gd-body'), sayIn = (s, t) => { s.querySelector('.gd-msg').textContent = t; };

function renderHomeEd(note = '') {
  const s = section('set-home', 'Khối trang chủ'); if (!s) return;
  if (!gd) { bodyOf(s).innerHTML = D.waitHTML('Máy chủ chưa có nhóm cài đặt "giao-dien" (cần khởi động lại máy chủ bản mới).', 'Đang chờ máy chủ'); return; }
  const order = [...(gd.thu_tu_trang_chu ?? []), ...BLOCKS.map((b) => b[0])].filter((v, i, a) => a.indexOf(v) === i && BLOCKS.some((b) => b[0] === v));
  bodyOf(s).innerHTML = '<p>Kéo để đổi thứ tự (hoặc dùng ↑ ↓), bỏ dấu để ẩn khối. Điện thoại dùng chung cài đặt này.</p><ul class="gd-blocks">' +
    order.map((id) => { const b = BLOCKS.find((x) => x[0] === id); const on = !(gd.an_khoi ?? []).includes(id);
      return `<li draggable="true" data-id="${id}"><span class="gd-grip" aria-hidden="true">⋮⋮</span><label><input type="checkbox" data-show="${id}"${on ? ' checked' : ''}> ${esc(b[1])}</label>` +
        `<button class="btn ghost" type="button" data-up="${id}" aria-label="Lên">↑</button><button class="btn ghost" type="button" data-down="${id}" aria-label="Xuống">↓</button></li>`; }).join('') + '</ul>';
  sayIn(s, note);
  const ul = s.querySelector('.gd-blocks');
  const save = async (ids, hidden) => {
    const r = await sendJ('PUT', '/api/settings/giao-dien', { thu_tu_trang_chu: ids, an_khoi: hidden });
    if (r.ok) { gd = r.j.values ?? { ...gd, thu_tu_trang_chu: ids, an_khoi: hidden }; applyHome(); renderHomeEd('Đã lưu.'); }
    else sayIn(s, 'Chưa lưu được: ' + (Object.values(r.j.errors ?? {})[0] || r.j.error || r.status));
  };
  const cur = () => [...ul.children].map((li) => li.dataset.id), hid = () => [...ul.querySelectorAll('[data-show]')].filter((c) => !c.checked).map((c) => c.dataset.show);
  ul.querySelectorAll('[data-show]').forEach((c) => c.onchange = () => save(cur(), hid()));
  ul.querySelectorAll('[data-up],[data-down]').forEach((b) => b.onclick = () => {
    const li = b.closest('li'); if (b.dataset.up) li.previousElementSibling?.before(li); else li.nextElementSibling?.after(li); save(cur(), hid());
  });
  let drag = null;
  ul.querySelectorAll('li').forEach((li) => {
    li.ondragstart = () => { drag = li; li.classList.add('drag'); };
    li.ondragend = () => { li.classList.remove('drag'); drag = null; save(cur(), hid()); };
    li.ondragover = (e) => { e.preventDefault(); if (drag && drag !== li) { const r = li.getBoundingClientRect(); (e.clientY < r.top + r.height / 2 ? li.before(drag) : li.after(drag)); } };
  });
}

const LAP_THU = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [7, 'CN']];
const LAP_KIEU = [['thu', 'Chọn thứ'], ['hang_ngay', 'Hằng ngày'], ['mot_lan', 'Một lần'], ['hen_som', 'Khi có lịch trước 7h']];
let alarms = null, alMeta = null, alOpen = -1;
const alNorm = (x) => ({ id: x.id, gio: x.gio ?? '07:00', ten: x.ten ?? '', bat: x.bat !== false,
  lap: x.lap ? { ...x.lap, thu: [...(x.lap.thu ?? [])] } : { kieu: 'thu', thu: (x.thu ?? []).map((d) => (d === 0 ? 7 : d)) },
  am: { ten: x.am?.ten ?? 'Homecoming', bat: x.am ? x.am.bat !== false && x.am.nguon !== 'tat' : true }, rung: x.rung !== false });
function alLap(l) {
  if (l.kieu === 'hang_ngay') return 'Hằng ngày';
  if (l.kieu === 'hen_som') return 'Chỉ sáng có lịch đã xác minh trước 7h';
  if (l.kieu === 'mot_lan') return l.ngay ? `Một lần · ${l.ngay.slice(8, 10)}/${l.ngay.slice(5, 7)}/${l.ngay.slice(0, 4)}` : 'Một lần · chưa chọn ngày';
  const t = [...(l.thu ?? [])].sort((p, q) => p - q);
  return t.length === 7 ? 'Hằng ngày' : t.join() === '1,2,3,4,5' ? 'T2–T6' : t.join() === '6,7' ? 'Cuối tuần' : t.length ? t.map((d) => LAP_THU[d - 1][1]).join(', ') : 'Chưa chọn thứ';
}
function alOut(x) {
  const lap = x.lap.kieu === 'thu' ? { kieu: 'thu', thu: x.lap.thu } : x.lap.kieu === 'mot_lan' ? { kieu: 'mot_lan', ngay: x.lap.ngay ?? '' } : { kieu: x.lap.kieu };
  return { ...(x.id ? { id: x.id } : {}), gio: x.gio, ten: x.ten, bat: x.bat, rung: x.rung !== false, lap, am: x.am.bat ? { ten: x.am.ten, nguon: 'may', bat: true } : { ten: x.am.ten, nguon: 'tat', bat: false } };
}
const GN_TU = 300, GN_DEN = 480, GN_BUOC = 5;
let bed = null, bedOpen = false, bedErr = '';
const hm2m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), m2hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const gnNorm = (g) => ({ bat: !!g?.bat, day: g?.gio_day ?? '07:00', bao_thuc_bat: g?.bao_thuc_bat !== false, thu: [...(g?.thu ?? [1, 2, 3, 4, 5])], ngu: g?.ngu ?? '22:00',
  am: { ten: g?.am?.ten ?? 'Homecoming', bat: g?.am ? g.am.bat !== false && g.am.nguon !== 'tat' : true }, rung: g?.rung !== false });
const gnOut = (g) => ({ bat: g.bat, gio_day: g.day, thu: g.thu, bao_thuc_bat: g.bao_thuc_bat, rung: g.rung, am: g.am.bat ? { ten: g.am.ten, nguon: 'may', bat: true } : { ten: g.am.ten, nguon: 'tat', bat: false } });
const gnDur = (g) => { const p = ((hm2m(g.day) - hm2m(g.ngu)) % 1440 + 1440) % 1440; return `${Math.floor(p / 60)} giờ${p % 60 ? ` ${p % 60} phút` : ''}`; };
const gnPt = (m, r) => { const a = (m / 1440) * 2 * Math.PI - Math.PI / 2; return [120 + r * Math.cos(a), 120 + r * Math.sin(a)]; };
const gnArc = (m1, m2, r) => { const sw = ((m2 - m1) % 1440 + 1440) % 1440, [x1, y1] = gnPt(m1, r), [x2, y2] = gnPt(m2, r);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${sw > 720 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`; };
const MOON = '<path d="M2.2-6.4A6.6 6.6 0 1 0 6.6 2.4 5.2 5.2 0 0 1 2.2-6.4Z"/>';
const SUN = '<circle r="3.4"/>' + [0, 45, 90, 135, 180, 225, 270, 315].map((d) => `<path d="M0-5.6V-7.6" transform="rotate(${d})"/>`).join('');
const glyph = (k, cls) => `<svg class="${cls}" viewBox="-9 -9 18 18" aria-hidden="true"><g class="${k}">${k === 'moon' ? MOON : SUN}</g></svg>`;
function gnRing(g) {
  const n = hm2m(g.ngu), d = hm2m(g.day), [mx, my] = gnPt(n, 96), [sx, sy] = gnPt(d, 96);
  const ticks = Array.from({ length: 96 }, (_, i) => { const big = i % 4 === 0, [a, b] = gnPt(i * 15, big ? 77 : 80), [c, e] = gnPt(i * 15, 84);
    return `<line x1="${a.toFixed(1)}" y1="${b.toFixed(1)}" x2="${c.toFixed(1)}" y2="${e.toFixed(1)}" class="${big ? 'big' : ''}"/>`; }).join('');
  const nums = [0, 6, 12, 18].map((h) => { const [x, y] = gnPt(h * 60, 66); return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${h}</text>`; }).join('');
  return `<svg class="gn-ring" id="gn-ring" viewBox="0 0 240 240" aria-hidden="true">` +
    `<circle class="gn-track" cx="120" cy="120" r="96"/><path class="gn-band" d="${gnArc(GN_TU, GN_DEN, 96)}"/>` +
    `<g class="gn-ticks">${ticks}</g><g class="gn-nums">${nums}</g>` +
    `<path class="gn-arc" id="gn-arc" d="${gnArc(n, d, 96)}"/>` +
    `<g class="gn-knob moon" transform="translate(${mx.toFixed(2)} ${my.toFixed(2)})"><circle r="15"/><g transform="scale(1.05)">${MOON}</g></g>` +
    `<g class="gn-knob sun" id="gn-sun" transform="translate(${sx.toFixed(2)} ${sy.toFixed(2)})"><circle r="15"/><g>${SUN}</g></g></svg>`;
}
function bedCard(g, hs) {
  const days = LAP_THU.map(([d, t]) => `<span class="${g.thu.includes(d) ? 'on' : ''}${d === 7 ? ' cn' : ''}">${t}</span>`).join('');
  const face = `<button class="gn-face" type="button" id="gn-edit" aria-expanded="${bedOpen}" aria-label="Sửa giờ ngủ: ngủ ${g.ngu}, dậy ${g.day}">` +
    `<span class="gn-pair"><span class="gn-col">${glyph('moon', 'gn-ic')}<b>${esc(g.ngu)}</b><small>Giờ ngủ</small></span>` +
    `<span class="gn-col">${glyph('sun', 'gn-ic')}<b>${esc(g.day)}</b><small>Giờ dậy</small></span></span></button>`;
  const ed = !bedOpen ? '' : '<div class="gn-ed">' +
    `<div class="gn-dial">${gnRing(g)}<div class="gn-mid"><span>${glyph('moon', 'gn-ic sm')}${esc(g.ngu)}</span><span>${glyph('sun', 'gn-ic sm')}<b id="gn-day-txt">${esc(g.day)}</b></span></div></div>` +
    `<p class="gn-dur">Thời gian ngủ: <b id="gn-dur">${gnDur(g)}</b></p>` +
    `<label class="gn-slide">Giờ dậy <input type="range" id="gn-range" min="${GN_TU}" max="${GN_DEN}" step="${GN_BUOC}" value="${hm2m(g.day)}" aria-valuetext="${esc(g.day)}"><span class="gn-ends"><span>05:00</span><span>08:00</span></span></label>` +
    `<p class="al-hint">Giờ ngủ ${esc(g.ngu)} theo Cài đặt (bật Ngủ sớm thì 21:00), không sửa ở đây. Giờ dậy từ 05:00 tới 08:00, ngủ không quá 10 tiếng. Sáng nào cũng có báo thức khác thì lấy giờ sớm nhất${hs ? `; có lịch trước 7h thì báo thức "Khi có lịch trước 7h" (≤ ${esc(hs)}) vẫn áp` : ''}.</p>` +
    `<div class="al-days" role="group" aria-label="Các thứ áp giờ ngủ">${LAP_THU.map(([d, t]) => `<label class="${d === 7 ? 'cn' : ''}"><input type="checkbox" data-gd="${d}"${g.thu.includes(d) ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>` +
    `<fieldset class="al-am"><legend>Âm báo</legend><label><input type="checkbox" id="gn-bt-bat"${g.bao_thuc_bat ? ' checked' : ''}> Chuông khi quá giờ dậy</label><label><input type="checkbox" id="gn-am-bat"${g.am.bat ? ' checked' : ''}> Bật âm</label>` +
    `<label>Tên âm <input type="text" id="gn-am-ten" maxlength="60" value="${esc(g.am.ten)}"></label><label><input type="checkbox" id="gn-rung"${g.rung ? ' checked' : ''}> Rung</label><small>Chọn tệp âm làm trên app điện thoại. Không có báo lại.</small></fieldset>` +
    '<div class="al-ed-act"><button class="btn ghost" type="button" id="gn-done">Xong</button></div></div>';
  return `<li class="al-card gn-card${g.bat ? '' : ' off'}${bedOpen ? ' open' : ''}">` +
    `<div class="gn-top">${face}<label class="al-sw"><input type="checkbox" id="gn-bat"${g.bat ? ' checked' : ''} aria-label="Bật giờ ngủ"><span aria-hidden="true"></span></label></div>` +
    `<div class="gn-days" aria-label="Áp các thứ">${days}</div>` + (bedErr ? `<p class="gn-err" role="alert">${esc(bedErr)}</p>` : '') + ed + '</li>';
}
function wireBed(s, dirty) {
  const set = (m) => {
    m = Math.min(GN_DEN, Math.max(GN_TU, Math.round(m / GN_BUOC) * GN_BUOC));
    bed.day = m2hm(m);
    const [x, y] = gnPt(m, 96);
    $('gn-sun')?.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    $('gn-arc')?.setAttribute('d', gnArc(hm2m(bed.ngu), m, 96));
    const r = $('gn-range'); if (r) { r.value = m; r.setAttribute('aria-valuetext', bed.day); }
    if ($('gn-day-txt')) $('gn-day-txt').textContent = bed.day;
    if ($('gn-dur')) $('gn-dur').textContent = gnDur(bed);
    s.querySelectorAll('.gn-face .gn-col b')[1].textContent = bed.day;
    sayIn(s, dirty);
  };
  const ring = $('gn-ring');
  if (ring) {
    const at = (e) => {
      const b = ring.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 240 - 120, y = (e.clientY - b.top) / b.height * 240 - 120;
      let m = ((Math.atan2(y, x) + Math.PI / 2) / (2 * Math.PI) * 1440 + 1440) % 1440;
      if (m < GN_TU || m > GN_DEN) { const dTu = Math.min(Math.abs(m - GN_TU), 1440 - Math.abs(m - GN_TU)), dDen = Math.min(Math.abs(m - GN_DEN), 1440 - Math.abs(m - GN_DEN)); m = dTu < dDen ? GN_TU : GN_DEN; }
      set(m);
    };
    ring.onpointerdown = (e) => { ring.setPointerCapture(e.pointerId); ring.classList.add('drag'); at(e); };
    ring.onpointermove = (e) => { if (ring.hasPointerCapture(e.pointerId)) at(e); };
    ring.onpointerup = ring.onpointercancel = () => ring.classList.remove('drag');
  }
  if ($('gn-range')) $('gn-range').oninput = (e) => set(Number(e.target.value));
  $('gn-edit').onclick = () => { bedOpen = !bedOpen; renderAlarm(s.querySelector('.gd-msg').textContent); };
  $('gn-bat').onchange = (e) => { bed.bat = e.target.checked; s.querySelector('.gn-card').classList.toggle('off', !bed.bat); sayIn(s, dirty); };
  s.querySelectorAll('[data-gd]').forEach((c) => c.onchange = () => {
    bed.thu = [...s.querySelectorAll('[data-gd]')].filter((x) => x.checked).map((x) => Number(x.dataset.gd));
    s.querySelectorAll('.gn-days span').forEach((el, i) => el.classList.toggle('on', bed.thu.includes(i + 1)));
    sayIn(s, dirty);
  });
  if ($('gn-am-bat')) $('gn-am-bat').onchange = (e) => { bed.am.bat = e.target.checked; sayIn(s, dirty); };
  if ($('gn-am-ten')) $('gn-am-ten').oninput = (e) => { bed.am.ten = e.target.value.trim() || 'Homecoming'; sayIn(s, dirty); };
  if ($('gn-bt-bat')) $('gn-bt-bat').onchange = (e) => { bed.bao_thuc_bat = e.target.checked; sayIn(s, dirty); };
  if ($('gn-rung')) $('gn-rung').onchange = (e) => { bed.rung = e.target.checked; sayIn(s, dirty); };
  if ($('gn-done')) $('gn-done').onclick = () => { bedOpen = false; renderAlarm(dirty); };
}
async function renderAlarm(note = '') {
  const s = section('set-alarm', 'Discipline Alarm'); if (!s) return;
  if (!alarms) {
    const [a, w] = await Promise.all([getJ('/api/wake/alarms'), getJ('/api/phone/wake')]);
    if (!a.ok) { bodyOf(s).innerHTML = D.waitHTML('Máy chủ chưa có đường báo thức (/api/wake/alarms).', 'Đang chờ máy chủ'); return; }
    alarms = (a.j.bao_thuc ?? []).map(alNorm); bed = gnNorm(a.j.gio_ngu); bedErr = '';
    alMeta = { ...a.j, khung: w.ok && w.j.window ? `Sáng ${String(w.j.window.date).slice(8, 10)}/${String(w.j.window.date).slice(5, 7)} dậy trong khung ${w.j.window.min_wake.slice(11, 16)}–${w.j.window.max_wake.slice(11, 16)}.` : '' };
  }
  const max = alMeta.toi_da_moc ?? 10, hs = alMeta.hen_som_toi_da ?? '06:30';
  const card = (x, i) => {
    const open = alOpen === i;
    return `<li class="al-card${x.bat ? '' : ' off'}${open ? ' open' : ''}" data-i="${i}">` +
      `<div class="al-top"><button class="al-face" type="button" data-edit="${i}" aria-expanded="${open}" aria-label="Sửa báo thức ${esc(x.ten || x.gio)}">` +
      `<span class="al-name">${esc(x.ten || 'Báo thức')}</span><span class="al-time">${esc(x.gio)}</span><span class="al-rep">${esc(alLap(x.lap))}${x.am.bat ? ' · âm ' + esc(x.am.ten) : ' · âm tắt'}${x.rung ? ' · rung' : ''}</span></button>` +
      `<label class="al-sw"><input type="checkbox" data-f="bat"${x.bat ? ' checked' : ''} aria-label="Bật báo thức ${esc(x.ten || x.gio)}"><span aria-hidden="true"></span></label></div>` +
      (open ? '<div class="al-ed">' +
        `<label>Giờ <input type="time" data-f="gio" value="${esc(x.gio)}"></label>` +
        `<label>Tên <input type="text" data-f="ten" maxlength="60" value="${esc(x.ten)}" placeholder="vd Ngày học"></label>` +
        `<label>Lặp lại <select data-f="kieu">${LAP_KIEU.map(([k, t]) => `<option value="${k}"${x.lap.kieu === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` +
        (x.lap.kieu === 'thu' ? `<div class="al-days" role="group" aria-label="Các thứ">${LAP_THU.map(([d, t]) => `<label class="${d === 7 ? 'cn' : ''}"><input type="checkbox" data-d="${d}"${x.lap.thu.includes(d) ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>` : '') +
        (x.lap.kieu === 'mot_lan' ? `<label>Ngày <input type="date" data-f="ngay" value="${esc(x.lap.ngay ?? '')}"></label>` : '') +
        (x.lap.kieu === 'hen_som' ? `<p class="al-hint">Chỉ kêu sáng có lịch đã xác minh bắt đầu trước 07:00 (buổi chưa xác minh tuần không tính). Giờ không muộn hơn ${esc(hs)}.</p>` : '') +
        `<fieldset class="al-am"><legend>Âm báo</legend><label><input type="checkbox" data-f="am_bat"${x.am.bat ? ' checked' : ''}> Bật âm</label>` +
        `<label>Tên âm <input type="text" data-f="am_ten" maxlength="60" value="${esc(x.am.ten)}"></label><label><input type="checkbox" data-f="rung"${x.rung ? ' checked' : ''}> Rung</label><small>Chọn tệp âm làm trên app điện thoại.</small></fieldset>` +
        `<div class="al-ed-act"><button class="btn ghost" type="button" data-rm="${i}">Xoá báo thức</button><button class="btn ghost" type="button" data-done="${i}">Xong</button></div></div>` : '') + '</li>';
  };
  bodyOf(s).innerHTML = `<p>Báo thức kiểu điện thoại: mỗi thẻ là một giờ dậy muộn nhất. ${esc(alMeta.khung)} Nhiều báo thức áp cùng một sáng thì lấy giờ sớm nhất. ` +
    `Trong khung đêm chỉ đổi sớm hơn; đổi muộn hơn ban ngày thì áp từ đêm nay. Tối đa ${esc(max)} báo thức, không có báo lại.${alMeta.mac_dinh ? ' Đang dùng 3 báo thức mặc định.' : ''}</p>` +
    `<ul class="al-list">${bedCard(bed, hs)}${alarms.map(card).join('')}</ul>` +
    `<div class="actions"><button class="btn ghost" type="button" id="al-add"${alarms.length >= max ? ' disabled' : ''}>+ Thêm báo thức</button><button class="btn" type="button" id="al-save">Lưu báo thức</button></div>`;
  sayIn(s, note);
  const read = () => s.querySelectorAll('.al-card:not(.gn-card)').forEach((li) => {
    const x = alarms[Number(li.dataset.i)], q = (f) => li.querySelector(`[data-f="${f}"]`);
    x.bat = q('bat').checked;
    if (!q('gio')) return;
    x.gio = q('gio').value || x.gio; x.ten = q('ten').value.trim();
    const k = q('kieu').value;
    if (k !== x.lap.kieu) x.lap = k === 'thu' ? { kieu: 'thu', thu: [1, 2, 3, 4, 5] } : { kieu: k };
    else if (k === 'thu') x.lap.thu = [...li.querySelectorAll('[data-d]')].filter((c) => c.checked).map((c) => Number(c.dataset.d));
    else if (k === 'mot_lan') x.lap.ngay = q('ngay')?.value || '';
    x.am = { bat: q('am_bat').checked, ten: q('am_ten').value.trim() || 'Homecoming' };
    x.rung = q('rung').checked;
  });
  const dirty = 'Chưa lưu: bấm Lưu báo thức.';
  wireBed(s, dirty);
  s.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => { read(); const i = Number(b.dataset.edit); alOpen = alOpen === i ? -1 : i; renderAlarm(note); });
  s.querySelectorAll('[data-done]').forEach((b) => b.onclick = () => { read(); alOpen = -1; renderAlarm(dirty); });
  s.querySelectorAll('[data-f="kieu"]').forEach((c) => c.onchange = () => { read(); renderAlarm(dirty); });
  s.querySelectorAll('.al-card:not(.gn-card) input, .al-card:not(.gn-card) select').forEach((c) => c.addEventListener('change', () => sayIn(s, dirty)));
  s.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { read(); alarms.splice(Number(b.dataset.rm), 1); alOpen = -1; renderAlarm(dirty); });
  $('al-add').onclick = () => { read(); alarms.push(alNorm({ gio: '06:00', ten: '', lap: { kieu: 'thu', thu: [1, 2, 3, 4, 5] } })); alOpen = alarms.length - 1; renderAlarm(dirty); };
  $('al-save').onclick = async () => {
    read();
    const bad = alarms.find((x) => x.lap.kieu === 'mot_lan' && !x.lap.ngay);
    if (bad) { sayIn(s, `Báo thức ${bad.ten || bad.gio}: chọn ngày cho kiểu "Một lần".`); return; }
    sayIn(s, 'Đang lưu…');
    const r = await sendJ('POST', '/api/wake/alarms', { bao_thuc: alarms.map(alOut), gio_ngu: gnOut(bed) });
    if (r.ok) {
      const tu = r.j.ap_dung_tu;
      const tuTxt = !tu ? '' : String(tu).includes('T') ? new Date(tu).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : String(tu);
      alarms = null; alOpen = -1; bedOpen = false;
      renderAlarm('Đã lưu báo thức.' + (tu ? ` Báo thức muộn hơn áp từ ${tuTxt}.` : ''));
      return;
    }
    const e = r.j.error, why = r.j.ly_do;
    bedErr = e === 'gio_day_ngoai_khung' || (e === 'sai_khuon' && /gio_ngu/.test(why ?? '')) ? (why || 'Giờ dậy phải trong 05:00–08:00.') : '';
    if (bedErr) { const el = s.querySelector('.gn-card'); el?.querySelector('.gn-err')?.remove(); el?.querySelector('.gn-days')?.insertAdjacentHTML('afterend', `<p class="gn-err" role="alert">${esc(bedErr)}</p>`); }
    sayIn(s, e === 'trong_khung_dem_chi_som_hon' ? (why || 'Đang trong khung đêm: chỉ được đặt sớm hơn.')
      : bedErr ? bedErr
      : e === 'hen_som_qua_0630' ? (why || `Báo thức "Khi có lịch trước 7h" không được muộn hơn ${hs}.`)
      : e === 'som_hon_khung_an_toan' ? (why || `Báo thức sớm quá: cần ngủ ít nhất ${r.j.toi_thieu_ngu_gio ?? alMeta.an_toan_ngu_gio ?? 4} giờ.`)
      : e === 'trung_id' ? (why || 'Hai báo thức trùng mã. Tải lại trang rồi thử lại.')
      : e === 'sai_khuon' ? 'Chưa lưu được: ' + (why || 'dữ liệu báo thức sai khuôn.')
      : r.status === 0 ? 'Không gọi được máy chủ LifeAOS.' : 'Chưa lưu được: ' + (why || e || r.status));
  };
}

const KEY_NAME = { 'free-api': 'API miễn phí (Gemini)', 'web-search': 'Tìm web', 'google-routes': 'Google Routes (thời gian đi)', openrouteservice: 'OpenRouteService (dự phòng)' };
async function renderKeys(note = '') {
  const s = section('set-keys', 'Khoá API'); if (!s) return;
  const t = await getJ('/api/connect');
  if (!t.ok) { bodyOf(s).innerHTML = D.waitHTML(t.status === 0 ? 'Máy chủ không trả lời /api/connect trong 15 giây. Mở lại Cài đặt sau.' : 'Máy chủ chưa có đường khoá API Connect (/api/connect).', 'Đang chờ máy chủ'); setRead = false; return; }
  bodyOf(s).innerHTML = '<p>Dán khoá của bạn vào ô. Khoá được cất trong kho mật khẩu của Windows, không bao giờ hiện lại đầy đủ, chỉ hiện dạng che. Xoá thì dịch vụ đó tắt.</p><ul class="gd-keys">' +
    (t.j.khoa ?? []).map((x) => `<li data-t="${esc(x.id)}"><b>${esc(x.ten || KEY_NAME[x.id] || x.id)}</b>` +
      `<span class="gd-mask">${x.da_dat ? esc(x.che || '••••') + (x.luc ? ' · ' + esc(new Date(x.luc).toLocaleDateString('vi-VN')) : '') : 'chưa có khoá'}</span>` +
      `<input type="password" autocomplete="off" spellcheck="false" placeholder="dán khoá mới" aria-label="Khoá ${esc(x.ten || x.id)}"><button class="btn" type="button" data-save>Lưu khoá</button>` +
      (x.da_dat ? '<button class="btn ghost" type="button" data-del>Xoá khoá</button>' : '') + '</li>').join('') + '</ul>';
  sayIn(s, note);
  s.querySelectorAll('.gd-keys li').forEach((li) => {
    const id = li.dataset.t, inp = li.querySelector('input');
    li.querySelector('[data-save]').onclick = async () => {
      if (!inp.value.trim()) return;
      const r = await sendJ('POST', '/api/connect/' + encodeURIComponent(id), { key: inp.value.trim() }); inp.value = '';
      renderKeys(r.ok ? 'Đã lưu khoá.' : 'Chưa lưu được: ' + (r.j.error || r.status));
    };
    const del = li.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      if (!confirm('Xoá khoá này? Dịch vụ dùng nó sẽ tắt.')) return;
      const r = await sendJ('DELETE', '/api/connect/' + encodeURIComponent(id), {});
      renderKeys(r.ok ? 'Đã xoá khoá.' : 'Chưa xoá được: ' + (r.j.error || r.status));
    };
  });
}

const mb = (b) => (b / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' MB';
async function renderData(note = '') {
  const s = section('set-data', 'Dữ liệu trên máy'); if (!s) return;
  const [db, dl] = await Promise.all([getJ('/api/db'), getJ('/api/dung-luong')]);
  const rows = db.ok ? (db.j.bang ?? []).filter((b) => b.so_hang > 0) : [];
  let h = db.ok ? `<p>Cơ sở dữ liệu SQL: ${rows.length} bảng có dữ liệu, ${rows.reduce((t, b) => t + b.so_hang, 0).toLocaleString('vi-VN')} hàng.</p>` +
      '<details><summary>Xem từng bảng</summary><ul class="gd-tables">' + rows.map((b) => `<li>${esc(b.tieu_de || b.bang)} <small>${esc(b.bang)} · ${b.so_hang} hàng</small></li>`).join('') + '</ul></details>'
    : D.waitHTML('Chưa đọc được /api/db.', 'Đang chờ máy chủ');
  if (!dl.ok) h += D.waitHTML('Máy chủ chưa có đường dung lượng / sao lưu (/api/dung-luong).', 'Đang chờ máy chủ');
  else {
    const d = dl.j;
    h += `<p>Thư mục dữ liệu: <b>${mb(d.tong_bytes)}</b> (${(d.so_tep ?? 0).toLocaleString('vi-VN')} tệp); tệp SQL ${mb(d.sqlite?.bytes ?? 0)}${d.sqlite?.wal_bytes ? ' + nhật ký ' + mb(d.sqlite.wal_bytes) : ''}.</p>` +
      '<details><summary>Tệp lớn nhất</summary><ul class="gd-tables">' + (d.lon_nhat ?? []).map((x) => `<li>${esc(x.ten)} <small>${mb(x.bytes)}</small></li>`).join('') + '</ul></details>' +
      `<p>Bản sao lưu: ${(d.sao_luu ?? []).length} bản${(d.sao_luu ?? []).length ? ' (' + mb(d.sao_luu.reduce((t, x) => t + x.bytes, 0)) + ')' : ''}.</p>` +
      '<div class="actions"><button class="btn" type="button" id="dl-bk">Sao lưu SQL ngay…</button>' +
      `<label>Giữ <input type="number" id="dl-keep" min="1" max="50" value="${esc(d.giu_mac_dinh ?? 7)}" style="width:4.5em"> bản mới nhất</label><button class="btn ghost" type="button" id="dl-clean">Dọn bản cũ…</button></div>` +
      '<div id="dl-ask"></div>';
  }
  bodyOf(s).innerHTML = h; sayIn(s, note);
  const ask = (text, go) => {
    $('dl-ask').innerHTML = `<div class="sask" role="alertdialog"><b>${esc(text)}</b><div class="row"><button class="primary" data-a="ok">Xác nhận</button> <button class="ghost" data-a="no">Huỷ</button></div></div>`;
    $('dl-ask').querySelector('[data-a=ok]').onclick = go; $('dl-ask').querySelector('[data-a=no]').onclick = () => { $('dl-ask').innerHTML = ''; };
  };
  if ($('dl-bk')) $('dl-bk').onclick = () => ask('Tạo bản sao lưu SQL vào thư mục data/sao-luu?', async () => {
    const r = await sendJ('POST', '/api/dung-luong/sao-luu', { confirm: true });
    renderData(r.ok ? `Đã sao lưu: ${r.j.ten} (${mb(r.j.bytes)}).` : 'Chưa sao lưu được: ' + (r.j.error || r.status));
  });
  if ($('dl-clean')) $('dl-clean').onclick = () => { const giu = Number($('dl-keep').value);
    ask(`Xoá các bản sao lưu cũ, chỉ giữ ${giu} bản mới nhất? Không thể hoàn tác; dữ liệu chính không bị đụng.`, async () => {
      const r = await sendJ('POST', '/api/dung-luong/don', { giu, confirm: true });
      renderData(r.ok ? `Đã xoá ${(r.j.da_xoa ?? []).length} bản, còn ${r.j.con ?? '–'}.` : 'Chưa dọn được: ' + (r.j.error || r.status));
    }); };
}

const css = document.createElement('style');
css.textContent = '.gd-blocks,.gd-alarms,.gd-keys,.gd-tables{list-style:none;margin:8px 0;padding:0;display:grid;gap:6px}' +
  '.gd-blocks li,.gd-alarms li,.gd-keys li{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--sheet)}' +
  '.gd-blocks li label{flex:1}.gd-blocks li.drag{opacity:.5}.gd-grip{cursor:grab;color:var(--ink-3)}.gd-days{display:flex;gap:6px;flex-wrap:wrap}.gd-days label{font-size:13px}' +
  '.gd-keys input{flex:1 1 200px;font:inherit;padding:5px 8px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink)}.gd-mask{color:var(--ink-3);font-size:13px}' +
  '.gd-alarms input[type=time]{font:inherit;padding:4px 6px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink)}';
document.head.appendChild(css);

loadAll(); renderAlarm();
for (const [id, t] of [['set-keys', 'Khoá API'], ['set-data', 'Dữ liệu trên máy']]) { const s = section(id, t); if (s) bodyOf(s).innerHTML = '<p class="mt-note">Đang đọc…</p>'; }
let setRead = false;
const readSet = () => { if (setRead) return; setRead = true; renderKeys(); renderData(); };
document.addEventListener('uc-show', (e) => { if (e.detail === 'settings') readSet(); });
if ($('p-set')?.classList.contains('on')) readSet();
