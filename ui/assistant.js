import * as M from './lib/markdown/index.js';
import * as I from './lib/inbox/index.js';
import * as D from './data.js';
import { addToInbox } from './docs.js';
import { show } from './nav.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const md = (src) => M.render(src);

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
    if (!files.length && await congCu(text, pending)) return;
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

const XEM_THI = /^(xem )?(lịch|lich) thi\s*\??$/i;
const NGHI = /^(nghỉ|nghi|dời|doi)\s+(.+)$/i;
const ngayCau = (s) => {
  const t = s.toLowerCase(), base = (off) => dayVN(off);
  if (/\b(ngày mai|mai)\b/.test(t)) return base(1);
  if (/\b(hôm nay|hom nay)\b/.test(t)) return base(0);
  const m = t.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?\b/);
  if (!m) return null;
  const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : base(0).slice(0, 4);
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
};
const gioTu = (s) => { const m = s.match(/(\d{1,2})\s*(?::|h)\s*(\d{2})?/i); return m ? m[1].padStart(2, '0') + ':' + (m[2] ?? '00') : null; };
export function tachNghi(text) {
  const m = String(text).trim().match(NGHI); if (!m) return null;
  const doi = /^d/i.test(m[1]);
  let rest = m[2];
  const lyDo = rest.match(/\b(?:vì|vi|do|lý do)\s+(.+)$/i); if (lyDo) rest = rest.slice(0, lyDo.index);
  const phong = rest.match(/\bphòng\s+([^\s,]+)/i); if (phong) rest = rest.replace(phong[0], ' ');
  const sang = rest.match(/\bsang\s+(.+)$/i); if (sang) rest = rest.slice(0, sang.index);
  const ma = rest.match(/\b([A-Za-z]{2,5}\d{3,5}[A-Za-z]?)\b/);
  const ngay = ngayCau(rest);
  const gio = gioTu(rest.replace(/\b\d{1,2}\s*\/\s*\d{1,2}(\s*\/\s*\d{2,4})?\b/, ' '));
  return { loai: doi ? 'doi' : 'nghi', ngay, ma_mon: ma ? ma[1].toUpperCase() : null, gio, gio_moi: sang ? gioTu(sang[1]) : null, phong_moi: phong ? phong[1] : null, ly_do: lyDo ? lyDo[1].trim() : '' };
}

async function congCu(text, pending) {
  const box = pending.querySelector('.text');
  if (XEM_THI.test(text.trim())) { await hienLichThi(box); persist('ai', '(lịch thi)'); return true; }
  const q = tachNghi(text);
  if (!q) return false;
  if (!q.ngay) { box.innerHTML = md('Câu ' + (q.loai === 'doi' ? 'DỜI' : 'NGHỈ') + ' cần ngày, ví dụ “Nghỉ IT1108 3/12 vì thầy ốm” hoặc “Nghỉ mai”.'); return true; }
  const [c, r] = await api('/api/events/lich-nghi', q).catch(() => [0, {}]);
  if (c !== 200) { box.innerHTML = md(r.msg || 'Không gọi được máy chủ LifeAOS.'); return true; }
  theNghi(box, q, r); persist('ai', `(xem trước ${q.loai === 'doi' ? 'DỜI' : 'NGHỈ'} ${q.ma_mon ?? ''} ${q.ngay})`); $('chat-log').scrollTop = 1e9;
  return true;
}

function theNghi(box, q, r) {
  const TEN = q.loai === 'doi' ? 'DỜI' : 'NGHỈ';
  const li = (e) => `<li><b>${esc(e.title)}</b><div class="meta">${esc(hmd(e.start))}${e.place ? ' · ' + esc(e.place.name) : ''}</div></li>`;
  const daCo = r.da_co?.length ? `<p class="lich-note">Đã có NGHỈ / DỜI từ trước: ${r.da_co.map((e) => esc(e.title + ' ' + hmd(e.start))).join('; ')}.</p>` : '';
  if (!r.se_danh_dau.length) { box.innerHTML = `<p>Ngày ${esc(dmVN(q.ngay))}${q.ma_mon ? ' môn ' + esc(q.ma_mon) : ''}: không có buổi học nào khớp để đánh dấu ${TEN}.</p>${daCo}`; return; }
  box.innerHTML = `<p>Sẽ đánh dấu <b>${TEN}</b> ${r.se_danh_dau.length} buổi:</p><ul class="lich-list">${r.se_danh_dau.map(li).join('')}</ul>${daCo}
    <form class="lich-card">${q.loai === 'doi' ? `<div class="row2"><label>Giờ mới (HH:MM)<input name="gio_moi" value="${esc(q.gio_moi ?? '')}" placeholder="16:00"></label>
      <label>Phòng mới (không bắt buộc)<input name="phong_moi" maxlength="80" value="${esc(q.phong_moi ?? '')}"></label></div>` : ''}
      <label>Lý do${q.loai === 'doi' ? '' : ' (không bắt buộc)'}<input name="ly_do" maxlength="300" value="${esc(q.ly_do)}"></label>
      <label>Nguồn${r.nguon_do_duoc ? ' (LifeAOS dò thấy)' : ''}<input name="nguon" maxlength="120" value="${esc(r.nguon_do_duoc ?? '')}" placeholder="lời người dùng"></label>
      <div class="acts"><button class="pri" type="submit">Xác nhận ${TEN}</button><button type="button" data-k="bo">Bỏ</button><span class="lich-out" aria-live="polite"></span></div></form>`;
  const f = box.querySelector('form'), out = f.querySelector('.lich-out');
  f.querySelector('[data-k="bo"]').onclick = () => { box.innerHTML = md('Đã bỏ, không ghi gì.'); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { ...q, ly_do: f.ly_do.value, nguon: f.nguon.value, ...(f.gio_moi ? { gio_moi: f.gio_moi.value.trim(), phong_moi: f.phong_moi.value.trim() } : {}), xac_nhan: true };
    const [c, r2] = await api('/api/events/lich-nghi', body).catch(() => [0, { msg: 'Không gọi được máy chủ LifeAOS.' }]);
    if (c !== 200) { out.className = 'lich-out lich-err'; out.textContent = r2.msg || 'Lỗi'; return; }
    box.innerHTML = md(`Đã ghi **${TEN}** ${r2.buoi.length} buổi (nguồn: ${r2.overrides[0].source}).` +
      r2.buoi.map((x) => `\n- ${x.title} — ${hmd(x.start)}${x.cancelled ? ' · nghỉ' : ''}${x.place ? ' · ' + x.place.name : ''}`).join('') + '\n\nGỡ được ở “Xem lịch cá nhân”.');
    persist('ai', `Đã ghi ${TEN} ${q.ma_mon ?? ''} ${q.ngay}`);
  };
}

async function hienLichThi(box) {
  const [c, r] = await api('/api/events/lich-thi').catch(() => [0, {}]);
  if (c !== 200) { box.innerHTML = md('Không đọc được lịch thi từ máy chủ LifeAOS.'); return; }
  const a = r.sap_toi.map((x) => `- **${x.ten}** (${x.ma}) · ${String(x.bat_dau).includes('T') ? hmd(x.bat_dau) : dmVN(x.bat_dau) + ' (chưa rõ giờ)'}${x.phong ? ' · ' + x.phong : ''}${x.nguon === 'nhap_tay' ? ' · nhập tay' : ''}`);
  const b = r.trang_thai.map((x) => `- ${x.name}: ${x.status === 'du_kien' ? 'dự kiến' : 'đã thi'}${x.note ? ' — ' + x.note : ''}`);
  box.innerHTML = md('**Lịch thi sắp tới**\n' + (a.length ? a.join('\n') : '- Chưa có kỳ thi nào trong dữ liệu.') + (b.length ? '\n\n**Nhập tay: dự kiến / đã thi**\n' + b.join('\n') : '') +
    '\n\nThêm lịch thi môn chỉ báo miệng (vd quốc phòng) ở tab Thời khoá biểu › Lịch thi nhập tay.');
}
