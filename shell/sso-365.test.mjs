// Đăng nhập lại qua nút 365 với DevTools GIẢ: chỉ bấm nút, không bao giờ gõ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { ssoLogin, runLoginWatch, loginEvents } from './school-login.mjs';
import { SOURCES } from './school-browser.mjs';

const NOW = Date.parse('2026-11-25T19:30:00+07:00');
const opt = { sleepFn: async () => {}, waitMs: 0 };

function fakeCdp({ states = [], probeIn = true, tabs = [] } = {}) {
  const log = { opened: [], closed: [], marks: [] };
  const seq = [...states];
  const cdp = {
    pages: async () => tabs.map(h => ({ targetId: 'tab:' + h, url: `https://${h}/` })),
    evaluate: async (id, expr) => {
      const mark = expr.match(/^\/\*uc:([\w.]+)\*\//)[1];
      log.marks.push(mark);
      if (mark === 'login.fill') throw new Error('KHÔNG được gõ');
      if (mark === 'state') return { url: 'https://x/', ready: 'complete' };
      if (mark === 'login.state') return seq.shift() ?? { host: 'x', kind: 'other' };
      if (mark === 'login.account') return { bam: true, n: 1 };
      if (mark === 'login.yes' || mark === 'login.sso') return true;
      if (mark === 'probe') {
        const src = JSON.parse(expr.match(/\)\((.*)\)$/s)[1]);
        if (id.startsWith('tab:')) return { url: `https://${id.slice(4)}/`, in: false };
        return seq.length ? { url: 'https://login.microsoftonline.com/', in: false } : { url: SOURCES[src].home, in: probeIn };
      }
      throw new Error('lạ ' + mark);
    },
    open: async url => { log.opened.push(url); return 'own' + log.opened.length; },
    closeTab: async id => { log.closed.push(id); },
    close: () => {},
  };
  return { cdp, log };
}
const st = (kind, host = 'login.microsoftonline.com') => ({ host, kind });

test('sso-365: bấm nút 365 → chọn tài khoản có sẵn → "Có" ở Stay signed in → vào lại, đóng cửa sổ', async () => {
  const { cdp, log } = fakeCdp({ states: [st('sso_button', 'fami.hust.edu.vn'), st('pick_account'), st('kmsi')] });
  const r = await ssoLogin(cdp, 'fami', opt);
  assert.equal(r.ket_qua, 'ok');
  assert.deepEqual(log.marks.filter(m => m.startsWith('login.') && m !== 'login.state'), ['login.sso', 'login.account', 'login.yes']);
  assert.deepEqual(log.opened, [SOURCES.fami.home]);
  assert.deepEqual(log.closed, ['own1']);
});

test('sso-365: Microsoft đòi mật khẩu → dừng ngay, không gõ gì; keepOpen để cửa sổ cho chủ', async () => {
  for (const kind of ['ms_user', 'form_pass', 'pw_error']) {
    const { cdp, log } = fakeCdp({ states: [st('sso_button', 'ctt-sis.hust.edu.vn'), st(kind)] });
    const r = await ssoLogin(cdp, 'sis', opt);
    assert.equal(r.ket_qua, 'can_mat_khau');
    assert.ok(!log.marks.includes('login.fill'));
    assert.deepEqual(log.closed, ['own1']);
  }
  const { cdp, log } = fakeCdp({ states: [st('form_pass')] });
  const r = await ssoLogin(cdp, 'hustack', { ...opt, keepOpen: true });
  assert.deepEqual([r.ket_qua, r.tab, log.closed.length], ['can_mat_khau', 'own1', 0]);
});

test('sso-365: 2FA / captcha → dừng; nhiều tài khoản không đoán', async () => {
  assert.equal((await ssoLogin(fakeCdp({ states: [st('mfa')] }).cdp, 'sis', opt)).ket_qua, 'mfa');
  assert.equal((await ssoLogin(fakeCdp({ states: [st('captcha')] }).cdp, 'sis', opt)).ket_qua, 'captcha');
  const f = fakeCdp({ states: [st('pick_account')] });
  f.cdp.evaluate = (orig => async (id, e) => (/uc:login\.account/.test(e) ? { bam: false, n: 2 } : orig(id, e)))(f.cdp.evaluate);
  assert.equal((await ssoLogin(f.cdp, 'sis', opt)).ket_qua, 'nhieu_tai_khoan');
});

test('sso-365: bộ dò thấy bị đăng xuất → tự bấm 365; đòi mật khẩu thì báo chủ; không thử lại trong 15 phút', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'uc-sso-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir);
  const sources = { hustack: { ...SOURCES.hustack, probeByRead: false } };   // ca dò bằng tab sẵn có
  const f1 = fakeCdp({ tabs: ['hustack.soict.ai'], states: [st('sso_button', 'hustack.soict.ai'), st('form_pass', 'hustack.soict.ai')] });
  const r1 = await runLoginWatch({ store, now: () => NOW, connect: async () => f1.cdp, sso: true, sources, opt });
  assert.equal(r1.nguon.hustack.tu_dang_nhap.ket_qua, 'can_mat_khau');
  assert.match(loginEvents(store)[0].message, /mật khẩu/);
  const f2 = fakeCdp({ tabs: ['hustack.soict.ai'] });
  await runLoginWatch({ store, now: () => NOW + 5 * 60e3, connect: async () => f2.cdp, sso: true, sources, opt });
  assert.equal(f2.log.opened.length, 0, 'chưa đủ 15 phút');
  const f3 = fakeCdp({ tabs: ['hustack.soict.ai'], states: [st('sso_button', 'hustack.soict.ai')] });
  const r3 = await runLoginWatch({ store, now: () => NOW + 16 * 60e3, connect: async () => f3.cdp, sso: true, sources, opt });
  assert.deepEqual([r3.nguon.hustack.trang_thai, r3.nguon.hustack.bao], ['dang_nhap', null]);
});

test('sso-365: CTSV vào bằng 365 không ra TokenCode → báo chủ đăng nhập bằng tài khoản iCTSV', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'uc-sso-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir);
  const f = fakeCdp({ tabs: ['ctsv.hust.edu.vn'], probeIn: false, states: [st('sso_button', 'ctsv.hust.edu.vn')] });
  const r = await runLoginWatch({ store, now: () => NOW, connect: async () => f.cdp, sso: true, sources: { ctsv: SOURCES.ctsv }, opt: { ...opt, steps: 6 } });
  assert.equal(r.nguon.ctsv.tu_dang_nhap.ket_qua, 'ctsv_365');
  assert.match(r.nguon.ctsv.bao.ly_do, /iCTSV/);
  assert.ok(f.log.marks.filter(m => m === 'login.sso').length <= 3);
});

test('sso-365: nguồn probeByRead (HUSTack) không tin tab cũ — lấy lượt đọc gần nhất; đọc ok thì không mở cửa sổ đăng nhập', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'uc-sso-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir);
  store.writeJson('school-last', { nguon: { hustack: { trang_thai: 'ok', thu_luc: new Date(NOW).toISOString() } } });
  const f = fakeCdp({ tabs: ['hustack.soict.ai'], probeIn: false, states: [st('sso_button', 'hustack.soict.ai')] });
  const r = await runLoginWatch({ store, now: () => NOW, connect: async () => f.cdp, sso: true, sources: { hustack: SOURCES.hustack }, opt });
  assert.equal(r.nguon.hustack.trang_thai, 'dang_nhap');
  assert.equal(f.log.opened.length, 0);
});
