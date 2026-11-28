// Tab Chatbot hỗ trợ (+ Giới thiệu): cùng id/lớp với khối chat của UC cũ để style.css áp nguyên. CHƯA nối mô hình AI: câu gợi ý trả lời bằng luật trên dữ liệu thật (data.js); câu tự do chờ AI (chỗ nối: reply()).
// Đính kèm chỉ trong trình duyệt; "Lưu vào Inbox tài liệu" / kéo thả ngoài tab chat đi qua addToInbox() của docs.js (chỉ tên + kích thước).
// md() = lõi markdown (escape trước, link chỉ http/https/mailto). Lịch sử: localStorage 'ucm-chat-history' (40 dòng).
import * as M from './lib/markdown/index.js';
import * as I from './lib/inbox/index.js';
import * as D from './data.js';
import { addToInbox } from './docs.js';
import { show } from './nav.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const md = (src) => M.render(src);

// Vài dòng CSS cho phần markdown mới (tiêu đề, trích dẫn, vạch) + thông báo nhỏ + dòng "đã lưu". Đi tắt như docs.js navCss:
// chèn từ JS vì style.css chưa có khối agent:chat; khi dọn style.css thì chuyển sang đó.
(function chatCss() {
  if (document.getElementById('chat-v-css')) return;
  const st = document.createElement('style'); st.id = 'chat-v-css';
  st.textContent = '.text h1,.text h2,.text h3,.text h4,.text h5,.text h6{margin:.9em 0 .4em;line-height:1.3;font-weight:650}' +
    '.text h1{font-size:1.3em}.text h2{font-size:1.18em}.text h3{font-size:1.08em}.text h4,.text h5,.text h6{font-size:1em}' +
    '.text>:first-child{margin-top:0}.text blockquote{margin:.4em 0 .9em;padding:.2em 0 .2em 12px;border-left:3px solid var(--line);color:var(--ink-2)}' +
    '.text hr{border:0;border-top:1px solid var(--line);margin:1em 0}.text del{opacity:.7}' +
    '.msg .saved-note{font-size:12.5px;color:var(--ink-2);margin-top:6px;text-align:right}' +
    '.uc-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:60;background:var(--ink);color:var(--sheet);' +
    'border-radius:10px;padding:10px 14px;font-size:14px;box-shadow:0 6px 24px rgba(0,0,0,.18);display:flex;gap:12px;align-items:center;max-width:min(92vw,560px)}' +
    '.uc-toast[hidden]{display:none}.uc-toast button{background:none;border:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit;padding:0}';
  document.head.appendChild(st);
})();
let toastTimer = 0;
function toast(text, action) {
  let el = document.getElementById('uc-toast');
  if (!el) { el = document.createElement('div'); el.id = 'uc-toast'; el.className = 'uc-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = '<span>' + esc(text) + '</span>' + (action ? '<button type="button">' + esc(action[0]) + '</button>' : '');
  if (action) el.querySelector('button').onclick = () => { el.hidden = true; action[1](); };
  el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}
const openInbox = ['Mở Inbox', () => show('ib')];

// Cùng 4 câu gợi ý như bản cũ (STARTERS).
const STARTERS = ['Hôm nay mình nên làm gì?', 'Tuần này có hạn nộp nào?', 'Ngày mai học gì, phòng nào?', 'Tìm tài liệu Giải tích I'];
const NOTE = '\n\n(Trả lời theo luật từ dữ liệu LifeAOS — chưa nối mô hình AI.)';
const hmVN = (iso) => String(iso).slice(11, 16);
const dmVN = (iso) => String(iso).slice(8, 10) + '/' + String(iso).slice(5, 7);
const dayVN = (off = 0) => new Date(Date.now() + 7 * 3600e3 + off * 864e5).toISOString().slice(0, 10);
const tenMon = (L, code) => L?.hoc_phan?.[code]?.ten ?? '';
async function lichNgay(day) {
  const [ev, L] = await Promise.all([D.events(day + 'T00:00:00+07:00', day + 'T23:59:00+07:00'), D.school()]);
  if (!ev) return null;
  return ev.items.filter((e) => !e.cancelled).map((e) => {
    const code = String(e.title).split(' ')[0];
    return '- ' + hmVN(e.start) + (e.end ? '–' + hmVN(e.end) : '') + ' **' + e.title + '**' + (tenMon(L, code) ? ' · ' + tenMon(L, code) : '') + (e.place?.name ? ', phòng ' + e.place.name : '');
  });
}
// Câu gợi ý trả lời bằng thuật toán trên dữ liệu thật (tầng 0); câu khác chờ nối mô hình AI.
const REPLIES = {
  [STARTERS[0]]: async () => {
    const [lich, td] = await Promise.all([lichNgay(dayVN()), D.today()]);
    if (!lich && !td) return null;
    const han = (td?.han ?? []).slice(0, 3).map((h) => '- Hạn **' + h.title + '** · ' + hmVN(h.due) + ' ' + dmVN(h.due));
    return '**Lịch hôm nay**\n' + (lich?.length ? lich.join('\n') : '- Không có buổi nào.') + '\n\n**Hạn gần nhất**\n' + (han.length ? han.join('\n') : '- Không có hạn trong 14 ngày.') +
      '\n\nGợi ý: dùng khoảng trống giữa các buổi cho phiên tập trung ở tab Ví thời gian.';
  },
  [STARTERS[1]]: async () => {
    const td = await D.today(); if (!td) return null;
    const end = dayVN(7 - ((new Date(Date.now() + 7 * 3600e3).getUTCDay() + 6) % 7) - 1);
    const xs = td.han.filter((h) => h.due.slice(0, 10) <= end);
    return xs.length ? 'Tuần này (tới Chủ nhật ' + dmVN(end) + ') có ' + xs.length + ' hạn:\n' + xs.map((h) => '- **' + h.title + '** · ' + hmVN(h.due) + ' ' + dmVN(h.due)).join('\n')
      : 'Tuần này không có hạn nào trong dữ liệu LifeAOS đã đọc.';
  },
  [STARTERS[2]]: async () => {
    const lich = await lichNgay(dayVN(1)); if (!lich) return null;
    return 'Ngày mai (' + dmVN(dayVN(1)) + '):\n' + (lich.length ? lich.join('\n') : '- Không có buổi nào.');
  },
};
// "Tìm tài liệu <từ khoá>": tìm không dấu trong chỉ mục thư mục tài liệu (tên tệp + đường dẫn).
async function timTaiLieu(q) {
  const ix = await D.kho('docs-index'); if (!ix?.files) return null;
  const k = I.fold(q); if (!k) return null;
  const xs = ix.files.filter((f) => I.fold(f.p).includes(k)).slice(0, 12);
  if (!xs.length) return 'Không thấy tệp nào khớp "' + q + '" trong thư mục tài liệu.';
  const mb = (b) => (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
  return '### Tài liệu khớp "' + q + '"\n\n| Tệp | Thư mục | Cỡ |\n|---|---|--:|\n' +
    xs.map((f) => { const p = f.p.split('/'); return '| ' + p.pop().replace(/\|/g, '/') + ' | ' + p.join(' / ').replace(/\|/g, '/') + ' | ' + mb(f.size) + ' |'; }).join('\n') +
    '\n\nMở tab **Tài liệu** để xem đủ.';
}
async function reply(text, files) {
  // CHỖ NỐI SAU: gọi mô hình AI thật cho câu tự do.
  if (REPLIES[text]) { const r = await REPLIES[text]().catch(() => null); return (r ?? D.WAIT + ': chưa đọc được dữ liệu từ máy chủ LifeAOS.') + NOTE; }
  const m = String(text).match(/^tìm (?:tài liệu|tệp|file)\s+(.+)/i);
  if (m) { const r = await timTaiLieu(m[1].trim()).catch(() => null); return (r ?? D.WAIT + ': chưa có chỉ mục thư mục tài liệu.') + NOTE; }
  if (!text && files.length) return 'Mình đã nhận ' + files.length + ' tệp (chỉ trong trình duyệt). Đọc nội dung tệp cần mô hình AI, chưa nối.' + NOTE;
  return 'Câu này cần mô hình AI, chưa nối ở Trợ lý. Mình trả lời được: các câu gợi ý ở trên, "Tìm tài liệu <từ khoá>", và thêm lịch bằng câu thường (vd "Thứ 7 9h họp lớp ở D3-201").' + NOTE;
}

const log = $('chat-inner'), input = $('input'), send = $('send');
const KEY = 'ucm-chat-history';
let history = [];
try { history = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { history = []; }

function addMsg(role, text, opts = {}) {
  $('hello').hidden = true;
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'me' ? 'me' : 'ai') + (opts.err ? ' err' : '');
  el.innerHTML = role === 'me' ? `<div class="bubble">${esc(text)}</div>`
    : `<div class="who" aria-hidden="true">LifeAOS</div><div class="text">${opts.thinking ? '<span class="thinking" aria-label="Đang trả lời"><i></i><i></i><i></i></span>' : md(text)}</div>`;
  log.appendChild(el); $('chat-log').scrollTop = 1e9;
  return el;
}
function persist(role, text) {
  history.push({ role, text }); history = history.slice(-40);
  try { localStorage.setItem(KEY, JSON.stringify(history)); } catch {}
}
for (const m of history) addMsg(m.role, m.text);

/* tệp đính kèm (chỉ trong trình duyệt) */
let atts = [];
function renderAtts() {
  $('attachments').innerHTML = atts.map((a, i) => `<div class="att">
    ${a.isImage ? `<img src="${a.url}" alt="">` : `<span class="doc" aria-hidden="true">${esc((a.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase())}</span>`}
    <span class="nm"><b title="${esc(a.name)}">${esc(a.name)}</b><label title="Khi gửi, ghi tên + kích thước tệp vào Inbox tài liệu (kho trên máy này)"><input type="checkbox" data-save="${i}" ${a.save ? 'checked' : ''}> Lưu vào Inbox tài liệu</label></span>
    <button class="x" data-i="${i}" aria-label="Bỏ ${esc(a.name)}">×</button></div>`).join('');
  $('attachments').querySelectorAll('.x').forEach((b) => b.onclick = () => { atts.splice(+b.dataset.i, 1); renderAtts(); });
  $('attachments').querySelectorAll('[data-save]').forEach((c) => c.onchange = () => { const a = atts[+c.dataset.save]; if (a) a.save = c.checked; });
  autosize();
}
function attach(fileList) {
  for (const f of [...fileList].slice(0, 6 - atts.length)) {
    const img = f.type.startsWith('image/');
    // Mặc định KHÔNG lưu: người dùng tự tick "Lưu vào Inbox tài liệu".
    atts.push({ name: f.name, size: f.size, isImage: img, url: img ? URL.createObjectURL(f) : '', save: false });
  }
  renderAtts();
}
$('chat-file').onchange = (e) => { attach(e.target.files); e.target.value = ''; };
$('attach').onclick = () => $('chat-file').click();

function ask(text) {
  text = text.trim();
  const files = atts.slice();
  if (!text && !files.length) return;
  $('t-chat')?.click();
  const bubble = addMsg('me', text || '(gửi tệp đính kèm)');
  if (files.length) bubble.insertAdjacentHTML('afterbegin', `<div class="sent-files">${files.map((a) => a.isImage ? `<img src="${a.url}" alt="${esc(a.name)}">` : `<span>📄 ${esc(a.name)}</span>`).join('')}</div>`);
  const toSave = files.filter((a) => a.save);
  let savedNote = '';
  if (toSave.length) {
    const r = addToInbox(toSave, 'chat');
    if (r) {
      savedNote = 'Đã lưu vào Inbox tài liệu: ' + r.added + ' tệp' + (r.placed ? ' (LifeAOS tự xếp ' + r.placed + ')' : '') + (r.rejected.length ? '; bỏ qua ' + r.rejected.length : '') + '.';
      bubble.insertAdjacentHTML('beforeend', `<div class="saved-note">${esc(savedNote)}</div>`);
      toast(r.msg, openInbox);
    }
  }
  persist('me', (text || '') + (files.length ? `\n📎 ${files.map((a) => a.name).join(', ')}` : '') + (savedNote ? '\n' + savedNote : ''));
  atts = []; renderAtts();
  input.value = ''; autosize(); send.disabled = true;
  const pending = addMsg('ai', '', { thinking: true });
  setTimeout(async () => {
    if (!files.length && !REPLIES[text] && !/^tìm (tài liệu|tệp|file)\s/i.test(text) && await lichTrongChat(text, pending)) return;
    const out = await reply(text, files);
    pending.querySelector('.text').innerHTML = md(out); persist('ai', out);
    $('chat-log').scrollTop = 1e9;
  }, 500);
}
function autosize() {
  input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 200) + 'px';
  send.disabled = !input.value.trim() && !atts.length;
}
input.addEventListener('input', autosize);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(input.value); } });
$('form').onsubmit = (e) => { e.preventDefault(); ask(input.value); };

$('starters').innerHTML = STARTERS.map((s) => `<button class="chip">${esc(s)}</button>`).join('');
$('starters').querySelectorAll('.chip').forEach((b) => b.onclick = () => ask(b.textContent));

// Kéo thả: ở tab chat → đính kèm; tab khác → vào Inbox tài liệu (như bản cũ) qua addToInbox(), báo bằng thông báo nhỏ.
// Ô #drop của tab Tài liệu tự lo (docs.js) nên bỏ qua để không thêm hai lần. Chỉ nhận kéo TỆP (không chữ / liên kết).
const chatOn = () => $('p-chat').classList.contains('on');
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e) || e.target.closest?.('#drop')) return;
  e.preventDefault();
  if (chatOn()) $('p-chat').classList.add('dragging');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('p-chat').classList.remove('dragging'); });
document.addEventListener('drop', (e) => {
  if (e.target.closest?.('#drop')) return;
  const files = e.dataTransfer?.files;
  if (!files?.length) return;
  e.preventDefault(); $('p-chat').classList.remove('dragging');
  if (chatOn()) { attach(files); return; }
  const r = addToInbox(files);
  if (r) toast(r.msg, openInbox);
});
document.addEventListener('uc-show', (e) => { if (e.detail === 'chat') input.focus(); });

/* Lịch cá nhân qua Trợ lý: câu thường → POST /api/events/parse → thẻ nháp sửa được → POST /api/events. "Xem lịch cá nhân" → danh sách + Huỷ.
   Luật huỷ (30 phút cuối, "đã báo ai") nằm ở máy chủ (events-classify.mjs); ở đây chỉ hiện lời máy chủ trả. */
const LOAI = { hoc: 'Buổi học', thi: 'Thi', hen: 'Hẹn với người khác', tu_to_chuc: 'Tự tổ chức (có địa điểm)', ca_nhan: 'Việc cá nhân' };
const XEM_LICH = /^(xem )?(lịch|lich)( cá nhân| ca nhan| của tôi| cua toi| sắp tới| sap toi)?\s*$/i;
const toLocal = (iso) => (iso ? String(iso).slice(0, 16) : '');
const fromLocal = (v) => (v ? v + ':00+07:00' : null);
const hmd = (iso) => { const s = String(iso || ''); return s ? `${s.slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}` : 'chưa có giờ'; };
async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch {}
  return [r.status, j ?? {}];
}

(function lichCss() {
  if (document.getElementById('lich-css')) return;
  const st = document.createElement('style'); st.id = 'lich-css';
  st.textContent = '.lich-card{border:1px solid var(--line);border-radius:var(--r-m);padding:12px 14px;background:var(--sheet);display:grid;gap:8px;max-width:560px}' +
    '.lich-card label{display:grid;gap:3px;font-size:13px;color:var(--ink-2)}.lich-card input,.lich-card select{font:inherit;font-size:14px;padding:6px 8px;border:1px solid var(--line);border-radius:var(--r-s);background:var(--paper);color:var(--ink)}' +
    '.lich-card .row2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.lich-card .acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
    '.lich-card button,.lich-note button{font:inherit;font-size:14px;border-radius:999px;padding:6px 14px;cursor:pointer;border:1px solid var(--line);background:var(--sheet);color:var(--ink)}' +
    '.lich-card button.pri{background:var(--blue);border-color:var(--blue);color:var(--blue-ink)}.lich-note{font-size:13px;color:var(--ink-2)}.lich-err{font-size:13px;color:var(--red)}' +
    '.lich-list{list-style:none;padding:0;margin:0;display:grid;gap:8px;max-width:620px}.lich-list li{border:1px solid var(--line);border-radius:var(--r-m);padding:9px 12px;background:var(--sheet)}' +
    '.lich-list li.off{opacity:.6}.lich-list li.off b{text-decoration:line-through}.lich-list .meta{font-size:13px;color:var(--ink-2)}.lich-list .tag{font-size:12px;border-radius:999px;padding:1px 8px;background:var(--grid);color:var(--ink-2);margin-left:6px}' +
    '.lich-list .tag.dg{background:var(--amber-wash);color:var(--amber)}.lich-list form{display:grid;gap:6px;margin-top:8px}.lich-list form input{font:inherit;font-size:14px;padding:6px 8px;border:1px solid var(--line);border-radius:var(--r-s);background:var(--paper);color:var(--ink)}' +
    '.lich-list button{font:inherit;font-size:13px;border-radius:999px;padding:3px 12px;cursor:pointer;border:1px solid var(--line);background:var(--sheet);color:var(--ink)}' +
    '.lich-hint{font-size:13.5px;color:var(--ink-2);margin-top:14px}.lich-hint button{font:inherit;font-size:13.5px;background:none;border:0;color:var(--blue);text-decoration:underline;cursor:pointer;padding:0}' +
    '@media (max-width:520px){.lich-card .row2{grid-template-columns:1fr}}';
  document.head.appendChild(st);
})();

(function lichHint() {
  const h = $('hello');
  if (!h || $('lich-hint')) return;
  h.insertAdjacentHTML('beforeend', '<p class="lich-hint" id="lich-hint">Thêm lịch bằng câu thường, ví dụ “Hôm nay đi xem phim CGV tại Times City với lớp lúc 7h30”. <button type="button">Xem lịch cá nhân</button></p>');
  h.querySelector('#lich-hint button').onclick = () => ask('Xem lịch cá nhân');
})();

/** Trả true nếu câu là việc lịch (đã trả lời trong `pending`). */
async function lichTrongChat(text, pending) {
  const box = pending.querySelector('.text');
  if (XEM_LICH.test(text.trim())) { await hienLich(box); persist('ai', '(danh sách lịch cá nhân)'); return true; }
  let c, r;
  try { [c, r] = await api('/api/events/parse', { text }); } catch { return false; }
  if (c !== 200 || !r.draft?.la_lich) return false;
  theNhap(box, text, r.draft, r.src);
  persist('ai', `(bản nháp lịch: ${r.draft.title} — ${hmd(r.draft.start)})`);
  $('chat-log').scrollTop = 1e9;
  return true;
}

function theNhap(box, text, d, src) {
  const opts = Object.entries(LOAI).filter(([k]) => k !== 'thi').map(([k, v]) => `<option value="${k}"${k === d.kind ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const mo = d.gio_mo_ho ? `<div class="lich-note">Mình hiểu là <b>${esc(d.gio_mo_ho.chon)}</b>. <button type="button" data-k="doi">Đổi thành ${esc(d.gio_mo_ho.khac)}</button></div>` : '';
  const thieu = d.thieu?.includes('gio') ? '<div class="lich-err">Câu chưa có giờ: điền giờ bắt đầu bên dưới.</div>' : '';
  box.innerHTML = `<p>Mình tách được lịch này${src === 'ai' ? ' (có nhờ AI)' : ''}, bạn sửa nếu sai rồi bấm <b>Thêm vào lịch</b>:</p>
    <form class="lich-card">${thieu}${mo}
      <label>Tên<input name="title" maxlength="160" required value="${esc(d.title)}"></label>
      <div class="row2"><label>Bắt đầu<input type="datetime-local" name="start" required value="${toLocal(d.start)}"></label>
      <label>Kết thúc (không bắt buộc)<input type="datetime-local" name="end" value="${toLocal(d.end)}"></label></div>
      <div class="row2"><label>Địa điểm (có địa điểm mới áp luật đúng giờ)<input name="place" maxlength="120" value="${esc(d.place?.name ?? '')}"></label>
      <label>Loại<select name="kind">${opts}</select></label></div>
      ${d.voi ? `<div class="lich-note">Đi cùng: ${esc(d.voi)}</div>` : ''}
      <div class="acts"><button class="pri" type="submit">Thêm vào lịch</button><button type="button" data-k="bo">Bỏ</button>
      ${(d.thieu?.length || d.gio_mo_ho) && src !== 'ai' ? '<button type="button" data-k="ai" title="Gọi mô hình AI (Gemini, cần khoá API miễn phí)">Nhờ AI tách lại</button>' : ''}<span class="lich-out" aria-live="polite"></span></div>
    </form>`;
  const f = box.querySelector('form'), out = f.querySelector('.lich-out');
  f.querySelector('[data-k="doi"]')?.addEventListener('click', (e) => {
    const g = d.gio_mo_ho; f.start.value = toLocal(g.khac_iso);
    d.gio_mo_ho = { chon: g.khac, khac: g.chon, chon_iso: g.khac_iso, khac_iso: g.chon_iso };
    e.target.closest('.lich-note').innerHTML = `Đã đổi thành <b>${esc(d.gio_mo_ho.chon)}</b>.`;
  });
  f.querySelector('[data-k="bo"]').onclick = () => { box.innerHTML = md('Đã bỏ, không thêm lịch.'); };
  f.querySelector('[data-k="ai"]')?.addEventListener('click', async () => {
    out.className = 'lich-out lich-note'; out.textContent = 'Đang hỏi AI…';
    const [c, r] = await api('/api/events/parse', { text, ai: true }).catch(() => [0, {}]);
    if (c === 200 && r.draft) theNhap(box, text, r.draft, r.src === 'ai' ? 'ai' : 'da_thu_ai');
    if (r.src !== 'ai') { const o = box.querySelector('.lich-out'); o.className = 'lich-out lich-note'; o.textContent = 'AI không giúp được (chưa có khoá hoặc lỗi), giữ bản tách bằng quy tắc.'; }
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { title: f.title.value, start: fromLocal(f.start.value), end: fromLocal(f.end.value), place: f.place.value.trim() || null, kind: f.kind.value, voi: d.voi };
    const [c, r] = await api('/api/events', body).catch(() => [0, { msg: 'Không gọi được máy chủ LifeAOS.' }]);
    if (c !== 200) { out.className = 'lich-out lich-err'; out.textContent = r.msg || r.error || 'Lỗi'; return; }
    const ev = r.event;
    box.innerHTML = md(`${r.trung ? 'Lịch này đã có sẵn' : 'Đã thêm vào lịch'}: **${ev.title}** — ${hmd(ev.start)}${ev.place ? ', ' + ev.place.name : ''} (${LOAI[ev.kind]}).` +
      (ev.dung_gio ? '\n\nCó địa điểm → áp luật đúng giờ (nhắc theo thời gian đi). Không huỷ được trong 30 phút cuối.' : '\n\nKhông áp luật đúng giờ (không có địa điểm hoặc việc cá nhân): chỉ nhắc, không khoá.'));
    persist('ai', `Đã thêm lịch: ${ev.title} — ${hmd(ev.start)}`);
  };
}

async function hienLich(box) {
  const [c, r] = await api('/api/events').catch(() => [0, {}]);
  if (c !== 200) { box.innerHTML = md('Không đọc được lịch (máy chủ LifeAOS chưa có API lịch).'); return; }
  if (!r.items.length) { box.innerHTML = md('Chưa có lịch nào trong 14 ngày tới. Gõ một câu như “Mai 9h học bù ở D3-101” để thêm.'); return; }
  box.innerHTML = '<p>Lịch 14 ngày tới (buổi học / thi lấy từ nguồn trường, chỉ đọc):</p><ul class="lich-list">' + r.items.map((e) => `<li data-id="${esc(e.id)}"${e.cancelled ? ' class="off"' : ''}>
    <b>${esc(e.title)}</b><span class="tag">${esc(LOAI[e.kind] ?? e.kind)}</span>${e.dung_gio ? '<span class="tag dg">đúng giờ</span>' : ''}
    <div class="meta">${esc(hmd(e.start))}${e.end ? '–' + esc(String(e.end).slice(11, 16)) : ''}${e.place ? ' · ' + esc(e.place.name) : ''}${e.source === 'truong' ? ' · nguồn trường' : ''}${e.cancelled ? ` · đã huỷ${e.cancelled.chua_bao ? ' (<b>chưa báo ai</b>)' : ''}` : ''}</div>
    ${!e.cancelled && e.luat?.huy !== 'khong' ? '<button type="button" data-huy>Huỷ…</button>' : ''}</li>`).join('') + '</ul>';
  box.querySelectorAll('[data-huy]').forEach((b) => b.onclick = () => formHuy(b.closest('li'), r.items.find((x) => x.id === b.closest('li').dataset.id)));
}

function formHuy(li, ev) {
  if (li.querySelector('form')) return;
  li.insertAdjacentHTML('beforeend', `<form><input name="reason" maxlength="300" placeholder="Lý do huỷ${ev.kind === 'hoc' ? ' (bắt buộc nếu còn dưới 30 phút)' : ''}">
    <input name="da_bao" maxlength="120" placeholder="Đã báo huỷ cho ai? (tên người, hoặc “chưa”)"${ev.luat?.hoi_bao ? '' : ' hidden'}>
    <div><button type="submit">Xác nhận huỷ</button> <span class="lich-out" aria-live="polite"></span></div></form>`);
  const f = li.querySelector('form'), out = f.querySelector('.lich-out');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const [c, r] = await api('/api/events/cancel', { id: ev.id, reason: f.reason.value, da_bao: f.da_bao.hidden ? undefined : f.da_bao.value })
      .catch(() => [0, { msg: 'Không gọi được máy chủ LifeAOS.' }]);
    if (c === 409 && r.code === 'hoi_bao') { f.da_bao.hidden = false; f.da_bao.focus(); }
    if (c !== 200) { out.className = 'lich-out lich-err'; out.textContent = r.hoi || r.msg || r.error || 'Lỗi'; return; }
    li.classList.add('off'); f.remove(); li.querySelector('[data-huy]')?.remove();
    li.querySelector('.meta').insertAdjacentHTML('beforeend', ' · đã huỷ');
    if (r.nhac) { li.insertAdjacentHTML('beforeend', `<div class="lich-err">${esc(r.nhac)}</div>`); toast(r.nhac); }
  };
}
