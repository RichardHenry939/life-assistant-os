// Thẻ "Buổi sáng" trong Ví thời gian: tự đánh dấu từng việc, sửa danh sách tại chỗ. Đọc / ghi /api/morning (chỉ 127.0.0.1).
// Chèn bằng JS sau thẻ đi bộ để index.html chỉ thêm một thẻ script.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const card = document.createElement('section');
card.className = 'wcard wmorning'; card.id = 'w-morning'; card.setAttribute('aria-label', 'Buổi sáng');
const anchor = $('w-walk');
if (anchor) anchor.after(card); else document.querySelector('#p-wallet .wrap, #p-wallet')?.prepend(card);
const st = document.createElement('style');
st.textContent = `.wmorning{margin:0 0 18px}.wmorning ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.wmorning li label{display:flex;gap:10px;align-items:center;font-size:15px;cursor:pointer}.wmorning li input{width:18px;height:18px}
.wmorning li.on span{color:var(--ink-3);text-decoration:line-through}.wmorning .hd{display:flex;gap:8px;align-items:center;justify-content:space-between}
.wmorning textarea{width:100%;min-height:110px;font:inherit;font-size:14px;border:1px solid var(--line);border-radius:var(--r-s);padding:6px 8px;background:var(--sheet);color:var(--ink)}
.wmorning .msg{font-size:13px;color:var(--ink-3);margin:0}.wmorning .all{color:var(--green);font-size:14px;margin:0}`;
document.head.append(st);

let data = null, editing = false;
const msg = (t) => { const m = card.querySelector('.msg'); if (m) m.textContent = t; };

async function call(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'lỗi ' + r.status);
  return j;
}

function paint() {
  if (!data) { card.innerHTML = '<h2>Buổi sáng</h2><p class="msg">Đang đọc…</p>'; return; }
  const n = data.items.filter((x) => x.xong).length;
  card.innerHTML = `<div class="hd"><h2>Buổi sáng <small class="wsub">${n}/${data.items.length}</small></h2><button class="ghost" type="button" data-edit>${editing ? 'Thôi' : 'Sửa danh sách'}</button></div>`
    + (editing
      ? `<textarea aria-label="Mỗi dòng một việc">${esc(data.items.map((x) => x.ten).join('\n'))}</textarea><p><button class="primary" type="button" data-save>Lưu danh sách</button></p>`
      : `<ul>${data.items.map((x) => `<li class="${x.xong ? 'on' : ''}"><label><input type="checkbox" data-id="${esc(x.id)}"${x.xong ? ' checked' : ''}><span>${esc(x.ten)}</span></label></li>`).join('')}</ul>`
        + (data.xong_het ? '<p class="all">Xong cả buổi sáng.</p>' : ''))
    + '<p class="msg" role="status"></p>';
}

card.addEventListener('click', async (e) => {
  const t = /** @type {HTMLElement} */ (e.target);
  if (t.closest('[data-edit]')) { editing = !editing; paint(); return; }
  if (t.closest('[data-save]')) {
    const items = /** @type {HTMLTextAreaElement} */ (card.querySelector('textarea')).value.split('\n');
    try { data = await call('/api/morning/muc', { items }); editing = false; paint(); msg('Đã lưu danh sách.'); }
    catch (err) { msg('Chưa lưu được: ' + err.message); }
  }
});
card.addEventListener('change', async (e) => {
  const t = /** @type {HTMLInputElement} */ (e.target);
  if (!t.dataset?.id) return;
  try { data = await call('/api/morning', { id: t.dataset.id, xong: t.checked }); paint(); }
  catch (err) { t.checked = !t.checked; msg('Chưa ghi được: ' + err.message); }
});

async function load() {
  try { data = await call('/api/morning'); paint(); }
  catch (err) { card.innerHTML = `<h2>Buổi sáng</h2><p class="msg">Chưa đọc được (${esc(err.message)}). Máy chủ LifeAOS cần khởi động lại để có mục này.</p>`; }
}
paint(); load();
// Qua nửa đêm khi tab còn mở: đọc lại khi quay về Ví để sang ngày mới.
document.addEventListener('uc-show', (e) => { if (/** @type {CustomEvent} */ (e).detail === 'wallet' && !editing) load(); });
