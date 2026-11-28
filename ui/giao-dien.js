// Áp cài đặt giao diện (GET /api/settings/giao-dien, /truong): thứ tự + ẩn khối trang chủ, bật/tắt khối đại học, logo trường, ngôn ngữ (i18n.js);
// thêm vào Cài đặt: Khối trang chủ (kéo đổi thứ tự), Discipline Alarm (mốc báo thức), Khoá API (dán / xoá, hiện dạng che), Dữ liệu trên máy.
// Máy chủ chưa có đường nào thì mục đó hiện "Đang chờ máy chủ"; mọi luật kiểm ở máy chủ, trang chỉ hiện lỗi trả về.
import * as I18N from './i18n.js';
import * as D from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BLOCKS = [['dung-gio', 'Đúng giờ và dậy', '.h-p6'], ['hoi-ai', 'Hỏi nhanh AI', '.h-ai'], ['chao', 'Lời chào và lối tắt', '.h-welcome-1']];
const UNI = ['.grp[data-g="extra"]', '#t-grad', '#t-sem', '#t-pe'];   // khối đại học: ngoại khoá, ĐK tốt nghiệp, chương trình học (+ GDTC thuộc chương trình)
const THU = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
let gd = null, tr = null;

const getJ = async (u) => { try { const r = await fetch(u, { cache: 'no-store' }); return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) }; } catch { return { ok: false, status: 0, j: {} }; } };
const sendJ = async (method, u, body) => { try { const r = await fetch(u, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }); return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) }; } catch { return { ok: false, status: 0, j: {} }; } };

// ---------- áp lên trang ----------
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

// ---------- Cài đặt: các mục thêm ----------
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

let alarms = null;
async function renderAlarm(note = '') {
  const s = section('set-alarm', 'Discipline Alarm'); if (!s) return;
  const [a, w] = await Promise.all([getJ('/api/wake/alarms'), getJ('/api/phone/wake')]);
  const khung = w.ok && w.j.window ? `Khung dậy sáng ${esc(String(w.j.window.date).slice(8, 10))}/${esc(String(w.j.window.date).slice(5, 7))}: ${esc(w.j.window.min_wake.slice(11, 16))}–${esc(w.j.window.max_wake.slice(11, 16))}.` : '';
  if (!a.ok) { bodyOf(s).innerHTML = `<p>${khung}</p>` + D.waitHTML('Máy chủ chưa có đường mốc báo thức (/api/wake/alarms).', 'Đang chờ máy chủ'); return; }
  alarms = alarms ?? (a.j.bao_thuc ?? []).map((x) => ({ ...x }));
  bodyOf(s).innerHTML = `<p>Đặt mốc gọi dậy như báo thức điện thoại (giờ, các thứ, bật/tắt). ${khung} Mốc đặt = giờ dậy muộn nhất (khung 06:00/07:00/08:00 chỉ là gợi ý khi chưa đặt). Trong khung đêm (giờ ngủ → 06:00) chỉ đổi sớm hơn; đặt muộn hơn sau 06:00, áp từ đêm sau. Tối đa ${esc(a.j.toi_da_moc ?? '–')} mốc.</p>` +
    '<ul class="gd-alarms">' + alarms.map((x, i) => `<li data-i="${i}"><input type="time" data-f="gio" value="${esc(x.gio)}" aria-label="Giờ mốc ${i + 1}">` +
      `<span class="gd-days">${THU.map((t, d) => `<label><input type="checkbox" data-d="${d}"${(x.thu ?? []).includes(d) ? ' checked' : ''}>${t}</label>`).join('')}</span>` +
      `<label><input type="checkbox" data-f="bat"${x.bat !== false ? ' checked' : ''}> Bật</label><button class="btn ghost" type="button" data-rm="${i}">Xoá mốc</button></li>`).join('') + '</ul>' +
    '<div class="actions"><button class="btn ghost" type="button" id="al-add">+ Thêm mốc</button><button class="btn" type="button" id="al-save">Lưu mốc</button></div>';
  sayIn(s, note);
  const read = () => { s.querySelectorAll('.gd-alarms li').forEach((li) => { const x = alarms[Number(li.dataset.i)];
    x.gio = li.querySelector('[data-f=gio]').value; x.bat = li.querySelector('[data-f=bat]').checked; x.thu = [...li.querySelectorAll('[data-d]')].filter((c) => c.checked).map((c) => Number(c.dataset.d)); }); };
  s.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { read(); alarms.splice(Number(b.dataset.rm), 1); renderAlarm('Chưa lưu: bấm Lưu mốc.'); });
  $('al-add').onclick = () => { read(); alarms.push({ gio: '05:30', thu: [1, 2, 3, 4, 5], bat: true }); renderAlarm('Chưa lưu: bấm Lưu mốc.'); };
  $('al-save').onclick = async () => {
    read();
    const r = await sendJ('POST', '/api/wake/alarms', { bao_thuc: alarms });
    if (r.ok) { alarms = null; renderAlarm('Đã lưu mốc báo thức.'); return; }
    const e = r.j.error;
    sayIn(s, e === 'trong_khung_dem_chi_som_hon' ? (r.j.ly_do || 'Trong khung đêm chỉ được đặt sớm hơn.') + ` (sáng ${r.j.ngay}: đang ${r.j.hien_tai}, muốn ${r.j.muon})`
      : e === 'som_hon_khung_an_toan' ? `Mốc ${r.j.moc} (${r.j.gio}) sớm quá: cần ngủ ít nhất ${r.j.toi_thieu_ngu_gio} giờ.` : 'Chưa lưu được: ' + (e || r.status));
  };
}

// C3: khoá API Connect (GET /api/connect, POST/DELETE /api/connect/<id>); máy chủ chỉ trả dạng che, khoá lưu Credential Manager (DPAPI).
const KEY_NAME = { 'free-api': 'API miễn phí (Gemini)', 'web-search': 'Tìm web', 'google-routes': 'Google Routes (thời gian đi)', openrouteservice: 'OpenRouteService (dự phòng)' };
async function renderKeys(note = '') {
  const s = section('set-keys', 'Khoá API'); if (!s) return;
  const t = await getJ('/api/connect');
  if (!t.ok) { bodyOf(s).innerHTML = D.waitHTML('Máy chủ chưa có đường khoá API Connect (/api/connect).', 'Đang chờ máy chủ'); return; }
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

// C4: dung lượng dữ liệu trên máy (GET /api/dung-luong), sao lưu (POST …/sao-luu) và dọn bản sao lưu cũ (POST …/don) — cả hai cần bấm Xác nhận.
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

loadAll(); renderAlarm(); renderKeys(); renderData();
