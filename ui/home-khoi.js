import * as D from './data.js';
import { show } from './nav.js';
import { exData } from './extra.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VN = 7 * 36e5;
const vnDay = (ms) => new Date(ms + VN).toISOString().slice(0, 10);
const vnHM = (s) => { const t = Date.parse(s); return Number.isFinite(t) ? new Date(t + VN).toISOString().slice(11, 16) : ''; };
const dm = (s) => (s ? Number(String(s).slice(8, 10)) + '/' + Number(String(s).slice(5, 7)) : '');
const when = (s) => (s ? dm(s) + (vnHM(s) && vnHM(s) !== '00:00' ? ' lúc ' + vnHM(s) : '') : '');
const left = (m) => (m < 0 ? 'quá hạn' : m >= 2880 ? 'còn ' + Math.floor(m / 1440) + ' ngày' : m >= 120 ? 'còn ' + Math.floor(m / 60) + ' giờ' : 'còn ' + m + ' phút');
const T = (s) => (s ? Date.parse(s) : NaN);
const NOW = () => Date.now();
const TODAY = vnDay(Date.now());

function go(name) {
  if (name.includes(':')) { document.querySelector(`.topnav [data-go="${name}"]`)?.click(); return; }
  const t = { meet: 't-meet', ib: 't-ib', chat: 't-chat', about: 't-about' }[name];
  if (t && $(t)) $(t).click(); else show(name);
}
document.querySelectorAll('#p-home [data-home-go]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); go(b.dataset.homeGo); }; });

function bloc() {
  const el = $('ht-bloc'); if (!el) return;
  const d = new Date(Date.parse(TODAY + 'T00:00:00+07:00'));
  const dow = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(d);
  el.innerHTML = `<span class="bloc-dow">${esc(dow.charAt(0).toUpperCase() + dow.slice(1))} · Hôm nay</span><span class="bloc-n">${Number(TODAY.slice(8, 10))}</span>` +
    `<span class="bloc-m">Tháng ${Number(TODAY.slice(5, 7))} · ${TODAY.slice(0, 4)}</span>`;
}

function clockMirror() {
  const src = $('w-clk'), dst = $('ht-clk'); if (!dst) return;
  if (!src) { dst.innerHTML = D.waitHTML('Đồng hồ 24 giờ của Ví chưa dựng.'); return; }
  let q = false;
  const copy = () => { q = false; if (document.querySelector('.app.on-home')) dst.innerHTML = src.innerHTML; };
  new MutationObserver(() => { if (!q) { q = true; requestAnimationFrame(copy); } }).observe(src, { childList: true, subtree: true, characterData: true, attributes: true });
  document.addEventListener('uc-show', (e) => { if (e.detail === 'home') copy(); });
  copy();
}

function evLi(e, now) {
  const past = Date.parse(e.end || e.start) < now, unv = e.tuan_xac_minh === false;
  const t = vnHM(e.start) + (e.end ? '–' + vnHM(e.end) : '');
  const where = e.places.join(' / ');
  return `<li class="${past ? 'past ' : ''}${e.cancelled ? 'nghi ' : ''}${e.kind === 'thi' ? 'ex ' : ''}${unv ? 'unv' : ''}"><time>${esc(t)}</time>${esc(e.title)}` +
    (where || unv ? `<small>${esc(where)}${unv ? `${where ? ' · ' : ''}<span class="unv-tag">chưa xác minh tuần</span>` : ''}</small>` : '') + '</li>';
}
const hanTitle = (x) => x.title ?? x.name ?? x.ten ?? '';
const hanDue = (x) => x.due ?? x.han ?? x.deadline ?? null;
function hanLi(x, now) {
  const due = hanDue(x), isToday = due && vnDay(Date.parse(due)) === TODAY;
  const nguon = { ctsv: 'Cổng sinh viên', hoc_bong: 'Học bổng', mooc: 'MOOC', hoc_phi: 'Học phí', viec: 'Việc của bạn' }[x.nguon] ?? x.mon ?? x.course ?? '';
  return `<li class="${x.rev ? 'rev' : ''}"><time>${x.rev ? 'Ôn tập' : 'Hạn ' + esc(isToday ? vnHM(due) : when(due))}</time>${esc(hanTitle(x))}${nguon ? `<small>${esc(nguon)}</small>` : ''}</li>`;
}

export function todoOf(td, now, today = vnDay(now)) {
  const rev = (td.on_tap ?? []).map((x) => ({ ...x, rev: true }));
  const viec = (td.viec ?? []).map((x) => ({ ...x, nguon: x.nguon ?? 'viec' }));
  const han = [...(td.han ?? []), ...(td.han_mon ?? [])].filter((x) => hanDue(x) && Date.parse(hanDue(x)) > now).sort((a, b) => Date.parse(hanDue(a)) - Date.parse(hanDue(b)));
  const hn = han.filter((x) => vnDay(Date.parse(hanDue(x))) === today), later = han.filter((x) => !hn.includes(x));
  return [...rev, ...viec, ...hn, ...later.slice(0, Math.max(0, 6 - rev.length - viec.length - hn.length))];
}

async function lists() {
  const box = $('ht-lists'); if (!box) return;
  const at = (t) => `${TODAY}T${t}:00+07:00`;
  const [ev, td] = await Promise.all([D.events(at('00:00'), at('23:59')), D.today()]);
  const now = NOW();
  let html = '';
  if (!ev) html += `<section><h3>Lịch trong ngày</h3>${D.waitHTML('Chưa đọc được lịch (/api/events).')}</section>`;
  else {
    const m = new Map();
    for (const e of ev.items ?? []) {
      const k = (e.id ?? e.title) + '|' + e.start, p = e.place?.name;
      if (!m.has(k)) m.set(k, { ...e, places: p ? [p] : [] });
      else if (p && !m.get(k).places.includes(p)) m.get(k).places.push(p);
    }
    const all = [...m.values()].sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const exams = all.filter((e) => e.kind === 'thi' && Date.parse(e.end || e.start) > now);
    let sch = all.filter((e) => e.kind !== 'thi');
    while (sch.length > 4 && Date.parse(sch[0].end || sch[0].start) < now) sch.shift();
    sch = sch.slice(0, 4);
    if (exams.length) html += `<section class="ht-exams"><h3>Lịch thi <span>${exams.length}</span></h3><ul class="dc-list dc-exams">${exams.map((e) => evLi(e, now)).join('')}</ul></section>`;
    const unv = sch.filter((e) => e.tuan_xac_minh === false).length;
    html += `<section><h3>Lịch trong ngày <span>${sch.length}</span></h3>` +
      (sch.length ? `<ul class="dc-list">${sch.map((e) => evLi(e, now)).join('')}</ul>` : '<p class="dc-empty">Hôm nay không có buổi học hay sự kiện.</p>') +
      (unv ? `<p class="ht-note">${unv} buổi mờ là buổi dựng theo thứ trong tuần, chưa xác minh tuần này có học: LifeAOS không nhắc giờ đi cho các buổi đó.</p>` : '') + '</section>';
  }
  if (!td) html += `<section><h3>Việc cần làm hôm nay</h3>${D.waitHTML('Chưa đọc được việc hôm nay (/api/phone/today).')}</section>`;
  else {
    const todo = todoOf(td, now);
    html += `<section><h3>Việc cần làm hôm nay <span>${todo.length}</span></h3>` +
      (todo.length ? `<ul class="dc-list dl">${todo.map((x) => hanLi(x, now)).join('')}</ul>` : '<p class="dc-empty">Hôm nay không có việc nào có hạn.</p>') + '</section>';
  }
  box.innerHTML = html;
}

const heroSrc = () => { const i =  ($('hero-img')); return i && !i.hidden && i.currentSrc ? i.currentSrc : ''; };
function evCard(x, cls) {
  const img = /^\d{1,12}$/.test(String(x.id ?? '')) ? '/api/phone/ngoai-khoa/anh/' + x.id : heroSrc(), hm = vnHM(x.start), sub = (hm && hm !== '00:00' ? hm : '') + (x.place ? (hm && hm !== '00:00' ? ' tại ' : '') + x.place : '');
  return `<div class="hev ${cls}${img ? '' : ' noimg'}">${img ? `<img loading="lazy" alt="" src="${esc(img)}">` : ''}` +
    `<span class="hev-d"><b>${Number(x.start.slice(8, 10))}</b><span>Tháng ${Number(x.start.slice(5, 7))}</span></span>` +
    `<span class="hev-t"><b>${esc(x.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></div>`;
}
function events(EX) {
  const box = $('home-ev'); if (!box) return;
  const now = NOW();
  if (!EX) { box.innerHTML = D.waitHTML('Chưa đọc được hoạt động ngoại khoá.'); return; }
  const its = (EX.items ?? []).filter((x) => x.start && Number.isFinite(T(x.start))).map((x) => (/^https?:/i.test(x.place || '') ? { ...x, place: '' } : x));
  const up = its.filter((x) => T(x.start) > now).sort((a, b) => T(a.start) - T(b.start));
  const live = its.filter((x) => T(x.start) <= now && Number.isFinite(T(x.end)) && now <= T(x.end));
  const lead = up[0] ?? live[0] ?? null;
  const mid = its.filter((x) => x !== lead && (live.includes(x) || (x.loai === 'Đang mở' && x.han && T(x.han) > now))).sort((a, b) => T(a.start) - T(b.start)).slice(0, 2);
  const rest = up.filter((x) => x !== lead && !mid.includes(x)).slice(0, 4);
  if (!lead && !mid.length) { box.innerHTML = '<p class="h-empty" style="grid-column:1/-1">Chưa có sự kiện sắp tới.</p>'; return; }
  box.innerHTML = (lead ? evCard(lead, 'big') : '<p class="h-empty">Chưa có sự kiện sắp tới.</p>') +
    `<div class="h-evmid"><div class="h-evhd">Đang mở và đang diễn ra<span>${mid.length} sự kiện</span></div>` +
    (mid.length ? mid.map((x) => evCard(x, 'now')).join('') : '<p class="h-empty">Không có sự kiện nào đang mở đăng ký.</p>') + '</div>' +
    '<ul class="h-evlist" aria-label="Sự kiện tiếp theo">' + (rest.length ? rest.map((x, i) =>
      `<li><div class="nolink"><i>${String(i + 1).padStart(2, '0')}</i><span><b>${esc(x.name)}</b><small>${esc(when(x.start))}${x.place ? ' tại ' + esc(x.place) : ''}</small></span></div></li>`).join('')
      : '<li><div class="nolink"><i>–</i><span><small>Chưa có sự kiện nào khác.</small></span></div></li>') + '</ul>';
  box.querySelectorAll('.hev img').forEach((im) => im.addEventListener('error', () => {
    const h = heroSrc();
    if (h && im.src !== h) im.src = h; else { im.remove(); }
  }, { once: false }));
}

let WK = 'today', TD = null, EXD = null;
function work() {
  const box = $('home-wk'); if (!box) return;
  document.querySelectorAll('#home-work [data-w]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.w === WK)));
  const now = NOW();
  const cell = (r) => `<div class="wk"><b>${esc(r.name)}</b><span class="wk-src">${esc(r.src || '')}</span>` +
    `<span class="wk-row"><span class="wk-left${r.urg ? ' urg' : ''}">${esc(r.left || '')}</span><span class="xst ${r.cls || 'wait'}">${esc(r.st)}</span></span></div>`;
  const hanRow = (x, src) => { const due = hanDue(x), mins = Math.round((Date.parse(due) - now) / 60000);
    return { name: hanTitle(x), src, left: left(mins) + ', hạn ' + when(due), urg: mins < 2880, st: mins < 0 ? 'Quá hạn' : 'Chưa làm', cls: mins < 2880 ? 'bad' : 'wait' }; };
  let rows, empty;
  if (WK === 'extra') {
    if (!EXD) { box.innerHTML = D.waitHTML('Chưa đọc được hoạt động ngoại khoá.'); return; }
    rows = (EXD.items ?? []).filter((x) => x.han && T(x.han) > now).sort((a, b) => T(a.han) - T(b.han)).slice(0, 9)
      .map((x) => ({ ...hanRow({ title: x.name, due: x.han }, x.loai === 'Hạn nộp minh chứng' ? 'Nộp minh chứng' : x.loai === 'Đang mở' ? 'Đăng ký trên cổng sinh viên' : (x.src || 'Ngoại khoá')),
        st: x.loai === 'Hạn nộp minh chứng' ? 'Chưa nộp MC' : x.loai === 'Đang mở' ? 'Đang mở' : (x.status || 'Có hạn') }));
    empty = 'Không có hạn ngoại khoá nào sắp tới.';
  } else {
    if (!TD) { box.innerHTML = D.waitHTML('Chưa đọc được việc hôm nay (/api/phone/today).'); return; }
    if (WK === 'course') { rows = (TD.han_mon ?? []).filter((x) => hanDue(x)).map((x) => hanRow(x, x.mon ?? x.course ?? 'Môn học')); empty = 'Không có hạn môn học nào sắp tới.'; }
    else {
      const SRC = { ctsv: 'Cổng sinh viên', hoc_bong: 'Học bổng', mooc: 'MOOC', hoc_phi: 'Học phí' };
      rows = todoOf(TD, now).map((x) => (x.rev ? { name: hanTitle(x), src: 'Ôn tập', left: 'Hôm nay', st: 'Chưa ôn', cls: 'wait' }
        : x.nguon === 'viec' ? { name: hanTitle(x), src: 'Việc trong ngày', left: 'Hôm nay', st: x.xong ? 'Xong' : 'Chưa làm', cls: x.xong ? 'ok' : 'wait' }
          : hanRow(x, SRC[x.nguon] ?? x.mon ?? x.course ?? 'Hạn')));
      empty = 'Hôm nay không còn việc nào.';
    }
  }
  box.innerHTML = rows.length ? rows.map(cell).join('') : `<p class="h-empty">${empty}</p>`;
}
document.querySelectorAll('#home-work [data-w]').forEach((b) => { b.onclick = () => { WK = b.dataset.w; work(); }; });

function schol(XSCH) {
  const ul = $('home-sl'); if (!ul) return;
  if (!XSCH) { ul.innerHTML = `<li>${D.waitHTML('Chưa đọc được danh sách học bổng.')}</li>`; return; }
  const list = [...XSCH.open, ...XSCH.closed].slice(0, 4), isOpen = (x) => XSCH.open.includes(x);
  const cap = '<span class="cap"><svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.5 9 12 14l9.5-5z"/><path d="M6.5 11.2V16c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3v-4.8M21.5 9v5"/></svg></span>';
  ul.innerHTML = list.length ? list.map((x) => `<li class="${isOpen(x) ? '' : 'closed'}"><div class="hsl-row">${cap}<span><b>${esc(x.name)}</b><small>` +
    `${x.deadline ? (isOpen(x) ? 'Hạn nộp ' : 'Đã đóng ') + esc(when(D.vnIso(x.deadline) ?? x.deadline)) : ''}${x.type ? ', ' + esc(x.type) : ''}</small></span>` +
    `<span class="xst ${x.applied ? 'ok' : isOpen(x) ? 'wait' : ''}">${x.applied ? 'Đã nộp' : isOpen(x) ? 'Đang nhận' : 'Đã đóng'}</span></div></li>`).join('')
    : '<li class="skeleton">Chưa có học bổng nào đang nhận.</li>';
}
export function kyCode(curCode, cur, k) {
  const [y, t] = String(curCode).split('.').map(Number), n = y * 2 + (t - 1) + (k - cur);
  return `${Math.floor(n / 2)}.${(n % 2) + 1}`;
}
export function progData(mon, moc, todayIso) {
  const sem = (m) => { const x = /^S([1-8])$/.exec(String(m.semester || '')); return x ? Number(x[1]) : 0; };
  const list = (mon || []).filter((m) => m.is_course !== 0 && !m.an);
  const cr = (m) => Number(m.credits) || 0;
  const earned = list.filter((m) => m.status === 'Completed').reduce((s, m) => s + cr(m), 0);
  const taking = list.filter((m) => m.status === 'Taking');
  const tk = taking.map(sem).filter(Boolean);
  const cur = tk.length ? tk.sort((a, b) => tk.filter((v) => v === b).length - tk.filter((v) => v === a).length)[0] : 0;
  const per = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => list.filter((m) => sem(m) === k).reduce((s, m) => s + cr(m), 0));
  let curCode = null;
  const y = Number(String(moc?.nam_hoc || '').slice(0, 4));
  if (y && moc?.date_bat_dau_ky_le_start) curCode = `${y}.${moc.date_bat_dau_ky_chan_start && todayIso >= moc.date_bat_dau_ky_chan_start ? 2 : 1}`;
  const missing = [];
  if (!list.length) missing.push('chương trình học (bảng courses trống)');
  if (!cur) missing.push('kỳ hiện tại (chưa có môn nào ở trạng thái Đang học)');
  if (!curCode) missing.push('mốc năm học (bảng moc_nam_hoc)');
  return { earned, takingCr: taking.reduce((s, m) => s + cr(m), 0), cur, per, curCode, missing,
    hasGrades: list.some((m) => m.status === 'Completed' && cr(m) > 0) };
}
async function prog() {
  const box = $('home-pg'); if (!box) return;
  const j = (u) => fetch(u, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const [mh, mc] = await Promise.all([j('/api/db/mon-hoc'), j('/api/db/moc_nam_hoc?limit=1')]);
  if (!mh) { box.innerHTML = D.waitHTML('Chưa đọc được chương trình học (/api/db/mon-hoc, data/uc.sqlite).'); return; }
  const p = progData(mh.mon, mc?.hang?.[0], TODAY), min = 128;
  const head = p.hasGrades
    ? `<strong>${p.earned}<small>/${min} tín</small></strong>`
    : `<strong style="font-size:22px">Chưa có tín tích luỹ</strong>`;
  const cap = p.hasGrades ? 'Tín chỉ tích luỹ trên tổng tối thiểu để tốt nghiệp.'
    : `Chưa có môn có tín nào đã học xong trong DB (bảng điểm chưa nhập; môn miễn tính 0 tín).${p.takingCr ? ` Kỳ này đang học ${p.takingCr} tín.` : ''}`;
  const lv = p.cur && p.curCode ? '<ol class="hp-lv">' + p.per.map((c, i) => { const k = i + 1;
    return `<li class="${k < p.cur ? 'done' : k === p.cur ? 'cur' : ''}" title="${c} tín theo chương trình"><span>${k}</span>${esc(kyCode(p.curCode, p.cur, k))}</li>`; }).join('') + '</ol>' : '';
  const facts = p.cur && p.curCode
    ? `<dl class="hp-facts"><div><dt>Bạn đang là</dt><dd>Sinh viên năm ${Math.ceil(p.cur / 2)}</dd></div><div><dt>Kỳ hiện tại</dt><dd>${esc(p.curCode)}, kỳ ${p.cur} trên 8</dd></div>` +
      `<div><dt>Đang học</dt><dd>${p.takingCr} tín</dd></div><div><dt>Sau kỳ này</dt><dd>${p.cur < 8 ? `Còn ${8 - p.cur} kỳ nữa` : 'Kỳ cuối'}</dd></div></dl>` : '';
  const miss = p.missing.length ? `<p class="hp-cap">Thiếu dữ liệu: ${esc(p.missing.join('; '))}.</p>` : '';
  box.innerHTML = `<div class="hp-top"><div>${head}</div>${p.cur ? `<span class="hp-st">Còn ${9 - p.cur} kỳ</span>` : ''}</div>` +
    (p.hasGrades ? `<div class="hp-bar" role="meter" aria-label="Tín chỉ tích luỹ" aria-valuemin="0" aria-valuemax="${min}" aria-valuenow="${p.earned}"><i style="width:${Math.min(100, (p.earned / min) * 100)}%"></i></div>` : '') +
    `<p class="hp-cap">${esc(cap)}</p>${lv}${facts}${miss}` +
    '<div class="h-more" style="text-align:left"><button class="ghost" type="button" data-pg-go>Mở ĐK tốt nghiệp</button></div>';
  box.querySelector('[data-pg-go]').onclick = (e) => { e.stopPropagation(); go('grad'); };
}

async function foot() {
  const tr = await D.truong(), ten = tr?.values?.ten_truong, el = $('home-src');
  if (el && ten) el.textContent = `Dữ liệu đọc từ cổng sinh viên, Teams và mail của trường. Không phải trang chính thức của ${ten}.`;
}

bloc(); clockMirror(); lists(); prog(); foot();
D.today().then((t) => { TD = t; work(); });
exData.then((x) => { EXD = x?.EX ?? null; events(EXD); schol(x?.XSCH ?? null); work(); }).catch(() => { events(null); schol(null); });
setInterval(lists, 5 * 60000);
