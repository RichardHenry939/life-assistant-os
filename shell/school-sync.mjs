// Đồng bộ nguồn trường cần đăng nhập (qldt + SIS học phí + iCTSV web) — chép logic school_fetch/school_sync của UC cũ sang fetch của Node.
// Mặc định TẮT. Đường fetch này chỉ gọi 127.0.0.1 (máy chủ giả) trừ khi có cờ allowReal; trang thật đọc qua school-browser.mjs.
// Đi tắt: SSO Microsoft thật là trang JS, qldt là SPA — mô hình biểu mẫu/bảng HTML ở đây chưa chắc đi được với trang thật.
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';

export const REAL_BASES = Object.freeze({
  qldt: 'https://qldt.hust.edu.vn', api: 'https://student.hust.edu.vn/api/v1',
  ctsv: 'https://ctsv.hust.edu.vn', sis: 'https://ctt-sis.hust.edu.vn',
});
// Chỉ điền tài khoản trên các trang này (Microsoft + ADFS của trường), như LOGIN_HOSTS của UC cũ.
export const REAL_LOGIN_BASES = Object.freeze(['https://login.microsoftonline.com/', 'https://sso.hust.edu.vn/', 'https://asso.hust.edu.vn/']);
export const CHUA_LAM = Object.freeze({ ictsv_app: 'chua_lam', teams: 'chua_lam', outlook: 'chua_lam', mooc: 'chua_lam', hustack: 'chua_lam' });

export const lockFiles = dataDir => ({ truong: join(dataDir, 'school', 'login.lock'), ictsv: join(dataDir, 'school', 'ictsv-login.lock') });

export class NeedLogin extends Error {
  constructor(kind, msg) { super(msg); this.kind = kind; }
}
export class BlockedHost extends Error {}

export function makeGuard({ allowReal = false } = {}) {
  return url => {
    if (new URL(url).hostname === '127.0.0.1') return;
    if (!allowReal) throw new BlockedHost('chưa bật gọi host thật (UC_SCHOOL_REAL=1)');
  };
}

// ---------- HTTP: chuyển hướng tự đi từng bước (mỗi bước qua guard) + hộp cookie theo host ----------
// Đi tắt: cookie không xét Path / Expires / Domain con; đủ cho luồng đăng nhập một lượt rồi bỏ.
export function createClient({ fetch = globalThis.fetch, guard, timeoutMs = 30000 } = {}) {
  const jar = new Map();
  const cookieOf = u => [...(jar.get(new URL(u).host) ?? new Map())].map(([k, v]) => `${k}=${v}`).join('; ');
  function keep(u, res) {
    const list = res.headers.getSetCookie?.() ?? [];
    if (!list.length) return;
    const host = new URL(u).host, m = jar.get(host) ?? new Map();
    for (const c of list) { const [kv] = c.split(';'); const i = kv.indexOf('='); if (i > 0) m.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); }
    jar.set(host, m);
  }
  async function request(url, { method = 'GET', body = null, headers = {} } = {}) {
    let u = String(url);
    for (let hop = 0; hop < 10; hop++) {
      guard(u);
      const h = { 'User-Agent': 'Mozilla/5.0 (UC moi)', ...headers };
      const ck = cookieOf(u); if (ck) h.Cookie = ck;
      const res = await fetch(u, { method, body, headers: h, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      keep(u, res);
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.arrayBuffer().catch(() => {});
        u = new URL(loc, u).href;
        if (res.status !== 307 && res.status !== 308) { method = 'GET'; body = null; delete headers['Content-Type']; }
        continue;
      }
      const text = await res.text();
      return { url: u, status: res.status, text, json: () => JSON.parse(text) };
    }
    throw new Error('chuyển hướng quá 10 lần');
  }
  const get = u => request(u);
  const postForm = (u, fields) => request(u, { method: 'POST', body: new URLSearchParams(fields).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const postJson = (u, obj, headers = {}) => request(u, { method: 'POST', body: JSON.stringify(obj), headers: { 'Content-Type': 'application/json', ...headers } });
  return { request, get, postForm, postJson };
}

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(2).find(x => x !== undefined);
const unent = s => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const cellText = s => unent(s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim();
export const pageText = html => cellText(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')).replace(/\s+/g, ' ');

export function parseForm(html, baseUrl) {
  const m = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/i);
  if (!m) return null;
  const open = m[0].match(/<form\b[^>]*>/i)[0];
  const fields = {};
  for (const t of m[0].match(/<input\b[^>]*>/gi) ?? []) {
    const n = attr(t, 'name');
    if (n) fields[n] = unent(attr(t, 'value') ?? '');
  }
  const types = (m[0].match(/<input\b[^>]*>/gi) ?? []).map(t => (attr(t, 'type') || 'text').toLowerCase());
  return { action: new URL(unent(attr(open, 'action') || baseUrl), baseUrl).href, method: (attr(open, 'method') || 'get').toLowerCase(),
    fields, hiddenOnly: types.length > 0 && types.every(t => t === 'hidden' || t === 'submit') };
}

/** Như ROWS_JS của UC cũ: mỗi bảng -> { heads, rows } (bỏ hàng rỗng). */
export function tables(html) {
  return (html.match(/<table\b[\s\S]*?<\/table>/gi) ?? []).map(t => {
    const heads = (t.match(/<th\b[\s\S]*?<\/th>/gi) ?? []).map(cellText);
    const body = t.match(/<tbody\b[\s\S]*?<\/tbody>/i)?.[0] ?? t;
    const rows = (body.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [])
      .map(r => (r.match(/<td\b[\s\S]*?<\/td>/gi) ?? []).map(cellText)).filter(r => r.some(Boolean));
    return { heads, rows };
  });
}
const largest = ts => ts.reduce((a, b) => (b.rows.length > a.rows.length ? b : a), { heads: [], rows: [] });

// ---------- Đăng nhập (như _through_sso) ----------
const MARK_2FA = /name\s*=\s*["']?otc\b|idDiv_SAOTCAS_Title|idDiv_SAOTCC_Title|captcha/i;
const MARK_ERR = /id\s*=\s*["'](passwordError|usernameError|errorText)["'][^>]*>\s*[^<\s]/i;
const USER_KEYS = ['loginfmt', 'UserName'], PASS_KEYS = ['passwd', 'Password'];

function writeLock(file, why) {
  mkdirSync(dirname(file), { recursive: true });
  const d = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  writeFileSync(file, `${d} ${why}\n`, 'utf8');
}

export async function throughSso(cli, startUrl, isDone, ctx) {
  let r = await cli.get(startUrl), sentPwd = false;
  for (let step = 0; step < 15; step++) {
    if (await isDone(r)) return r;
    if (MARK_2FA.test(r.text)) throw new NeedLogin('xac_minh', 'Trường/Microsoft yêu cầu xác minh 2 bước / captcha — UC dừng, bạn tự đăng nhập');
    const onLogin = ctx.loginBases.some(b => r.url.startsWith(b));
    const f = parseForm(r.text, r.url);
    const hasLoginInput = f && [...USER_KEYS, ...PASS_KEYS].some(k => k in f.fields);
    if (hasLoginInput) {
      if (!onLogin) throw new NeedLogin('trang_la', `Trang đăng nhập lạ: ${new URL(r.url).host}`);
      if (sentPwd) {
        writeLock(ctx.lockFile, MARK_ERR.test(r.text) ? 'bi tu choi mat khau' : 'van hoi mat khau sau khi da gui');
        throw new NeedLogin('tu_choi', 'Trường/Microsoft từ chối mật khẩu đã cất — đã khoá tự đăng nhập; nhập lại tài khoản để mở khoá');
      }
      if (existsSync(ctx.lockFile)) throw new NeedLogin('khoa', 'Tự đăng nhập đang khoá (lần trước bị từ chối) — nhập lại tài khoản để mở khoá');
      const c = await ctx.getCreds();
      if (!c) throw new NeedLogin('chua_co_tk', 'Chưa cất tài khoản trường (Cài đặt › Nhập lại tài khoản trường)');
      const body = { ...f.fields };
      for (const k of USER_KEYS) if (k in body) body[k] = c.user;
      for (const k of PASS_KEYS) if (k in body) { body[k] = c.secret; sentPwd = true; }
      r = f.method === 'post' ? await cli.postForm(f.action, body) : await cli.get(f.action + '?' + new URLSearchParams(body));
      continue;
    }
    if (f && f.method === 'post' && f.hiddenOnly) { r = await cli.postForm(f.action, f.fields); continue; }   // SAML / ADFS tự gửi
    const link = r.text.match(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>\s*[^<]*(Office 365|Đăng nhập lại|Đăng nhập)\s*</i);
    if (link) { r = await cli.get(new URL(unent(link[1]), r.url).href); continue; }
    break;
  }
  throw new NeedLogin('het_buoc', `Không vào được ${new URL(startUrl).host}`);
}

// ---------- Các nguồn (thứ tự như school_fetch.run: qldt → SIS → iCTSV; nguồn sau lỗi không làm mất nguồn trước) ----------
async function fetchQldt(cli, B, ctx, out) {
  const ok = async () => (await cli.get(B.api + '/semesters/current')).status === 200;
  if (!(await ok())) await throughSso(cli, B.qldt + '/', ok, ctx);
  const tkbPage = await cli.get(B.qldt + '/students/learn/timetable');
  const sem = pageText(tkbPage.text).match(/Kỳ\s*(\d{5})/);
  out.tkb = { sem: sem ? sem[1] : null, ...largest(tables(tkbPage.text)) };
  const tr = await cli.get(B.qldt + '/students/learn/personal-transcript');
  const tt = tables(tr.text);
  out.transcript = { ...(tt[0] ?? { heads: [], rows: [] }), head: pageText(tr.text).slice(0, 400) };
  out.summary = tt[1] ?? { heads: [], rows: [] };
  out.program = largest(tables((await cli.get(B.qldt + '/students/learn/education-program')).text));
  try {
    const codes = [...new Set((out.tkb.rows ?? []).map(r => String(r[1] ?? '').match(/\b([A-Z]{2,4}\d{4})\b/)?.[1]).filter(Boolean))].sort();
    const ci = {};
    for (const c of codes) {
      const r = await cli.get(`${B.api}/courses/${encodeURIComponent(c)}`);
      if (r.status !== 200) continue;
      const d = r.json();
      ci[c] = Object.fromEntries(['name', 'credit', 'creditInfo', 'gdCreditInfo', 'practiceHour', 'theoryHour'].map(k => [k, d[k] ?? null]));
      ci[c].files = Object.fromEntries(['syllabus', 'outlineUrls', 'slideUrls', 'docUrls', 'practiceUrls']
        .map(k => [k, (Array.isArray(d[k]) ? d[k] : []).filter(u => typeof u === 'string')]));
    }
    out.course_info = ci;
  } catch (e) { out.course_info_error = short(e); }
  // Đi tắt: UC cũ nghe phản hồi /payment/query do trang tự gọi (có checkSum của trang); ở đây gọi thẳng, trang thật có thể từ chối.
  try {
    const r = await cli.get(B.api + '/payment/query');
    const j = r.status === 200 ? r.json() : null;
    out.tuition = j ? { ok: true, items: Array.isArray(j) ? j : (j.data ?? j.items ?? []) } : { ok: false, error: `HTTP ${r.status}` };
  } catch (e) { out.tuition = { ok: false, error: short(e) }; }
}

const vnd = s => { const m = String(s ?? '').replace(/\s/g, '').match(/-?[\d.,]+/); return m ? Number(m[0].replace(/,/g, '')) : null; };
const CODE_RE = /^[A-Z]{2,4}\d{4}[A-Z]?$/;

async function fetchSis(cli, B, ctx, out) {
  const url = B.sis + '/Students/CheckTuition.aspx';
  let r = await cli.get(url);
  if (!r.url.includes('CheckTuition')) {
    await throughSso(cli, r.url, x => x.url.includes('/Students'), ctx);
    r = await cli.get(url);
  }
  if (!r.url.includes('CheckTuition')) throw new NeedLogin('het_buoc', 'không vào được trang học phí SIS');
  out.sis_tuition = parseSisTuition(r.text, url, ctx.at);
}

export function parseSisTuition(html, url, at) {
  const body = pageText(html);
  const rows = (html.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? []).map(x => (x.match(/<td\b[\s\S]*?<\/td>/gi) ?? []).map(cellText))
    .filter(x => x.length >= 5 && !x.some(c => c.includes('\n')));
  const courses = rows.filter(x => CODE_RE.test(x[0]) && x.length >= 6).map(x => ({ code: x[0], name: x[1], don_gia: vnd(x[2]), tchp: vnd(x[3]),
    he_so: vnd(x[4]), tien: vnd(x[5]), trang_thai: x[6] ?? '', loai: x[7] ?? '', ghi_chu: x[8] ?? '' }));
  const debts = rows.filter(x => !CODE_RE.test(x[0]) && /\d/.test(x[1] ?? '') && (x[1] ?? '').includes('đ') && !/^(Count|Mã HP|Loại tiền)/.test(x[0]))
    .map(x => ({ loai: x[0], so_tien: vnd(x[1]), he_so: vnd(x[2]), thuc_dong: vnd(x[3]), ngay: x[4] ?? '', ghi_chu: x[5] ?? '' }));
  const m = body.match(/Còn phải đóng:\s*([-\d.,]+)\s*đ/), sem = body.match(/Học kỳ:\s*(\d{5})/);
  const han = body.match(/Đóng học phí từ ngày\s*([\d/]+)\s*đến hết ngày\s*([\d/]+)/);
  return { ok: courses.length > 0, url, hoc_ky: sem?.[1] ?? null, hoc_phan: courses, tong_hoc_phi: courses.reduce((s, c) => s + (c.tien || 0), 0),
    cong_no: debts, con_phai_dong: m ? vnd(m[1]) : null, han: han ? { tu: han[1], den: han[2] } : null, at };
}

const stripHtml = h => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500);
export const act = x => ({ id: x.AId, name: String(x.AName ?? '').trim(), type: x.AType, start: x.StartTime, end: x.FinishTime, deadline: x.Deadline,
  place: x.APlace, org: x.GName, ua: x.UAStatus, role: x.UserRole, note: x.UANote || '', desc: stripHtml(x.ADesc),
  criteria: JSON.stringify(x.ACriteriaLst ?? []).slice(0, 400), created: x.CreateDate, avatar: x.Avatar || '' });

async function fetchCtsv(cli, B, ctx, out) {
  const logged = r => !r.url.includes('/login') && pageText(r.text).includes('Xin chào');
  let r = await cli.get(B.ctsv + '/cham-diem-ren-luyen');
  if (!logged(r)) { await throughSso(cli, r.url, logged, ctx); r = await cli.get(B.ctsv + '/cham-diem-ren-luyen'); }
  if (!logged(r)) throw new NeedLogin('het_buoc', 'Chưa vào được iCTSV');
  const m = pageText(r.text).match(/Tổng SV:\s*([\d.,]+)\s*-\s*GV:\s*([\d.,]*)/);
  out.drl = { sv: m?.[1] ?? null, gv: m?.[2] || null };
  // "Hoạt động của tôi" (GetActivityByUser) cần MSSV làm UserCode → bỏ, theo luật không đọc MSSV.
  const call = async (path, body) => {
    const x = await cli.postJson(`${B.ctsv}/api-t/${path}`, body);
    if (x.status !== 200) return { error: x.status };
    const j = x.json(); return j.RespCode === 0 ? j : { error: j.RespText };
  };
  const pub = await call('Activity/GetPublishActivity', { NumberRow: 1000, PageNumber: 1 });
  const sch = await call('HWScholarship/GetApprovedScholarship', { NumberRow: 100, PageNumber: 1 });
  out.ctsv = { ok: !pub.error, error: pub.error ?? null, mine: null, open: (pub.Activities ?? []).map(act),
    scholarships: (sch.ScholarshipLst ?? []).map(scholarship) };
}
export const scholarship = x => ({ id: x.DocumentId, name: x.Title, deadline: x.Deadline, type: x.TypeInfo, quantity: x.Quantity,
  applied: x.StatusApply, expired: x.Expired, price: x.TotalPrice, created: x.CreateTime, desc: stripHtml(x.Description || x.Content),
  more: stripHtml(x.MoreInfo).slice(0, 300), content: stripHtml(x.Content).slice(0, 3000) });

const short = e => `${e?.name || 'Error'}: ${String(e?.message || e)}`.slice(0, 300);

/** Một lượt đồng bộ. Ghi data/school-last.json mọi lượt; data/school-latest.json CHỈ khi thành công (lượt lỗi không đè dữ liệu tốt). */
export async function runSync({ store, cred, bases = REAL_BASES, loginBases = REAL_LOGIN_BASES, fetch = globalThis.fetch,
  now = Date.now, allowReal = false } = {}) {
  const at = new Date(now()).toISOString();
  const out = { at, ok: false };
  const ctx = { at, loginBases, lockFile: lockFiles(store.dir).truong, getCreds: () => cred.get('truong') };
  const cli = createClient({ fetch, guard: makeGuard({ allowReal }) });
  const nguon = { qldt: 'loi', sis: 'chua_chay', ctsv: 'chua_chay', ...CHUA_LAM };
  try {
    await fetchQldt(cli, bases, ctx, out); nguon.qldt = 'ok';
    try { await fetchSis(cli, bases, ctx, out); nguon.sis = 'ok'; } catch (e) { if (e instanceof BlockedHost) throw e; out.sis_tuition = { ok: false, error: short(e) }; nguon.sis = 'loi'; }
    try { await fetchCtsv(cli, bases, ctx, out); nguon.ctsv = 'ok'; } catch (e) { if (e instanceof BlockedHost) throw e; out.drl_error = short(e); nguon.ctsv = 'loi'; }
    out.ok = true;
  } catch (e) {
    if (e instanceof NeedLogin) Object.assign(out, { need_login: true, can_dang_nhap: e.kind, error: e.message });
    else if (e instanceof BlockedHost) Object.assign(out, { chan_host: true, error: e.message });
    else out.error = short(e);
  }
  const last = { at, ok: out.ok, error: out.error ?? null, need_login: !!out.need_login, can_dang_nhap: out.can_dang_nhap ?? null,
    chan_host: !!out.chan_host, drl_error: out.drl_error ?? null, nguon };
  store.writeJson('school-last', last);
  if (out.ok) store.writeJson('school-latest', { ...out, nguon });
  return last;
}

/** Việc nền + trạng thái. `enabled` mặc định false: không tự chạy, không đọc Credential Manager. */
// needCreds=false (đọc qua trình duyệt): không đụng Credential Manager.
export function createSchoolSync({ store, cred, enabled = false, allowReal = false, needCreds = true, now = Date.now, run = runSync, ...rest }) {
  let running = false, credCache = null;
  async function tick() {
    if (!enabled) return { status: 'tat' };
    if (running) return { status: 'dang_chay' };
    running = true;
    try { return await run({ store, cred, allowReal, now, ...rest }); } finally { running = false; }
  }
  async function status() {
    const L = lockFiles(store.dir);
    const lockInfo = f => (existsSync(f) ? readFileSync(f, 'utf8').trim().slice(0, 16) : null);
    let creds = null;
    if (enabled && needCreds) {
      if (!credCache || now() - credCache.at > 10 * 60e3) {
        try { credCache = { at: now(), v: { truong: await cred.has('truong'), ictsv: await cred.has('ictsv') } }; }
        catch { credCache = { at: now(), v: null }; }
      }
      creds = credCache.v;
    }
    const last = store.readJson('school-last');
    return { enabled, running, allowReal, realOpen: allowReal, cach_doc: needCreds ? 'fetch' : 'trinh_duyet',
      creds, locked: { truong: lockInfo(L.truong), ictsv: lockInfo(L.ictsv) }, last, dang_nhap: store.readJson('school-login'),
      ictsv_app: 'chua_lam: iCTSV chỉ một thiết bị, chờ chủ chọn cách (QUESTIONS 113)',
      da_dang_nhap_that: allowReal && Object.values(last?.nguon ?? {}).some(v => v === 'ok' || v?.trang_thai === 'ok') };
  }
  const forgetCreds = () => { credCache = null; };
  return { tick, status, forgetCreds };
}
