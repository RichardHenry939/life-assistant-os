// Khối "API miễn phí và tra web" (mục Mô hình AI): trạng thái + ô nhập khoá. Không lưu khoá ở trình duyệt.
// Ô nhập xoá trắng ngay sau khi gửi (dù lưu được hay không) để khoá không nằm lại trên trang.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const INFO = {
  'free-api': { label: 'API miễn phí (Gemini)', what: 'Ghế "api" trong Phòng họp AI; sau này Lecture Analysis. Trần ngày theo giờ Thái Bình Dương.', link: 'Lấy khoá ở Google AI Studio.' },
  'web-search': { label: 'Tra web (Brave Search API)', what: 'Thay SearXNG (không cần Docker). Chưa có chỗ dùng trong Trợ lý.', link: 'Lấy khoá ở trang Brave Search API.' },
};
const STATE = { tat_chua_khoa: ['TẮT · chưa có khoá', ''], bat: ['BẬT', 'ok'], het_quota: ['HẾT QUOTA kỳ này', 'warn'] };
const msg = {};

function card(t, s) {
  const [lab, cls] = STATE[s?.state] ?? ['không rõ', ''];
  const used = (s?.models ?? []).map((m) => `${m.model} ${m.requests}/${m.limit}${m.state === 'nghi' ? ' (nghỉ)' : m.state === 'het_quota' ? ' (hết)' : ''}`).join(' · ');
  return `<div class="mtask" data-t="${t}">
    <div class="mt-h"><b>${esc(INFO[t].label)}</b><span class="badge ${cls}">${esc(lab)}</span></div>
    <p>${esc(INFO[t].what)} ${esc(INFO[t].link)}</p>
    ${s?.hasKey ? `<p class="mt-note">Đã có khoá${s.savedAt ? ' (lưu ' + esc(new Date(s.savedAt).toLocaleString('vi-VN')) + ')' : ''}. Dùng kỳ ${esc(s.period)}: ${esc(used || '0')}.</p>` : ''}
    <form class="kform" autocomplete="off">
      <input type="password" name="key" autocomplete="new-password" spellcheck="false" placeholder="${s?.hasKey ? 'Dán khoá mới để thay' : 'Dán khoá API'}" aria-label="Khoá cho ${esc(INFO[t].label)}">
      <button class="btn" type="submit">Lưu</button>
      ${s?.hasKey ? '<button class="btn ghost" type="button" data-del>Xoá khoá</button>' : ''}
    </form>
    ${msg[t] ? `<p class="mt-note ${msg[t].bad ? 'err' : ''}" role="status">${esc(msg[t].text)}</p>` : ''}
  </div>`;
}

async function post(t, body) {
  try {
    const r = await fetch('/api/keys/' + t, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    msg[t] = r.ok ? { text: body.xoa ? 'Đã xoá khoá. Tầng này tắt.' : 'Đã lưu khoá. Tầng này bật.' } : { text: j.reason || j.error || 'Không lưu được (mã ' + r.status + ').', bad: true };
  } catch { msg[t] = { text: 'Không gọi được máy chủ LifeAOS.', bad: true }; }
  load();
}

async function load() {
  const box = $('k-list');
  if (!box) return;
  let s;
  try {
    const r = await fetch('/api/tang', { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    s = await r.json();
  } catch { box.innerHTML = '<p class="mt-note warn">Chưa đọc được máy chủ LifeAOS (127.0.0.1:8420): không nhập khoá được.</p>'; return; }
  box.innerHTML = Object.keys(INFO).map((t) => card(t, s[t])).join('');
  box.querySelectorAll('.mtask').forEach((el) => {
    const t = el.dataset.t, f = el.querySelector('form');
    f.onsubmit = (e) => {
      e.preventDefault();
      const k = f.key.value;
      f.key.value = '';
      if (!k.trim()) { msg[t] = { text: 'Chưa dán khoá.', bad: true }; load(); return; }
      post(t, { key: k });
    };
    const d = el.querySelector('[data-del]');
    if (d) d.onclick = () => { if (confirm('Xoá khoá ' + INFO[t].label + '? Tầng này sẽ tắt.')) post(t, { xoa: true }); };
  });
}

load();
