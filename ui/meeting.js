// Phòng họp AI: chế độ của nhóm Trợ lý. GET /api/meeting, POST /api/meeting/message (chờ các ghế nói xong); luật ở lõi meeting, md() = lõi markdown an toàn.
// Đi tắt: không stream (làm lại bằng SSE nếu cần); không máy chủ → khoá ô gửi. Nút chế độ + thanh chuyển chèn bằng JS để không sửa khối agent:chat.
import { show } from './nav.js';
import * as MD from './lib/markdown/index.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const API = '/api/meeting';
let seats = [];
let busy = false;

// ---- nút trong thả xuống "Trợ lý" (sau Chatbot hỗ trợ) ----
(() => {
  const dd = $('dd-help');
  if (!dd || $('t-meet')) return;
  const b = document.createElement('button');
  b.className = 'tab'; b.setAttribute('role', 'tab'); b.id = 't-meet';
  b.setAttribute('aria-selected', 'false'); b.setAttribute('aria-controls', 'p-meet');
  b.innerHTML = '<svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="9" r="2.5"/><circle cx="16" cy="9" r="2.5"/><path d="M3.5 18c.6-2.6 2.4-4 4.5-4s3.9 1.4 4.5 4M11.5 18c.6-2.6 2.4-4 4.5-4s3.9 1.4 4.5 4"/></svg><span class="tl">Phòng họp AI</span>';
  const after = $('t-chat');
  if (after && after.parentNode === dd) after.after(b); else dd.prepend(b);
  b.addEventListener('click', (e) => { e.stopPropagation(); show('meet'); });
})();

// ---- thanh chuyển chế độ ở đầu tab Chatbot ----
(() => {
  const pc = $('p-chat');
  if (!pc || pc.querySelector('.meet-mode-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'wrap meet-mode-bar';
  bar.innerHTML = '<div class="meet-mode" role="group" aria-label="Chế độ Trợ lý"><button type="button" data-mode="chat" aria-pressed="true">Chatbot</button><button type="button" data-mode="meet" aria-pressed="false">Phòng họp</button></div>';
  pc.prepend(bar);
})();
document.querySelectorAll('.meet-mode button').forEach((b) => b.addEventListener('click', () => show(b.dataset.mode === 'meet' ? 'meet' : 'chat')));

const seatOf = (id) => seats.find((s) => s.id === id);
const shortOf = (s) => (s?.handle || '?').split(/[-.]/)[0].slice(0, 6);
const KIND = { local: 'trên máy', lms: 'LM Studio', api: 'API', claude: 'Claude' };

function renderSeats() {
  const ul = $('meet-seats');
  if (!seats.length) { ul.innerHTML = '<li class="empty">Không có ghế nào.</li>'; return; }
  ul.innerHTML = seats.map((s) => `<li class="${s.enabled ? 'on' : 'off'}">
    <span class="sh"><b>${esc(s.name)}</b><code>@${esc(s.handle)}</code><span class="badge ${s.enabled ? 'ok' : 'warn'}">${s.enabled ? 'Đang ngồi' : 'Chưa gọi được'}</span><span class="badge">${esc(KIND[s.kind] || s.kind)}</span></span>
    <span class="sn">${s.enabled ? '' : 'Lý do: '}${esc((s.enabled ? s.note : s.ly_do || s.note) || '')}${s.nguon ? ' · nguồn ' + esc(s.nguon) : ''}</span></li>`).join('');
  const on = seats.filter((s) => s.enabled).length;
  setSrc(on ? `${on}/${seats.length} ghế đang ngồi (danh sách do máy chủ trả, không thêm ghế giả).` : 'Chưa có ghế nào gọi được: xem lý do từng ghế ở trên (nạp mô hình ở Mô hình AI, mở LM Studio, hoặc nhập khoá API).', !on);
}

function setSrc(t, warn = false) { const p = $('meet-src'); p.textContent = t; p.classList.toggle('err', warn); }

function addMsg(m) {
  $('meet-empty').hidden = true;
  const el = document.createElement('div');
  if (m.from === 'me') {
    el.className = 'msg me';
    el.innerHTML = `<div class="bubble">${esc(m.text)}</div>`;
  } else {
    // Ghế đã gỡ (mô hình không còn nạp) vẫn hiện đúng tên: suy từ mã ghế 'loại:tên' (vd 'local:liquid/lfm2.5-1.2b').
    const [kind, ...rest] = String(m.from).split(':');
    const name0 = rest.join(':') || m.from;
    const s = seatOf(m.from) || { kind, name: name0, handle: name0.slice(name0.lastIndexOf('/') + 1) };
    el.className = 'msg ai' + (m.error ? ' err' : '');
    el.innerHTML = `<div class="who k-${esc(s.kind || 'x')}" aria-hidden="true">${esc(shortOf(s))}</div>
      <div><div class="seat-l">${esc(s.name)}${seatOf(m.from) ? '' : ' (đã gỡ)'}${m.ms ? ' · ' + (m.ms / 1000).toFixed(1) + ' s' : ''}</div><div class="text">${m.error ? esc(m.text) : MD.render(m.text)}</div></div>`;
  }
  $('meet-inner').appendChild(el);
  return el;
}
function addSys(t) { const p = document.createElement('p'); p.className = 'sys'; p.textContent = t; $('meet-inner').appendChild(p); }
const scroll = () => { $('meet-log').scrollTop = 1e9; };

const STOP = { het_luot: 'Dừng: hết lượt cho câu hỏi này (chống vòng lặp giữa các ghế).', khong_ai: 'Không ghế nào trả lời: ghế được gọi đang tắt hoặc chưa có ghế bật.' };

async function load() {
  try {
    const r = await fetch(API, { cache: 'no-store' });
    if (!r.ok) throw new Error('mã ' + r.status);
    const j = await r.json();
    seats = j.seats || [];
    if (j.limits?.maxTurns) $('meet-max').textContent = j.limits.maxTurns;
    renderSeats();
    $('meet-inner').querySelectorAll('.msg, .sys').forEach((x) => x.remove());
    for (const m of j.history || []) addMsg(m);
    if ((j.history || []).length) scroll();
    $('meet-input').disabled = false;
  } catch (e) {
    seats = []; $('meet-seats').innerHTML = '';
    setSrc('Không nối được máy chủ LifeAOS (127.0.0.1:8420) — phòng họp cần máy chủ đang chạy.', true);
    $('meet-input').disabled = true;
  }
  autosize();
}

async function ask(text) {
  text = text.trim();
  if (!text || busy) return;
  busy = true;
  addMsg({ from: 'me', text });
  $('meet-input').value = ''; autosize();
  const wait = document.createElement('div');
  wait.className = 'msg ai';
  wait.innerHTML = '<div class="who" aria-hidden="true">…</div><div class="text"><span class="thinking" aria-label="Các ghế đang trả lời"><i></i><i></i><i></i></span></div>';
  $('meet-inner').appendChild(wait); scroll();
  try {
    const r = await fetch(API + '/message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    const j = await r.json().catch(() => ({}));
    wait.remove();
    if (!r.ok) addSys(j.reason || ('Lỗi máy chủ (mã ' + r.status + ').'));
    else {
      for (const m of j.replies || []) addMsg(m);
      if (j.skipped?.length) addSys('Ghế đang tắt nên không trả lời: ' + j.skipped.map((id) => seatOf(id)?.name || id).join(', ') + '.');
      if (STOP[j.stopped]) addSys(STOP[j.stopped]);
    }
  } catch { wait.remove(); addSys('Không gửi được: máy chủ LifeAOS không trả lời.'); }
  busy = false; autosize(); scroll();
}

function autosize() {
  const i = $('meet-input');
  i.style.height = 'auto'; i.style.height = Math.min(i.scrollHeight, 200) + 'px';
  $('meet-send').disabled = busy || i.disabled || !i.value.trim();
}
$('meet-input').addEventListener('input', autosize);
$('meet-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(e.target.value); } });
$('meet-form').onsubmit = (e) => { e.preventDefault(); ask($('meet-input').value); };
document.addEventListener('uc-show', (e) => { if (e.detail === 'meet') { load(); $('meet-input').focus(); } });
// Mở thẳng bằng #meet (tiện chụp ảnh / liên kết).
// home.js gọi show('home') lúc nạp (script sau) → đợi trang nạp xong mới chuyển.
if (location.hash === '#meet') window.addEventListener('load', () => setTimeout(() => show('meet'), 50));
