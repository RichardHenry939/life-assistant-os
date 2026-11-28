import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { openWallet, loadWalletCore, register, ROUTES } from './wallet-api.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const core = await loadWalletCore();
const vn = s => new Date(`${s}+07:00`);
// MSSV giả qua hàm kiểm giả lập; không đọc MSSV thật.
const FAKE = '20990001';
const fx = (t, start = '2026-12-05T09:00:00', events = []) => {
  const d = mkdtempSync(join(T, 'wallet-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  let n = vn(start);
  const store = openStore(d), seen = [];
  const w = openWallet({ store, core, now: () => n, rnd: () => 0, events: async () => events,
    mssv: { check: async s => { seen.push(s.length); return s === FAKE; } } });
  return { w, store, seen, set: s => { n = vn(s); } };
};

test('tập trung: máy tính phải gõ đúng từ máy chủ phát; điện thoại phải đúng MSSV (không lưu chuỗi)', async t => {
  const { w, store, seen } = fx(t);
  const v = await w.view();
  assert.ok(v.tu_xac_nhan);
  assert.equal((await w.focus({ action: 'start', total: 50, tu: 'sai' }))[0], 403);
  assert.equal((await w.focus({ action: 'start', total: 50 }, 'phone'))[0], 403);
  assert.equal((await w.focus({ action: 'start', total: 50, mssv: '20990002' }, 'phone'))[0], 403);
  assert.equal((await w.focus({ action: 'start', total: 2, tu: v.tu_xac_nhan }))[0], 409, 'tổng ngoài khoảng');
  const [c, r] = await w.focus({ action: 'start', total: 50, subject: 'XX1001', mssv: FAKE }, 'phone');
  assert.equal(c, 200); assert.equal(r.dang_chay.type, 'focus');
  assert.ok(!JSON.stringify(store.readJson('wallet')).includes(FAKE), 'không lưu MSSV');
  assert.ok(!JSON.stringify(r).includes(FAKE), 'không trả lại MSSV');
  assert.deepEqual(seen, [8, 8]);
  assert.equal((await w.focus({ action: 'start', total: 50, tu: r.tu_xac_nhan }))[0], 409, 'đang có phiên');
  assert.equal((await w.focus({ action: 'pause' }))[0], 200);
  assert.ok(store.readJson('wallet').state.active.paused_at);
  assert.equal((await w.focus({ action: 'resume' }))[0], 200);
  assert.equal((await w.focus({ action: 'bay' }))[0], 400);
});

test('nhịp máy chủ cộng khối trọn; giải trí cần số dư và trừ phút thật', async t => {
  const { w, set } = fx(t);
  const v = await w.view();
  assert.equal((await w.fun({ action: 'start' }))[0], 409, 'chưa có số dư');
  await w.focus({ action: 'start', total: 30, tu: v.tu_xac_nhan });
  set('2026-12-05T09:31:00'); w.tick();
  const v2 = await w.view();
  assert.equal(v2.so_du, 5); assert.equal(v2.dang_chay, null);
  assert.equal((await w.fun({ action: 'start' }))[0], 200);
  set('2026-12-05T09:34:00');
  const [c, r] = await w.fun({ action: 'end' });
  assert.equal(c, 200); assert.equal(r.so_du, 2);
  assert.equal((await w.fun({ action: 'x' }))[0], 400);
});

test('Camp/Rest: chỉ 14 ngày từ hôm nay, chỉ normal|camp|rest; về normal thì xoá', async t => {
  const { w, store } = fx(t);
  assert.equal((await w.mode({ ngay: '2026-12-04', che_do: 'camp' }))[0], 400);
  assert.equal((await w.mode({ ngay: '2026-12-19', che_do: 'camp' }))[0], 400);
  assert.equal((await w.mode({ ngay: '2026-12-06', che_do: 'tiec' }))[0], 400);
  const [c, r] = await w.mode({ ngay: '2026-12-06', che_do: 'camp' });
  assert.equal(c, 200); assert.equal(r.che_do['2026-12-06'], 'camp');
  await w.mode({ ngay: '2026-12-06', che_do: 'normal' });
  assert.deepEqual(store.readJson('wallet').che_do, {});
});

test('ngày tập trung: đúng ngày + xác nhận 2 lần; ngày có lịch học thì từ chối; bật xong máy chủ tự mở phiên trong khung học', async t => {
  const { w, store, set } = fx(t, '2026-12-05T08:50:00');
  const v = await w.view();
  assert.equal((await w.focusDay({ ngay: '06/12/26', tu: v.tu_xac_nhan, tu2: v.tu_xac_nhan }))[0], 400);
  assert.equal((await w.focusDay({ ngay: v.ngay_hom_nay, tu: v.tu_xac_nhan, tu2: 'sai' }))[0], 403);
  assert.equal((await w.focusDay({ ngay: v.ngay_hom_nay, mssv: FAKE, mssv2: '20990002' }, 'phone'))[0], 403);
  const [c, r] = await w.focusDay({ ngay: v.ngay_hom_nay, mssv: FAKE, mssv2: FAKE }, 'phone');
  assert.equal(c, 200, JSON.stringify(r));
  assert.ok(r.ngay_tap_trung.study.length > 0);
  const first = r.ngay_tap_trung.study[0][0];
  set(`2026-12-05T${first}:00`); w.tick();
  assert.equal(store.readJson('wallet').state.active?.subject, 'Ngày tập trung');
  assert.equal((await w.focusDay({ ngay: v.ngay_hom_nay, mssv: FAKE, mssv2: FAKE }, 'phone'))[0], 409, 'không bật lại');
  const b = fx(t, '2026-12-07T08:50:00', [{ kind: 'Class', title: 'XX1001', start: '2026-12-07T13:00:00+07:00', end: '2026-12-07T14:30:00+07:00' }]);
  const vb = await b.w.view();
  assert.equal(vb.bat_ngay_tap_trung.duoc, false);
  assert.equal((await b.w.focusDay({ ngay: vb.ngay_hom_nay, tu: vb.tu_xac_nhan, tu2: vb.tu_xac_nhan }))[0], 409);
});

test('route: /api/wallet chỉ máy; lối điện thoại chỉ đường phone; lối máy cần allowWrite', async t => {
  const { w } = fx(t);
  const route = register({ open: async () => w });
  const call = async (method, url, { remote = false, body = '{}', why = null } = {}) => {
    let out; const send = (res, c, r) => { out = [c, r]; };
    const ok = await route({ method, url }, {}, { remote, send, readBody: async () => body, allowWrite: () => why });
    return ok ? out : null;
  };
  assert.equal((await call('GET', '/api/wallet'))[0], 200);
  assert.equal((await call('GET', '/api/wallet', { remote: true }))[0], 404);
  assert.equal((await call('POST', '/api/wallet/giai-tri', { remote: true }))[0], 404);
  assert.equal((await call('POST', '/api/wallet/giai-tri', { why: 'origin' }))[0], 403);
  assert.equal((await call('POST', '/api/phone/wallet/giai-tri', { remote: true, body: '{"action":"x"}' }))[0], 400);
  assert.equal((await call('POST', '/api/phone/camp-rest', { remote: true, body: 'rac' }))[0], 400);
  assert.equal(await call('GET', '/api/khac'), null);
  assert.ok(Object.keys(ROUTES).filter(p => p.startsWith('/api/phone/')).length === 4);
});
