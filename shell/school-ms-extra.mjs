// Đọc thêm (CHỈ ĐỌC) qua Chrome hồ sơ trường: bài đăng kênh Teams, Assignments, bản chép lời .vtt (SharePoint), bảng điểm + CTĐT qldt, DS học offline (Google Sheet công khai).
// Không lấy token của trang Teams/Outlook (luật 4): Teams/Assignments đọc DOM, SharePoint gọi API bằng cookie cùng nguồn. Chỉ bấm đổi khung nhìn, không gửi/nộp/trả lời.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { connectCdp } from './cdp.mjs';
import { js, Relogin } from './school-browser.mjs';
import { mergeFeed } from './notify-feed.mjs';

const MIN = 60e3, DAY = 864e5;
export const SP_HOST = 'husteduvn.sharepoint.com';
export const LIMITS = Object.freeze({ maxChannels: 30, perTeam: 4, teamsBudgetMs: 6 * MIN, vttPerRun: 4, keepPosts: 400, vttRetryDays: 3 });
// Kênh ẩn đáng đọc ngoài General (lớp HUST hay để lịch / điểm / bài tập ở kênh riêng).
export const KENH_RE = /lịch học|thông báo|announce|bài tập|assignment|điểm|deadline/i;
const LOGIN_URL = /login\.microsoftonline\.com|login\.live\.com|(^|\.)sso\.hust\.edu\.vn|asso\.hust\.edu\.vn/i;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Tên hiển thị trên Teams kèm mã SV (vd "Nguyễn A 2026xxxxx"): che trước khi lưu, kể cả của chính chủ.
export const maskId = s => String(s ?? '').replace(/\b20\d{6,8}\b/g, '•');

// ---------- Hàm chạy trong tab (tự chứa, không dùng biến ngoài) ----------
const PAGE_STATE = () => ({ url: location.href, ready: document.readyState });
const TEAMS_GRID = async () => {
  const S = ms => new Promise(r => setTimeout(r, ms));
  const nav = [...document.querySelectorAll('button[aria-label]')].find(e => e.getAttribute('aria-label').trim() === 'Teams');
  nav?.click();
  for (let i = 0; i < 12 && !document.querySelector('[data-tid$="-team-card"]'); i++) await S(1500);
  return { url: location.href, nhom: [...document.querySelectorAll('[data-tid$="-team-card"]')]
    .map(c => ({ id: c.getAttribute('data-tid').replace(/-team-card$/, ''), ten: (c.innerText.split('\n').map(s => s.trim()).filter(Boolean)[0] || '').slice(0, 160) })) };
};
// Mở một nhóm từ lưới (chỉ điều hướng) + mở mục "Hidden channels" (chỉ đổi khung nhìn) → danh sách kênh.
const TEAMS_OPEN = async a => {
  const S = ms => new Promise(r => setTimeout(r, ms));
  const nav = [...document.querySelectorAll('button[aria-label]')].find(e => e.getAttribute('aria-label').trim() === 'Teams');
  // Đang ở trong nhóm (cây kênh hiện) → bấm "Teams" về lưới; thẻ lấy ngay sau khi bấm là thẻ cũ sắp bị vẽ lại → chờ rồi mới tìm.
  if (!document.querySelector('[data-tid$="-team-card"]') || document.querySelector('[role=tree] [role=treeitem]')) { nav?.click(); await S(3000); }
  let c = null;
  for (let i = 0; i < 10 && !(c = document.querySelector(`[data-tid="${CSS.escape(a.id)}-team-card"]`)); i++) await S(1000);
  if (!c) return { url: location.href, kenh: [], loi: 'không thấy thẻ nhóm' };
  await S(1000);
  c.click();
  for (let i = 0; i < 15 && !(document.getElementById('single-team-hidden-channels') || [...document.querySelectorAll('[role=treeitem]')].some(e => e.tagName !== 'A')); i++) await S(1000);
  await S(1500);
  const h = document.getElementById('single-team-hidden-channels');
  if (h && h.getAttribute('aria-expanded') === 'false') { h.click(); await S(1500); }
  // Mục trên cùng (Class Notebook, Assignments…) là app của nhóm; kênh nằm sau tiêu đề nhóm "Main Channels".
  const kenh = [];
  let sau = false;
  for (const e of document.querySelectorAll('[role=treeitem]')) {
    if (e.tagName !== 'A') { sau = true; continue; }
    const t = e.innerText.split('\n')[0].trim();
    if (sau && t) kenh.push(t);
  }
  return { url: location.href, kenh };
};
const TEAMS_CHANNEL = async a => {
  const S = ms => new Promise(r => setTimeout(r, ms));
  const it = [...document.querySelectorAll('[role=treeitem]')].find(e => e.innerText.split('\n')[0].trim() === a.kenh);
  if (!it) return { url: location.href, tin: [], loi: 'không thấy kênh' };
  it.click();
  for (let i = 0; i < 12; i++) {
    await S(1000);
    if (document.querySelector('[data-tid=channelTitle-text]')?.innerText.trim() === a.kenh && document.querySelector('[data-tid=channel-pane-message]')) break;
  }
  await S(1500);
  const txt = id => (document.getElementById(id)?.innerText || '').trim();
  const tin = [...document.querySelectorAll('[data-tid=channel-pane-message]')].map(m => {
    const mid = m.getAttribute('data-mid');
    return { mid, tac_gia: txt('author-' + mid), tieu_de: txt('subject-line-' + mid), noi_dung: txt('content-' + mid).slice(0, 3000),
      the: txt('adaptive-card-' + mid).slice(0, 1500), sua: !!document.getElementById('edited-' + mid),
      links: [...new Set([...m.querySelectorAll('a[href^="https://"]')].map(x => x.href))].slice(0, 10),
      tra_loi: +((m.querySelector('[data-tid=response-summary-button]')?.innerText || '').match(/(\d+)\s*(repl|trả lời)/i)?.[1] || 0) };
  });
  let tab = null;
  if (a.timTab) {
    const ov = document.querySelector('[data-tid=tab-overflow-button]');
    if (ov) {
      ov.click(); await S(1500);
      const mi = [...document.querySelectorAll('[role=menuitem],[role=menuitemradio]')].find(e => new RegExp(a.timTab, 'i').test(e.innerText));
      if (mi) {
        mi.click();
        for (let i = 0; i < 10 && !tab; i++) { await S(1000); tab = [...document.querySelectorAll('iframe')].map(f => f.src).find(s => /^https:\/\/docs\.google\.com\/spreadsheets\/d\//.test(s)) || null; }
      } else document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
  }
  return { url: location.href, tin, tab };
};
// Trang Assignments độc lập: 3 thẻ Upcoming / Past due / Completed chỉ là bộ lọc khung nhìn.
const ASSIGN_LIST = async () => {
  const S = ms => new Promise(r => setTimeout(r, ms));
  const ready = () => document.querySelector('[data-test=assignment-list]') || /No (upcoming|past due)|Không có/i.test(document.body?.innerText || '');
  for (let i = 0; i < 15 && !ready(); i++) await S(1500);
  if (!ready()) return { url: location.href, chua_hien: true, the: [] };
  const out = [];
  for (const name of ['Upcoming', 'Past due', 'Completed']) {
    const b = [...document.querySelectorAll('[role=tab]')].find(e => e.innerText.trim() === name);
    if (!b) continue;
    b.click(); await S(3500);
    for (const g of document.querySelectorAll('[data-test=assignment-list] [role=group]')) {
      const head = (document.getElementById(g.getAttribute('aria-labelledby'))?.innerText || '').replace(/\s+/g, ' ').trim();
      for (const c of g.querySelectorAll('[data-test=assignment-card]')) {
        const title = (c.querySelector('[data-test^=assignment-card-title]')?.innerText || '').trim();
        const L = c.innerText.split('\n').map(s => s.trim()).filter(s => s.length > 1);
        const i = L.indexOf(title);
        out.push({ id: c.id, the_loc: name, ngay: head, tieu_de: title, lop: i >= 0 ? (L.slice(i + 1).find(s => !/turned in|submitted|returned|graded|points|điểm/i.test(s)) || '') : '',
          trang_thai: L.find(s => /turned in|submitted|returned|graded|đã nộp|chưa nộp/i.test(s)) || '' });
      }
    }
  }
  return { url: location.href, the: out };
};
// SharePoint (cookie cùng nguồn): tìm thư mục Recordings của từng nhóm theo tên site, liệt kê tệp ghi hình.
const SP_LIST = async names => {
  const J = { credentials: 'include', headers: { Accept: 'application/json;odata=nometadata' }, signal: AbortSignal.timeout(30000) };
  const me = await fetch('/_api/web/currentuser', J).catch(() => null);
  if (!me || me.status === 401 || me.status === 403) return { url: location.href, relogin: true, nhom: [] };
  const nhom = [];
  for (const name of names) {
    const q = `Recordings IsContainer:true SiteTitle:"${name.replace(/["']/g, ' ')}"`;
    const r = await fetch(`/_api/search/query?querytext='${encodeURIComponent(q)}'&selectproperties='Path,SiteTitle,SPWebUrl'&rowlimit=10`, J).catch(() => null);
    const j = r?.ok ? await r.json() : null;
    const rows = (j?.PrimaryQueryResult?.RelevantResults?.Table?.Rows || []).map(x => Object.fromEntries(x.Cells.map(c => [c.Key, c.Value])));
    for (const f of rows.filter(x => x.SiteTitle === name && /\/Recordings$/i.test(x.Path || '') && x.SPWebUrl && x.Path.startsWith(x.SPWebUrl + '/'))) {
      const web = new URL(f.SPWebUrl).pathname, rel = decodeURI(f.Path.slice(f.SPWebUrl.length + 1)).replace(/^Shared Documents\//, '');
      const c = await fetch(`${web}/_api/v2.1/drive/root:/${encodeURI(rel)}:/children?$top=100`, { ...J, headers: { Accept: 'application/json' } }).catch(() => null);
      const v = c?.ok ? (await c.json()).value || [] : [];
      nhom.push({ team: name, web, rel, tep: v.filter(x => x.file).map(x => ({ id: x.id, drive: x.parentReference?.driveId, ten: x.name, tao: x.createdDateTime, co: x.size })) });
    }
  }
  return { url: location.href, nhom };
};
const SP_VTT = async items => {
  const out = [];
  for (const it of items) {
    const base = `${it.web}/_api/v2.1/drives/${it.drive}/items/${it.id}`, one = { id: it.id };
    try {
      const a = await fetch(base + '/media/transcripts', { credentials: 'include', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      one.status = a.status;
      const v = a.ok ? ((await a.json()).value || []) : [];
      const tr = v.find(x => x.isDefault) || v[0];
      if (tr) {
        one.lang = tr.languageTag || '';
        const b = await fetch(base + `/media/transcripts/${tr.id}/streamContent?format=vtt`, { credentials: 'include', signal: AbortSignal.timeout(60000) });
        if (b.ok) one.vtt = await b.text(); else one.status = b.status;
      }
    } catch (e) { one.loi = String(e).slice(0, 120); }
    out.push(one);
  }
  return out;
};
// qldt: bảng điểm (thẻ đang mở + thẻ "Điểm tổng hợp") hoặc CTĐT. Hết phiên → qldt đưa về trang chủ có nút ĐĂNG NHẬP.
const QLDT_TABLES = async a => {
  const S = ms => new Promise(r => setTimeout(r, ms));
  const rows = scope => {
    const root = (scope && document.querySelector(scope)) || document;
    const real = t => [...t.querySelectorAll(':scope > tbody > tr:not(.ant-table-measure-row)')].filter(r => r.cells.length > 2);
    const b = [...root.querySelectorAll('table')].map(t => [t, real(t).length]).sort((x, y) => y[1] - x[1]);
    if (!b.length || !b[0][1]) return { heads: [], rows: [] };
    const t = b[0][0], w = t.closest('.ant-table') || t.parentElement;
    return { heads: [...w.querySelectorAll('thead th')].map(x => x.innerText.trim()), rows: real(t).map(r => [...r.cells].map(c => c.innerText.trim())).filter(r => r.some(Boolean)) };
  };
  const out = () => !location.pathname.startsWith('/students') || /ĐĂNG NHẬP/.test(document.body?.innerText.slice(0, 400) || '');
  let v = null;
  for (let i = 0; i < 15; i++) { await S(1500); if (out()) return { url: location.href, relogin: true }; v = rows(a.tong_hop ? '.ant-tabs-tabpane-active' : null); if (v.rows.length) break; }
  if (!a.tong_hop) return { url: location.href, bang: v };
  const t = [...document.querySelectorAll('[role=tab]')].find(x => /Điểm tổng hợp/.test(x.innerText));
  let th = { heads: [], rows: [] };
  if (t) { t.click(); for (let i = 0; i < 8 && !th.rows.length; i++) { await S(1500); th = rows('.ant-tabs-tabpane-active'); } }
  return { url: location.href, bang: v, tong_hop: th };
};

// ---------- Xử lý phía Node (thuần, test được) ----------
const vnToday = now => new Date(now + 7 * 3600e3);
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** "Nov 11th Wednesday" / "Today" / "Tomorrow" → "YYYY-MM-DD" (năm gần hiện tại nhất), không đọc được → null. */
export function assignDate(s, now = Date.now()) {
  const t = String(s ?? '').toLowerCase(), d0 = vnToday(now);
  const iso = d => d.toISOString().slice(0, 10);
  if (/^today|hôm nay/.test(t)) return iso(d0);
  if (/^tomorrow|ngày mai/.test(t)) return iso(new Date(d0.getTime() + DAY));
  if (/^yesterday|hôm qua/.test(t)) return iso(new Date(d0.getTime() - DAY));
  const m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})/);
  if (!m) return null;
  const Y = d0.getUTCFullYear();
  const best = [Y - 1, Y, Y + 1].map(y => Date.UTC(y, MON[m[1]] - 1, +m[2])).sort((a, b) => Math.abs(a - d0) - Math.abs(b - d0))[0];
  return iso(new Date(best));
}

export function normPosts(team, kenh, tin) {
  return (tin ?? []).filter(x => /^\d{10,}$/.test(String(x.mid ?? ''))).map(x => ({ team: team.ten, team_id: team.id, kenh, mid: String(x.mid),
    luc: new Date(+x.mid).toISOString(), tac_gia: maskId(x.tac_gia).slice(0, 80), tieu_de: maskId(x.tieu_de).slice(0, 300),
    noi_dung: maskId(x.noi_dung).slice(0, 3000), the: maskId(x.the).slice(0, 1500), da_sua: !!x.sua, tra_loi: x.tra_loi || 0,
    links: (x.links ?? []).filter(u => /^https:\/\//.test(u)).slice(0, 10) }));
}
export function mergePosts(prev, fresh, keep = LIMITS.keepPosts) {
  const by = new Map((prev ?? []).map(p => [`${p.team_id}|${p.kenh}|${p.mid}`, p]));
  for (const p of fresh) by.set(`${p.team_id}|${p.kenh}|${p.mid}`, p);
  return [...by.values()].sort((a, b) => b.luc.localeCompare(a.luc)).slice(0, keep);
}
const firstLine = s => String(s ?? '').split('\n').map(x => x.trim()).find(Boolean) ?? '';
export const postNews = posts => posts.map(p => ({ tieu_de: `${p.team} › ${p.kenh}: ${p.tieu_de || firstLine(p.noi_dung) || firstLine(p.the)}`.slice(0, 300),
  noi_dung: [p.noi_dung, p.the].filter(Boolean).join('\n'), nguoi_gui: p.tac_gia, luc: p.luc }));

export function normAssignments(the, now = Date.now()) {
  const by = new Map();
  for (const x of the ?? []) {
    if (!x?.id || !x.tieu_de) continue;
    const da_nop = /turned in|submitted|returned|graded|đã nộp/i.test(x.trang_thai) && !/not turned in|chưa nộp/i.test(x.trang_thai);
    by.set(x.id, { id: x.id, tieu_de: x.tieu_de.slice(0, 300), lop: String(x.lop ?? '').slice(0, 160), han: assignDate(x.ngay, now),
      trang_thai: x.trang_thai || (x.the_loc === 'Upcoming' ? 'chua_nop' : ''), da_nop, the_loc: x.the_loc });
  }
  return [...by.values()].sort((a, b) => String(b.han).localeCompare(String(a.han)));
}
export const assignNews = (list, now = Date.now()) => list.map(a => ({ tieu_de: `Bài tập Teams: ${a.tieu_de} (${a.lop})${a.han ? ' hạn ' + a.han : ''}${a.da_nop ? ' — đã nộp' : ''}`,
  luc: a.han ? `${a.han}T23:59:00+07:00` : null, quan_trong: !a.da_nop && !!a.han && Date.parse(`${a.han}T23:59:00+07:00`) >= now }));

export const vttCues = text => (String(text ?? '').match(/-->/g) || []).length;
const safeFile = id => String(id).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);

/** Chọn bản ghi cần thử tải: chưa có .vtt, mới nhất trước; bản "chưa có chép lời" thử lại tới vttRetryDays ngày sau khi ghi. */
export function pickRecordings(nhom, have, now = Date.now(), max = LIMITS.vttPerRun) {
  const all = (nhom ?? []).flatMap(n => n.tep.map(t => ({ ...t, team: n.team, web: n.web })));
  return all.filter(t => t.id && t.drive && !have[t.id]?.tep && !(have[t.id] && now - Date.parse(t.tao) > LIMITS.vttRetryDays * DAY))
    .sort((a, b) => String(b.tao).localeCompare(String(a.tao))).slice(0, max);
}

/** CSV tối giản (ngoặc kép, dấu phẩy, xuống dòng trong ô). */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const parseBuoi = cell => Object.fromEntries([...String(cell ?? '').matchAll(/B\s*(\d{1,2})\s*:\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/g)]
  .map(([, n, d, m, y]) => [+n, `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`]));
/** Bảng "học offline" → buổi → ngày (chung cả lớp). Không giữ dòng nào của sinh viên. */
export function offlineSchedule(rows) {
  let col = null;
  for (const r of rows.slice(0, 6)) { const j = r.findIndex(c => c.trim().toLowerCase() === 'buổi học offline'); if (j >= 0) { col = j; break; } }
  if (col === null) return { ok: false, loi: 'bảng không có cột "Buổi học offline"' };
  const buoi = {};
  for (const r of rows) for (const [n, d] of Object.entries(parseBuoi(r[col]))) buoi[n] ??= d;
  if (!Object.keys(buoi).length) return { ok: false, loi: 'không đọc được buổi nào trong bảng' };
  return { ok: true, buoi };
}
export const csvUrl = url => { const m = String(url).match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)/); return m ? `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv` : null; };
// Trang đầu của bảng lớp là ô tra cứu theo MSSV; bảng đủ nằm ở trang "FULL" → thử trang đó trước.
const SHEETS = ['FULL', null];

// ---------- Một lượt ----------
// Tab mới lúc đầu là about:blank đã "complete" → chờ tới đúng miền (hoặc trang đăng nhập) rồi mới chạy.
async function ownTab(cdp, url, fn, { tries = 15, ms = 2000, sleepFn = sleep } = {}) {
  const host = new URL(url).host;
  const id = await cdp.open(url, { newWindow: true });
  try {
    for (let i = 0; i < tries; i++) {
      const v = await cdp.evaluate(id, js('state', PAGE_STATE)).catch(() => null);
      let h = ''; try { h = new URL(v?.url).host; } catch {}
      if (v?.ready === 'complete' && (h === host || LOGIN_URL.test(v.url))) break;
      await sleepFn(ms);
    }
    return await fn(id, sleepFn);
  } finally { await cdp.closeTab(id); }
}
// Trang SPA tự chuyển hướng lúc đang chạy biểu thức → "context destroyed": chờ rồi chạy lại.
async function ev(cdp, id, mark, fn, arg, sleepFn = sleep) {
  for (let i = 0; ; i++) {
    try { return await cdp.evaluate(id, js(mark, fn, arg)); }
    catch (e) { if (i >= 4 || !/execution context|default execution context|Inspected target navigated/i.test(e.message)) throw e; await sleepFn(3000); }
  }
}
const loginCheck = v => { if (!v || v.relogin || LOGIN_URL.test(v.url ?? '')) throw new Relogin('mất phiên / trang đăng nhập'); };

async function readTeams(cdp, opt, now) {
  return ownTab(cdp, 'https://teams.cloud.microsoft/', async id => {
    const g = await ev(cdp, id, 'ms.grid', TEAMS_GRID);
    loginCheck(g);
    if (!g.nhom.length) throw new Error('không thấy lưới nhóm Teams');
    const t0 = now(), posts = [], sheets = [], loi = [];
    let visited = 0;
    for (const team of g.nhom) {
      if (visited >= LIMITS.maxChannels || now() - t0 > LIMITS.teamsBudgetMs) { loi.push('hết ngân sách thời gian, còn nhóm chưa đọc'); break; }
      const o = await ev(cdp, id, 'ms.open', TEAMS_OPEN, { id: team.id }).catch(e => ({ kenh: [], loi: String(e.message) }));
      if (o.loi) { loi.push(`${team.ten}: ${o.loi}`.slice(0, 160)); continue; }
      const chon = [...new Set(o.kenh)].filter(k => /^(General|Chung)$/.test(k) || KENH_RE.test(k)).slice(0, LIMITS.perTeam);
      for (const kenh of chon) {
        if (visited++ >= LIMITS.maxChannels) break;
        const c = await ev(cdp, id, 'ms.channel', TEAMS_CHANNEL, { kenh, timTab: /lịch học/i.test(kenh) ? 'học offline' : null }).catch(e => ({ tin: [], loi: String(e.message) }));
        if (c.loi) loi.push(`${team.ten} › ${kenh}: ${c.loi}`.slice(0, 160));
        posts.push(...normPosts(team, kenh, c.tin));
        if (c.tab) sheets.push({ url: c.tab, team: team.ten, kenh, tu: 'tab' });
      }
    }
    for (const p of posts) for (const u of p.links) if (csvUrl(u) && /offline/i.test(p.noi_dung + p.tieu_de)) sheets.push({ url: u, team: p.team, kenh: p.kenh, tu: 'bai_dang' });
    return { nhom: g.nhom, posts, sheets, loi };
  }, opt);
}
async function readAssignments(cdp, opt, now) {
  return ownTab(cdp, 'https://assignments.onenote.com/', async id => {
    const v = await ev(cdp, id, 'ms.assign', ASSIGN_LIST);
    loginCheck(v);
    if (v.chua_hien) throw new Error('trang Assignments chưa hiện danh sách');
    return normAssignments(v.the, now());
  }, opt);
}
async function readTranscripts(cdp, opt, now, { names, have, dir }) {
  if (!names.length) throw new Error('chưa có tên nhóm Teams để tìm thư mục Recordings');
  return ownTab(cdp, `https://${SP_HOST}/`, async id => {
    const l = await ev(cdp, id, 'ms.splist', SP_LIST, names);
    loginCheck(l);
    const pick = pickRecordings(l.nhom, have, now());
    const got = pick.length ? await ev(cdp, id, 'ms.spvtt', SP_VTT, pick.map(p => ({ id: p.id, drive: p.drive, web: p.web }))) : [];
    const moi = [];
    for (const r of got) {
      const p = pick.find(x => x.id === r.id);
      const rec = { team: p.team, ten: p.ten, tao: p.tao, thu_luc: new Date(now()).toISOString(), ngon_ngu: r.lang ?? null, tep: null, so_doan: 0, trang_thai: 'chua_co_chep_loi' };
      if (typeof r.vtt === 'string' && /^﻿?WEBVTT/.test(r.vtt)) {
        mkdirSync(dir, { recursive: true });
        const f = safeFile(r.id) + '.vtt';
        writeFileSync(join(dir, f), r.vtt, 'utf8');
        Object.assign(rec, { tep: f, so_doan: vttCues(r.vtt), trang_thai: 'ok' });
        moi.push(rec);
      } else if (r.loi || (r.status && r.status !== 200 && r.status !== 404)) rec.trang_thai = `loi ${r.loi ?? r.status}`.slice(0, 120);
      have[r.id] = rec;
    }
    return { nhom: l.nhom.map(n => ({ team: n.team, so_tep: n.tep.length })), moi };
  }, opt);
}
async function readQldt(cdp, opt) {
  const diem = await ownTab(cdp, 'https://qldt.hust.edu.vn/students/learn/personal-transcript', async id => {
    const v = await ev(cdp, id, 'ms.qldt', QLDT_TABLES, { tong_hop: true }); loginCheck(v); return v;
  }, opt);
  const ct = await ownTab(cdp, 'https://qldt.hust.edu.vn/students/learn/education-program', async id => {
    const v = await ev(cdp, id, 'ms.qldt', QLDT_TABLES, { tong_hop: false }); loginCheck(v); return v;
  }, opt);
  if (!diem.bang?.rows.length && !ct.bang?.rows.length) throw new Error('qldt chưa hiện bảng điểm / CTĐT');
  return { bang_diem: diem.bang, diem_tong_hop: diem.tong_hop, ctdt: ct.bang };
}
async function readOffline(fetchFn, sheets) {
  const seen = new Set();
  for (const s of sheets) {
    const u = csvUrl(s.url);
    if (!u || seen.has(u)) continue;
    seen.add(u);
    let o = { ok: false };
    for (const sh of SHEETS) {
      const r = await fetchFn(sh ? `${u}&sheet=${encodeURIComponent(sh)}` : u, { signal: AbortSignal.timeout(30000) });
      if (r.ok && (o = offlineSchedule(parseCsv(await r.text()))).ok) break;
    }
    // Đi tắt: UC mới chưa có MSSV lưu DPAPI để đối chiếu → chỉ có lịch buổi chung, chưa biết buổi nào của bạn.
    if (o.ok) return { url: s.url, team: s.team, kenh: s.kenh, buoi: o.buoi, cua_ban: null, ly_do: 'chưa đối chiếu MSSV (LifeAOS chưa có MSSV lưu DPAPI; agent không đọc MSSV)' };
  }
  return { url: null, buoi: null, cua_ban: null, ly_do: sheets.length ? 'các bảng tìm được không có cột "Buổi học offline"' : 'không thấy tab / link "Danh sách học offline" trong kênh đã đọc' };
}

const short = e => String(e?.message || e).slice(0, 200);
const FILE = 'school-ms-extra';
/** Gộp khoá ms_extra vào school-latest (bộ đọc chính ghi đè cả tệp → gọi lại định kỳ). */
export async function regopLatest(store) {
  const mine = await store.readJsonAsync(FILE);
  if (!mine?.data) return false;
  const latest = (await store.readJsonAsync('school-latest')) ?? {};
  if (latest.ms_extra?.at === mine.at) return false;
  await store.writeJsonAsync('school-latest', { ...latest, ms_extra: { at: mine.at, phan: mine.phan, ...mine.data } });
  return true;
}

/** Một lượt đọc 5 phần; phần lỗi giữ dữ liệu cũ của nó. Ghi data/school-ms-extra.json + khoá ms_extra của school-latest + luồng thông báo. */
export async function runMsExtra({ store, connect = connectCdp, fetch: fetchFn = globalThis.fetch, now = Date.now, opt = {}, only = null, log = () => {} } = {}) {
  const at = new Date(now()).toISOString();
  const prev = store.readJson(FILE) ?? {};
  const data = { ...(prev.data ?? {}) }, phan = { ...(prev.phan ?? {}) }, vtt = { ...(prev.vtt ?? {}) };
  const want = k => !only || only.includes(k);
  const ok = (k, so_muc, extra = {}) => { phan[k] = { trang_thai: 'ok', so_muc, loi: null, thu_luc: at, ok_luc: at, ...extra }; };
  const fail = (k, e) => { phan[k] = { ...phan[k], trang_thai: e instanceof Relogin ? 'can_dang_nhap_lai' : 'loi', loi: short(e), thu_luc: at }; };
  const feed = (src, items) => { try { mergeFeed(store, src, items, new Date(now())); } catch {} };
  let cdp = null;
  try { cdp = await connect(); } catch (e) { for (const k of ['teams_kenh', 'assignments', 'ban_chep_loi', 'qldt']) if (want(k)) fail(k, new Error(`không nối được Chrome hồ sơ trường: ${short(e)}`)); }
  let sheets = data.teams_kenh?.bang_offline ?? [];
  if (cdp) {
    try {
      if (want('teams_kenh')) try {
        const t = await readTeams(cdp, opt, now);
        data.teams_kenh = { nhom: t.nhom.map(n => n.ten), bai_dang: mergePosts(data.teams_kenh?.bai_dang, t.posts), loi: t.loi.slice(0, 20),
          bang_offline: [...new Map(t.sheets.map(x => [csvUrl(x.url), x])).values()].slice(0, 5) };
        sheets = data.teams_kenh.bang_offline;
        feed('teams_kenh', postNews(t.posts));
        ok('teams_kenh', t.posts.length);
      } catch (e) { fail('teams_kenh', e); }
      if (want('assignments')) try {
        const a = await readAssignments(cdp, opt, now);
        data.assignments = a;
        feed('assignments', assignNews(a, now()));
        ok('assignments', a.length);
      } catch (e) { fail('assignments', e); }
      if (want('ban_chep_loi')) try {
        const names = data.teams_kenh?.nhom ?? (store.readJson('school-latest')?.teams?.nhom ?? []).map(n => n.ten);
        const r = await readTranscripts(cdp, opt, now, { names: names.slice(0, 20), have: vtt, dir: join(store.dir, 'school-ms-vtt') });
        data.ban_chep_loi = { thu_muc: 'school-ms-vtt', nhom: r.nhom, ban_ghi: Object.entries(vtt).map(([id, v]) => ({ id, ...v })).sort((a, b) => String(b.tao).localeCompare(String(a.tao))).slice(0, 200) };
        feed('ban_chep_loi', r.moi.map(m => ({ tieu_de: `Bản chép lời mới: ${m.team} — ${m.ten}`, luc: m.tao, quan_trong: false })));
        ok('ban_chep_loi', r.moi.length);
      } catch (e) { fail('ban_chep_loi', e); }
      if (want('qldt')) try {
        const q = await readQldt(cdp, opt);
        data.qldt = q;
        feed('qldt_diem', (q.bang_diem?.rows ?? []).map(r => ({ tieu_de: `Điểm qldt: ${r.slice(1).filter(Boolean).join(' | ')}`.slice(0, 300), quan_trong: true })));
        ok('qldt', (q.bang_diem?.rows.length ?? 0) + (q.ctdt?.rows.length ?? 0));
      } catch (e) { fail('qldt', e); }
    } finally { cdp.close(); }
  }
  if (want('hoc_offline') && (sheets.length || !data.hoc_offline?.buoi)) try {
    const o = await readOffline(fetchFn, sheets);
    if (o.buoi || !data.hoc_offline?.buoi) data.hoc_offline = { ...o, at };
    o.buoi ? ok('hoc_offline', Object.keys(o.buoi).length) : fail('hoc_offline', new Error(o.ly_do));
  } catch (e) { fail('hoc_offline', e); }
  store.writeJson(FILE, { v: 1, at, phan, data, vtt });
  await regopLatest(store);
  log(`ms-extra: ${Object.entries(phan).map(([k, v]) => `${k}=${v.trang_thai}`).join(' ')}`);
  return { at, phan };
}

/** Server gọi một lần: việc đọc (mặc định 60 phút/lượt) + việc gộp lại khoá ms_extra vào school-latest mỗi 5 phút. */
export function register({ scheduler, store, log = () => {}, everyMin = () => null, connect, fetch } = {}) {
  const every = Math.max(15, Number(everyMin()) || 60) * MIN;
  scheduler
    .add('doc_ms_them', { everyMs: every, firstDelayMs: 4 * MIN, run: () => runMsExtra({ store, log, ...(connect ? { connect } : {}), ...(fetch ? { fetch } : {}) }) })
    .add('gop_ms_them', { everyMs: 5 * MIN, firstDelayMs: 5 * MIN, run: async () => ({ gop: await regopLatest(store) }) });
  log(`hen gio: bat them doc_ms_them ${every / MIN}p`);
}
