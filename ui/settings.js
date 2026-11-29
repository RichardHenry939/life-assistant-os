import { show } from './nav.js';
import * as D from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

(() => {
  const dd = $('dd-help');
  if (!dd || $('t-set')) return;
  const b = document.createElement('button');
  b.className = 'tab'; b.setAttribute('role', 'tab'); b.id = 't-set';
  b.setAttribute('aria-selected', 'false'); b.setAttribute('aria-controls', 'p-set');
  b.innerHTML = '<svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg><span class="tl">Cài đặt</span>';
  dd.insertBefore(b, $('t-about'));
  b.addEventListener('click', (e) => { e.stopPropagation(); show('settings'); });
  const p = document.createElement('section');
  p.className = 'panel'; p.id = 'p-set'; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 't-set');
  p.innerHTML = `<header class="pg-head"><div class="pg-in"><span class="pg-kick">Trợ lý</span><h1>Cài đặt</h1>
    <p class="lead">Chỉnh mọi dịch vụ của LifeAOS ở đây, không cần sửa mã. Lưu trên máy này (thư mục data/settings của LifeAOS). Ô ghi <b>có hiệu lực ngay</b> thì dịch vụ dùng giá trị mới ở lượt kế; ô <b>chờ dịch vụ</b> đã lưu nhưng dịch vụ đó của LifeAOS chưa có.</p></div></header>
    <div class="wrap wide sem setp pg"><div class="set-grid"><nav class="set-toc" id="set-toc" aria-label="Các mục cài đặt"></nav><div class="set-main" id="set-main">
    <section class="gsec"><h2>Đăng nhập và nguồn tin</h2><p>Đăng nhập từng trang, thêm / bỏ tên miền nguồn tin: ở mục Nguồn tin.</p>
      <button class="btn ghost" type="button" id="set-go-src">Mở Nguồn tin</button> <span class="mt-note" id="set-go-msg" role="status"></span></section>
    <p class="mt-note" id="set-src" role="status">Đang đọc cài đặt…</p>
    <section class="gsec" id="ss-anh"><div class="sec-h"><h2>Ảnh</h2><span class="badge live">có hiệu lực ngay</span></div>
      <p>Logo, dòng tên trường và ảnh nền trang chủ. Chỉ nhận PNG, JPEG, WebP, tối đa 5 MB; lưu trong dữ liệu LifeAOS trên máy này. "Về mặc định" xoá ảnh bạn đã chọn.</p>
      <div id="set-anh"><p class="mt-note">Đang đọc…</p></div></section>
    <div id="set-list"></div>
    <section class="gsec"><h2>Không chỉnh ở đây (chốt an toàn)</h2><p>Mật khẩu và tự đăng nhập, MSSV, quyền chỉ đọc trang trường, và việc ngủ muộn / dậy muộn hơn (tắt khoá giờ ngủ) không có ô chỉnh.</p></section>
  </div></div></div>`;
  document.querySelector('main.main')?.appendChild(p);
  const st = document.createElement('style');
  st.textContent = `.setp .sf{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 14px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}
.setp .sf:first-of-type{border-top:0}.setp .sf label{font-size:14px;color:var(--ink)}.setp .sf small{display:block;color:var(--ink-3);font-size:12.5px}
.setp .sf .err{grid-column:1/-1;color:var(--red);font-size:13px;margin:0}.setp .sf.bad input,.setp .sf.bad select{border-color:var(--red)}
.setp input[type=number],.setp input[type=time],.setp input[type=date],.setp input[type=text],.setp select{font:inherit;font-size:14px;color:var(--ink);background:var(--sheet);border:1px solid var(--line);border-radius:var(--r-s);padding:5px 8px;max-width:100%}
.setp input[type=number]{width:96px}.setp input.wide{width:min(340px,100%)}.setp .unit{color:var(--ink-3);font-size:13px;margin-left:4px}
.setp .sf.lst{grid-template-columns:1fr}.setp .chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0}.setp .chip{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--line);border-radius:999px;padding:1px 4px 1px 10px;font-size:13px;background:var(--paper)}
.setp .chip button{border:0;background:none;color:var(--ink-3);cursor:pointer;font-size:15px;line-height:1;padding:2px 5px}.setp .chip button:hover{color:var(--red)}
.setp .addrow{display:flex;gap:6px;flex-wrap:wrap}.setp .addrow button{min-width:36px}
.setp .badge.wait{background:var(--amber-wash);color:var(--amber)}.setp .badge.live{background:var(--green-wash);color:var(--green)}
.setp .sec-h{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.setp .actions{display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap}
@media (max-width:640px){.setp .sf{grid-template-columns:1fr}.setp .sf>input[type=checkbox]{justify-self:start}}`;
  document.head.appendChild(st);
  $('set-go-src').addEventListener('click', (e) => {
    e.stopPropagation();
    const t = [...document.querySelectorAll('#dd-help .tab')].find((x) => /Nguồn tin/i.test(x.textContent));
    if (t) t.click(); else $('set-go-msg').textContent = 'Mục Nguồn tin chưa có ở bản này.';
  });
})();

function buildToc() {
  const toc = $('set-toc'), main = $('set-main'); if (!toc || !main) return;
  const secs = [...main.querySelectorAll('section.gsec')].filter((s) => s.querySelector('h2'));
  const html = secs.map((s, i) => { if (!s.id) s.id = `set-sec-${i}`; return `<button type="button" data-to="${s.id}">${esc(s.querySelector('h2').textContent)}</button>`; }).join('');
  if (toc.dataset.k !== html) { toc.dataset.k = html; toc.innerHTML = '<b>Mục</b>' + html; }
}
$('set-toc')?.addEventListener('click', (e) => { const b = e.target.closest('[data-to]'); if (b) $(b.dataset.to)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
if ($('set-main')) { new MutationObserver(buildToc).observe($('set-main'), { childList: true, subtree: true }); buildToc(); }

let data = null;
const vals = {};

function fieldHtml(svc, k, f, v) {
  const id = `sf-${svc}-${k}`, wait = f.cho ? ' <span class="badge wait">chờ dịch vụ</span>' : '';
  const hint = [f.def !== undefined && f.type !== 'list' ? `mặc định ${Array.isArray(f.def) ? f.def.join('–') : f.type === 'bool' ? (f.def ? 'bật' : 'tắt') : f.def === '' ? 'trống' : f.def}` : '',
    f.guard === 'earlier' ? 'chỉ chỉnh sớm hơn' : '', f.guard === 'add-only-night' ? 'đêm chỉ thêm' : '', f.guard === 'add-only' ? 'chỉ siết, không nới: chỉ thêm được, không bớt' : ''].filter(Boolean).join(' · ');
  const lab = `<label for="${id}">${esc(f.label)}${wait}<small>${esc(hint)}</small></label>`;
  let ctl = '';
  if (f.type === 'bool') ctl = `<input type="checkbox" id="${id}" data-s="${svc}" data-k="${k}"${v ? ' checked' : ''}>`;
  else if (f.type === 'choice') ctl = `<select id="${id}" data-s="${svc}" data-k="${k}">${f.options.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  else if (f.type === 'int' || f.type === 'number') ctl = `<span><input type="number" id="${id}" data-s="${svc}" data-k="${k}" value="${esc(v)}" min="${f.min ?? ''}" max="${f.max ?? ''}" step="${f.type === 'int' ? 1 : 0.5}"><span class="unit">${esc(f.unit ?? '')}</span></span>`;
  else if (f.type === 'time' || f.type === 'date') ctl = `<input type="${f.type}" id="${id}" data-s="${svc}" data-k="${k}" value="${esc(v)}"${f.min ? ` min="${f.min}"` : ''}${f.max ? ` max="${f.max}"` : ''}>`;
  else if (f.type === 'span') ctl = `<span><input type="time" id="${id}" data-s="${svc}" data-k="${k}" data-i="0" value="${esc(v[0])}" aria-label="${esc(f.label)} từ"> – <input type="time" data-s="${svc}" data-k="${k}" data-i="1" value="${esc(v[1])}" aria-label="${esc(f.label)} đến"></span>`;
  else if (f.type === 'list') {
    return `<div class="sf lst" data-f="${svc}.${k}">${lab}<div class="chips">${v.length ? v.map((x, i) => `<span class="chip">${esc(x)}${f.guard === 'add-only' ? '' : `<button type="button" data-rm="${svc}.${k}.${i}" aria-label="Bỏ ${esc(x)}">×</button>`}</span>`).join('') : '<span class="mt-note">Trống.</span>'}</div>
      <div class="addrow"><input type="text" class="wide" id="${id}" data-add="${svc}.${k}" placeholder="Thêm mục…" aria-label="Thêm vào ${esc(f.label)}"><button class="btn ghost" type="button" data-plus="${svc}.${k}" aria-label="Thêm">+</button></div><p class="err" hidden></p></div>`;
  } else ctl = `<input type="text" class="wide" id="${id}" data-s="${svc}" data-k="${k}" value="${esc(v)}">`;
  return `<div class="sf" data-f="${svc}.${k}">${lab}${ctl}<p class="err" hidden></p></div>`;
}

function secHtml(svc) {
  const s = data.schema[svc], live = s.trang_thai === 'ngay';
  const at = data.services[svc].savedAt;
  return `<section class="gsec" id="ss-${svc}"><div class="sec-h"><h2>${esc(s.title)}</h2><span class="badge ${live ? 'live' : 'wait'}">${live ? 'có hiệu lực ngay' : 'chờ dịch vụ'}</span></div>
    ${s.note ? `<p>${esc(s.note)}</p>` : ''}
    ${Object.entries(s.fields).map(([k, f]) => fieldHtml(svc, k, f, vals[svc][k])).join('')}
    <div class="actions"><button class="btn" type="button" data-save="${svc}">Lưu</button><button class="btn ghost" type="button" data-undo="${svc}">Bỏ thay đổi</button>
    <span class="mt-note" data-msg="${svc}" role="status">${at ? 'Đã lưu ' + new Date(at).toLocaleString('vi-VN') : 'Đang dùng mặc định.'}</span></div></section>`;
}

function render(only) {
  const list = $('set-list');
  if (only) { const el = $('ss-' + only); if (el) el.outerHTML = secHtml(only); return; }
  list.innerHTML = Object.keys(data.schema).map(secHtml).join('');
}

function readInput(el) {
  const [svc, k] = [el.dataset.s, el.dataset.k], f = data.schema[svc].fields[k];
  if (f.type === 'bool') vals[svc][k] = el.checked;
  else if (f.type === 'int' || f.type === 'number') vals[svc][k] = el.value === '' ? '' : Number(el.value);
  else if (f.type === 'span') { const a = [...vals[svc][k]]; a[Number(el.dataset.i)] = el.value; vals[svc][k] = a; }
  else vals[svc][k] = el.value;
}

function addItem(key) {
  const [svc, k] = key.split('.'), inp = document.querySelector(`[data-add="${key}"]`);
  const x = inp.value.trim();
  if (!x) return;
  if (!vals[svc][k].includes(x)) vals[svc][k] = [...vals[svc][k], x];
  render(svc);
  document.querySelector(`[data-add="${key}"]`)?.focus();
}

async function save(svc) {
  const msg = document.querySelector(`[data-msg="${svc}"]`);
  msg.textContent = 'Đang lưu…';
  let r, j;
  try {
    r = await fetch(`/api/settings/${svc}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: vals[svc] }) });
    j = await r.json();
  } catch { msg.textContent = 'Không gửi được tới máy chủ LifeAOS (127.0.0.1:8420).'; return; }
  document.querySelectorAll(`#ss-${svc} .sf`).forEach((el) => { el.classList.remove('bad'); const e = el.querySelector('.err'); e.hidden = true; e.textContent = ''; });
  if (!r.ok) {
    for (const [k, m] of Object.entries(j.errors ?? {})) {
      const el = document.querySelector(`#ss-${svc} [data-f="${svc}.${k}"]`);
      if (el) { el.classList.add('bad'); const e = el.querySelector('.err'); e.hidden = false; e.textContent = 'Sai: ' + m; }
    }
    msg.textContent = j.errors?._ ? j.errors._ : 'Chưa lưu: sửa ô báo đỏ.';
    return;
  }
  data.services[svc] = { values: j.values, savedAt: j.savedAt };
  vals[svc] = structuredClone(j.values);
  render(svc);
  document.querySelector(`[data-msg="${svc}"]`).textContent = 'Đã lưu lúc ' + new Date(j.savedAt).toLocaleTimeString('vi-VN') + '.';
}

const list = $('set-list');
list?.addEventListener('change', (e) => { if (e.target.dataset?.s) readInput(e.target); });
list?.addEventListener('input', (e) => { if (e.target.dataset?.s && e.target.type !== 'checkbox') readInput(e.target); });
list?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset?.add) { e.preventDefault(); addItem(e.target.dataset.add); } });
list?.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.plus) addItem(t.dataset.plus);
  else if (t.dataset.rm) { const [svc, k, i] = t.dataset.rm.split('.'); vals[svc][k] = vals[svc][k].filter((_, n) => n !== Number(i)); render(svc); }
  else if (t.dataset.save) save(t.dataset.save);
  else if (t.dataset.undo) { vals[t.dataset.undo] = structuredClone(data.services[t.dataset.undo].values); render(t.dataset.undo); }
});

async function load() {
  try {
    const r = await fetch('/api/settings');
    if (!r.ok) throw new Error(r.status);
    data = await r.json();
  } catch { $('set-src').textContent = 'Không đọc được cài đặt: mở LifeAOS qua máy chủ 127.0.0.1:8420 trên chính máy này.'; return; }
  for (const svc of Object.keys(data.schema)) vals[svc] = structuredClone(data.services[svc].values);
  $('set-src').textContent = '';
  render();
}
document.addEventListener('uc-show', (e) => { if (e.detail === 'settings' && !data) load(); });
if (location.hash === '#cai-dat') { show('settings'); }

const ANH_MAC_DINH = { logo: 'assets-private/school-logo.png', 'ten-truong': 'assets-private/hust-name.png', nen: 'assets-private/hero.jpg', 'nen-doc': 'assets-private/hero-portrait.jpg' };
async function renderAnh(note = '') {
  const box = $('set-anh'); if (!box) return;
  let list = null;
  try { const r = await fetch('/api/anh', { cache: 'no-store' }); if (r.ok) list = (await r.json()).loai; } catch {  }
  if (!list) { box.innerHTML = D.waitHTML('Máy chủ LifeAOS chưa nạp bản có mục ảnh (cần khởi động lại máy chủ).'); return; }
  box.innerHTML = Object.entries(list).map(([k, x]) => `<div class="sf anh-row"><label>${esc(x.ten)}<small>${x.co ? 'Ảnh bạn chọn · ' + new Date(x.luc).toLocaleString('vi-VN') : 'Đang dùng ảnh mặc định'}</small></label>
    <span class="anh-ctl"><img class="anh-pv" alt="" src="${x.co ? D.anhUrl(k, x.luc) : ANH_MAC_DINH[k]}" onerror="this.style.visibility='hidden'">
    <label class="btn ghost">Chọn ảnh<input type="file" accept="image/png,image/jpeg,image/webp" data-anh="${k}" hidden></label>
    <button class="btn ghost" type="button" data-anh-del="${k}"${x.co ? '' : ' disabled'}>Về mặc định</button></span></div>`).join('') +
    `<p class="mt-note" id="anh-msg" role="status">${esc(note)}</p>`;
  box.querySelectorAll('[data-anh]').forEach((inp) => inp.addEventListener('change', async () => {
    const f = inp.files?.[0]; if (!f) return;
    const [ok, why] = await D.anhPut(inp.dataset.anh, f);
    renderAnh(ok ? 'Đã lưu. Tải lại trang để đầu trang dùng ảnh mới.' : why);
  }));
  box.querySelectorAll('[data-anh-del]').forEach((b) => b.addEventListener('click', async () => {
    renderAnh((await D.anhDel(b.dataset.anhDel)) ? 'Đã về ảnh mặc định.' : 'Chưa xoá được.');
  }));
}
renderAnh();
const anhCss = document.createElement('style');
anhCss.textContent = '.setp .anh-ctl{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.setp .anh-pv{height:40px;max-width:140px;object-fit:contain;border:1px solid var(--line);border-radius:6px;background:var(--paper)}';
document.head.appendChild(anhCss);
