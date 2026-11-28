// Tab Thời khoá biểu: lịch thi, 3 ô số liệu, lịch tuần lưới giờ, tờ lịch ngày, lịch tháng; tính bằng lõi time / exam / walk.
// Dữ liệu thật qua data.js (chỉ GET): buổi học /api/events, thi (/api/events + fami), hạn /api/phone/today, ngoại khoá đã đăng ký (ctsv.mine).
// Đi tắt: máy chủ chỉ dựng buổi học từ hôm nay trở đi và chưa lọc theo "Tuần học" (chưa biết ngày đầu học kỳ) — tuần đã qua trống, tuần học hiện ở ghi chú khối.
import * as T from './lib/time/index.js';
import * as X from './lib/exam/index.js';
import * as K from './lib/walk/index.js';
import * as S from './lib/selfstudy/index.js';
import * as F from './lib/fitness/index.js';
import * as D from './data.js';

const NOW = new Date();
const NOW_MS = NOW.getTime();
const TODAY = T.dayOfInstant(NOW);
const DOW = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const HAN_LOAI = { viec: 'Việc của bạn', ctsv: 'Ngoại khoá · CTSV', hoc_bong: 'Học bổng', mooc: 'MOOC', hoc_phi: 'Học phí' };

let SAMPLE = [];          // tên giữ để ít sửa phần vẽ: giờ là sự kiện THẬT đã quy về hình dạng cũ
let STEPS_BY_DAY = {}, STEPS_TODAY = null;
let LOAD = { ok: false, at: null, note: '' };
let WEEK1 = null;
let TUAN = null;   // /api/events .tuan: {trang_thai: 'ehust' | 'chua_doc_duoc_ehust', tuan_1}   // thứ Hai tuần 1 (Cài đặt › Học kỳ); chưa đặt thì không đánh số / lọc tuần
const weekNo = (d) => Math.floor((Date.parse(`${mondayOf(d)}T00:00:00Z`) - Date.parse(`${WEEK1}T00:00:00Z`)) / (7 * 864e5)) + 1;
const at = (d, hm) => `${d}T${hm}:00+07:00`;

// Ghi đè NGHỈ / DỜI do máy chủ áp sẵn trong /api/events (lớp phủ, dữ liệu trường không đổi): chỉ đổi sang khuôn nhãn cũ của trang.
const ovOf = (e) => ({ ...(e.cancelled ? { cancelled: { ly_do: e.cancelled.reason || 'không ghi lý do' } } : {}),
  ...(e.moved ? { moved: { tu: e.moved.from, ly_do: e.moved.reason || '' } } : {}) });
async function loadData() {
  const from = T.addDays(mondayOf(TODAY), -7), to = T.addDays(TODAY, 120);
  const [ev, L, td, cw, fit, fz, hk] = await Promise.all([D.events(at(from, '00:00'), at(to, '23:59')), D.school(), D.today(), D.classesWeek(), D.kho('fitness'), D.fitnessToday(), D.hocKy()]);
  WEEK1 = null;   // máy chủ lọc tuần theo eHUST (tuan_nguon); không đánh số tuần ở trang
  const hp = L?.hoc_phan ?? {};
  const tenMon = (code) => hp[code]?.ten ?? '';
  // Hình thức Offline/Online theo cột 3 bảng qldt ("Offline", dòng 1), khoá theo mã + loại.
  const hinhThuc = {};
  for (const r of L?.tkb?.rows ?? []) {
    const h = String(r[1] ?? '').match(/-\s*([A-Z]{2,4}\d{3,4}[A-Z]?)\s*\(([^)]+)\)/);
    if (h) hinhThuc[`${h[1]}|${h[2]}`] = /^online/i.test(String(r[2] ?? '')) ? 'online' : /^offline/i.test(String(r[2] ?? '')) ? 'truc_tiep' : '';
  }
  const tuanOf = {};
  for (const b of cw?.buoi ?? []) tuanOf[`${b.mon}|${b.loai}|${T.weekday(b.bat_dau.slice(0, 10))}|${b.bat_dau.slice(11, 16)}`] = b.tuan;
  const out = [];
  for (const e of ev?.items ?? []) {
    const place = e.place?.name ?? '';
    if (e.kind === 'hoc') {
      const m = String(e.title).match(/^(\S+)\s*\(([^)]+)\)/) || [null, e.title, ''];
      const tuan = tuanOf[`${m[1]}|${m[2]}|${T.weekday(e.start.slice(0, 10))}|${e.start.slice(11, 16)}`];
      out.push({ kind: 'Class', title: [m[1], tenMon(m[1]) || m[1], m[2]].filter(Boolean).join(' · '), start: e.start, end: e.end, location: place,
        attend: hinhThuc[`${m[1]}|${m[2]}`] || undefined, notes: m[1] + (tuan ? ` · Tuần ${tuan}` : '') + (e.tuan_xac_minh === false ? ' · chưa xác minh tuần' : ''),
        unverified: e.tuan_xac_minh === false, id: e.id, ...ovOf(e) });
    } else if (e.kind === 'thi') {
      out.push({ kind: 'Exam', title: `Thi: ${String(e.title).replace(/^Thi\s*/, '')}`, notes: '', start: e.start, end: e.end, location: place });
    } else {
      out.push({ kind: 'Event', title: e.title, start: e.start, end: e.end, location: place, notes: e.source === 'tro_ly' ? 'Bạn thêm qua Trợ lý' : '', id: e.id, ...ovOf(e) });
    }
  }
  for (const x of L?.fami?.exams ?? []) {
    const k = D.kipHm(x.kip); if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(x.ngay ?? '')) continue;
    if (out.some((e) => e.kind === 'Exam' && e.start.slice(0, 10) === x.ngay && e.title.includes(x.ma_hp))) continue;
    out.push({ kind: 'Exam', title: `Thi: ${x.ten_hp || x.ma_hp}`, notes: `${x.ma_hp} · ${x.loai === 'GK' ? 'giữa kỳ' : x.loai === 'CK' ? 'cuối kỳ' : x.loai ?? ''}`,
      start: at(x.ngay, k[0]), end: at(x.ngay, k[1]), location: x.phong ?? '' });
  }
  for (const h of td?.han ?? []) out.push({ kind: 'Deadline', title: h.title, start: h.due, dlKind: HAN_LOAI[h.nguon] ?? h.nguon, xk: h.nguon === 'ctsv' ? 1 : 0 });
  for (const a of L?.ctsv?.mine ?? []) {
    const s = D.vnIso(a.start), e = D.vnIso(a.end);
    if (!s || s.slice(0, 10) < from || s.slice(0, 10) > to) continue;
    out.push({ kind: 'Event', title: a.name, start: s, end: e && e > s ? e : null, location: a.place ?? '', notes: 'Ngoại khoá · Đã đăng ký', xk: 1 });
  }
  SAMPLE = out;
  for (const [d, v] of Object.entries(fit?.days ?? {})) { const n = F.stepsToday([v?.app, v?.tay]); if (n != null) STEPS_BY_DAY[d] = n; }
  STEPS_TODAY = fz?.buoc ?? null;
  TUAN = ev?.tuan ?? null;
  LOAD = { ok: !!(ev || L), at: L?.at ?? null,
    note: !ev && !L ? 'Chưa đọc được máy chủ LifeAOS (/api/events, kho trường).' : !L ? 'Chưa có bản đọc trang trường (kho school-latest).' : '' };
}

// ---- tiện ích (cùng tên với bản cũ để dễ đối chiếu) ----
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnHM = (iso) => (iso && iso.length > 10 ? T.minToHm(T.minuteOfDay(new Date(iso))) : '');
const evDay = (e) => e.start.slice(0, 10);
const isLong = (e) => !e.start.includes('T') && e.end && e.end.slice(0, 10) !== e.start.slice(0, 10);
const endMs = (e) => Date.parse(e.end && e.end.includes('T') ? e.end : e.start.includes('T') ? e.start : `${e.start}T23:59:00+07:00`);
const dd = (x) => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
const mondayOf = (d) => T.addDays(d, -T.weekday(d));
const nf = (n) => Number(n).toLocaleString('vi-VN');

let calSel = TODAY;
let calMon = mondayOf(TODAY);
let calMonth = TODAY.slice(0, 7);

function evInfo(e, now) {
  const dl = e.kind === 'Deadline';
  // Buổi NGHỈ / DỜI: nhãn "❌ NGHỈ (lý do)" / "↪ DỜI" đứng đầu tên, khối mờ gạch chéo (lớp .nghi).
  const ov = e.cancelled ? `❌ NGHỈ (${e.cancelled.ly_do}) · ` : e.moved ? `↪ DỜI${e.moved.ly_do ? ` (${e.moved.ly_do})` : ''} · ` : '';
  const parts = e.title.split(' · ');
  const online = !dl && (e.attend ? e.attend === 'online' : /^online/i.test(e.location || ''));
  const ex = e.kind === 'Exam';
  return {
    dl, online,
    cls: (ex ? 'ex' : dl ? (e.xk ? 'dl xk' : 'dl') : e.xk ? (e.maybe ? 'xk maybe' : 'xk') : online ? 'on' : 'off') + (e.cancelled ? ' nghi' : ''),
    past: endMs(e) < now,
    name: dl ? e.title : ov + (parts.length >= 3 ? `${parts[1]} · ${parts[2]}` : e.title),
    short: dl ? e.title : ov + (parts[1] || e.title) + (parts[2] ? ` ${parts[2]}` : ''),
  };
}
const calEvents = () => SAMPLE;

function dayEvents(d) {
  const evs = calEvents().filter((e) => evDay(e) === d && !isLong(e)).sort((a, b) => a.start.localeCompare(b.start));
  return { dls: evs.filter((e) => e.kind === 'Deadline'), sch: evs.filter((e) => e.kind !== 'Deadline') };
}
function dayLi(e, dl, now) {
  const x = evInfo(e, now), room = e.location && !/^online/i.test(e.location) ? e.location : '';
  const where = e.attend === 'truc_tiep' ? '🏫 Trực tiếp' + (room ? ` · ${room}` : '') : e.attend === 'online' ? '💻 Online' : x.online ? 'Online' : room;
  const t = e.start.includes('T') ? vnHM(e.start) + (!dl && e.end ? `–${vnHM(e.end)}` : '') : 'Cả ngày';
  return `<li class="${x.past ? 'past ' : ''}${e.cancelled ? 'nghi ' : ''}${e.unverified ? 'unv ' : ''}${e.kind === 'Exam' ? 'ex' : ''}"><time>${dl ? 'Hạn ' : ''}${t}</time>${esc(dl ? x.short : x.name)}` +
    (dl && e.dlKind ? `<small>${esc(e.dlKind)}${e.course ? ` · ${esc(e.course)}` : ''}</small>` : where ? `<small>${esc(where)}</small>` : '') +
    (e.unverified ? '<small class="unv-tag">Chưa xác minh tuần (chưa đọc được tuần học từ eHUST)</small>' : '') + '</li>';
}

// ---- lịch thi đầu tab (bản cũ: #cal-exams từ bảng trạng thái thi của trường; ở đây từ sự kiện Exam qua lõi exam) ----
function renderExams() {
  const leftTxt = (m) => (m < 0 ? 'quá hạn' : m >= 2880 ? `còn ${Math.floor(m / 1440)} ngày` : m >= 120 ? `còn ${Math.floor(m / 60)} giờ` : `còn ${m} phút`);
  const rows = calEvents().filter((e) => e.kind === 'Exam' && endMs(e) >= NOW_MS).sort((a, b) => a.start.localeCompare(b.start));
  if (!rows.length) { $('cal-exams').innerHTML = `<h2 class="exhead">Lịch thi</h2><p class="dc-empty">${LOAD.ok ? 'Chưa có lịch thi sắp tới trong dữ liệu đã đọc.' : D.WAIT}</p>`; return; }
  const li = (e) => {
    const d = evDay(e);
    return `<li class="exam"><span class="exmark" aria-hidden="true">Thi</span><div><span class="tname">Thi: ${esc(X.examName(e))}</span>` +
      `<small>${esc(X.examCode(e))} · ${DOW[T.weekday(d)]} ${dd(d)} · ${vnHM(e.start)}${e.location ? ` · phòng ${esc(e.location)}` : ''}</small>${e.notes && e.notes.includes(' · ') ? `<small>${esc(e.notes.split(' · ').slice(1).join(' · '))}</small>` : ''}</div>` +
      `<span class="h">${leftTxt(Math.round((Date.parse(e.start) - NOW_MS) / 60000))}</span></li>`;
  };
  $('cal-exams').innerHTML = `<h2 class="exhead">Lịch thi</h2><ul class="tasks dls exams">${rows.map(li).join('')}</ul>`;
}

function renderCalStats() {
  const now = NOW_MS, from = calMon, to = T.addDays(calMon, 6), in7 = T.addDays(TODAY, 7);
  const ALL = calEvents();
  const cls = ALL.filter((e) => e.kind === 'Class' && !e.cancelled && evDay(e) >= from && evDay(e) <= to);
  const left = cls.filter((e) => endMs(e) >= now).length;
  const live = cls.filter((e) => e.attend === 'truc_tiep').length;
  const dls = ALL.filter((e) => e.kind === 'Deadline' && Date.parse(e.start) >= now && evDay(e) <= in7).sort((a, b) => a.start.localeCompare(b.start));
  const ex = ALL.filter((e) => e.kind === 'Exam' && endMs(e) >= now).sort((a, b) => a.start.localeCompare(b.start))[0];
  const exDays = ex ? Math.round((Date.parse(`${evDay(ex)}T00:00:00Z`) - Date.parse(`${TODAY}T00:00:00Z`)) / 864e5) : null;
  $('cal-stats').innerHTML =
    `<div class="stat"><span>Buổi học trong tuần đang xem</span><strong>${cls.length}</strong><em>` +
      (from <= TODAY && TODAY <= to ? `còn ${left} buổi` : `${dd(from)} – ${dd(to)}`) + (live ? ` · ${live} buổi trực tiếp` : '') + '</em></div>' +
    `<div class="stat"><span>Hạn trong 7 ngày tới</span><strong${dls.length ? ' class="red"' : ''}>${dls.length}</strong><em>` +
      (dls.length ? `${esc(evInfo(dls[0], now).short)} · ${dd(evDay(dls[0]))}` : 'không có hạn nào') + '</em></div>' +
    `<div class="stat"><span>Lịch thi gần nhất</span><strong${ex && exDays <= 7 ? ' class="red"' : ''}>` +
      (ex ? (exDays === 0 ? 'Hôm nay' : `${exDays} ngày`) : '–') + `</strong><em>${ex ? `${esc(evInfo(ex, now).short)} · ${dd(evDay(ex))} ${vnHM(ex.start)}` : 'chưa có lịch thi'}</em></div>`;
}

function renderWeek() {
  const from = calMon, to = T.addDays(calMon, 6);
  const wk = WEEK1 ? weekNo(from) : null;
  $('cal-wk').innerHTML = (wk != null ? (wk >= 1 ? `Tuần ${wk}` : 'Trước kỳ học') : from <= TODAY && TODAY <= to ? 'Tuần này' : to < TODAY ? 'Tuần đã qua' : 'Tuần tới') + ` <small>${dd(from)} – ${dd(to)}/${to.slice(0, 4)}</small>`;
  const now = NOW_MS;
  const evs = calEvents().filter((e) => (e.end || e.start).slice(0, 10) >= from && e.start.slice(0, 10) <= to);
  const days = Array.from({ length: 7 }, (_, i) => ({ date: T.addDays(calMon, i), items: [] }));
  for (const e of evs) { if (isLong(e)) continue; const d = days.find((x) => x.date === evDay(e)); if (d) d.items.push(e); }
  const mins = (s) => (s && s.includes('T') ? T.hmToMin(vnHM(s)) : null);
  let h0 = 6, h1 = 24;
  for (const d of days) for (const e of d.items) {
    const a = mins(e.start); if (a == null) continue;
    const b = Math.max(mins(e.end) ?? a + 30, a + 30);
    h0 = Math.min(h0, Math.floor(a / 60)); h1 = Math.max(h1, Math.ceil(b / 60));
  }
  h1 = Math.min(24, h1);
  const HR = 52, H = (h1 - h0) * HR + 34, y = (m) => ((m - h0 * 60) / 60) * HR;
  const nowMin = T.minuteOfDay(NOW);
  let html = !LOAD.ok ? D.waitHTML(LOAD.note || 'Chưa có lịch học.') : from < TODAY ? '<p class="cal-sync">Buổi học của những ngày đã qua chưa được lưu lại; lưới chỉ hiện từ hôm nay trở đi.</p>' : '';
  if (TUAN?.trang_thai === 'chua_doc_duoc_ehust') html += '<p class="cal-sync">Chưa đọc được tuần học từ eHUST — chưa lọc theo tuần.</p>';
  html += evs.filter(isLong).map((e) => `<div class="banner">${esc(e.title)}${e.notes ? ` · ${esc(e.notes)}` : ''}</div>`).join('');
  html += `<div class="wgrid-wrap"><div class="wgrid" style="--h:${H}px"><div class="wg-corner"></div>`;
  html += days.map((d, i) => {
    const allday = d.items.filter((e) => mins(e.start) == null && e.kind !== 'Deadline');
    return `<button class="wg-head${d.date === TODAY ? ' today' : ''}${d.date === calSel ? ' sel' : ''}" data-d="${d.date}" aria-pressed="${d.date === calSel}">` +
      `<b>${DOW[i]}${d.date === TODAY ? ' · Hôm nay' : ''}</b><span>${dd(d.date)}</span>` +
      allday.map((e) => `<em>${esc(evInfo(e, now).short)}</em>`).join('') + '</button>';
  }).join('');
  html += `<div class="wg-axis">${Array.from({ length: h1 - h0 }, (_, k) => `<i style="top:${k * HR}px">${String(h0 + k).padStart(2, '0')}:00</i>`).join('')}</div>`;
  html += days.map((d) => {
    const timed = d.items.filter((e) => mins(e.start) != null && e.kind !== 'Deadline').sort((a, b) => a.start.localeCompare(b.start));
    const laneEnd = [], lanes = timed.map((e) => {
      const a = mins(e.start); let k = laneEnd.findIndex((t) => t <= a); if (k < 0) k = laneEnd.length;
      laneEnd[k] = Math.max(mins(e.end) ?? a + 30, a + 30); return k;
    });
    const n = Math.max(1, laneEnd.length);
    let col = timed.map((e, j) => {
      const x = evInfo(e, now), a = mins(e.start), b = Math.max(mins(e.end) ?? a + 30, a + 30), h = Math.max(22, y(b) - y(a) - 2);
      const room = e.location && !/^online/i.test(e.location) ? ` · ${esc(e.location)}` : '';
      const md = '<span class="md">' + (e.xk ? (e.maybe ? 'Chưa đăng ký' : 'Đã đăng ký') + room : e.attend === 'truc_tiep' ? '🏫 Trực tiếp' + room : e.attend === 'online' ? '💻 Online'
        : x.online ? 'Online' : esc(e.location || 'Offline')) + '</span>';
      const gv = (e.notes || '').match(/GV ([^·]+)/);
      return `<div class="ev wev ${x.cls}${x.past ? ' past' : ''}${e.unverified ? ' unv' : ''}" title="${esc(x.name)}${e.unverified ? ' — chưa xác minh tuần' : ''}" style="top:${y(a)}px;height:${h}px;left:calc(${lanes[j]} * 100% / ${n});width:calc(100% / ${n} - 4px)">` +
        `<time>${vnHM(e.start)}${e.end ? `–${vnHM(e.end)}` : ''}</time><b>${esc(x.name)}</b>${h >= 60 ? md : ''}${h >= 90 && gv ? `<small>${esc(gv[1].trim())}</small>` : ''}</div>`;
    }).join('');
    col += d.items.filter((e) => e.kind === 'Deadline').map((e) => {
      const m = mins(e.start) ?? h1 * 60 - 1, x = evInfo(e, now);
      return `<div class="wdl${e.xk ? ' xk' : ''}${x.past ? ' past' : ''}" style="top:${y(Math.min(Math.max(m, h0 * 60), h1 * 60 - 1))}px" title="${esc(x.name)}"><span>Hạn ${vnHM(e.start) || 'cả ngày'} · ${esc(x.short)}</span></div>`;
    }).join('');
    if (d.date === TODAY && nowMin >= h0 * 60 && nowMin <= h1 * 60) col += `<div class="wnow" style="top:${y(nowMin)}px"></div>`;
    return `<div class="wg-col day${d.date === TODAY ? ' today' : ''}${d.date === calSel ? ' sel' : ''}" data-d="${d.date}">${col}</div>`;
  }).join('');
  html += '</div></div>';
  const body = $('cal-body');
  body.innerHTML = html;
  body.querySelectorAll('[data-d]').forEach((c) => {
    c.onclick = () => selectDay(c.dataset.d, 'week');
    c.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectDay(c.dataset.d, 'week'); } };
  });
}

function walkDayHTML() {
  // Mục tiêu theo lõi walk (tuần có thi → mục tiêu tuần thi), khung đi = khoảng trống đầu tiên đủ phút đi.
  const exams = calEvents().filter((e) => e.kind === 'Exam').map((e) => e.start);
  const target = K.targetFor(TODAY, STEPS_BY_DAY, exams);
  const sl = K.slot(calEvents().filter((e) => !e.cancelled), TODAY, Math.ceil(target / K.DEFAULT_WALK.steps_per_min));
  const examWeek = target === K.DEFAULT_WALK.exam_week_target_steps;
  const when = sl.indoor ? 'Đi trong nhà' : `Đi lúc ${vnHM(sl.start)}–${vnHM(sl.end)}`;
  const pct = STEPS_TODAY == null ? 0 : Math.min(100, Math.round((STEPS_TODAY / Math.max(1, target)) * 100));
  return `<section class="dc-walk"><h3>🚶 Mục tiêu đi bộ <span>${nf(target)} bước${examWeek ? ' · tuần thi' : ''}</span></h3>` +
    `<div class="wbar"><i style="width:${pct}%"></i></div>` +
    `<p>${STEPS_TODAY == null ? 'Chưa có số bước hôm nay' : `Đã đi ${nf(STEPS_TODAY)} bước`} · ${esc(when)}</p><button class="ghost" id="dc-walk-go">Xem bước chạy</button></section>`;
}

function renderDayCard() {
  const el = $('cal-daycard'), d = calSel, now = NOW_MS;
  const { dls, sch: sch0 } = dayEvents(d);
  const li = (e, dl) => dayLi(e, dl, now);
  const exams = sch0.filter((e) => e.kind === 'Exam'), sch = sch0.filter((e) => e.kind !== 'Exam');
  el.innerHTML = `<div class="bloc${d === TODAY ? ' is-today' : ''}"><span class="bloc-dow">${DOW[T.weekday(d)]}${d === TODAY ? ' · Hôm nay' : ''}</span>` +
    `<span class="bloc-n">${Number(d.slice(8, 10))}</span><span class="bloc-m">Tháng ${Number(d.slice(5, 7))} · ${d.slice(0, 4)}</span></div>` +
    (d !== TODAY ? '<button class="ghost dc-back" id="dc-today">Về hôm nay</button>' : '') +
    (exams.length ? `<ul class="dc-list dc-exams">${exams.map((e) => li(e, false)).join('')}</ul>` : '') +
    (d === TODAY ? walkDayHTML() : '') +
    `<section class="dc-sec"><h3>Hạn trong ngày <span>${dls.length}</span></h3>` +
      (dls.length ? `<ul class="dc-list dl">${dls.map((e) => li(e, true)).join('')}</ul>` : '<p class="dc-empty">Không có hạn nào.</p>') + '</section>' +
    `<section class="dc-sec"><h3>Lịch trong ngày <span>${sch.length}</span></h3>` +
      (sch.length ? `<ul class="dc-list">${sch.map((e) => li(e, false)).join('')}</ul>` : '<p class="dc-empty">Không có buổi học hay sự kiện.</p>') + '</section>';
  const b = $('dc-today'); if (b) b.onclick = () => selectDay(TODAY);
  cancelUi(el, sch);
  // Bản cũ: goTo('extra:run'). Bản mới dùng lại nút "Fitness" của nhóm Ngoại khoá (extra.js lo chuyển tab con), không sửa extra.js.
  const g = $('dc-walk-go'); if (g) g.onclick = (ev) => { ev.stopPropagation(); document.querySelector('[data-go="extra:run"]')?.click(); };
}

// Sửa lịch qua lớp ghi đè của máy chủ (dữ liệu trường không đổi): NGHỈ (/api/events/cancel), DỜI giờ / phòng (/api/events/move, chỉ buổi trường),
// Gỡ nghỉ / dời (/api/events/uncancel). Lý do bắt buộc; luật kiểm ở máy chủ, trang chỉ hiện lỗi trả về.
const isoLocal = (v) => (v && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? v + ':00+07:00' : null);
let editMsg = '';   // lời báo sau khi ghi; vẽ lại tờ lịch xong mới hiện
function cancelUi(el, sch) {
  const can = sch.filter((e) => e.id && !e.cancelled && endMs(e) >= NOW_MS);
  const ov = sch.filter((e) => e.id && (e.cancelled || e.moved));
  if (!can.length && !ov.length) return;
  const sec = document.createElement('section'); sec.className = 'dc-sec dc-cancel';
  let h = '<h3>Sửa lịch</h3>';
  if (can.length) h += '<div class="wform"><label>Buổi<select id="dc-c-id">' +
    can.map((e) => `<option value="${esc(e.id)}" data-truong="${String(e.id).startsWith('truong:') ? 1 : 0}" data-s="${esc(e.start.slice(0, 16))}">${vnHM(e.start)} ${esc(evInfo(e, NOW_MS).short)}</option>`).join('') + '</select></label>' +
    '<label>Lý do<input id="dc-c-why" maxlength="300" placeholder="vd: GV báo nghỉ, lớp dời sang chiều"></label>' +
    '<label>Nguồn / đã báo ai<input id="dc-c-bao" maxlength="120" placeholder="vd: Teams lớp, lớp trưởng"></label></div>' +
    '<div class="wform dc-move"><label>Giờ mới (để dời)<input type="datetime-local" id="dc-m-start"></label><label>Kết thúc mới<input type="datetime-local" id="dc-m-end"></label>' +
    '<label>Phòng mới<input id="dc-m-room" maxlength="60" placeholder="không đổi thì để trống"></label></div>' +
    '<div class="row"><button class="ghost" id="dc-c-go">Đánh dấu nghỉ</button> <button class="ghost" id="dc-m-go">Dời buổi</button></div>';
  if (ov.length) h += '<ul class="dc-list dc-ov">' + ov.map((e) => `<li><time>${vnHM(e.start)}</time>${esc(evInfo(e, NOW_MS).short)}` +
    `<button class="link" data-un="${esc(e.id)}">Gỡ ${e.cancelled ? 'nghỉ' : 'dời'}</button></li>`).join('') + '</ul>';
  sec.innerHTML = h + `<p class="wnote" id="dc-c-msg" aria-live="polite">${esc(editMsg)}</p>`;
  editMsg = '';
  el.append(sec);
  const msg = $('dc-c-msg');
  const post = async (path, body, ok) => {
    msg.textContent = 'Đang ghi…';
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) { msg.textContent = j.msg || j.error || j.code || `Chưa ghi được (mã ${r.status}).`; return; }
      if (j.nhac) alert(j.nhac);
      editMsg = ok; await reload();
    } catch { msg.textContent = 'Không gọi được máy chủ LifeAOS.'; }
  };
  const sel = $('dc-c-id');
  if (sel) {
    const syncMove = () => { const o = sel.selectedOptions[0]; $('dc-m-go').disabled = o?.dataset.truong !== '1'; $('dc-m-go').title = o?.dataset.truong === '1' ? '' : 'Chỉ dời được buổi học của trường; lịch cá nhân sửa qua Trợ lý'; };
    sel.onchange = syncMove; syncMove();
    $('dc-c-go').onclick = () => {
      const body = { id: sel.value, reason: $('dc-c-why').value.trim() };
      if ($('dc-c-bao').value.trim()) body.da_bao = $('dc-c-bao').value.trim();
      post('/api/events/cancel', body, 'Đã đánh dấu nghỉ.');
    };
    $('dc-m-go').onclick = () => {
      const ns = isoLocal($('dc-m-start').value), ne = isoLocal($('dc-m-end').value), room = $('dc-m-room').value.trim();
      if (!ns && !room) { msg.textContent = 'Nhập giờ mới hoặc phòng mới.'; return; }
      const body = { id: sel.value, reason: $('dc-c-why').value.trim(), source: $('dc-c-bao').value.trim() };
      if (ns) body.newStart = ns; if (ne) body.newEnd = ne; if (room) body.newLocation = room;
      post('/api/events/move', body, 'Đã dời buổi.');
    };
  }
  sec.querySelectorAll('[data-un]').forEach((b) => { b.onclick = () => post('/api/events/uncancel', { id: b.dataset.un }, 'Đã gỡ.'); });
}
async function reload() {
  D.forget('/api/events');
  await loadData(); renderExams(); renderCal();
}

function renderMonth() {
  const [yy, mm] = calMonth.split('-').map(Number);
  $('cal-mtitle').innerHTML = `Tháng ${mm}/${yy}`;
  const first = `${calMonth}-01`, start = mondayOf(first);
  const lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate(), end = `${calMonth}-${String(lastDay).padStart(2, '0')}`;
  const weeks = Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / (7 * 864e5)) + 1;
  const now = NOW_MS, wkFrom = calMon, wkTo = T.addDays(calMon, 6);
  const ALL = calEvents(), longs = ALL.filter(isLong), byDay = {};
  for (const e of ALL) if (!isLong(e)) (byDay[evDay(e)] = byDay[evDay(e)] || []).push(e);
  let html = '<div class="mgrid">' + ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < weeks * 7; i++) {
    const d = T.addDays(start, i);
    const items = (byDay[d] || []).slice().sort((a, b) => (a.kind === 'Deadline') - (b.kind === 'Deadline') || a.start.localeCompare(b.start));
    const lg = longs.find((e) => e.start.slice(0, 10) <= d && e.end.slice(0, 10) >= d);
    const cls = ['mcell', d.slice(0, 7) !== calMonth ? 'out' : '', d === TODAY ? 'today' : '', d >= wkFrom && d <= wkTo ? 'inweek' : '', d === calSel ? 'sel' : '', lg ? 'long' : ''].filter(Boolean).join(' ');
    const shown = items.slice(0, 4).map((e) => {
      const x = evInfo(e, now);
      return `<div class="mi ${x.cls}${x.past ? ' past' : ''}" title="${esc(x.name)}">${x.dl ? '' : `<time>${vnHM(e.start)}</time>`}${esc(x.dl ? `Hạn: ${x.short}` : x.short)}</div>`;
    }).join('');
    const more = items.length > 4 ? `<span class="mmore">+${items.length - 4} mục</span>` : '';
    const cnt = items.length ? `<span class="cnt">${items.length} mục</span>` : '';
    const lgl = lg && (d === lg.start.slice(0, 10) || i % 7 === 0) ? `<i>${esc(lg.title.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s*\(.*\)$/, ''))}</i>` : '';
    html += `<button class="${cls}" data-d="${d}" aria-pressed="${d === calSel}"><span class="dn"><b>${Number(d.slice(8, 10))}</b>${lgl}</span>${shown}${more}${cnt}</button>`;
  }
  const box = $('cal-month');
  box.innerHTML = html + '</div>';
  box.querySelectorAll('.mcell').forEach((c) => (c.onclick = () => selectDay(c.dataset.d, 'month')));
}

function renderCal() {
  renderWeek(); renderMonth(); renderCalStats(); renderDayCard();
  $('cal-sync').textContent = LOAD.ok ? `Đọc trang trường lúc ${LOAD.at ? `${vnHM(LOAD.at)} ${dd(T.dayOfInstant(new Date(LOAD.at)))}` : '—'} ${TUAN?.trang_thai === 'ehust' ? ' · đã lọc theo tuần học (eHUST)' : ''}` : `${D.WAIT}: ${LOAD.note}`;
}
function selectDay(d, from) {
  calSel = d; calMon = mondayOf(d); calMonth = d.slice(0, 7);
  renderCal();
  if (from === 'month' && $('cal-wk').getBoundingClientRect().top < 0) $('cal-wk').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const shiftMonth = (k) => { let [yy, mm] = calMonth.split('-').map(Number); mm += k; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } calMonth = `${yy}-${String(mm).padStart(2, '0')}`; renderCal(); };

// ---- Kế hoạch tự học · xuất lịch (lõi ui/lib/selfstudy) ----
// Giờ tự học / tuần = số cuối chuỗi khối lượng "4(3-0-2-8)" của học phần (kho trường), chỉ môn có tín chỉ.
// Đi tắt: chưa biết ngày kết thúc học kỳ nên lịch lặp PLAN_WEEKS tuần; chưa tránh ngày Rest / hoạt động đã đăng ký; .xlsx chưa làm.
const PLAN_WEEKS = 4;
const hTxt = (m) => String(Math.round((m / 60) * 10) / 10).replace('.', ',');
// Kế hoạch tự học tính ở máy chủ (GET /api/study-plan?pct=, lõi selfstudy); trang chỉ vẽ và xuất .ics.
async function studyPlan() {
  const r = await fetch('/api/study-plan?pct=' + encodeURIComponent($('plan-pct').value), { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'máy chủ trả ' + r.status);
  return { p: j, from: j.tu_ngay, weeks: j.so_tuan, ok: j.co_du_lieu, notes: j.ghi_chu ?? [] };
}
async function planLoad() {
  const out = $('plan-out');
  try {
    const { p, from, weeks, ok, notes } = await studyPlan();
    if (!ok) { out.innerHTML = D.waitHTML('Chưa có danh sách học phần và khối lượng (kho trường).'); return; }
    let h = '<table class="plan-t"><tr><th>Môn</th><th>Khối lượng</th><th>Tự học / tuần</th><th>Mục tiêu</th><th>Đã xếp</th></tr>';
    for (const x of p.summary) h += `<tr><td>${esc(`${x.code} ${x.name}`)}</td><td>${esc(x.info)}</td><td>${hTxt(x.requiredMin)} giờ</td><td>${hTxt(x.targetMin)} giờ</td>` +
      `<td${x.placedMin < x.targetMin ? ' class="warn"' : ''}>${hTxt(x.placedMin)} giờ</td></tr>`;
    h += '</table>';
    if (p.missing.length) h += `<p class="warn">Không đủ giờ trống cho: ${p.missing.map((m) => `${esc(m.code)} (thiếu ${hTxt(m.minutes)} giờ)`).join(', ')}. Thử mục tiêu thấp hơn hoặc tự thêm giờ.</p>`;
    const byDay = {};
    for (const b of p.blocks) (byDay[b.weekday] = byDay[b.weekday] || []).push(esc(`${b.start}–${b.end} ${b.name}`));
    h += '<ul class="plan-week">' + Object.entries(byDay).map(([w, xs]) => `<li><b>${DOW[w]}:</b> ${xs.join(' · ')}</li>`).join('') + '</ul>';
    h += `<p class="cal-sync">Lặp hằng tuần từ ${dd(from)}/${from.slice(0, 4)}, ${weeks} tuần. ${notes.map(esc).join(' ')}</p>`;
    out.innerHTML = h;
  } catch (e) { out.innerHTML = `<p>Chưa lập được: ${esc(e && e.message ? e.message : e)}</p>`; }
}
async function planIcs() {
  try {
    const { p, from, weeks } = await studyPlan();
    const ics = S.toIcs(p, { weekStart: from, weeks, stamp: NOW, calName: 'LifeAOS · Tự học' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    a.download = 'hoc-ky-uc.ics'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) { $('plan-out').innerHTML = `<p>Chưa xuất được: ${esc(e && e.message ? e.message : e)}</p>`; }
}

try {
  $('cal-prev').onclick = () => selectDay(T.addDays(calSel, -7));
  $('cal-next').onclick = () => selectDay(T.addDays(calSel, 7));
  $('cal-now').onclick = () => selectDay(TODAY);
  $('cal-mprev').onclick = () => shiftMonth(-1);
  $('cal-mnext').onclick = () => shiftMonth(1);
  $('cal-mnow').onclick = () => selectDay(TODAY);
  $('plan-go').onclick = planLoad;
  $('plan-ics').onclick = planIcs;
  renderCal();
  loadData().catch(() => {}).then(() => { try { renderExams(); renderCal(); } catch (e) { const err = $('cal-err'); err.hidden = false; err.textContent = `Lỗi khi dựng tab Thời khoá biểu: ${e?.message ?? e}`; } });
} catch (e) {
  const err = $('cal-err');
  err.hidden = false;
  err.textContent = `Lỗi khi dựng tab Thời khoá biểu: ${e && e.message ? e.message : e}`;
}
