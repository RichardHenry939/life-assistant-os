// Đọc 7 trang trường qua Chrome hồ sơ data/school/browser-profile mà chủ đã tự đăng nhập (DevTools 127.0.0.1:9333).
// Mọi fetch/đọc DOM chạy BÊN TRONG tab của nguồn → cookie/token không rời trình duyệt. Chỉ đọc: không bấm nộp/gửi/xác nhận.
// Mất phiên / trang đăng nhập / captcha → trạng thái can_dang_nhap_lai (không gõ mật khẩu, không tự đăng nhập).
import { connectCdp } from './cdp.mjs';
import { parseSisTuition, act, scholarship } from './school-sync.mjs';
import { mergeFeed, looseDate, pickNews } from './notify-feed.mjs';
import { ctsvExtra } from './school-ctsv-extra.mjs';
import { BIA, coverIds, saveCovers } from './anh-bia.mjs';

const MIN = 60e3;
// Nhịp riêng từng nguồn (trần ≥ 5 phút/nguồn); qldt/Outlook phải mở cửa sổ riêng nên thưa hơn.
export const SOURCES = Object.freeze({
  qldt: { host: 'qldt.hust.edu.vn', home: 'https://qldt.hust.edu.vn/students/learn/timetable', everyMin: 30, own: true },
  sis: { host: 'ctt-sis.hust.edu.vn', home: 'https://ctt-sis.hust.edu.vn/', everyMin: 60 },
  ctsv: { host: 'ctsv.hust.edu.vn', home: 'https://ctsv.hust.edu.vn/', everyMin: 15 },
  teams: { host: 'teams.cloud.microsoft', home: 'https://teams.cloud.microsoft/', everyMin: 15 },
  outlook: { host: 'outlook.cloud.microsoft', home: 'https://outlook.cloud.microsoft/mail/inbox', everyMin: 10, own: true },
  mooc: { host: 'soict.daotao.ai', home: 'https://soict.daotao.ai/dashboard', everyMin: 15 },
  // HUSTack giữ token trong bộ nhớ tab (Keycloak): mỗi lần tải phải đi lại Login → "HUST - Office 365" → về; đọc trong cửa sổ riêng.
  hustack: { host: 'hustack.soict.ai', home: 'https://hustack.soict.ai/', everyMin: 15, own: true, probeByRead: true },
  fami: { host: 'fami.hust.edu.vn', home: 'https://fami.hust.edu.vn/sohoa/phong-hoc', everyMin: 30, own: true },
});

export class Relogin extends Error {}
const LOGIN_URL = /login\.microsoftonline\.com|login\.live\.com|(^|\.)sso\.hust\.edu\.vn|asso\.hust\.edu\.vn|\/login\b|\/Account\/Login/i;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Dấu /*uc:tên*/ để CDP giả trong test nhận ra biểu thức nào đang chạy.
export const js = (mark, fn, arg) => `/*uc:${mark}*/(${fn})(${arg === undefined ? '' : JSON.stringify(arg)})`;

const PAGE_STATE = () => ({ url: location.href, ready: document.readyState, captcha: !!document.querySelector('iframe[src*="captcha"],[id*="captcha" i]') && /captcha/i.test(document.body.innerText) });

async function waitFor(cdp, id, mark, fn, done, { tries = 20, ms = 2000, sleepFn = sleep } = {}) {
  let v = null;
  for (let i = 0; i < tries; i++) {
    v = await cdp.evaluate(id, js(mark, fn)).catch(() => null);
    if (v && (LOGIN_URL.test(v.url ?? '') || done(v))) return v;
    await sleepFn(ms);
  }
  return v;
}

/** Tab sẵn có của miền: ưu tiên tab không nằm ở trang đăng nhập (cửa sổ "Đăng nhập lại" để mở cho chủ có thể còn ở Login.aspx). */
export function pickTab(tabs, host) {
  const mine = tabs.filter(p => { try { return new URL(p.url).host === host; } catch { return false; } });
  return mine.find(p => !LOGIN_URL.test(p.url)) ?? mine[0];
}

const checkLogin = v => { if (!v || LOGIN_URL.test(v.url ?? '') || v.captcha || v.relogin) throw new Relogin('mất phiên / trang đăng nhập'); };

/**
 * Chrome bỏ (discard) tab nền khi thiếu RAM: tab vẫn có trong danh sách nhưng Runtime.evaluate treo hết 45 s
 * (lỗi "DevTools quá giờ" từ 26/11). Hỏi nhanh 5 s; không trả lời → Page.reload (phía trình duyệt) rồi chờ tải.
 */
export async function ensureAlive(cdp, id, { sleepFn = sleep, aliveMs = 5000, tries = 15, ms = 2000 } = {}) {
  // Sau khi đánh thức, tài liệu đầu có thể là about:blank (fetch tương đối hỏng) → đòi https + tải xong.
  const ping = () => cdp.evaluate(id, js('state', PAGE_STATE), { timeoutMs: aliveMs }).catch(() => null);
  const good = v => !!v && /^https:/.test(v.url ?? '') && v.ready === 'complete';
  const v0 = await ping();
  if (good(v0)) return true;
  if (!v0) { if (!cdp.reload) return false; await cdp.reload(id).catch(() => {}); }
  for (let i = 0; i < tries; i++) { await sleepFn(ms); if (good(await ping())) return true; }
  return false;
}

/** Tab của nguồn: tab sẵn có (own=false) hoặc cửa sổ riêng mở rồi đóng (cửa sổ nền hay bị dừng vẽ → SPA không tải). */
async function withTab(cdp, src, fn, opt) {
  const S = typeof src === 'string' ? SOURCES[src] : src;
  if (!S.own) {
    const t = pickTab(await cdp.pages(), S.host);
    if (t && await ensureAlive(cdp, t.targetId, { sleepFn: opt?.sleepFn })) return fn(t.targetId);
    // Tab chết hẳn: thay bằng tab mới và GIỮ lại làm tab sẵn có cho lượt sau (không đóng).
    if (t) {
      await cdp.closeTab(t.targetId);
      const id = await cdp.open(S.home, { newWindow: true });
      await waitFor(cdp, id, 'state', PAGE_STATE, v => v.ready === 'complete', { tries: 15, ...opt });
      return fn(id);
    }
  }
  const id = await cdp.open(S.home, { newWindow: true });
  try {
    await waitFor(cdp, id, 'state', PAGE_STATE, v => v.ready === 'complete', { tries: 15, ...opt });
    return await fn(id);
  } finally { await cdp.closeTab(id); }
}

// Nút "Chi tiết" chỉ đổi cách hiển thị (lịch tuần → bảng học phần), không đổi gì trên tài khoản.
const QLDT_DETAIL = () => {
  // Hết phiên qldt: trang TKB tự về trang chủ có nút "ĐĂNG NHẬP" dù API student.hust vẫn 200 (cookie riêng) → phải coi là mất phiên.
  const out = [...document.querySelectorAll('button,a')].some(b => b.offsetParent !== null && /^đăng nhập$/i.test(b.innerText.trim()));
  const e = [...document.querySelectorAll('.ant-radio-label, .ant-radio-button-wrapper, span, label')].find(x => x.children.length === 0 && x.innerText?.trim() === 'Chi tiết');
  if (e) e.click();
  return { url: location.href, bam: !!e, relogin: out && !e && location.pathname === '/' };
};
const QLDT_ROWS = () => {
  const hasHead = t => [...(t.closest('.ant-table') || t).querySelectorAll('thead th')].some(x => x.innerText.trim() === 'Lịch học');
  // Dòng giữ chỗ "Không có lịch học" (một ô) không tính: bảng còn đang tải hoặc tuần trống.
  const real = t => [...t.querySelectorAll(':scope > tbody > tr:not(.ant-table-measure-row)')].filter(r => r.cells.length > 2).length;
  const bodies = [...document.querySelectorAll('table')].filter(hasHead).map(t => [t, real(t)]).sort((a, b) => b[1] - a[1]);
  const st = { url: location.href, n: bodies[0]?.[1] ?? 0 };
  if (!st.n) return { ...st, heads: [], rows: [] };
  const t = bodies[0][0], wrap = t.closest('.ant-table') || t.parentElement;
  return { ...st, sem: (document.body.innerText.match(/Kỳ\s*:?\s*(\d{5})/) || [])[1] || null,
    heads: [...wrap.querySelectorAll('thead th')].map(x => x.innerText.trim()),
    rows: [...t.querySelectorAll(':scope > tbody > tr:not(.ant-table-measure-row)')].filter(r => r.cells.length > 2).map(r => [...r.cells].map(c => c.innerText.trim())).filter(r => r.some(Boolean)) };
};
const QLDT_API = async () => {
  const r = await fetch('https://student.hust.edu.vn/api/v1/semesters/current', { credentials: 'include', signal: AbortSignal.timeout(20000) });
  const t = r.ok ? await r.text() : '';
  return { url: location.href, status: r.status, sem: (t.match(/\b(20\d{3})\b/) || [])[1] || null };
};
// Thông tin học phần (khối lượng, đề cương / bài giảng / tài liệu là link công khai) — API mà modal "Thông tin học phần" của TKB tự gọi.
const QLDT_COURSES = async codes => {
  const out = {};
  for (const c of codes) {
    try {
      const r = await fetch('https://student.hust.edu.vn/api/v1/courses/' + encodeURIComponent(c), { credentials: 'include', signal: AbortSignal.timeout(20000) });
      if (!r.ok) continue;
      const d = await r.json(), urls = k => (Array.isArray(d[k]) ? d[k] : []).filter(u => typeof u === 'string' && /^https:/.test(u));
      out[c] = { ten: d.name ?? null, tin_chi: d.credit ?? null, khoi_luong: d.creditInfo ?? null,
        tep: { de_cuong: urls('syllabus').concat(urls('outlineUrls')), bai_giang: urls('slideUrls'), tai_lieu: urls('docUrls'), thuc_hanh: urls('practiceUrls') } };
    } catch {}
  }
  return out;
};
const SIS_TUITION = async () => {
  const r = await fetch('/Students/CheckTuition.aspx', { credentials: 'include', signal: AbortSignal.timeout(30000) });
  return { url: r.url, html: await r.text() };
};
const CTSV_API = async (bia = null) => {
  const ck = Object.fromEntries(document.cookie.split(';').map(x => { const i = x.indexOf('='); return [x.slice(0, i).trim(), decodeURIComponent(x.slice(i + 1))]; }));
  // Hai kiểu phiên: tài khoản iCTSV (cookie TokenCode) hoặc Office 365 (token adal của trang; UserName = phần trước @ của upn).
  const h = { 'Content-Type': 'application/json' };
  let auth;
  if (ck.TokenCode && ck.UserName) {
    auth = { TokenCode: ck.TokenCode, UserName: ck.UserName };
    const tok = localStorage.getItem('adal.idtoken');
    if (tok) h.Authorization = 'Bearer ' + tok;
  } else {
    const at = localStorage.getItem('adal.access.token.keyhttps://ctsv.hust.edu.vn');
    let upn = '';
    try { upn = JSON.parse(atob(localStorage.getItem('adal.idtoken').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).upn.split('@')[0]; } catch {}
    if (!at || !upn) return { url: location.href, relogin: true };
    auth = { UserName: upn };
    h.Authorization = 'Bearer ' + at;
  }
  const call = async (p, b) => {
    const r = await fetch('/api-t/' + p, { method: 'POST', headers: h, body: JSON.stringify({ ...b, ...auth }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { err: r.status };
    const j = await r.json();
    return j.RespCode === 0 ? { list: j.Activities || j.ScholarshipLst || [] } : { err: j.RespText, code: j.RespCode };
  };
  // UserName (cookie) làm UserCode chỉ trong trang; kết quả trả về không chứa nó.
  const raw = async (p, b) => {
    try {
      const r = await fetch(p, { method: 'POST', headers: h, body: JSON.stringify({ ...b, ...auth }), signal: AbortSignal.timeout(30000) });
      const j = r.ok ? await r.json() : null;
      return !j ? { err: r.status } : j.RespCode === 0 ? j : { err: j.RespText, code: j.RespCode };
    } catch (e) { return { err: String(e).slice(0, 80) }; }
  };
  const strip = x => String(x || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const msg = await raw('/api-t/User/GetUserMessage', { PageNumber: 1, RowspPage: 50 });
  const daXin = await raw('/api-q/Paper/GetPaperAllByToken', {}), coThe = await raw('/api-q/Paper/GetPaper', {});
  const run = await raw('/api-t/Run/GetDayRunByUser', { UserCode: auth.UserName });
  const pub = await call('Activity/GetPublishActivity', { NumberRow: 1000, PageNumber: 1 });
  const mine = await call('Activity/GetActivityByUser', { UserCode: auth.UserName, Search: '', NumberRow: 100, PageNumber: 1 });
  // Ảnh bìa: cùng phiên (Bearer) của lượt đọc này; chỉ "của tôi" + hoạt động chưa kết thúc, bỏ id đã có đệm, tối đa bia.max ảnh.
  const anhBia = [];
  if (bia) {
    const skip = new Set((bia.skip || []).map(String)), seen = new Set();
    const alive = x => { const t = Date.parse(String(x.FinishTime || '').replace(/^\/Date\((\d+).*$/, (m, n) => new Date(+n).toISOString())); return !Number.isFinite(t) || t >= Date.now(); };
    const cand = [...(mine.list || []).map(x => [x, true]), ...(pub.list || []).map(x => [x, false])]
      .filter(([x, m]) => x && x.Avatar && x.AId != null && !skip.has(String(x.AId)) && (m || alive(x)));
    for (const [x] of cand) {
      if (anhBia.length >= bia.max || seen.has(String(x.AId))) continue;
      seen.add(String(x.AId));
      try {
        const r = await fetch('/api-t/' + String(x.Avatar).replace(/^\/+/, '').replace(/^api-t\//, ''), { headers: h.Authorization ? { Authorization: h.Authorization } : {}, signal: AbortSignal.timeout(bia.ms) });
        if (!r.ok) continue;
        const u8 = new Uint8Array(await r.arrayBuffer());
        if (!u8.length || u8.length > bia.maxBytes) continue;
        let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
        anhBia.push({ id: String(x.AId), b64: btoa(s) });
      } catch {}
    }
  }
  return { url: location.href, phien: auth.TokenCode ? 'ictsv' : '365', pub,
    sch: await call('HWScholarship/GetApprovedScholarship', { NumberRow: 100, PageNumber: 1 }),
    mine, anh_bia: anhBia,
    msg: msg.err ? { err: msg.err } : { list: (msg.UserMessageLst || []).map(x => ({ tieu_de: strip(x.Subject), noi_dung: strip(x.Message).slice(0, 2000), luc: x.TimeSent || null,
      link: ([...String(x.Message || '').matchAll(/href=["'](https:[^"']+)["']/gi)][0] || [])[1] || null })) },
    giay: { da_xin: daXin.err ? null : (daXin.HSPaperStudentInforLst || []).map(x => ({ ten: strip(x.Description), loai: x.TypePaper, trang_thai: x.StatusName ?? x.Status ?? null, luc: x.TimeCreate ?? x.CreateDate ?? null })),
      co_the_xin: coThe.err ? null : (coThe.HSPaperLst || []).map(x => ({ ten: strip(x.Description || x.Title), loai: x.TypePaper })), loi: daXin.err || coThe.err || null },
    di_bo: run.err ? null : (run.DayRunLst || []).map(x => ({ ngay: x.DayRun, km: x.Distance })) };
};
const TEAMS_CARDS = () => ({ url: location.href, nhom: [...document.querySelectorAll('[data-tid$="-team-card"]')]
  .map(c => ({ id: c.getAttribute('data-tid').replace(/-team-card$/, ''), ten: (c.innerText.split('\n').map(s => s.trim()).filter(Boolean)[0] || '').slice(0, 120) })) });
const OUTLOOK_LIST = () => {
  const TIME = /^(\d{1,2}:\d{2}( ?[AP]M)?|(Mon|Tue|Wed|Thu|Fri|Sat|Sun|T[2-7]|CN) \d{1,2}\/\d{1,2}(\/\d{2,4})?|\d{1,2}\/\d{1,2}\/\d{2,4})$/;
  const opts = [...document.querySelectorAll('[role=listbox] [role=option]')];
  return { url: location.href, n: opts.length, empty: /No conversations|Không có cuộc hội thoại/.test(document.body.innerText),
    thu: opts.slice(0, 50).map(o => {
      const L = o.innerText.split('\n').map(s => s.trim()).filter(Boolean);
      const ti = L.findIndex(s => TIME.test(s));
      const head = (ti > 0 ? L.slice(0, ti) : L).filter(s => s.length > 2);
      return { nguoi_gui: head[0] || '', tieu_de: head.length > 1 ? head[head.length - 1] : '', ngay: ti >= 0 ? L[ti] : '',
        chua_doc: /Unread|Chưa đọc/i.test(o.getAttribute('aria-label') || '') };
    }) };
};
const MOOC_API = async () => {
  const g = async u => { const r = await fetch(u, { credentials: 'include', signal: AbortSignal.timeout(30000) }); return r.ok ? r.json() : { status: r.status }; };
  const me = await g('/api/user/v1/me');
  if (!me.username) return { url: location.href, relogin: true };
  const en = await g('/api/enrollment/v1/enrollment');
  if (!Array.isArray(en)) return { url: location.href, err: 'enrollment không hợp lệ' };
  const courses = {};
  for (const e of en) {
    if (!e.is_active) continue;
    const c = e.course_details.course_id, pr = await g('/api/course_home/v1/progress/' + encodeURIComponent(c));
    const items = [];
    for (const ch of pr.courseware_summary || []) for (const s of ch.subsections || []) {
      if (!s.graded) continue;
      const ps = s.problem_scores || [];
      items.push({ chapter: ch.display_name, name: s.display_name, due: s.due, format: s.format, url: s.url,
        earned: ps.reduce((a, x) => a + (x.earned || 0), 0), possible: ps.reduce((a, x) => a + (x.possible || 0), 0), percent: s.percent_graded });
    }
    courses[c] = { name: e.course_details.course_name, start: e.course_details.course_start, end: e.course_details.course_end, items };
  }
  return { url: location.href, courses };
};
// Đi tắt: chưa dò API HUSTack khi đã đăng nhập (phiên chủ đang mất) — tạm lấy bảng lớn nhất trên trang đang mở.
const HUSTACK_DOM = () => {
  const loginBtn = [...document.querySelectorAll('button,a')].some(b => /^(Login|Đăng nhập)$/i.test(b.innerText.trim()));
  if (loginBtn || /openid-connect/.test(location.pathname) || document.querySelector('input[type=password]')) return { url: location.href, relogin: true };
  const t = [...document.querySelectorAll('table')].sort((a, b) => b.rows.length - a.rows.length)[0];
  return { url: location.href, heads: t ? [...t.querySelectorAll('thead th')].map(x => x.innerText.trim()) : [],
    rows: t ? [...t.querySelectorAll('tbody tr')].map(r => [...r.cells].map(c => c.innerText.trim())).filter(r => r.some(Boolean)).slice(0, 200) : [] };
};

// Một bước đăng nhập HUSTack chỉ bằng nút (không gõ): Login → #social-microsoft → Microsoft tự chuyển về nhờ phiên sẵn có.
// Trang Microsoft đòi gõ / chọn tài khoản / 2FA → 'can_ban' (bộ dò đăng xuất xử lý và báo chủ).
const HUSTACK_STEP = () => {
  const vis = e => !!e && e.offsetParent !== null;
  const all = [...document.querySelectorAll('button,a,[role=button]')].filter(vis);
  if (/hustack\.soict\.ai$/.test(location.host)) {
    if (/openid-connect/.test(location.pathname)) {
      const ms = document.getElementById('social-microsoft');
      if (ms) { ms.click(); return { url: location.href, buoc: 'bam_365' }; }
      return { url: location.href, buoc: 'can_ban' };
    }
    const b = all.find(x => /^(Login|Đăng nhập)$/i.test(x.innerText.trim()));
    if (b) { b.click(); return { url: location.href, buoc: 'bam_login' }; }
    return { url: location.href, buoc: 'vao' };
  }
  if (document.querySelector('input[type=password],input[name=loginfmt],input[name=otc]') || /Pick an account|Chọn tài khoản|Stay signed in/i.test(document.body?.innerText ?? ''))
    return { url: location.href, buoc: 'can_ban' };
  return { url: location.href, buoc: 'cho' };
};

// Bấm nút điều hướng (chỉ đổi khung nhìn: Activity/Teams của Teams, Focused/Other của Outlook), không đổi gì trên tài khoản.
const CLICK_VIEW = async a => {
  const b = [...document.querySelectorAll(a.sel)].find(e => (e.getAttribute('aria-label') || e.innerText || '').trim() === a.name);
  if (b) { b.click(); await new Promise(r => setTimeout(r, a.ms ?? 4000)); }
  return { url: location.href, bam: !!b };
};
const TEAMS_FEED = () => ({ url: location.href, tin: [...document.querySelectorAll('[data-tid="activity-feed-list-item"]')].slice(0, 60).map(e => {
  const L = e.innerText.split('\n').map(s => s.trim()).filter(Boolean);
  const when = L.find(s => /^(\d{1,2}:\d{2}( ?[AP]M)?|\d{1,2}\/\d{1,2}(\/\d{2,4})?|Yesterday|Hôm qua)$/i.test(s)) || '';
  const a = e.querySelector('a[href^="https://"]');
  return { dau: L[0] || '', than: L.slice(1).filter(s => s !== when).join(' ').slice(0, 600), when, link: a?.href || null };
}) });
const FAMI_API = async () => {
  const t = localStorage.getItem('t');
  if (/\/login/.test(location.pathname) || !t) return { url: location.href, relogin: true };
  const h = { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: t.startsWith('Bearer') ? t : 'Bearer ' + t.replace(/^"|"$/g, '') };
  const g = async (p, body) => {
    const r = await fetch('/sohoa/api/' + p, { method: body ? 'POST' : 'GET', headers: h, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
    if (r.status === 401 || r.status === 403) throw new Error('401');
    return r.ok ? r.json() : null;
  };
  try {
    const lops = (await g('student-lop-list', { page: 1, per_page: 50 }))?.list ?? [];
    const out = [];
    for (const l of lops) {
      const ch = await g('sinh-vien/hoc-phan-chuong/' + l.id);
      out.push({ id: l.id, ma: l.ma, ma_hp: l.ma_hp, ten_hp: l.ten_hp, ki_hoc: l.ki_hoc, loai_thi: l.loai_thi, chuongs: ch?.chuongs ?? [], diems: ch?.diems ?? [],
        diem_lop: await g(`lop/${l.id}/sinh-vien-diem`), diem_danh: await g('student-diem-danh-list/' + l.id) });
    }
    const ex = (await g('student-lop-thi-list', { page: 1, per_page: 50 }))?.list ?? [];
    return { url: location.href, lops: out, exams: ex.map(e => ({ ma_hp: e.ma_hp, ten_hp: e.ten_hp, loai: e.loai, ngay: e.ngay_thi, kip: e.kip_thi, phong: e.phong_thi, ki_hoc: e.ki_hoc })) };
  } catch (e) { return { url: location.href, relogin: String(e.message) === '401' }; }
};
const GENERIC_DOM = () => {
  const out = [];
  for (const e of document.querySelectorAll('h1,h2,h3,h4,li,a,tr')) {
    if (e.offsetParent === null) continue;
    const text = (e.innerText || '').replace(/\s+/g, ' ').trim();
    if (text.length < 8 || text.length > 400) continue;
    const a = e.tagName === 'A' ? e : (e.querySelector('a[href]') || e.closest('a[href]'));
    out.push({ text, href: a?.href || '' });
    if (out.length >= 600) break;
  }
  return { url: location.href, pass: !!document.querySelector('input[type=password]'), entries: out };
};

// ---------- Bộ đọc từng nguồn: -> { so_muc, data, tin? } hoặc ném Relogin ----------
export const READERS = {
  async qldt(cdp, opt) {
    return withTab(cdp, 'qldt', async id => {
      checkLogin(await waitFor(cdp, id, 'qldt.detail', QLDT_DETAIL, x => x.bam || x.relogin, { tries: 15, ...opt }));
      const v = await waitFor(cdp, id, 'qldt.rows', QLDT_ROWS, x => x.n > 0, opt);
      checkLogin(v);
      const api = await cdp.evaluate(id, js('qldt.api', QLDT_API));
      if (api.status === 401 || api.status === 403) throw new Relogin('qldt hết phiên');
      if (!v.n) throw new Error('không thấy bảng thời khoá biểu');
      const codes = [...new Set(v.rows.map(r => (String(r[1] ?? '').match(/\b([A-Z]{2,4}\d{4})\b/) || [])[1]).filter(Boolean))].slice(0, 20);
      const hoc_phan = codes.length ? await cdp.evaluate(id, js('qldt.courses', QLDT_COURSES, codes)).catch(() => null) : null;
      return { so_muc: v.rows.length, data: { tkb: { sem: v.sem || api.sem || null, heads: v.heads, rows: v.rows }, ...(hoc_phan ? { hoc_phan } : {}) } };
    }, opt);
  },
  async sis(cdp, opt, at) {
    return withTab(cdp, 'sis', async id => {
      const v = await cdp.evaluate(id, js('sis.tuition', SIS_TUITION));
      checkLogin(v);
      const t = parseSisTuition(v.html, v.url, at);
      return { so_muc: t.hoc_phan.length, data: { sis_tuition: t } };
    }, opt);
  },
  async ctsv(cdp, opt) {
    return withTab(cdp, 'ctsv', async id => {
      const v = await cdp.evaluate(id, js('ctsv.api', CTSV_API, { skip: opt.biaCo ?? [], max: BIA.maxPerRun, maxBytes: BIA.maxBytes, ms: BIA.timeoutMs }));
      checkLogin(v);
      if ([v.pub, v.sch, v.mine].some(x => x.code === 104 || x.code === 105)) throw new Relogin('iCTSV hết phiên');
      if (v.pub.err) throw new Error(`iCTSV: ${String(v.pub.err).slice(0, 100)}`);
      const ctsv = { ok: true, error: null, open: v.pub.list.map(act), scholarships: (v.sch.list ?? []).map(scholarship),
        mine: v.mine.err ? null : v.mine.list.map(act), mine_error: v.mine.err ? String(v.mine.err).slice(0, 100) : null,
        thong_bao: v.msg?.list ?? null, giay_to: v.giay ?? null, di_bo: v.di_bo ?? null,
        phien: v.phien ?? null,
        // Đi tắt: UC cũ đọc vé bằng cách bắt phản hồi bknexus/Event/GetEvents khi trang /dat-ve tự tải; khách CDP ở đây chưa bắt phản hồi mạng.
        ve: { trang_thai: 'chua_lam_duoc', ly_do: 'chưa bắt được phản hồi trang /dat-ve (bknexus) qua trình duyệt' } };
      const tin = (ctsv.thong_bao ?? []).map(x => ({ ...x, luc: looseDate(x.luc) ?? x.luc }));
      Object.assign(ctsv, await ctsvExtra(cdp, id, opt, tin));
      return { so_muc: ctsv.open.length + ctsv.scholarships.length + (ctsv.mine?.length ?? 0) + tin.length, data: { ctsv }, tin, bia: Array.isArray(v.anh_bia) ? v.anh_bia : [] };
    }, opt);
  },
  async teams(cdp, opt) {
    return withTab(cdp, 'teams', async id => {
      // Tab Teams có thể đang ở Chat/Activity: về khung "Teams" (chỉ đổi khung nhìn) rồi mới đọc lưới nhóm.
      await cdp.evaluate(id, js('teams.view', CLICK_VIEW, { sel: 'button[aria-label]', name: 'Teams', ms: 2500 })).catch(() => null);
      const v = await waitFor(cdp, id, 'teams.cards', TEAMS_CARDS, x => x.nhom.length > 0, { tries: 10, ...opt });
      checkLogin(v);
      // Bài đăng: đọc bảng Activity (nhắc tới bạn / trả lời / bài mới trong kênh theo dõi), không mở từng nhóm; xong thì về lưới Teams.
      // Đi tắt: bài đăng kênh không nằm trong Activity thì chưa đọc.
      let feed = [];
      try {
        const sel = 'button[aria-label]';
        if ((await cdp.evaluate(id, js('teams.view', CLICK_VIEW, { sel, name: 'Activity' })))?.bam) {
          feed = (await waitFor(cdp, id, 'teams.feed', TEAMS_FEED, x => x.tin.length > 0, { tries: 5, ...opt })).tin ?? [];
          await cdp.evaluate(id, js('teams.view', CLICK_VIEW, { sel, name: 'Teams', ms: 1500 }));
        }
      } catch {}
      const tin = feed.map(x => ({ tieu_de: x.than.split(' - ')[0].slice(0, 200) || x.dau, noi_dung: x.than, nguoi_gui: x.dau.replace(/ (mentioned|replied|posted).*$/i, ''),
        luc: looseDate(x.when), link: x.link }));
      return { so_muc: v.nhom.length + tin.length, data: { teams: { nhom: v.nhom, bai_dang: feed } }, tin };
    }, opt);
  },
  async outlook(cdp, opt) {
    return withTab(cdp, 'outlook', async id => {
      const v = await waitFor(cdp, id, 'outlook.list', OUTLOOK_LIST, x => x.n > 0 || x.empty, opt);
      checkLogin(v);
      if (!v.n && !v.empty) throw new Error('hộp thư chưa hiện');
      const thu = v.thu.map(x => ({ ...x, the: 'focused' }));
      const sel = '[role=tab]';
      if ((await cdp.evaluate(id, js('outlook.view', CLICK_VIEW, { sel, name: 'Other', ms: 3000 })).catch(() => null))?.bam) {
        const o = await waitFor(cdp, id, 'outlook.list', OUTLOOK_LIST, x => x.n > 0 || x.empty, { tries: 5, ...opt });
        thu.push(...(o?.thu ?? []).map(x => ({ ...x, the: 'other' })));
        await cdp.evaluate(id, js('outlook.view', CLICK_VIEW, { sel, name: 'Focused', ms: 500 }));
      }
      const tin = thu.map(x => ({ tieu_de: x.tieu_de || '(không tiêu đề)', nguoi_gui: x.nguoi_gui, luc: looseDate(x.ngay) }));
      return { so_muc: thu.length, data: { outlook: { the: 'focused+other', thu } }, tin };
    }, opt);
  },
  async mooc(cdp, opt) {
    return withTab(cdp, 'mooc', async id => {
      const v = await cdp.evaluate(id, js('mooc.api', MOOC_API));
      checkLogin(v);
      if (v.err) throw new Error(`MOOC: ${v.err}`);
      return { so_muc: Object.values(v.courses).reduce((s, c) => s + c.items.length, 0), data: { mooc: { courses: v.courses } } };
    }, opt);
  },
  async fami(cdp, opt) {
    return withTab(cdp, 'fami', async id => {
      const v = await waitFor(cdp, id, 'fami.api', FAMI_API, x => !!x.lops || x.relogin, { tries: 3, ...opt });
      checkLogin(v);
      if (!v.lops) throw new Error('FAMI không trả danh sách lớp');
      const tin = v.exams.map(e => ({ tieu_de: `Lịch thi FAMI ${e.ma_hp} ${e.ten_hp}: ${e.ngay ?? ''} ${e.kip ?? ''} ${e.phong ?? ''}`.trim(), luc: e.ngay ?? null, quan_trong: true }));
      return { so_muc: v.lops.length + v.exams.length, data: { fami: { lops: v.lops, exams: v.exams } }, tin };
    }, opt);
  },
  async generic(cdp, opt, at, S) {
    return withTab(cdp, S, async id => {
      const v = await waitFor(cdp, id, 'generic.dom', GENERIC_DOM, x => x.entries.length > 0, { tries: 5, ...opt });
      const tin = pickNews(v?.entries);
      if (!v || LOGIN_URL.test(v.url ?? '') || (v.pass && tin.length < 3)) throw new Relogin('trang đăng nhập');
      return { so_muc: tin.length, data: {}, tin };
    }, opt);
  },
  async hustack(cdp, opt) {
    return withTab(cdp, 'hustack', async id => {
      let v = await cdp.evaluate(id, js('hustack.dom', HUSTACK_DOM));
      // HUSTack (Keycloak) hiện nút "Login" ở mỗi lần tải dù phiên 365 còn: bấm một lần (chỉ chuyển trang, không gõ gì);
      // phiên còn thì tự quay về đã đăng nhập, hết thì dừng ở trang đăng nhập → can_dang_nhap_lai (bộ dò đi đường 365).
      const { tries = 12, ms = 2500, sleepFn = sleep } = opt;
      for (let i = 0; v?.relogin && i < tries; i++) {
        const st = await cdp.evaluate(id, js('hustack.step', HUSTACK_STEP)).catch(() => null);
        if (st?.buoc === 'can_ban') break;
        await sleepFn(ms);
        if (st?.buoc === 'vao' || st?.buoc === 'cho' || !st) v = await cdp.evaluate(id, js('hustack.dom', HUSTACK_DOM)).catch(() => v);
      }
      if (v && !v.relogin && !v.rows.length) v = await waitFor(cdp, id, 'hustack.dom', HUSTACK_DOM, x => x.relogin || x.rows.length > 0, { tries: 5, ...opt });
      checkLogin(v);
      return { so_muc: v.rows.length, data: { hustack: { heads: v.heads, rows: v.rows } } };
    }, opt);
  },
};

/**
 * Tới lượt đọc chưa: nguồn ok theo nhịp riêng; nguồn mất phiên / lỗi thử lại theo retryMin (thường ngắn hơn nhịp),
 * và đọc ngay khi bộ dò phiên thấy đã đăng nhập lại sau lần thử cuối (chủ tự đăng nhập, hoặc đường 365 vừa xong).
 */
export function isDue(n, l, S, t, retryMin = 10) {
  if (!n?.thu_luc) return true;
  const since = t - Date.parse(n.thu_luc);
  if (since >= Math.max(5, S.everyMin) * MIN - 30e3) return true;
  if (n.trang_thai === 'ok') return false;
  if (n.trang_thai === 'can_dang_nhap_lai' && l?.trang_thai === 'dang_nhap' && Date.parse(l.luc ?? 0) > Date.parse(n.thu_luc)) return true;
  return since >= Math.max(3, retryMin) * MIN - 30e3;
}

const short = e => String(e?.message || e).slice(0, 200);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, f) => setTimeout(() => f(new Error('quá giờ')), ms).unref?.())]);

/**
 * Một lượt: chạy các nguồn đã tới nhịp. Ghi data/school-last.json (trạng thái từng nguồn) mỗi lượt;
 * data/school-latest.json gộp: nguồn lỗi giữ dữ liệu cũ của nó.
 */
export async function runBrowserSync({ store, now = Date.now, connect = connectCdp, only = null, force = false, opt = {}, perSourceMs = 120000, sources = SOURCES, retryMin = 10 } = {}) {
  const at = new Date(now()).toISOString();
  const prev = store.readJson('school-last') ?? {};
  const nguon = Object.fromEntries(Object.entries(prev.nguon ?? {}).filter(([, v]) => v && typeof v === 'object'));
  for (const k of Object.keys(nguon)) if (!sources[k]) delete nguon[k];
  const login = store.readJson('school-login')?.nguon ?? {};
  const due = Object.keys(sources).filter(k => (only ? only.includes(k) : true) && (force || isDue(nguon[k], login[k], sources[k], now(), retryMin)));
  const latest = store.readJson('school-latest') ?? {};
  let cdp = null;
  try { cdp = await connect(); } catch (e) {
    for (const k of due) nguon[k] = { ...nguon[k], trang_thai: 'loi', loi: `không nối được Chrome hồ sơ trường: ${short(e)}`, thu_luc: at };
  }
  if (cdp) {
    try {
      for (const k of due) {
        try {
          const S = sources[k];
          const r = await withTimeout(S.generic ? READERS.generic(cdp, opt, at, S) : READERS[k](cdp, k === 'ctsv' ? { ...opt, biaCo: coverIds(store) } : opt, at), perSourceMs);
          Object.assign(latest, r.data);
          if (r.bia?.length) { try { saveCovers(store, r.bia); } catch {} }
          if (r.tin) { try { mergeFeed(store, k, r.tin, new Date(now())); } catch {} }
          nguon[k] = { trang_thai: 'ok', so_muc: r.so_muc, loi: null, thu_luc: at, ok_luc: at };
        } catch (e) {
          nguon[k] = { ...nguon[k], trang_thai: e instanceof Relogin ? 'can_dang_nhap_lai' : 'loi', loi: short(e), thu_luc: at };
        }
      }
    } finally { cdp.close(); }
  }
  const anyOk = due.some(k => nguon[k]?.trang_thai === 'ok');
  const relogin = Object.keys(nguon).filter(k => nguon[k]?.trang_thai === 'can_dang_nhap_lai');
  const last = { at, ok: Object.values(nguon).some(v => v?.trang_thai === 'ok'), cach_doc: 'trinh_duyet', chay: due, nguon,
    need_login: relogin.length > 0, can_dang_nhap_lai: relogin, error: null };
  store.writeJson('school-last', last);
  if (anyOk) store.writeJson('school-latest', { ...latest, at, ok: true, nguon });
  return last;
}
