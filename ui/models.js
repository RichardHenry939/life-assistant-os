// Mục con "Mô hình AI" của nhóm Trợ lý: lõi ui/lib/models (ước RAM, slot, trần ngày/đêm, tryAssign); trạng thái thật từ GET /api/models, không máy chủ thì về SAMPLE_CATALOG.
// Đi tắt: chưa có nút nạp / gỡ; gắn nhiệm vụ lưu localStorage 'ucm-models-assign-v1'; khung đêm mặc định 22:00–06:00 (chưa nối cài đặt giờ ngủ).
// Nút mục con chèn vào #dd-help bằng JS (không sửa khối agent:chat), click gắn ở đây vì nav.js đã chạy trước.
import { show } from './nav.js';
import * as M from './lib/models/index.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gb = (x) => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' GB';
let C = M.SAMPLE_CATALOG;
let live = null;   // phản hồi /api/models khi có
const KEY = 'ucm-models-assign-v1';
const D_WAIT = 'Đang chờ dữ liệu';

// ---- mục con trong thả xuống "Trợ lý" (trước "Giới thiệu") ----
(() => {
  const dd = $('dd-help');
  if (!dd || $('t-models')) return;
  const b = document.createElement('button');
  b.className = 'tab'; b.setAttribute('role', 'tab'); b.id = 't-models';
  b.setAttribute('aria-selected', 'false'); b.setAttribute('aria-controls', 'p-models');
  b.innerHTML = '<svg class="ti" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/></svg><span class="tl">Mô hình AI</span>';
  dd.insertBefore(b, $('t-about'));
  b.addEventListener('click', (e) => { e.stopPropagation(); show('models'); });
})();

const DESC = {
  reader: 'Slot cố định, luôn nạp ban ngày (ngoài 2 slot thay phiên). Đọc lại mail / Teams / thông báo sau thuật toán, trả theo khuôn cố định; lệch thì đánh dấu "cần bạn xem".',
  chat: 'Trợ lý dự phòng khi không có Claude / API, kiêm ghế thứ tư Phòng họp AI. Slot thay phiên.',
  lecture: 'Hỗ trợ ghi bài giảng. Cùng mô hình với Ghế chat thì nạp một bản dùng chung (tính 1 slot).',
  night: 'Gom lô ban đêm: nén / tóm tắt bản chép lời, phân loại tài liệu tồn. Đêm gỡ Đọc việc, chỉ nạp 1 mô hình.',
};

let assign = { ...M.DEFAULT_ASSIGNMENT };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s && M.TASKS.every((t) => s[t] === null || (typeof s[t] === 'string' && M.find(C, s[t])))) assign = { ...assign, ...s };
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(assign)); } catch {} };

const now = new Date();
let view = M.frameAt(now.getHours() * 60 + now.getMinutes(), M.NIGHT_DEFAULT.start, M.NIGHT_DEFAULT.end);
const msg = {};   // lỗi gần nhất theo nhiệm vụ

function taskCard(t) {
  const shared = M.TASKS.filter((x) => x !== t && assign[x] && assign[x] === assign[t]).map((x) => M.TASK_LABEL[x]);
  const opts = ['<option value="">— Chưa gắn —</option>'].concat(C.map((m) =>
    `<option value="${esc(m.id)}"${m.kind !== 'llm' ? ' disabled' : ''}${assign[t] === m.id ? ' selected' : ''}>${esc(m.id)} · ${esc(m.params)} · ≈ ${gb(M.estimateRamGB(m))}${m.kind !== 'llm' ? ' (nhúng)' : ''}</option>`));
  const frame = M.NIGHT_TASKS.includes(t) ? 'Đêm' : 'Ngày';
  return `<div class="mtask${msg[t] ? ' bad' : ''}">
    <div class="mt-h"><b>${esc(M.TASK_LABEL[t])}</b><span class="badge info">${frame}</span>${t === 'reader' ? '<span class="badge">Slot cố định</span>' : ''}</div>
    <p>${esc(DESC[t])}</p>
    <select data-t="${t}" aria-label="Mô hình cho ${esc(M.TASK_LABEL[t])}">${opts.join('')}</select>
    ${!assign[t] ? '<p class="mt-note warn">Chưa có mô hình: nhiệm vụ này không chạy.</p>' : ''}
    ${shared.length ? `<p class="mt-note">Dùng chung một bản với ${esc(shared.join(', '))}.</p>` : ''}
    ${msg[t] ? `<p class="mt-note err" role="alert">Không gắn: ${esc(msg[t])}</p>` : ''}
  </div>`;
}

function bar(f) {
  const p = M.planFrame(C, f, assign);
  const pct = Math.min(100, Math.round((p.totalGB / p.ceilingGB) * 100));
  const parts = [`LifeAOS ${gb(M.BASE_GB)}`].concat(p.slots.map((s) => `${s.model} ${gb(s.ramGB)}`)).join(' + ');
  return `<div class="mram${p.ok ? '' : ' over'}">
    <div class="mr-h"><b>${f === 'day' ? 'Ngày' : 'Đêm'}</b><span>${gb(p.totalGB)} / trần ${gb(p.ceilingGB)}</span></div>
    <div class="meter"><i style="width:${pct}%"></i></div>
    <p class="meter-note">${esc(parts)}${p.unassigned.length ? ' · chưa gắn: ' + esc(p.unassigned.map((t) => M.TASK_LABEL[t]).join(', ')) : ''}${p.ok ? '' : ' · ' + esc(p.reason)}</p>
  </div>`;
}

function row(m, loaded) {
  const ts = M.tasksOf(assign, m.id);
  const real = live?.loaded?.find((x) => x.model === m.id);
  const on = live ? (real?.ram ? { ramGB: real.ram.mb / 1024, real: true } : null) : loaded.find((s) => s.model === m.id);
  const goal = ts.length ? 'Mục tiêu công việc: ' + ts.map((t) => M.TASK_LABEL[t]).join(' · ')
    : m.kind === 'llm' ? 'Chưa gắn nhiệm vụ — không nạp.' : 'Mô hình nhúng (embedding) — không gắn nhiệm vụ sinh chữ.';
  return `<li class="mrow">
    <div class="mr-l"><b class="mname">${esc(m.id)}</b>
      <span class="mstate"><span class="badge ${ts.length ? 'ok' : ''}">${ts.length ? 'ĐÃ GẮN' : 'CHƯA GẮN'}</span><span class="mgoal">${esc(goal)}</span></span></div>
    <div class="mr-r">
      <span class="mtag" title="Lượng tử / định dạng">${esc(m.quant)} · ${esc(m.format)}</span>
      <span class="mtag" title="Số tham số">${esc(m.params)}</span>
      <span class="mtag${on ? ' live' : ''}" title="${live ? 'RAM đang chiếm (đo thật)' : 'RAM đang chiếm (ước)'}">${on ? (on.real ? 'RAM ' : 'RAM ≈ ') + gb(on.ramGB) : 'RAM —'}</span>
      <span class="mtag" title="Dung lượng tệp">${gb(m.sizeBytes / M.GB)}</span>
    </div></li>`;
}

function srcLine() {
  const el = $('m-src');
  if (!el) return;
  if (!live) { el.textContent = D_WAIT + ': chưa đọc được máy chủ LifeAOS (127.0.0.1:8420). Danh mục đang hiện là bản chụp kho mô hình, RAM là ước.'; return; }
  const eng = live.engine?.kind === 'llama-server' ? `nhân ${live.engine.name} (độc lập)` : 'không có nhân độc lập — LifeAOS không nạp';
  const on = live.loaded?.length ? live.loaded.map((x) => `${x.model}${x.ram ? ' ' + gb(x.ram.mb / 1024) : ''}`).join(', ') : 'chưa nạp mô hình nào';
  const lm = live.lmstudio?.loaded?.length ? ` · LM Studio đang nạp: ${live.lmstudio.loaded.join(', ')}` : '';
  el.textContent = `Kho thật: ${live.count} mô hình từ ${live.source === 'lms' ? 'LM Studio (lms ls)' : 'thư mục mô hình'} · ${eng} · LifeAOS đang nạp: ${on}${lm}${live.freeGB != null ? ' · RAM trống máy ' + gb(live.freeGB) : ''}.`;
}

function render() {
  srcLine();
  const loaded = M.planFrame(C, view, assign).slots;
  $('m-tasks').innerHTML = M.TASKS.map(taskCard).join('');
  $('m-ram').innerHTML = bar('day') + bar('night');
  $('m-list').innerHTML = [...C].sort((a, b) => (M.tasksOf(assign, b.id).length > 0) - (M.tasksOf(assign, a.id).length > 0)).map((m) => row(m, loaded)).join('');
  document.querySelectorAll('#m-view button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === view)));
  $('m-tasks').querySelectorAll('select').forEach((s) => s.onchange = () => {
    const t = s.dataset.t, r = M.tryAssign(C, assign, t, s.value || null);
    if (r.ok) { assign = r.next; delete msg[t]; save(); } else msg[t] = r.reason;   // vượt trần: giữ lựa chọn cũ, báo ngay
    render();
  });
}

$('m-view')?.addEventListener('click', (e) => { const f = e.target.closest('button')?.dataset.f; if (f) { view = f; render(); } });
$('m-reset')?.addEventListener('click', () => { assign = { ...M.DEFAULT_ASSIGNMENT }; for (const k in msg) delete msg[k]; save(); render(); });
if ($('p-models')) render();
// Trạng thái thật từ máy chủ (nếu có). Đi tắt: đọc một lần khi mở trang, không tự làm mới.
(async () => {
  try {
    const r = await fetch('/api/models', { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    if (!Array.isArray(j.catalog) || !j.catalog.length) throw new Error('rong');
    live = j; C = j.catalog;
    for (const t of M.TASKS) if (assign[t] && !M.find(C, assign[t])) assign[t] = null;   // mô hình không còn trong kho
  } catch { live = null; }
  if ($('p-models')) render();
})();
