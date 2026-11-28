// Bộ dò đăng xuất (thăm nhẹ trong tab sẵn có) + đăng nhập lại trong cửa sổ riêng qua CDP.
// Mặc định đường 365 (ssoLogin): chỉ bấm nút Microsoft/Office 365, chọn tài khoản đã có, "Có" ở Stay signed in; đòi mật khẩu / 2FA / captcha → dừng, báo chủ.
// autoLogin (điền mật khẩu từ Credential Manager) chỉ chạy khi UC_SCHOOL_AUTOLOGIN=1 — mặc định TẮT (luật 3).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { connectCdp } from './cdp.mjs';
import { SOURCES, js, ensureAlive, pickTab } from './school-browser.mjs';
import { lockFiles } from './school-sync.mjs';

const HOUR = 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const FILL_HOSTS = Object.freeze([/^login\.microsoftonline\.com$/, /^login\.live\.com$/, /^asso\.hust\.edu\.vn$/, /^(sso|ctt)\.hust\.edu\.vn$/,
  /^ctsv\.hust\.edu\.vn$/, /^soict\.daotao\.ai$/, /^hustack\.soict\.ai$/]);
export const canFill = host => FILL_HOSTS.some(r => r.test(host));
// CTSV: chỉ đăng nhập tài khoản/mật khẩu riêng mới tạo cookie TokenCode → dùng mục uc-ictsv; nguồn khác đi Office 365 / SSO trường.
const CRED_OF = { ctsv: 'ictsv' };
const credOf = src => CRED_OF[src] ?? 'truong';

// ---------- Dò (chạy trong tab sẵn có; không có tab thì 'khong_ro', không mở cửa sổ) ----------
const PROBE = async src => {
  const out = v => ({ url: location.href, in: v });
  // SIS: hỏi thẳng máy chủ (cookie chung hồ sơ) trước khi xét địa chỉ tab — tab có thể còn đứng ở Login.aspx dù phiên đã có.
  if (src === 'sis') { const r = await fetch('/Students/CheckTuition.aspx', { credentials: 'include', signal: AbortSignal.timeout(15000) }); return out(!/Account\/Login/i.test(r.url)); }
  if (/login\.microsoftonline|login\.live|\/login\b|\/Account\/Login/i.test(location.href)) return out(false);
  const st = async (u, o) => (await fetch(u, { credentials: 'include', signal: AbortSignal.timeout(15000), ...o })).status;
  // qldt: API student.hust còn 200 cả khi trang qldt đã đăng xuất (về trang chủ có nút "ĐĂNG NHẬP") → xét nút trước.
  // Trang chưa vẽ xong thì chưa có nút → chưa kết luận (tránh báo "ok" giả ngay sau khi mở).
  if (src === 'qldt' && (document.readyState !== 'complete' || (document.body?.innerText.length ?? 0) < 200)) return out(null);
  if (src === 'qldt' && [...document.querySelectorAll('button,a')].some(b => b.offsetParent !== null && /^đăng nhập$/i.test(b.innerText.trim()))) return out(false);
  if (src === 'qldt') { const s = await st('https://student.hust.edu.vn/api/v1/semesters/current'); return out(s === 200 ? true : s === 401 || s === 403 ? false : null); }
  if (src === 'mooc') { const s = await st('/api/user/v1/me'); return out(s === 200 ? true : s === 401 || s === 403 ? false : null); }
  if (src === 'ctsv') {
    const ck = Object.fromEntries(document.cookie.split(';').map(x => { const i = x.indexOf('='); return [x.slice(0, i).trim(), decodeURIComponent(x.slice(i + 1))]; }));
    if (!ck.TokenCode || !ck.UserName) return out(false);
    const r = await fetch('/api-t/HWScholarship/GetApprovedScholarship', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ NumberRow: 1, PageNumber: 1, TokenCode: ck.TokenCode, UserName: ck.UserName }) });
    const j = r.ok ? await r.json() : null;
    return out(j ? !(j.RespCode === 104 || j.RespCode === 105) : null);
  }
  if (src === 'fami') {
    const t = localStorage.getItem('t');
    if (/\/login/.test(location.pathname) || !t) return out(false);
    const r = await fetch('/sohoa/api/student-lop-list', { method: 'POST', signal: AbortSignal.timeout(15000), body: '{"page":1,"per_page":1}',
      headers: { 'Content-Type': 'application/json', Authorization: t.startsWith('Bearer') ? t : 'Bearer ' + t } });
    return out(r.ok ? true : r.status === 401 || r.status === 403 ? false : null);
  }
  if (src.includes('.')) return out(!document.querySelector('input[type=password]'));   // miền chủ tự thêm
  if (src === 'hustack') return out(![...document.querySelectorAll('button,a')].some(b => /^(Login|Đăng nhập)$/i.test(b.innerText.trim())));
  return out(true);   // teams / outlook: còn ở ứng dụng (không bị chuyển sang trang đăng nhập)
};

// ---------- Nhận dạng trang đăng nhập + thao tác (chạy trong cửa sổ riêng) ----------
const LOGIN_STATE = () => {
  const vis = e => !!e && e.offsetParent !== null && !e.disabled;
  const q = s => [...document.querySelectorAll(s)].find(vis);
  const t = document.body?.innerText ?? '';
  const host = location.host;
  // Trang trường có nút Office 365 (vd. SIS Login.aspx: nút DevExpress <input value="Đăng nhập bằng tài khoản Office 365">) thì đi nút đó
  // trước khi xét captcha — captcha ở đó chỉ thuộc form mật khẩu bên cạnh. Ô captcha / ô mật khẩu không đụng tới.
  if (!/microsoftonline|live\.com/.test(host) && [...document.querySelectorAll('button,a,[role=button],input[type=submit],input[type=button]')].filter(vis)
    .some(x => /^social-microsoft|O365|Office365/i.test(x.id) || /Office ?365|^Đăng nhập (bằng|với) (tài khoản )?Microsoft/i.test(((x.tagName === 'INPUT' ? x.value : x.innerText) || '').trim()))) return { host, kind: 'sso_button', url: location.href };
  if (/captcha/i.test(document.documentElement.innerHTML) && (q('iframe[src*="captcha" i]') || q('[id*="captcha" i]') || q('[class*="captcha" i]') || q('input[name*="captcha" i]'))) return { host, kind: 'captcha' };
  if (q('input[name=otc]') || document.getElementById('idDiv_SAOTCAS_Title') || document.getElementById('idDiv_SAOTCC_Title') || /Approve sign in request|Enter code|Phê duyệt yêu cầu đăng nhập/i.test(t)) return { host, kind: 'mfa' };
  if (vis(document.getElementById('passwordError')) || /incorrect|không chính xác|sai mật khẩu|Invalid username or password/i.test(q('#passwordError,#errorText,.alert-error,.kc-feedback-text,[role=alert]')?.innerText ?? '')) return { host, kind: 'pw_error' };
  if (document.getElementById('KmsiCheckboxField') || /Stay signed in\?|Duy trì đăng nhập\?/i.test(t)) return { host, kind: 'kmsi' };
  if (/Pick an account|Chọn tài khoản/i.test(t) && q('[data-test-id], #tilesHolder [role=button], .table[role=button]')) return { host, kind: 'pick_account' };
  if (q('input[name=loginfmt]')) return { host, kind: 'ms_user' };
  // Trang của trường có cả ô mật khẩu riêng lẫn nút Office 365 (vd. Keycloak HUSTack: #social-microsoft "HUST - Office 365"): đi nút, không đụng ô.
  if (!/microsoftonline|live\.com|sso\.hust|asso\.hust/.test(host) && [...document.querySelectorAll('button,a,[role=button]')].filter(vis)
    .some(x => /^social-microsoft/i.test(x.id) || /Office ?365|^(Đăng nhập (bằng|với) )?Microsoft( Teams)?$/i.test(x.innerText.trim()))) return { host, kind: 'sso_button', url: location.href };
  if (q('input[type=password]')) return { host, kind: 'form_pass', user: !!q('input[name=username],input[name=UserName],input[name=email],input[type=email],input[name=loginfmt]') };
  const b = [...document.querySelectorAll('button,a,[role=button]')].filter(vis).find(x => /^(Đăng nhập (bằng|với) (HUST|Microsoft( Teams)?|Office ?365)|Đăng nhập Office ?365|Sign in with (Microsoft|Office ?365)|Microsoft|Office ?365|HUST|Đăng nhập lại|Đăng nhập|Login|Sign in)$/i.test(x.innerText.trim()));
  return { host, kind: b ? 'sso_button' : 'other', url: location.href };
};
const CLICK_SSO = () => {
  const vis = e => !!e && e.offsetParent !== null;
  const order = [/^(Đăng nhập (bằng|với) (Microsoft( Teams)?|Office ?365)|Đăng nhập Office ?365|Sign in with (Microsoft|Office ?365)|Office ?365|Microsoft)$/i,
    /^(Đăng nhập bằng HUST|HUST)$/i, /^(Đăng nhập lại|Đăng nhập|Login|Sign in)$/i];
  const all = [...document.querySelectorAll('button,a,[role=button]')].filter(vis);
  // input chỉ nhận nút Microsoft/Office 365 (không bấm nút "Đăng nhập" của form mật khẩu).
  const inp = [...document.querySelectorAll('input[type=submit],input[type=button]')].filter(vis);
  const ms = all.find(x => /^social-microsoft/i.test(x.id) || /Office ?365/i.test(x.innerText.trim()))
    || inp.find(x => /O365|Office365/i.test(x.id) || /Office ?365|^Đăng nhập (bằng|với) (tài khoản )?Microsoft/i.test((x.value || '').trim()));
  if (ms) { ms.click(); return true; }
  for (const re of order) { const b = all.find(x => re.test(x.innerText.trim())); if (b) { b.click(); return true; } }
  return false;
};
// "Pick an account": chỉ chọn tài khoản trường có sẵn (không bấm "Use another account"); nhiều tài khoản trường → không đoán.
const CLICK_ACCOUNT = () => {
  const tiles = [...document.querySelectorAll('[data-test-id], #tilesHolder [role=button], .table[role=button]')]
    .filter(e => e.offsetParent !== null && /@/.test(e.innerText) && !/otherTile|Use another|Dùng tài khoản khác/i.test((e.getAttribute('data-test-id') || '') + e.innerText));
  const hust = tiles.filter(e => /hust\.edu\.vn/i.test(e.innerText));
  const pick = hust.length === 1 ? hust[0] : tiles.length === 1 ? tiles[0] : null;
  pick?.click();
  return { bam: !!pick, n: tiles.length };
};
// Bấm "Có" ở "Stay signed in?" (idSIButton9 = nút đồng ý của trang Microsoft).
const CLICK_YES = () => { const b = document.getElementById('idSIButton9') || [...document.querySelectorAll('button,input[type=submit]')].find(x => /^(Yes|Có)$/i.test((x.value || x.innerText).trim())); b?.click(); return !!b; };
// Đặt giá trị theo cách React/Knockout nhận (setter gốc + sự kiện input), rồi gửi biểu mẫu.
const FILL = a => {
  const vis = e => !!e && e.offsetParent !== null;
  const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const pick = s => [...document.querySelectorAll(s)].find(vis);
  if (a.user != null) { const u = pick('input[name=loginfmt],input[name=username],input[name=UserName],input[name=email],input[type=email]'); if (u) set(u, a.user); }
  if (a.secret != null) { const p = pick('input[type=password]'); if (!p) return false; set(p, a.secret); }
  const btn = document.getElementById('idSIButton9') || pick('button[type=submit],input[type=submit],#kc-login,button.btn-primary');
  if (btn) btn.click(); else (pick('input[type=password]') || pick('input'))?.form?.requestSubmit();
  return true;
};

function writeLock(file, why) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 16).replace('T', ' ')} ${why}\n`, 'utf8');
}

/**
 * Đi trọn luồng đăng nhập của một nguồn trong cửa sổ riêng. -> { ket_qua: 'ok'|'captcha'|'mfa'|'tu_choi'|'khoa'|'host_la'|'chua_co_tk'|'het_buoc', host? }
 */
export async function autoLogin(cdp, src, { cred, lockFile, probe, steps = 25, sleepFn = sleep, waitMs = 2500 } = {}) {
  if (existsSync(lockFile)) return { ket_qua: 'khoa' };
  const id = await cdp.open(SOURCES[src].home, { newWindow: true });
  let sentPwd = false, sentUser = false;
  try {
    for (let i = 0; i < steps; i++) {
      await sleepFn(waitMs);
      const s = await cdp.evaluate(id, js('login.state', LOGIN_STATE)).catch(() => null);
      if (!s) continue;
      if (s.kind === 'captcha' || s.kind === 'mfa') return { ket_qua: s.kind, host: s.host };
      if (s.kind === 'pw_error') { writeLock(lockFile, `${src} bi tu choi mat khau`); return { ket_qua: 'tu_choi', host: s.host }; }
      if (s.kind === 'kmsi') { await cdp.evaluate(id, js('login.yes', CLICK_YES)); continue; }
      if (s.kind === 'ms_user' || s.kind === 'form_pass') {
        if (!canFill(s.host)) return { ket_qua: 'host_la', host: s.host };
        if (s.kind === 'form_pass' && sentPwd) { writeLock(lockFile, `${src} van hoi mat khau sau khi da gui`); return { ket_qua: 'tu_choi', host: s.host }; }
        if (s.kind === 'ms_user' && sentUser) return { ket_qua: 'het_buoc', host: s.host };
        const c = await cred.get(credOf(src));
        if (!c) return { ket_qua: 'chua_co_tk' };
        if (s.kind === 'ms_user') { sentUser = true; await cdp.evaluate(id, js('login.fill', FILL, { user: c.user })); }
        else { sentPwd = true; await cdp.evaluate(id, js('login.fill', FILL, { user: s.user ? c.user : null, secret: c.secret })); }
        continue;
      }
      // Trở về đúng trang nguồn và dò thấy đã vào → xong.
      const p = await cdp.evaluate(id, js('probe', PROBE, src)).catch(() => null);
      if (p?.in === true && new URL(p.url).host === SOURCES[src].host) return { ket_qua: 'ok' };
      if (s.kind === 'sso_button') await cdp.evaluate(id, js('login.sso', CLICK_SSO));
    }
    return { ket_qua: 'het_buoc' };
  } finally { await cdp.closeTab(id); }
}

/**
 * Đường 365: chỉ bấm nút, KHÔNG gõ gì. -> { ket_qua: 'ok'|'can_mat_khau'|'captcha'|'mfa'|'nhieu_tai_khoan'|'het_buoc', host?, tab? }
 * keepOpen: trang đòi chủ (mật khẩu/2FA/captcha) thì để cửa sổ mở cho chủ tự làm (nút "Đăng nhập lại" trên giao diện).
 */
export async function ssoLogin(cdp, src, { sources = SOURCES, steps = 20, sleepFn = sleep, waitMs = 2500, keepOpen = false } = {}) {
  const S = sources[src];
  const id = await cdp.open(S.home, { newWindow: true });
  let keep = false, clicks = 0;
  const stop = (ket_qua, host) => { keep = keepOpen; return { ket_qua, host, tab: keepOpen ? id : undefined }; };
  try {
    for (let i = 0; i < steps; i++) {
      await sleepFn(waitMs);
      const s = await cdp.evaluate(id, js('login.state', LOGIN_STATE)).catch(() => null);
      if (!s) continue;
      if (s.kind === 'captcha' || s.kind === 'mfa') return stop(s.kind, s.host);
      if (s.kind === 'ms_user' || s.kind === 'form_pass' || s.kind === 'pw_error') return stop('can_mat_khau', s.host);
      if (s.kind === 'kmsi') { await cdp.evaluate(id, js('login.yes', CLICK_YES)); continue; }
      if (s.kind === 'pick_account') {
        const r = await cdp.evaluate(id, js('login.account', CLICK_ACCOUNT));
        if (!r?.bam) return stop('nhieu_tai_khoan', s.host);
        continue;
      }
      const p = await cdp.evaluate(id, js('probe', PROBE, src)).catch(() => null);
      if (p?.in === true && new URL(p.url).host === S.host) {
        // Tab cũ của nguồn (bộ đọc dùng tab sẵn có) vẫn hiện trang đã đăng xuất: tải lại để nhận phiên mới.
        for (const t of await cdp.pages().catch(() => [])) {
          try { if (t.targetId !== id && new URL(t.url).host === S.host) await (cdp.reload ? cdp.reload(t.targetId) : cdp.evaluate(t.targetId, 'location.reload()')).catch(() => {}); } catch {}
        }
        return { ket_qua: 'ok' };
      }
      // Trần số lần bấm nút đăng nhập: trang quay vòng (vd. CTSV vào bằng 365 nhưng không có TokenCode) thì dừng.
      if (s.kind === 'sso_button' && clicks < 3) { clicks++; await cdp.evaluate(id, js('login.sso', CLICK_SSO)); }
    }
    return stop('het_buoc');
  } finally { if (!keep) await cdp.closeTab(id); }
}

const LY_DO = { captcha: 'gặp captcha', mfa: 'cần xác minh 2 bước', tu_choi: 'mật khẩu bị từ chối — đã khoá tự đăng nhập', khoa: 'tự đăng nhập đang khoá',
  host_la: 'trang đăng nhập lạ', chua_co_tk: 'chưa cất tài khoản', het_buoc: 'không vào lại được', lap: 'bị đăng xuất lặp > 3 lần/giờ',
  can_mat_khau: 'Microsoft đòi gõ mật khẩu — UC không gõ, bạn đăng nhập giúp', nhieu_tai_khoan: 'có nhiều tài khoản Microsoft, UC không đoán',
  ctsv_365: 'đăng nhập Office 365 không tạo phiên iCTSV — bạn đăng nhập CTSV bằng tài khoản iCTSV' };
const SSO_EVERY = 15 * 60e3;

/**
 * Một lượt dò (2–3 phút). Ghi data/school-login.json: { nguon: { src: { trang_thai, luc, phat_hien_luc, dang_xuat_luc[], tu_dang_nhap, bao } } }.
 * `bao` khác null = cần báo chủ (ntfy-push đọc trường này).
 */
export async function runLoginWatch({ store, cred, now = Date.now, connect = connectCdp, autologin = false, sso = false, sources = SOURCES, opt = {}, ssoEveryMs = SSO_EVERY } = {}) {
  const at = new Date(now()).toISOString(), tMs = now();
  const prev = store.readJson('school-login')?.nguon ?? {};
  const nguon = {};
  let cdp;
  try { cdp = await connect(); } catch (e) {
    store.writeJson('school-login', { at, loi: 'không nối được Chrome hồ sơ trường', nguon: prev });
    return store.readJson('school-login');
  }
  try {
    const tabs = await cdp.pages();
    const last = store.readJson('school-last')?.nguon ?? {};
    for (const src of Object.keys(sources)) {
      const p0 = prev[src] ?? {};
      const n = { ...p0, luc: at, dang_xuat_luc: (p0.dang_xuat_luc ?? []).filter(x => tMs - Date.parse(x) < HOUR) };
      // probeByRead: tab cũ hiện trang chưa đăng nhập dù phiên còn (HUSTack giữ token trong bộ nhớ tab) → tin lượt đọc.
      const tab = sources[src].probeByRead ? null : pickTab(tabs, sources[src].host);
      let v = null;
      // Tab bị Chrome bỏ (thiếu RAM) thì dò treo 45 s rồi ra 'khong_ro' mãi → đánh thức trước, dò có trần 30 s.
      if (tab && await ensureAlive(cdp, tab.targetId, { sleepFn: opt.sleepFn })) v = await cdp.evaluate(tab.targetId, js('probe', PROBE, src), { timeoutMs: 30000 }).catch(() => null);
      // Nguồn không có tab sẵn (đọc bằng cửa sổ riêng): lấy kết quả lượt đọc gần nhất, nếu mới hơn lần đăng nhập lại gần nhất.
      const byRead = last[src]?.trang_thai === 'can_dang_nhap_lai' && Date.parse(last[src].thu_luc) > Date.parse(p0.tu_dang_nhap?.luc ?? 0) ? 'bi_dang_xuat'
        : last[src]?.trang_thai === 'ok' ? 'dang_nhap' : 'khong_ro';
      const st = !tab ? byRead : v?.in === true ? 'dang_nhap' : v?.in === false ? 'bi_dang_xuat' : 'khong_ro';
      if (st === 'bi_dang_xuat' && p0.trang_thai !== 'bi_dang_xuat') { n.phat_hien_luc = at; n.dang_xuat_luc.push(at); }
      if (st === 'dang_nhap') n.bao = null;
      n.trang_thai = st;
      if (st === 'bi_dang_xuat' && n.dang_xuat_luc.length > 3) n.bao = { ly_do: LY_DO.lap, luc: n.bao?.luc ?? at };
      if (st === 'bi_dang_xuat' && autologin && SOURCES[src] && !(n.dang_xuat_luc.length > 3)) {
        const lockFile = credOf(src) === 'ictsv' ? lockFiles(store.dir).ictsv : lockFiles(store.dir).truong;
        let r;
        try { r = await autoLogin(cdp, src, { cred, lockFile, ...opt }); } catch (e) { r = { ket_qua: 'het_buoc' }; }
        n.tu_dang_nhap = { luc: at, ket_qua: r.ket_qua };
        if (r.ket_qua === 'ok') { n.trang_thai = 'dang_nhap'; n.bao = null; }
        else if (r.ket_qua !== 'het_buoc' || !p0.tu_dang_nhap || p0.tu_dang_nhap.ket_qua !== 'het_buoc') n.bao = { ly_do: LY_DO[r.ket_qua] ?? r.ket_qua, luc: n.bao?.luc ?? at };
      } else if (st === 'bi_dang_xuat' && sso && !(n.dang_xuat_luc.length > 3) && !(tMs - Date.parse(p0.tu_dang_nhap?.luc ?? 0) < ssoEveryMs)) {
        let r;
        try { r = await ssoLogin(cdp, src, { sources, ...opt }); } catch { r = { ket_qua: 'het_buoc' }; }
        if (src === 'ctsv' && r.ket_qua === 'het_buoc') r.ket_qua = 'ctsv_365';
        n.tu_dang_nhap = { luc: at, ket_qua: r.ket_qua, duong: '365' };
        if (r.ket_qua === 'ok') { n.trang_thai = 'dang_nhap'; n.bao = null; }
        else n.bao = { ly_do: LY_DO[r.ket_qua] ?? r.ket_qua, luc: n.bao?.luc ?? at };
      }
      nguon[src] = n;
    }
  } finally { cdp.close(); }
  const out = { at, tu_dang_nhap: autologin, duong_365: sso, nguon };
  store.writeJson('school-login', out);
  return out;
}

/** Tin cần đẩy cho ntfy-push (chỉ tên nguồn + lý do). */
export function loginEvents(store) {
  return Object.entries(store.readJson('school-login')?.nguon ?? {}).filter(([, v]) => v?.bao)
    .map(([k, v]) => ({ key: `dangnhap:${k}:${v.bao.luc}`, title: `LifeAOS: ${k} cần bạn đăng nhập`, message: v.bao.ly_do, priority: 4, tags: ['key'] }));
}

// Cho test chạy hàm trong-trang trên DOM giả.
export const _test = { LOGIN_STATE, CLICK_SSO };
