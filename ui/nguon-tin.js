// Trợ lý › Nguồn tin: danh sách tên miền | chủ đề UC đọc, trạng thái phiên, thêm (+) / bỏ / đăng nhập lại, sửa tại ô (bật, chu kỳ, trang chủ; PATCH + Hoàn tác); dưới là luồng thông báo gộp.
// Bố cục mượn trang Ngoại khoá (ul.xrows, span.xst). Dữ liệu: GET/POST/DELETE /api/nguon-tin, POST /api/nguon-tin/dang-nhap-lai,
// luồng ở GET /api/data/thong-bao. Panel + nút mục con dựng bằng JS (như models.js) để index.html chỉ thêm một thẻ script.
import { show } from './nav.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }); };
const PHIEN = { ok: ['ok', 'Đang đăng nhập'], bi_dang_xuat: ['bad', 'Bị đăng xuất'], can_ban: ['bad', 'Cần bạn'], chua_ro: ['wait', 'Chưa đọc'] };
const TEN = { qldt: 'qldt', sis: 'SIS', ctsv: 'CTSV', teams: 'Teams', outlook: 'Outlook', mooc: 'MOOC', hustack: 'HUSTack', fami: 'FAMI' };

(() => {
  const dd = $('dd-help');
  if (!dd || $('t-nguon')) return;
  const b = document.createElement('button');
  b.className = 'tab'; b.setAttribute('role', 'tab'); b.id = 't-nguon';
  b.setAttribute('aria-selected', 'false'); b.setAttribute('aria-controls', 'p-nguon');
  b.innerHTML = '<svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/></svg><span class="tl">Nguồn tin</span>';
  dd.insertBefore(b, $('t-about'));
  b.addEventListener('click', (e) => { e.stopPropagation(); show('nguon'); });
  const ref = $('p-models') || document.querySelector('.panel');
  const p = document.createElement('section');
  p.className = 'panel'; p.id = 'p-nguon'; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 't-nguon');
  p.innerHTML = `<div class="wrap wide cal">
    <h1>Nguồn tin</h1>
    <p class="lead">Các trang LifeAOS tự đọc bằng phiên Microsoft 365 của trường (Chrome hồ sơ LifeAOS). Trái là tên miền, phải là chủ đề. Bị đăng xuất thì LifeAOS tự bấm nút đăng nhập Office 365 của trang; trang đòi gõ mật khẩu, xác minh 2 bước hay captcha thì LifeAOS dừng và báo bạn. Thêm miền mới bằng dấu +, không cần khởi động lại.</p>
    <h2 class="xsec">Tên miền <small id="nt-sum"></small> <button class="ghost" id="nt-plus" title="Thêm tên miền" aria-expanded="false">+</button> <button class="ghost" id="nt-undo" title="Hoàn tác lần sửa gần nhất">↶ Hoàn tác</button></h2>
    <p class="note">Sửa tại ô, rời ô là lưu: bật / tắt, chu kỳ đọc (5–1440 phút, để trống = mặc định), trang chủ (https, cùng tên miền). Có hiệu lực ở lượt đọc kế.</p>
    <style>.nt-ed{flex-basis:100%;display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;font-size:13.5px;color:var(--ink-2);margin-top:6px}.nt-ed input[type=number],.nt-ed input[type=url]{font:inherit;color:var(--ink);background:var(--sheet);border:1px solid var(--line);border-radius:8px;padding:4px 7px}.nt-ed .nt-home{flex:1 1 280px;display:flex;gap:6px;align-items:center}.nt-ed .nt-home input{flex:1;min-width:0}#nt-list li{flex-wrap:wrap}</style>
    <style>#nt-add:not([hidden]){display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}</style>
    <form id="nt-add" hidden>
      <input id="nt-host" placeholder="tên miền, vd. ctt.hust.edu.vn" required maxlength="300" style="flex:1 1 220px" aria-label="Tên miền">
      <input id="nt-topic" placeholder="chủ đề, vd. thông báo chung" required maxlength="120" style="flex:2 1 260px" aria-label="Chủ đề">
      <button class="primary" type="submit">Thêm</button>
    </form>
    <p class="note" id="nt-msg" role="status"></p>
    <ul class="xrows" id="nt-list"><li><div><small>Đang đọc…</small></div></li></ul>
    <h2 class="xsec">Luồng thông báo <small id="nt-feed-n"></small></h2>
    <ul class="xrows" id="nt-feed"><li><div><small>Đang đọc…</small></div></li></ul>
  </div>`;
  ref?.parentElement?.insertBefore(p, ref.nextSibling);
})();

const say = (t) => { const m = $('nt-msg'); if (m) m.textContent = t || ''; };
async function call(method, path, body) {
  const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'lỗi ' + r.status);
  return j;
}

function row(n) {
  const [cls, label] = PHIEN[n.phien] ?? PHIEN.chua_ro;
  const meta = [n.chu_de, n.bo_doc === 'rieng' ? 'bộ đọc riêng ' + (TEN[n.khoa] ?? n.khoa) : 'bộ đọc chung',
    n.so_muc != null ? n.so_muc + ' mục' : '', n.thu_luc ? 'đọc ' + hm(n.thu_luc) : '', n.bao || (n.doc === 'loi' ? n.loi : '')].filter(Boolean).join(' · ');
  return `<li${n.phien === 'can_ban' ? ' class="urgent"' : ''}><div><b>${esc(n.host)}</b><small>${esc(meta)}</small></div>
    <span class="xst ${cls}">${esc(label)}</span>
    <button class="ghost" data-re="${esc(n.host)}" title="Mở trang trong Chrome hồ sơ LifeAOS, đi đường Office 365">Đăng nhập lại</button>
    ${n.mac_dinh ? '' : `<button class="ghost" data-rm="${esc(n.host)}" title="Bỏ miền này khỏi danh sách đọc">Bỏ</button>`}
    <div class="nt-ed" data-host="${esc(n.host)}"><label><input type="checkbox" data-f="bat"${n.bat === false ? '' : ' checked'}> Đọc nguồn này</label>
      <label>Chu kỳ <input type="number" data-f="chu_ky_phut" min="5" max="1440" step="1" value="${n.chu_ky_phut ?? ''}" placeholder="mặc định" style="width:7em"> phút</label>
      <label class="nt-home">Trang chủ <input type="url" data-f="home" value="${esc(n.home ?? '')}" maxlength="300" placeholder="https://${esc(n.host)}/"></label>
      ${n.mac_dinh ? '<small>Nguồn gốc của LifeAOS: chỉ tắt được, không bỏ.</small>' : ''}</div></li>`;
}

async function load() {
  try {
    const { nguon } = await call('GET', '/api/nguon-tin');
    $('nt-list').innerHTML = nguon.map(row).join('') || '<li><div><small>Chưa có tên miền nào.</small></div></li>';
    $('nt-sum').textContent = nguon.length + ' miền · ' + nguon.filter((n) => n.phien === 'ok').length + ' đang đăng nhập';
  } catch (e) { $('nt-list').innerHTML = `<li><div><small>Không đọc được danh sách (${esc(e.message)}). Máy chủ LifeAOS (127.0.0.1:8420) có chạy không?</small></div></li>`; }
  try {
    const r = await fetch('/api/data/thong-bao');
    const items = r.ok ? ((await r.json()).value?.items ?? []) : [];
    $('nt-feed-n').textContent = items.length ? items.length + ' tin, mới nhất trước' : '';
    $('nt-feed').innerHTML = items.slice(0, 60).map((i) => `<li${i.quan_trong ? ' class="urgent"' : ''}><div><b>${esc(i.tieu_de)}</b><small>${esc([TEN[i.nguon] ?? i.nguon, i.nguoi_gui, (i.cung_o || []).length ? 'cũng ở ' + i.cung_o.join(', ') : ''].filter(Boolean).join(' · '))}</small></div>
      <span class="xwhen">${esc(hm(i.luc || i.thay_luc))}</span>${i.link ? `<a class="ghost" href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">Mở</a>` : ''}</li>`).join('')
      || '<li><div><small>Chưa có tin nào.</small></div></li>';
  } catch { $('nt-feed').innerHTML = '<li><div><small>Chưa đọc được luồng thông báo.</small></div></li>'; }
}

$('nt-plus')?.addEventListener('click', () => {
  const f = $('nt-add'); f.hidden = !f.hidden; $('nt-plus').setAttribute('aria-expanded', String(!f.hidden));
  if (!f.hidden) $('nt-host').focus();
});
$('nt-add')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await call('POST', '/api/nguon-tin', { url: $('nt-host').value, chu_de: $('nt-topic').value });
    say('Đã thêm ' + r.host + '. Lượt đọc kế tiếp sẽ đọc miền này.');
    $('nt-host').value = ''; $('nt-topic').value = ''; $('nt-add').hidden = true;
    load();
  } catch (err) { say('Không thêm được: ' + err.message); }
});
$('nt-undo')?.addEventListener('click', async () => {
  try { await call('POST', '/api/nguon-tin/hoan-tac', {}); say('Đã hoàn tác một bước.'); load(); } catch (err) { say('Không hoàn tác: ' + err.message); }
});
$('nt-list')?.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-f]'), box = e.target.closest('.nt-ed'); if (!el || !box) return;
  const f = el.dataset.f, raw = el.type === 'checkbox' ? el.checked : el.value.trim();
  const v = f === 'bat' ? raw : f === 'chu_ky_phut' ? (raw === '' ? null : Number(raw)) : raw;
  if (f === 'home' && v === '') return;
  try { await call('PATCH', '/api/nguon-tin', { host: box.dataset.host, [f]: v }); say('Đã lưu ' + box.dataset.host + '.'); load(); }
  catch (err) { say('Không lưu ' + box.dataset.host + ': ' + err.message); load(); }
});
$('nt-list')?.addEventListener('click', async (e) => {
  const rm = e.target.closest('[data-rm]'), re = e.target.closest('[data-re]');
  if (rm) {
    if (!confirm('Bỏ ' + rm.dataset.rm + ' khỏi danh sách đọc?')) return;
    try { await call('DELETE', '/api/nguon-tin', { host: rm.dataset.rm }); say('Đã bỏ ' + rm.dataset.rm + '.'); load(); } catch (err) { say('Không bỏ được: ' + err.message); }
  } else if (re) {
    re.disabled = true; say('Đang mở ' + re.dataset.re + ' và bấm đăng nhập Office 365…');
    try {
      const r = await call('POST', '/api/nguon-tin/dang-nhap-lai', { host: re.dataset.re });
      say(r.ket_qua === 'ok' ? 'Đã vào lại ' + re.dataset.re + '.' : r.de_mo ? 'Trang cần bạn (' + r.ket_qua + '): cửa sổ đang mở trong Chrome hồ sơ LifeAOS, bạn đăng nhập giúp.' : 'Chưa vào lại được (' + r.ket_qua + ').');
    } catch (err) { say('Không đăng nhập lại được: ' + err.message); }
    re.disabled = false; load();
  }
});
document.addEventListener('uc-show', (e) => { if (e.detail === 'nguon') load(); });
