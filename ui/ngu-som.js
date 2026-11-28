// Công tắc "Ngủ sớm" (GET / POST /api/ngu-som): cạnh đồng hồ 24h ở Ví, ở trang chủ (khối Đúng giờ và dậy) và trong Cài đặt. Chỉ siết: bật thì tối nay ngủ 21:00, tự hết 12:00 hôm sau.
// Hai chỗ cùng một trạng thái; ghi xong thì vẽ lại cả hai.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let st = null, note = '';

function box(id, anchor, where) {
  let el = $(id);
  if (!el && anchor) { el = document.createElement('section'); el.id = id; el.className = 'wcard ngusom'; el.setAttribute('aria-label', 'Ngủ sớm'); anchor.insertAdjacentElement(where, el); }
  return el;
}
const dm = (iso) => { const d = new Date(iso); return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }); };

function html() {
  if (!st) return '<h2>Ngủ sớm</h2><p class="wnote">Đang chờ dữ liệu: máy chủ LifeAOS chưa trả trạng thái ngủ sớm.</p>';
  const on = !!st.bat;
  return `<div class="ns-row"><div><h2>Ngủ sớm tối nay</h2><p class="wnote">${on
      ? `Đang bật: tối ${esc(st.toi?.slice(8, 10))}/${esc(st.toi?.slice(5, 7))} khoá đêm từ <b>${esc(st.gio_ngu)}</b> (thường ${esc(st.gio_ngu_thuong)}). Tự hết ${st.het_luc ? esc(dm(st.het_luc)) : '12:00 hôm sau'}.`
      : `Bật thì khoá đêm tối nay bắt đầu từ 21:00 thay cho ${esc(st.gio_ngu_thuong)}. Chỉ làm sớm hơn, không bao giờ muộn hơn; tự hết 12:00 hôm sau.`}</p></div>` +
    `<button class="${on ? 'ghost' : 'primary'} ns-btn" type="button" aria-pressed="${on}"${on && st.tat_duoc === false ? ' disabled title="Đã qua giờ ngủ thường: tắt không mở khoá"' : ''}>${on ? 'Tắt ngủ sớm' : 'Bật ngủ sớm'}</button></div>` +
    `<p class="wnote ns-msg" role="status" aria-live="polite">${esc(note)}</p>`;
}

function paint() {
  const els = [box('w-ngusom', $('w-clk'), 'afterend'), $('set-ngusom'), $('home-ngusom')].filter(Boolean);
  for (const el of els) {
    el.innerHTML = html();
    el.querySelector('.ns-btn')?.addEventListener('click', () => flip(!st?.bat));
  }
}

async function load() {
  try { const r = await fetch('/api/ngu-som', { cache: 'no-store' }); st = r.ok ? await r.json() : null; } catch { st = null; }
  paint();
}

async function flip(on) {
  note = 'Đang ghi…'; paint();
  try {
    const r = await fetch('/api/ngu-som', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bat: on }) });
    const j = await r.json().catch(() => ({}));
    note = r.status === 409 && j.error === 'qua_gio_ngu_thuong' ? 'Đã qua giờ ngủ thường: tắt không mở khoá.'
      : r.ok ? (on ? 'Đã bật: tối nay khoá đêm từ 21:00.' : 'Đã tắt ngủ sớm.') : `Chưa ghi được (${j.error || r.status}).`;
  } catch { note = 'Không gọi được máy chủ LifeAOS.'; }
  await load();
}

// Mục trong Cài đặt: chèn trước danh sách nhóm cài đặt (settings.js dựng #p-set trước khi module này chạy).
(() => {
  const list = $('set-list');
  if (list && !$('set-ngusom')) {
    const s = document.createElement('section'); s.className = 'gsec ngusom'; s.id = 'set-ngusom'; s.setAttribute('aria-label', 'Ngủ sớm');
    list.before(s);
  }
  const css = document.createElement('style');
  css.textContent = '.ngusom .ns-row{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}.ngusom h2{margin:0 0 4px;font-size:17px}' +
    '.wcard.ngusom{margin:0 0 18px}.ngusom .ns-btn{flex:none}.ngusom .ns-msg:empty{display:none}';
  document.head.appendChild(css);
})();
load();
setInterval(load, 5 * 60000);
