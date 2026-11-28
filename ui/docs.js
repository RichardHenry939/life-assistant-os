// Tab Inbox tài liệu (#p-ib), dựng theo lớp CSS bản cũ. Chỉ mục tệp thật đọc từ kho (data.js, docs-index); xếp theo luật (lõi ui/lib/inbox), không bao giờ xoá file.
// Đi tắt: tệp bạn thả vào chỉ ghi TÊN + KÍCH THƯỚC vào localStorage (KHO; ?reset xoá), chưa chép / dời tệp thật (cần API ghi); "Mở trong thư mục" mờ — cần vỏ máy tính.
// Khung chip + ô tìm và vài dòng CSS dựng từ JS (không sửa khối HTML/CSS chung); khi dọn index.html/style.css thì chuyển sang đó.
import { show } from './nav.js';
import * as I from './lib/inbox/index.js';
import * as D from './data.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ROOT = 'LifeAOS';   // tên thư mục gốc; đổi theo chỉ mục thật (thư mục tài liệu trong Cài đặt)
const KHO = 'uc-mau-inbox-v1';

// Giống STATUS bản cũ; "thinking" đổi chữ vì xếp theo luật, không phải model.
const STATUS = { queued: ['Đang chờ', ''], reading: ['Đang đọc nội dung', ''], thinking: ['Đang chọn thư mục', ''],
  needs_choice: ['Cần bạn chọn thư mục', 'ask'], placed: ['Đã xếp', 'ok'], error: ['Lỗi', 'err'], duplicate: ['Đã có trên máy', 'ok'] };
const crumbs = (p) => esc(p || '').split('\\').join('<span class="sep">/</span>');

// ---------- DỮ LIỆU THẬT ----------
// Chỉ mục tệp thật: kho data/docs-index.json (máy chủ quét thư mục tài liệu; chỉ TÊN, đường dẫn, cỡ). Mục chỉ mục chỉ đọc, không Hoàn tác.
// Luật xếp: mã môn → thư mục theo tên học phần trong kho trường (khi thư mục đó có thật). Chưa biết "môn đang học lúc file tới" → không gợi ý theo lịch.
let FOLDERS = [];
const RULES = { courses: [], kinds: I.DEFAULT_KINDS };
let CURRENT = '';
let WATCH = { name: '', ready: 0 };
let INDEX = [], IDX_INFO = null;
const SAMPLE = () => I.emptyState([]);
const ALL = () => ST.items.concat(INDEX);
async function loadIndex() {
  const [ix, L] = await Promise.all([D.kho('docs-index'), D.school()]);
  if (ix && Array.isArray(ix.files)) {
    ROOT = String(ix.root || '').split(/[\\/]/).filter(Boolean).pop() || ROOT;
    const dirs = new Set();
    INDEX = ix.files.map((f, k) => {
      const parts = String(f.p).split('/'); const rel = parts.join('\\');
      for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('\\'));
      return { id: 'ix-' + k, name: parts[parts.length - 1], size: f.size, status: 'placed', placedBy: 'scan', relPath: rel, mtime: f.mtime ?? 0 };
    }).sort((x, y) => y.mtime - x.mtime);   // "Mới nhận" = tệp đổi gần nhất trước
    FOLDERS = [...dirs].sort((x, y) => x.localeCompare(y, 'vi'));
    ST.folders = [...new Set([...FOLDERS, ...ST.folders])];
    IDX_INFO = { so_tep: ix.so_tep ?? INDEX.length, so_mon: ix.so_mon, at: ix.scannedAt, inbox: Object.entries(ix.groups ?? {}).find(([, g]) => g.loai === 'inbox')?.[0] ?? '' };
    WATCH = { name: IDX_INFO.inbox || '', ready: ix.groups?.[IDX_INFO.inbox]?.so_tep ?? 0 };
  }
  const tops = new Set(FOLDERS.filter((f) => !f.includes('\\')));
  RULES.courses = Object.entries(L?.hoc_phan ?? {}).filter(([, v]) => tops.has(v.ten)).map(([code, v]) => ({ code, folder: v.ten }));
}

// ---------- ĐIỀU HƯỚNG 2 TẦNG ----------
const PAGE = 50;
const NEW = '__new';   // chip "Mới nhận"
const PENDING = new Set(['needs_choice', 'error', 'queued', 'reading', 'thinking']);
const NAV = { course: NEW, cat: null, q: '', limit: PAGE };
const segs = (it) => String(it.relPath || it.suggestion || it.dupOf || '').split('\\');
const courseOf = (it) => (it.placedBy === 'scan' && segs(it).length < 2 ? '(thư mục gốc)' : (it.relPath || it.suggestion || it.dupOf ? segs(it)[0] : '')) || I.INBOX;
// Danh mục: thư mục con ngay dưới môn; đã xếp thẳng vào thư mục môn → "(thư mục môn)". Gợi ý (chưa có tên file) đọc khác.
const catOf = (it) => { const p = segs(it); const deep = it.relPath || it.dupOf ? p.length > 2 : p.length > 1; return deep ? p[1] : '(thư mục môn)'; };
// Tìm không dấu: lõi `fold` bỏ dấu + coi _ - . như dấu cách, nên "bai tap" khớp "Bai_tap", "đề" khớp "De".
const hits = (it, q) => !q || I.fold(it.name).includes(q);
function navCss() {
  if (document.getElementById('ibn-css')) return;
  const st = document.createElement('style'); st.id = 'ibn-css';
  st.textContent = '.ibn{margin:14px 0 10px;display:grid;gap:8px}.ibn-row{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;scrollbar-width:thin}' +
    '.ibn-row .chip{white-space:nowrap;flex:none;padding:5px 12px;font-size:13.5px}.ibn-row .chip[aria-pressed="true"]{background:var(--blue);border-color:var(--blue);color:var(--blue-ink)}' +
    '.ibn-row .chip small{margin-left:5px;opacity:.75;font-weight:600}.ibn-row.l2 .chip{font-size:12.5px;padding:3px 10px}' +
    '.ibn-q{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;padding:8px 12px;font:inherit;background:var(--sheet);color:var(--ink)}' +
    '.ibn-more{display:block;margin:12px auto 0}';
  document.head.appendChild(st);
}
function navBox() {
  let box = document.getElementById('ib-nav');
  if (!box) { box = document.createElement('div'); box.id = 'ib-nav'; box.className = 'ibn'; $('#files').before(box); }
  return box;
}
// Các mục đang xem: lọc theo chip + ô tìm; mục chờ nổi đầu, còn lại giữ thứ tự mới nhận (lõi thêm file mới lên đầu).
function viewItems() {
  const q = I.fold(NAV.q);
  let xs = ALL().filter((it) => hits(it, q));
  if (!q && NAV.course !== NEW) xs = xs.filter((it) => courseOf(it) === NAV.course && (NAV.cat === null || catOf(it) === NAV.cat));
  return [...xs.filter((it) => PENDING.has(it.status)), ...xs.filter((it) => !PENDING.has(it.status))];
}
function renderNav() {
  navCss();
  const box = navBox();
  const by = new Map();
  for (const it of ALL()) by.set(courseOf(it), (by.get(courseOf(it)) || 0) + 1);
  const courses = [...by.keys()].sort((a, b) => (a === I.INBOX) - (b === I.INBOX) || a.localeCompare(b, 'vi'));
  const chip = (lv, v, label, n, on) => `<button class="chip" data-${lv}="${esc(v)}" aria-pressed="${on}">${esc(label)}${n != null ? `<small>${n}</small>` : ''}</button>`;
  let h = `<input class="ibn-q" type="search" placeholder="Tìm tên file, không cần dấu" title="Không cần dấu; dấu cách = gạch dưới" aria-label="Tìm trong Inbox" value="${esc(NAV.q)}">`;
  h += '<div class="ibn-row" role="group" aria-label="Môn">' + chip('c', NEW, 'Mới nhận', null, NAV.course === NEW && !NAV.q) +
    courses.map((c) => chip('c', c, c, by.get(c), NAV.course === c && !NAV.q)).join('') + '</div>';
  if (NAV.course !== NEW && !NAV.q) {
    const cats = new Map();
    for (const it of ALL()) if (courseOf(it) === NAV.course) cats.set(catOf(it), (cats.get(catOf(it)) || 0) + 1);
    if (cats.size > 1) h += '<div class="ibn-row l2" role="group" aria-label="Danh mục">' + chip('k', '', 'Tất cả', null, NAV.cat === null) +
      [...cats.keys()].sort((a, b) => a.localeCompare(b, 'vi')).map((k) => chip('k', k, k, cats.get(k), NAV.cat === k)).join('') + '</div>';
  }
  if (NAV.q) h += '<p class="note" style="margin:0">Đang tìm trong toàn Inbox (bỏ qua chip môn).</p>';
  box.innerHTML = h;
  const qi = box.querySelector('.ibn-q');
  qi.oninput = () => { NAV.q = qi.value; NAV.limit = PAGE; render(); const n = navBox().querySelector('.ibn-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  box.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { NAV.course = b.dataset.c; NAV.cat = null; NAV.q = ''; NAV.limit = PAGE; render(); });
  box.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => { NAV.cat = b.dataset.k === '' ? null : b.dataset.k; NAV.limit = PAGE; render(); });
}

// ---------- KHO (đi tắt: localStorage, xem đầu tệp) ----------
let ST = SAMPLE();
let MSG = '';
function loadStore() {
  try {
    if (/[?&]reset\b/.test(location.search)) localStorage.removeItem(KHO);   // ?reset chỉ xoá lúc mở trang
    const j = I.parseState(JSON.parse(localStorage.getItem(KHO) || 'null'));
    // Bỏ mục còn sót từ bộ mẫu cũ (id m1–m5, o-MAU…).
    if (j) ST = { ...j, items: j.items.filter((it) => !/^(m\d$|o-MAU)/.test(it.id)) };
  } catch (e) { /* không có / hỏng kho → để trống */ }
}
function saveStore() {
  try { localStorage.setItem(KHO, JSON.stringify(ST)); return true; } catch (e) { return false; }
}
const saved = (msg) => { MSG = msg + (saveStore() ? ' Đã ghi (kho trên máy này).' : ' Trình duyệt không cho ghi kho — tải lại sẽ mất.'); };

function render() {
  $('#ib-source').textContent = (IDX_INFO ? 'Thư mục tài liệu "' + ROOT + '": ' + IDX_INFO.so_tep + ' tệp, ' + (IDX_INFO.so_mon ?? '–') + ' thư mục môn, quét lúc ' +
      new Date(IDX_INFO.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) + (WATCH.name ? ' · "' + WATCH.name + '" có ' + WATCH.ready + ' tệp' : '') +
      '. Tệp có sẵn chỉ hiện để xem; tệp bạn thả vào đây được xếp theo luật (chỉ ghi tên + cỡ trong trình duyệt).'
    : D.WAIT + ': chưa có chỉ mục thư mục tài liệu (máy chủ quét theo Cài đặt › Tài liệu).') + (MSG ? ' ' + MSG : '');
  const waiting = I.counts(ST).waiting;
  const c = $('#c-ib'); c.hidden = !waiting; c.textContent = waiting;
  // Bản cũ: syncBadges() đưa số của tab con lên .gcount của nhóm. Ở đây chỉ làm cho nhóm Tài liệu (không đụng nhóm khác).
  const gc = document.querySelector('.grp[data-g="docs"] .gcount');
  if (gc) { gc.textContent = waiting ? String(waiting) : ''; gc.hidden = !waiting; gc.classList.toggle('warn', !!waiting); }
  renderNav();
  const all = viewItems(), shown = all.slice(0, NAV.limit);
  $('#files').innerHTML = (all.length ? '' : IDX_INFO || ST.items.length ? '<p class="note">Không có file nào khớp.</p>' : D.waitHTML('Chưa có tệp nào: chỉ mục thư mục tài liệu chưa đọc được.')) + shown.map((it) => {
    const [label, cls] = it.placedBy === 'scan' ? ['Có sẵn', 'ok'] : STATUS[it.status] || [it.status, ''];
    let body = '';
    if (it.status === 'placed') body = `<div class="path">${crumbs(ROOT + '\\' + it.relPath)}</div>
      <div class="meta">${it.placedBy === 'you' ? 'Bạn chọn thư mục' : it.placedBy === 'scan' ? 'Có sẵn trong thư mục tài liệu' : 'LifeAOS tự xếp theo luật' + (it.rule ? ' (' + esc(it.rule) + ')' : '')}.
      ${it.prev ? `<button class="link" data-undo="${esc(it.id)}">Hoàn tác</button>` : ''}</div>`;
    if (it.status === 'needs_choice' || it.status === 'error') body = `
      ${it.reason ? `<p class="why">LifeAOS chưa chắc: ${esc(it.reason)}</p>` : ''}
      <div class="choose"><select aria-label="Chọn thư mục cho ${esc(it.name)}">
        ${ST.folders.map((f) => `<option ${f === it.suggestion ? 'selected' : ''}>${esc(f)}</option>`).join('')}
      </select><button class="btn" data-id="${esc(it.id)}">Xếp vào thư mục này</button></div>`;
    if (it.status === 'duplicate') body = `<div class="meta">Trùng với file đã có (bản thử: cùng tên và kích thước), nên không xếp thêm bản nữa:</div><div class="path">${crumbs(ROOT + '\\' + (it.dupOf || ''))}</div><div class="meta">Bản vừa thả vào còn ở thư mục 00 Inbox, bạn xoá được nếu không cần. LifeAOS không tự xoá file.</div>`;
    if (['queued', 'reading', 'thinking'].includes(it.status)) body = `<div class="meta">${esc(it.note || 'LifeAOS đang xếp theo luật, thường xong trong vài giây.')}</div>`;
    body += `<div class="meta"><button class="link reveal" disabled title="Bản thử web: mở File Explorer cần vỏ máy tính (mốc sau)">Mở trong thư mục</button></div>`;
    const src = it.source === 'watch' ? `<span class="badge" title="Chép từ thư mục canh ${esc(WATCH.name)}">Thư mục canh</span>`
      : it.source === 'teams' ? '<span class="badge" title="File trong kênh Teams của môn (tuỳ chọn Teams)">Teams</span>'
      : it.source === 'chat' ? '<span class="badge" title="Lưu từ tệp đính kèm trong Chatbot hỗ trợ">Từ chat</span>' : '';
    return `<article class="file ${it.status === 'needs_choice' ? 'ask' : ''}" data-item="${esc(it.id)}"><div class="file-top"><span class="file-name">${esc(it.name)}</span>${src}<span class="badge ${cls}">${label}</span></div>${body}</article>`;
  }).join('') + (all.length > shown.length ? `<button class="chip ibn-more" id="ib-more">Xem thêm (còn ${all.length - shown.length})</button>` : '');
  const more = $('#ib-more'); if (more) more.onclick = () => { NAV.limit += PAGE; render(); };
  $('#files').querySelectorAll('.btn[data-id]').forEach((b) => b.onclick = () => {
    const folder = b.previousElementSibling.value;
    const r = I.place(ST, b.dataset.id, folder);
    if (r[0]) { ST = r[1]; saved('Đã xếp vào ' + folder + '.'); } else MSG = r[1];
    render();
  });
  $('#files').querySelectorAll('[data-undo]').forEach((b) => b.onclick = () => {
    // Hoàn tác = dời file về 00 Inbox (bản thử: chỉ đổi trạng thái trong kho).
    const r = I.undo(ST, b.dataset.undo);
    if (r[0]) { ST = r[1]; saved('Đã hoàn tác, file về lại 00 Inbox.'); } else MSG = r[1];
    render();
  });
}

// Đường DUY NHẤT thêm tệp vào kho Inbox — tab Tài liệu và tab Chatbot cùng gọi, cùng luật lõi, cùng kho KHO. Không chuyển tab.
// Chỉ đọc TÊN + KÍCH THƯỚC; không FileReader, không gửi đi đâu. Trả { added, placed, rejected, msg } hoặc null.
export function addToInbox(fileList, source) {
  const list = [...fileList].map((f) => ({ name: f.name, size: f.size })); if (!list.length) return null;
  const r = I.addFiles(ST, list, RULES, source ? { current: CURRENT, source } : { current: CURRENT });
  ST = r.state;
  const placed = r.added.filter((id) => ST.items.find((x) => x.id === id)?.status === 'placed').length;
  const msg = 'Thêm ' + r.added.length + ' file (LifeAOS tự xếp ' + placed + ')' + (r.rejected.length ? '; bỏ qua: ' + r.rejected.map((x) => x.why).join(' ') : '.');
  saved(msg);
  if (drop) render();
  return { added: r.added.length, placed, rejected: r.rejected, msg: MSG };
}
// Tệp thả vào tab Tài liệu được gửi THẬT lên máy chủ (POST /api/inbox/upload, khúc ≤ 512 KB base64; máy chủ kiểm đuôi, tên, ≤ 25 MB, không ghi đè),
// lưu vào thư mục Inbox trong thư mục tài liệu; danh sách bên dưới thấy tệp ở lượt quét kế. Máy chủ chưa có đường này thì rơi về ghi tên + cỡ như cũ.
const CHUNK = 512 * 1024;
const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
async function sendFile(f) {
  const id = 'up' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), tong = Math.max(1, Math.ceil(f.size / CHUNK));
  for (let i = 0; i < tong; i++) {
    const data = b64(await f.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer());
    const r = await fetch('/api/inbox/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, thu_tu: i, tong, ten: f.name, kich_thuoc: f.size, data }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 404 && i === 0) return [null, 'chưa có đường gửi'];
    if (!r.ok) return [false, j.error || r.status];
    if (j.xong) return [true, j.ten || f.name];
  }
  return [false, 'không xong'];
}
async function upload(fileList) {
  if (!fileList?.length) return;
  show('ib');
  const files = [...fileList], ok = [], bad = [];
  MSG = 'Đang gửi ' + files.length + ' tệp…'; render();
  for (const f of files) {
    const [r, why] = await sendFile(f).catch(() => [false, 'không gọi được máy chủ']);
    if (r === null) { addToInbox(files); return; }
    (r ? ok : bad).push(r ? why : f.name + ' (' + why + ')');
  }
  MSG = (ok.length ? 'Đã gửi vào thư mục Inbox: ' + ok.join(', ') + '. Danh sách cập nhật ở lượt quét kế.' : '') + (bad.length ? ' Chưa gửi được: ' + bad.join(', ') + '.' : '');
  render();
}

const drop = $('#drop'), fileInput = $('#file');
if (drop && fileInput) {
  loadStore();
  fileInput.onchange = () => { upload(fileInput.files); fileInput.value = ''; };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => upload(e.dataTransfer.files));
  render();
  loadIndex().catch(() => {}).then(render);
}
