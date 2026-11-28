import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request, createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { loadCore, lockLevel } from './phone-data.mjs';
import { createPhoneApi, CHUA_CO, studyPlan } from './phone-api.mjs';
import { saveCovers, readCover, BIA } from './anh-bia.mjs';
import { readOrDefault, openAnh } from './anh.mjs';
import { PHONE_PATHS, PHONE_POST_PATHS } from './phone-gate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
process.env.UC_DATA_DIR = mkdtempSync(join(T, 'phone-api-'));
const { remoteHandler, PHONE_TOKEN_FILE } = await import('./server.mjs');
const core = await loadCore();
const NOW = new Date('2026-11-25T03:00:00Z'); // T4 25/11 10:00 GMT+7
const ROW = ['1', '123456 - XX9991 (LT)', 'Môn giả A', '', 'Sáng T4, Tuần: 2-9\n10:15 - 11:45\nD9-101\nChiều T6, Tuần: 3\n13:00 - 14:30\nOnline', '0'];
const SETTINGS = { get: svc => ({
  truong: { ten_truong: 'Trường Giả' }, 'hoc-ky': { ngay_dau_ky: '' },
  'gio-ngu': { dem_ngu: '22:00', dem_day: '06:00', trua_bat_dau: '13:00', trua_ket_thuc: '15:00', toi_tap_trung: '21:00', toi_ngu_trua: '21:30' },
  'bua-an': { an_sang: ['06:00', '06:30'], an_sang_cuoi_tuan: ['06:00', '07:00'], an_trua: ['11:00', '12:30'], an_toi: ['18:00', '18:30'], an_toi_camp: ['17:30', '18:30'] },
})[svc] ?? {} };

function fixture(t, extra = {}) {
  const d = mkdtempSync(join(T, 'pa-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const store = openStore(d), calls = [];
  const api = createPhoneApi({ store, settings: SETTINGS, core: async () => core, now: () => NOW, lectureDir: join(d, 'lectures'),
    anh: { list: () => ({ logo: { co: true }, nen: { co: false } }), read: k => (k === 'logo' ? { buf: Buffer.from('x'), type: 'image/png' } : null) },
    readAnh: (A, k) => readOrDefault(A, k, join(d, 'khong-co-mac-dinh')), priv: () => false,
    du: { monHoc: () => [{ code: 'XX1001', name: 'Môn giả', credits: 3, semester: '20261', result: 'Đạt' }],
      hang: () => ({ hang: [{ chung_chi: 'Chứng chỉ giả', band: '6.0', muc: 'Đã có', mien_hoc_phan: 'XX1001' }] }) },
    meeting: async () => ({ post: async b => { calls.push(['chat', b]); return [200, { ok: true }]; } }),
    lecture: async () => ({ post: async (a, b) => { calls.push([a, b]); return [200, { ok: true }]; } }), ...extra });
  return { store, api, calls, d };
}

test('settings + ảnh: tên trường, giờ ngủ, bữa ăn từ Cài đặt; ảnh chưa có thì null / 404', async t => {
  const { api } = fixture(t);
  const [c, r] = await api.get('/api/phone/settings');
  assert.equal(c, 200);
  assert.deepEqual([r.ten_truong, r.anh.logo, r.anh.hero, r.gio_ngu.ngu, r.ngu_trua], ['Trường Giả', '/api/phone/anh/logo', null, '22:00', [['13:00', '15:00']]]);
  assert.equal(r.bua_an.length, 5);
  assert.equal((await api.get('/api/phone/anh/logo'))[2], 'image/png');
  assert.deepEqual((await api.get('/api/phone/anh/nen-doc'))[1], { error: 'chua_dat', loai: 'nen-doc' });
  assert.equal((await api.get('/api/phone/anh/hero'))[1].error, 'khong_co_loai');
  assert.equal(r.lien_ket, undefined, 'bản publish không có liên kết Notion');
  assert.equal('ban_do' in r, false, 'bản publish không có bản đồ khuôn viên');
  assert.equal((await api.get('/api/phone/anh/nen'))[0], 404);
});

test('calendar: buổi trong khoảng tu–den (kể cả đã qua), cờ online, hạn và ngoại khoá trong khoảng; khoảng ngược 400', async t => {
  const { api, store } = fixture(t);
  store.writeJson('school-latest', { at: 'x', tkb: { rows: [ROW] }, ctsv: { mine: [{ id: 1, name: 'HĐ giả', start: '2026-11-24T08:00:00', place: 'P giả' }],
    open: [{ id: 2, name: 'Mở giả', start: '2026-12-20T08:00:00' }] } });
  store.writeJson('tasks', { v: 1, items: [{ id: 'h', title: 'Hạn giả', due: '2026-11-26T08:00:00+07:00' }] });
  const [c, r] = await api.get('/api/phone/calendar', '/api/phone/calendar?tu=2026-11-23&den=2026-11-29');
  assert.equal(c, 200);
  assert.deepEqual(r.buoi.map(b => [b.bat_dau.slice(0, 10), b.online]), [['2026-11-25', false], ['2026-11-27', true]]);
  assert.deepEqual(r.han.map(h => h.title), ['Hạn giả']);
  assert.deepEqual(r.ngoai_khoa.map(x => [x.ten, x.da_dk]), [['HĐ giả', true]]);
  assert.equal((await api.get('/api/phone/calendar', '/api/phone/calendar?tu=2026-11-29&den=2026-11-23'))[0], 400);
});

test('wallet, study, certs, scholarships, admin, inbox, lecture/list đọc kho; trống thì co_du_lieu false / mảng rỗng', async t => {
  const { api, store, d } = fixture(t);
  let [, w] = await api.get('/api/phone/wallet');
  assert.deepEqual([w.co_du_lieu, w.so_du, w.so, w.ngay_tap_trung], [false, 0, [], null]);
  const [, st] = await api.get('/api/phone/study');
  assert.deepEqual([st.ky[0].mon[0].ma, st.tin_tich_luy, st.cpa], ['XX1001', 3, null]);
  const [, ce] = await api.get('/api/phone/certs');
  assert.deepEqual([ce.chung_chi[0].ten, ce.mien[0].mien], ['Chứng chỉ giả', 'XX1001']);
  store.writeJson('school-latest', { at: 'x', sis_tuition: { hoc_ky: '20261', con_phai_dong: 5, han: { den: '30/11/2026' } },
    ctsv: { scholarships: [{ id: 1, name: 'HB mở', deadline: '2026-12-01T00:00:00' }, { id: 2, name: 'HB hết', deadline: '2026-11-01T00:00:00' }],
      ve: { trang_thai: 'ok', su_kien: [{ ten: 'Vé giả', dang_mo: true, ve_cua_toi: null }] }, thong_bao: [{ tieu_de: 'TB giả', luc: '2026-11-20T08:00:00' }] } });
  const [, sc] = await api.get('/api/phone/scholarships');
  assert.deepEqual([sc.mo.map(x => x.ten), sc.het_han.map(x => x.ten)], [['HB mở'], ['HB hết']]);
  const [, ad] = await api.get('/api/phone/admin');
  assert.deepEqual([ad.hoc_phi.con_phai_dong, ad.ve_mo.length, ad.ve.length, ad.thong_bao[0].tieu_de], [5, 1, 0, 'TB giả']);
  store.writeJson('docs-index', { scannedAt: 'x', groups: { 'XX1001 Môn giả': { loai: 'mon', so_tep: 2 }, 'Hành chính': { loai: 'danh_muc', so_tep: 1 } },
    files: [{ p: 'XX1001 Môn giả/a.pdf', top: 'XX1001 Môn giả', size: 1, mtime: 1 }, { p: 'XX1001 Môn giả/b.pdf', top: 'XX1001 Môn giả', size: 1, mtime: 2 },
      { p: 'Hành chính/c.pdf', top: 'Hành chính', size: 1, mtime: 3 }] });
  const [, ib] = await api.get('/api/phone/inbox', '/api/phone/inbox?mon=XX1001%20M%C3%B4n%20gi%E1%BA%A3');
  assert.deepEqual([ib.mon.length, ib.muc.length, ib.tep.map(f => f.ten), ib.con], [1, 1, ['b.pdf', 'a.pdf'], false]);
  mkdirSync(join(d, 'lectures', '20261125-XX1001'), { recursive: true });
  writeFileSync(join(d, 'lectures', '20261125-XX1001', 'meta.json'), JSON.stringify({ batDau: 'a', dungLuc: 'b', buoi: { title: 'XX1001' } }));
  const [, lc] = await api.get('/api/phone/lecture/list');
  assert.deepEqual(lc.phien.map(p => [p.id, p.trang_thai]), [['20261125-XX1001', 'xong']]);
});

test('POST: chat và ghi bài gọi đúng hàm máy tính, kiểm đầu vào; ghi bài cần confirm; đường chưa có hàm phía máy chủ trả 501', async t => {
  const { api, calls } = fixture(t);
  assert.equal((await api.post('/api/phone/chat', { text: '' }))[0], 400);
  assert.equal((await api.post('/api/phone/chat', { text: 'x'.repeat(4001) }))[0], 400);
  assert.equal((await api.post('/api/phone/chat', { text: ' chào ' }))[0], 200);
  assert.equal((await api.post('/api/phone/lecture/start', { maMon: 'XX1001' }))[0], 400);
  assert.equal((await api.post('/api/phone/lecture/start', { confirm: true, maMon: 'rác' }))[0], 400);
  assert.equal((await api.post('/api/phone/lecture/start', { confirm: true, maMon: 'XX1001', events: [1] }))[0], 200);
  assert.equal((await api.post('/api/phone/lecture/stop', { confirm: true }))[0], 200);
  assert.deepEqual(calls, [['chat', { text: 'chào' }], ['start', { maMon: 'XX1001' }], ['stop', {}]]);
  for (const p of Object.keys(CHUA_CO)) assert.equal((await api.post(p, { confirm: true }))[0], 501, p);
});

test('mức khoá: ngủ sớm bật thì từ 21:00 là night (ngu_som)', async t => {
  const { store } = fixture(t);
  const nguSom = { bedFor: (eve, base) => (eve === '2026-11-30' ? '21:00' : base) };
  const r = lockLevel(store, new Date('2026-11-30T21:05:00+07:00'), core, { settings: SETTINGS, nguSom });
  assert.deepEqual([r.muc, r.ly_do, r.khoa_toi.bac], ['night', 'ngu_som', 3]);
  assert.equal(lockLevel(store, new Date('2026-11-30T20:59:00+07:00'), core, { settings: SETTINGS, nguSom }).muc, 'default');
});

function call(port, path, { token, method = 'GET', body } = {}) {
  return new Promise((ok, fail) => {
    const headers = { host: `127.0.0.1:${port}` };
    if (token) headers['x-uc-token'] = token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = request({ host: '127.0.0.1', port, path, method, headers }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => ok({ code: res.statusCode, body: Buffer.concat(parts).toString() }));
    });
    r.on('error', fail); if (body !== undefined) r.write(body); r.end();
  });
}

const NEW_GET = ['/api/phone/settings', '/api/phone/calendar', '/api/phone/wallet', '/api/phone/suggest', '/api/phone/study', '/api/phone/certs',
  '/api/phone/scholarships', '/api/phone/admin', '/api/phone/inbox', '/api/phone/lecture/list', '/api/phone/attend', '/api/phone/ngu-som', '/api/phone/study-plan'];
// Có mã: POST đi qua cổng; thân cố ý thiếu để không gọi mô hình / ghi bài thật (400 = đã tới hàm kiểm đầu vào). ngu-som: 200 thật trong kho tạm.
const NEW_POST = { '/api/phone/ngu-som': ['{"bat":false}', 200], '/api/phone/chat': ['{}', 400], '/api/phone/lecture/start': ['{}', 400],
  '/api/phone/lecture/stop': ['{}', 400], ...Object.fromEntries(Object.keys(CHUA_CO).map(p => [p, ['{"confirm":true}', 501]])),
  // Đường ghi đợt 3: thân sai có chủ ý → 400 từ hàm kiểm (đã qua cổng); test logic ghi ở wallet-api / inbox-upload / summer-api.
  '/api/phone/wallet/focus': ['{"action":"x"}', 400], '/api/phone/wallet/giai-tri': ['{"action":"x"}', 400], '/api/phone/camp-rest': ['{}', 400],
  '/api/phone/wallet/ngay-tap-trung': ['{"ngay":"sai"}', 400], '/api/phone/summer': ['{}', 400], '/api/phone/inbox/upload': ['{}', 400],
  '/api/phone/ai/nhanh': ['{}', 400], '/api/phone/settings': ['{"giao_dien":{"ngon_ngu":"vi"}}', 200], '/api/phone/wake/alarms': ['{"bao_thuc":[]}', 200] };

test('lối Tailscale: mọi đường mới không mã 401; có mã GET 200 JSON, POST tới hàm kiểm (mã như bảng)', async () => {
  for (const p of NEW_GET) assert.ok(PHONE_PATHS.has(p), p);
  for (const p of Object.keys(NEW_POST)) assert.ok(PHONE_POST_PATHS.has(p), p);
  const srv = createServer(remoteHandler('127.0.0.1'));
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;
  try {
    assert.equal((await call(port, NEW_GET[0])).code, 401);
    const token = readFileSync(PHONE_TOKEN_FILE, 'utf8').trim();
    for (const p of NEW_GET) {
      assert.equal((await call(port, p)).code, 401, p);
      const r = await call(port, p, { token });
      assert.equal(r.code, 200, p); assert.ok(JSON.parse(r.body).at, p);
    }
    assert.equal((await call(port, '/api/phone/anh/logo')).code, 401);
    const lg = await call(port, '/api/phone/anh/logo', { token });
    assert.ok(lg.code === 200 || (lg.code === 404 && JSON.parse(lg.body).error === 'chua_dat'), 'ảnh đã đặt / mặc định, hoặc 404 chua_dat');
    assert.equal((await call(port, '/api/phone/ngoai-khoa/anh/1')).code, 401);
    assert.equal(JSON.parse((await call(port, '/api/phone/ngoai-khoa/anh/1', { token })).body).error, 'chua_tai');
    assert.equal((await call(port, '/api/phone/ngoai-khoa/anh/x1', { token })).code, 404);
    assert.equal((await call(port, '/api/phone/anh/../x', { token })).code, 404);
    for (const [p, [body, code]] of Object.entries(NEW_POST)) {
      assert.equal((await call(port, p, { method: 'POST', body })).code, 401, p);
      assert.equal((await call(port, p, { token, method: 'POST', body })).code, code, p);
    }
    assert.equal((await call(port, '/api/ngu-som', { token })).code, 404, 'API ngủ sớm của máy không mở cho điện thoại');
  } finally { srv.close(); }
});


test('settings bản riêng: có liên kết Notion từ Cài đặt và ban_do (chưa có dữ liệu → null); bản publish không có', async t => {
  const st = { get: svc => (svc === 'lien-ket' ? { notion_home: 'https://www.notion.so/gia-1', notion_ban_tin: '' } : SETTINGS.get(svc)) };
  const { api } = fixture(t, { settings: st, priv: () => true });
  const r = (await api.get('/api/phone/settings'))[1];
  assert.deepEqual([r.lien_ket, r.ban_do, r.ban_do_trang_thai], [{ notion_home: 'https://www.notion.so/gia-1', notion_ban_tin: null }, null, 'chua_co_du_lieu']);
  const { api: pub } = fixture(t, { settings: st, priv: () => false });
  const r2 = (await pub.get('/api/phone/settings'))[1];
  assert.equal(r2.lien_ket, undefined); assert.equal('ban_do' in r2, false);
});

test('ảnh mặc định: chưa đặt thì lấy tệp mặc định nếu có (bản riêng), không có thì null', t => {
  const d = mkdtempSync(join(T, 'anh-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const A = openAnh(join(d, 'anh')), priv = join(d, 'priv'); mkdirSync(priv);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1]);
  assert.equal(readOrDefault(A, 'logo', priv), null);
  writeFileSync(join(priv, 'school-logo.png'), png);
  assert.deepEqual([readOrDefault(A, 'logo', priv).type, readOrDefault(A, 'logo', priv).mac_dinh], ['image/png', true]);
  A.save('logo', Buffer.concat([png, Buffer.from('x')]));
  assert.equal(readOrDefault(A, 'logo', priv).mac_dinh, false);
  assert.equal(readOrDefault(A, 'khac', priv), null);
});

test('kế hoạch tự học: từ khối lượng học phần + buổi học; không có học phần → co_du_lieu false; pct sai → 400', async t => {
  const { store, api } = fixture(t);
  assert.equal((await api.get('/api/phone/study-plan', '/api/phone/study-plan?pct=100'))[1].co_du_lieu, false);
  store.writeJson('school-latest', { at: 'x', tkb: { rows: [ROW] }, hoc_phan: { XX9991: { ten: 'Môn giả A', tin_chi: 3, khoi_luong: '3(2-1-0-6)' }, XX0000: { ten: 'Không tín', tin_chi: 0, khoi_luong: '0(0-0-0-2)' } } });
  const [c, r] = await api.get('/api/phone/study-plan', '/api/phone/study-plan?pct=50');
  assert.equal(c, 200);
  assert.deepEqual([r.co_du_lieu, r.summary.map(x => x.code), r.summary[0].targetMin, r.tu_ngay], [true, ['XX9991'], 180, '2026-11-30']);
  assert.ok(r.blocks.every(b => !(b.weekday === 2 && b.start < '11:45' && b.end > '10:15')), 'không trùng buổi học');
  assert.equal((await api.get('/api/phone/study-plan', '/api/phone/study-plan?pct=-5'))[0], 400);
  assert.equal(await api.get('/api/study-plan', '/api/study-plan', true), null, 'lối điện thoại không có /api/study-plan');
  assert.equal((await api.get('/api/study-plan', '/api/study-plan?pct=50', false))[0], 200);
});

test('ảnh bìa CTSV: đường điện thoại chỉ đọc đệm, không bao giờ gọi mạng; chưa tải → 404 chua_tai; id lạ 400; html / quá cỡ bị loại khi lưu', async t => {
  let goi = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async () => { goi++; throw new Error('khong duoc goi mang'); };
  t.after(() => { globalThis.fetch = real; });
  const { store, api } = fixture(t);
  assert.deepEqual(await api.get('/api/phone/ngoai-khoa/anh/15963'), [404, { error: 'chua_tai' }]);
  assert.equal((await api.get('/api/phone/ngoai-khoa/anh/x1'))[0], 400);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 9]);
  const n = saveCovers(store, [{ id: '7', b64: png.toString('base64') }, { id: '8', b64: Buffer.from('<html>trang SPA</html>').toString('base64') },
    { id: '9', b64: Buffer.concat([png, Buffer.alloc(BIA.maxBytes)]).toString('base64') }, { id: '../1', b64: png.toString('base64') }]);
  assert.equal(n, 1);
  const [c, buf, type] = await api.get('/api/phone/ngoai-khoa/anh/7');
  assert.deepEqual([c, type, buf.length], [200, 'image/png', png.length]);
  assert.equal(readCover(store, '8')[1].error, 'chua_tai');
  assert.equal(readCover(store, '9')[1].error, 'chua_tai');
  assert.equal(goi, 0, 'không gọi fetch');
});

test('POST /api/phone/settings {giao_dien}: dùng chung hàm ghi Cài đặt; GET trả giao_dien + logo_bat; logo tắt → ảnh logo 404 tat', async t => {
  const d = mkdtempSync(join(T, 'pa-set-')); t.after(() => rmSync(d, { recursive: true, force: true }));
  const { openSettings } = await import('./settings.mjs');
  const st = openSettings({ dir: join(d, 'settings') });
  const { api } = fixture(t, { settings: st });
  assert.equal((await api.post('/api/phone/settings', {}))[0], 400);
  assert.equal((await api.post('/api/phone/settings', { giao_dien: { ngon_ngu: 'fr' } }))[0], 400);
  const [c, r] = await api.post('/api/phone/settings', { giao_dien: { ngon_ngu: 'en', an_khoi: ['goi_y'] } });
  assert.deepEqual([c, r.giao_dien.ngon_ngu, st.get('giao-dien').an_khoi], [200, 'en', ['goi_y']]);
  st.put('truong', { logo_bat: false });
  const g = (await api.get('/api/phone/settings'))[1];
  assert.deepEqual([g.giao_dien.ngon_ngu, g.logo_bat, g.anh.logo], ['en', false, null]);
  assert.deepEqual(await api.get('/api/phone/anh/logo'), [404, { error: 'tat' }]);
});
