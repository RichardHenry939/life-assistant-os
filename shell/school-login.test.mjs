// Bộ dò đăng xuất + tự đăng nhập với DevTools GIẢ, tài khoản/mật khẩu giả.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { runLoginWatch, autoLogin, canFill, loginEvents } from './school-login.mjs';
import { lockFiles } from './school-sync.mjs';
import { SOURCES } from './school-browser.mjs';

const PW = 'MatKhauGia-P39c-x7!';
const NOW = Date.parse('2026-11-25T19:00:00+07:00');
const fakeCred = () => { const c = { calls: 0, get: async () => { c.calls++; return { user: 'sv.gia@example.test', secret: PW }; } }; return c; };

function fakeCdp({ probe = {}, states = [], hosts = Object.values(SOURCES).map(s => s.host) } = {}) {
  const log = { opened: [], closed: [], fills: [], yes: 0, sso: 0 };
  const seq = [...states];
  let own = 0;
  const cdp = {
    pages: async () => hosts.map(h => ({ targetId: h, url: `https://${h}/` })),
    evaluate: async (id, expr) => {
      const mark = expr.match(/^\/\*uc:([\w.]+)\*\//)[1];
      const arg = expr.match(/\)\((.*)\)$/s)?.[1];
      if (mark === 'probe') {
        const src = JSON.parse(arg);
        if (id.startsWith('own')) return seq.length ? { url: 'https://login.microsoftonline.com/', in: false } : { url: SOURCES[src].home, in: true };
        return { url: `https://${id}/`, in: probe[src] ?? true };
      }
      if (mark === 'state') return { url: `https://${id}/`, ready: 'complete' };
      if (mark === 'login.state') return seq.shift() ?? { host: 'x', kind: 'other' };
      if (mark === 'login.fill') { log.fills.push(JSON.parse(arg)); return true; }
      if (mark === 'login.yes') { log.yes++; return true; }
      if (mark === 'login.sso') { log.sso++; return true; }
      throw new Error('lạ ' + mark);
    },
    open: async url => { log.opened.push(url); return `own${++own}`; },
    closeTab: async id => { log.closed.push(id); },
    close: () => {},
  };
  return { cdp, log };
}
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-sl-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return openStore(dir);
}
const opt = { sleepFn: async () => {}, waitMs: 0 };
const MS = h => ({ host: h, kind: 'ms_user' }), PASS = h => ({ host: h, kind: 'form_pass', user: false });

test('school-login: bộ dò ghi dang_nhap / bi_dang_xuat / khong_ro, tắt tự đăng nhập thì không mở cửa sổ', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp({ probe: { mooc: false }, hosts: Object.values(SOURCES).map(s => s.host).filter(h => h !== 'hustack.soict.ai') });
  const r = await runLoginWatch({ store, cred: fakeCred(), now: () => NOW, connect: async () => cdp });
  assert.deepEqual([r.nguon.qldt.trang_thai, r.nguon.mooc.trang_thai, r.nguon.hustack.trang_thai], ['dang_nhap', 'bi_dang_xuat', 'khong_ro']);
  assert.ok(r.nguon.mooc.phat_hien_luc);
  assert.equal(log.opened.length, 0);
});

test('school-login: tự đăng nhập đi trọn Microsoft (bấm SSO, tài khoản, mật khẩu 1 lần, "Stay signed in" bấm Có)', async t => {
  const store = setup(t);
  const cred = fakeCred();
  const { cdp, log } = fakeCdp({ probe: { mooc: false }, states: [{ host: 'soict.daotao.ai', kind: 'sso_button' }, MS('login.microsoftonline.com'),
    PASS('login.microsoftonline.com'), { host: 'login.microsoftonline.com', kind: 'kmsi' }] });
  const r = await runLoginWatch({ store, cred, now: () => NOW, connect: async () => cdp, autologin: true, opt });
  assert.deepEqual([r.nguon.mooc.trang_thai, r.nguon.mooc.tu_dang_nhap.ket_qua, r.nguon.mooc.bao], ['dang_nhap', 'ok', null]);
  assert.equal(log.fills.filter(f => f.secret === PW).length, 1);
  assert.deepEqual([log.yes, log.sso, log.opened, log.closed], [1, 1, [SOURCES.mooc.home], ['own1']]);
  for (const f of readdirSync(store.dir, { recursive: true })) {
    const p = join(store.dir, f);
    if (statSync(p).isFile()) assert.ok(!readFileSync(p, 'utf8').includes(PW), `mật khẩu lọt vào ${f}`);
  }
});

test('school-login: host lạ → không điền, không đọc tài khoản', async t => {
  const store = setup(t);
  const cred = fakeCred();
  const { cdp, log } = fakeCdp({ states: [MS('login.evil-example.test')] });
  const r = await autoLogin(cdp, 'mooc', { cred, lockFile: lockFiles(store.dir).truong, ...opt });
  assert.deepEqual([r.ket_qua, log.fills.length, cred.calls], ['host_la', 0, 0]);
  assert.ok(!canFill('login.microsoftonline.com.evil.test') && canFill('asso.hust.edu.vn') && canFill('login.live.com'));
});

test('school-login: sai mật khẩu → khoá, lượt sau không thử nữa và báo chủ', async t => {
  const store = setup(t);
  const lock = lockFiles(store.dir).truong;
  const f1 = fakeCdp({ probe: { qldt: false }, states: [MS('login.microsoftonline.com'), PASS('login.microsoftonline.com'), { host: 'login.microsoftonline.com', kind: 'pw_error' }] });
  const r1 = await runLoginWatch({ store, cred: fakeCred(), now: () => NOW, connect: async () => f1.cdp, autologin: true, opt });
  assert.equal(r1.nguon.qldt.tu_dang_nhap.ket_qua, 'tu_choi');
  assert.ok(existsSync(lock));
  assert.ok(!readFileSync(lock, 'utf8').includes(PW));
  const f2 = fakeCdp({ probe: { qldt: false } });
  const r2 = await runLoginWatch({ store, cred: fakeCred(), now: () => NOW + 180e3, connect: async () => f2.cdp, autologin: true, opt });
  assert.deepEqual([r2.nguon.qldt.tu_dang_nhap.ket_qua, f2.log.opened.length], ['khoa', 0]);
  assert.ok(r2.nguon.qldt.bao);
});

test('school-login: gửi mật khẩu rồi vẫn bị hỏi mật khẩu → khoá (tối đa 1 lần/lượt)', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp({ states: [PASS('ctsv.hust.edu.vn'), PASS('ctsv.hust.edu.vn')] });
  const r = await autoLogin(cdp, 'ctsv', { cred: fakeCred(), lockFile: lockFiles(store.dir).ictsv, ...opt });
  assert.deepEqual([r.ket_qua, log.fills.length], ['tu_choi', 1]);
  assert.ok(existsSync(lockFiles(store.dir).ictsv));
});

test('school-login: captcha / 2FA → dừng, không điền, tin báo chỉ có tên nguồn + lý do', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp({ probe: { ctsv: false, outlook: false }, states: [{ host: 'ctsv.hust.edu.vn', kind: 'captcha' }, { host: 'login.microsoftonline.com', kind: 'mfa' }] });
  const r = await runLoginWatch({ store, cred: fakeCred(), now: () => NOW, connect: async () => cdp, autologin: true, opt });
  assert.deepEqual([r.nguon.ctsv.tu_dang_nhap.ket_qua, r.nguon.outlook.tu_dang_nhap.ket_qua, log.fills.length], ['captcha', 'mfa', 0]);
  const ev = loginEvents(store);
  assert.deepEqual(ev.map(e => e.title).sort(), ['LifeAOS: ctsv cần bạn đăng nhập', 'LifeAOS: outlook cần bạn đăng nhập']);
  assert.ok(ev.every(e => !/example\.test|MatKhau/.test(JSON.stringify(e))));
});

test('school-login: đăng xuất lặp > 3 lần/giờ → ngừng tự đăng nhập, báo chủ', async t => {
  const store = setup(t);
  let r;
  for (let i = 0; i < 4; i++) {
    const up = fakeCdp();
    await runLoginWatch({ store, cred: fakeCred(), now: () => NOW + i * 600e3, connect: async () => up.cdp });
    const f = fakeCdp({ probe: { sis: false } });
    r = await runLoginWatch({ store, cred: fakeCred(), now: () => NOW + i * 600e3 + 60e3, connect: async () => f.cdp, autologin: true, opt });
    if (i === 3) assert.equal(f.log.opened.length, 0);
  }
  assert.equal(r.nguon.sis.dang_xuat_luc.length, 4);
  assert.match(r.nguon.sis.bao.ly_do, /lặp/);
});

test('school-login: dò SIS bằng tab đã đăng nhập khi có thêm tab Login.aspx; đăng nhập lại thì xoá báo', async t => {
  const store = setup(t);
  store.writeJson('school-login', { nguon: { sis: { trang_thai: 'bi_dang_xuat', bao: { ly_do: 'gặp captcha', luc: 'x' }, dang_xuat_luc: [] } } });
  const { cdp } = fakeCdp({ probe: { sis: false } });
  const seen = [];
  cdp.pages = async () => [{ targetId: 'ctt-sis.hust.edu.vn', url: 'https://ctt-sis.hust.edu.vn/Account/Login.aspx' },
    { targetId: 'sis-in', url: 'https://ctt-sis.hust.edu.vn/Students/CheckTuition.aspx' }];
  const ev = cdp.evaluate;
  cdp.evaluate = async (id, expr) => {
    if (/uc:probe/.test(expr)) { seen.push(id); return { url: 'https://ctt-sis.hust.edu.vn/', in: id === 'sis-in' }; }
    return ev(id, expr);
  };
  const r = await runLoginWatch({ store, cred: fakeCred(), now: () => NOW, connect: async () => cdp, sso: true, opt, sources: { sis: SOURCES.sis } });
  assert.deepEqual(seen, ['sis-in']);
  assert.deepEqual([r.nguon.sis.trang_thai, r.nguon.sis.bao], ['dang_nhap', null]);
});

test('school-login: nhịp đi lại đường 365 theo ssoEveryMs; gặp captcha thì dừng, báo, không gõ gì', async t => {
  const store = setup(t);
  store.writeJson('school-login', { nguon: { sis: { trang_thai: 'bi_dang_xuat', dang_xuat_luc: [], tu_dang_nhap: { luc: new Date(NOW - 10 * 60e3).toISOString(), ket_qua: 'captcha' } } } });
  const f1 = fakeCdp({ probe: { sis: false }, states: [{ host: 'ctt-sis.hust.edu.vn', kind: 'captcha' }] });
  await runLoginWatch({ store, cred: fakeCred(), now: () => NOW, connect: async () => f1.cdp, sso: true, opt, sources: { sis: SOURCES.sis }, ssoEveryMs: 15 * 60e3 });
  assert.equal(f1.log.opened.length, 0);
  const f2 = fakeCdp({ probe: { sis: false }, states: [{ host: 'ctt-sis.hust.edu.vn', kind: 'captcha' }] });
  const r = await runLoginWatch({ store, cred: fakeCred(), now: () => NOW, connect: async () => f2.cdp, sso: true, opt, sources: { sis: SOURCES.sis }, ssoEveryMs: 5 * 60e3 });
  assert.equal(f2.log.opened.length, 1);
  assert.equal(r.nguon.sis.tu_dang_nhap.ket_qua, 'captcha');
  assert.equal(r.nguon.sis.bao.ly_do, 'gặp captcha');
  assert.equal(f2.log.fills.length, 0);
});

test('school-login: trang có cả captcha (form mật khẩu) lẫn nút Office 365 → nhận là nút SSO, bấm nút, không điền gì', async t => {
  const { LOGIN_STATE, CLICK_SSO } = await import('./school-login.mjs').then(m => m._test);
  const mk = (tag, o) => ({ tagName: tag, offsetParent: {}, disabled: false, id: '', innerText: '', value: '', clicked: 0, click() { this.clicked++; }, ...o });
  const pass = mk('INPUT', { type: 'password' }), cap = mk('INPUT', { name: 'captcha', id: 'ctl00_Captcha' });
  const btLogin = mk('INPUT', { type: 'submit', id: 'ctl00_btLogin_I', value: 'Đăng nhập' });
  const btO365 = mk('INPUT', { type: 'submit', id: 'ctl00_btnO365Login_I', value: 'Đăng nhập bằng tài khoản Office 365' });
  const doc = { body: { innerText: 'Đăng nhập Mã bảo mật captcha' }, documentElement: { innerHTML: '<input name="captcha"> captcha' }, getElementById: () => null,
    querySelectorAll: sel => /input\[type=submit\]/.test(sel) ? [btLogin, btO365] : /captcha/i.test(sel) ? [cap] : /password/.test(sel) ? [pass] : [] };
  const g = globalThis;
  const old = { document: g.document, location: g.location };
  g.document = doc; g.location = { host: 'ctt-sis.hust.edu.vn', href: 'https://ctt-sis.hust.edu.vn/Account/Login.aspx' };
  t.after(() => { g.document = old.document; g.location = old.location; });
  assert.equal(LOGIN_STATE().kind, 'sso_button');
  assert.equal(CLICK_SSO(), true);
  assert.deepEqual([btO365.clicked, btLogin.clicked], [1, 0]);
  doc.querySelectorAll = sel => /input\[type=submit\]/.test(sel) ? [btLogin] : /captcha/i.test(sel) ? [cap] : /password/.test(sel) ? [pass] : [];
  assert.equal(LOGIN_STATE().kind, 'captcha', 'không có nút Microsoft thì vẫn báo captcha');
});

test('school-login: đường 365 trên SIS — bấm Office 365, chọn tài khoản, "Có", về trang SIS là ok; không gõ gì', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp({ states: [{ host: 'ctt-sis.hust.edu.vn', kind: 'sso_button' }, { host: 'login.microsoftonline.com', kind: 'pick_account' }, { host: 'login.microsoftonline.com', kind: 'kmsi' }] });
  const ev = cdp.evaluate;
  cdp.evaluate = async (id, expr) => /uc:login\.account/.test(expr) ? { bam: true, n: 1 } : ev(id, expr);
  const { ssoLogin } = await import('./school-login.mjs');
  const r = await ssoLogin(cdp, 'sis', { ...opt });
  assert.equal(r.ket_qua, 'ok');
  assert.deepEqual([log.sso, log.yes, log.fills.length], [1, 1, 0]);
});
