import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, utimesSync } from 'node:fs';
import { request, createServer } from 'node:http';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
process.env.UC_DATA_DIR = mkdtempSync(join(T, 'set-'));
const S = await import('./settings.mjs');
const { localHandler, remoteHandler, PHONE_TOKEN_FILE } = await import('./server.mjs');
const { loadOrCreateToken, TOKEN_HEADER } = await import('./phone-gate.mjs');

const DAY = new Date('2026-11-25T03:00:00Z');     // 10:00 VN
const NIGHT = new Date('2026-11-25T15:00:00Z');   // 22:00 VN
const open = (now = DAY) => S.openSettings({ dir: mkdtempSync(join(T, 'set-')), now: () => now });

test('chưa lưu gì: trả đúng mặc định của lược đồ, mọi dịch vụ', () => {
  const st = open();
  for (const svc of Object.keys(S.SCHEMA)) assert.deepEqual(st.get(svc), S.defaults(svc), svc);
  assert.equal(st.get('viec-nen').quet_tai_lieu_phut, 15);
});

test('sai kiểu bị từ chối, có lời báo theo ô, không ghi tệp', () => {
  const st = open();
  const r = st.put('viec-nen', { quet_tai_lieu_phut: 'abc', thong_bao_bat: 'co', doi_chieu_inbox_phut: 2, la: 1 });
  assert.equal(r.ok, false); assert.equal(r.code, 400);
  assert.match(r.errors.quet_tai_lieu_phut, /số/);
  assert.match(r.errors.thong_bao_bat, /bật/);
  assert.match(r.errors.doi_chieu_inbox_phut, /từ 5/);
  assert.ok(r.errors.la);
  assert.deepEqual(readdirSync(st.dir), []);
  for (const [svc, v] of [['tai-lieu', { thu_muc_goc: 'tuong/doi' }], ['hoc-ky', { ngay_dau_ky: '2026-02-30' }],
    ['bua-an', { an_trua: ['13:00', '12:00'] }], ['chan-tap-trung', { ten_mien: ['khong hop le'] }], ['api-mien-phi', { mo_hinh: 'gpt' }]])
    assert.equal(st.put(svc, v).ok, false, svc);
  assert.equal(st.put('khong-co', {}).code, 404);
});

test('ghi nguyên tử: tệp JSON hợp lệ, không còn tệp tạm, giữ ô đã lưu trước', () => {
  const st = open();
  assert.ok(st.put('viec-nen', { quet_tai_lieu_phut: 30 }).ok);
  assert.ok(st.put('viec-nen', { thong_bao_bat: false }).ok);
  assert.deepEqual(readdirSync(st.dir), ['viec-nen.json']);
  const j = JSON.parse(readFileSync(join(st.dir, 'viec-nen.json'), 'utf8'));
  assert.deepEqual(j.values, { quet_tai_lieu_phut: 30, thong_bao_bat: false });
  assert.equal(st.get('viec-nen').quet_tai_lieu_phut, 30);
  assert.throws(() => S.writeAtomic(join(st.dir, 'khong', 'co', 'x.json'), {}));
  assert.deepEqual(readdirSync(st.dir), ['viec-nen.json']);
});

test('giờ ngủ: sớm hơn được, muộn hơn mặc định hoặc muộn hơn giá trị đang có bị chặn', () => {
  const st = open();
  assert.equal(st.put('gio-ngu', { dem_ngu: '22:30' }).ok, false);
  assert.equal(st.put('gio-ngu', { dem_day: '06:30' }).ok, false);
  assert.equal(st.put('gio-ngu', { trua_ket_thuc: '15:30' }).ok, false);
  assert.ok(st.put('gio-ngu', { dem_ngu: '21:00', dem_day: '05:30' }).ok);
  const r = st.put('gio-ngu', { dem_ngu: '21:30' });
  assert.equal(r.ok, false); assert.match(r.errors.dem_ngu, /sớm hơn 21:00/);
  assert.ok(st.put('gio-ngu', { dem_ngu: '20:45' }).ok);
  assert.equal(st.get('gio-ngu').dem_ngu, '20:45');
  // (chủ 26/11) khoá tối 3 bậc: chỉ chỉnh sớm hơn
  assert.equal(st.put('gio-ngu', { toi_tap_trung: '21:15' }).ok, false);
  assert.equal(st.put('gio-ngu', { toi_ngu_trua: '22:00' }).ok, false);
  assert.ok(st.put('gio-ngu', { toi_tap_trung: '20:30', toi_ngu_trua: '21:00' }).ok);
});

test('giờ ngủ sửa tay trong tệp muộn hơn mặc định → vẫn đọc ra mặc định', () => {
  const st = open();
  writeFileSync(join(st.dir, 'gio-ngu.json'), JSON.stringify({ values: { dem_ngu: '23:59', dem_day: '05:00', trua_bat_dau: 'x' } }));
  const g = st.get('gio-ngu');
  assert.equal(g.dem_ngu, '22:00'); assert.equal(g.dem_day, '05:00'); assert.equal(g.trua_bat_dau, '13:00');
});

test('danh sách của bộ khoá: mọi giờ chỉ thêm được; bớt mục (kể cả mặc định) hay sửa tay tệp để bớt đều bị chặn', () => {
  const day = open(DAY);
  const def = S.SCHEMA['chan-tap-trung'].fields.ten_mien.def;
  assert.equal(day.put('chan-tap-trung', { ten_mien: ['facebook.com', 'vidu.com'] }).ok, false, 'ban ngày cũng không bớt mặc định');
  assert.ok(day.put('chan-tap-trung', { ten_mien: [...def, 'vidu.com'] }).ok);
  assert.equal(day.put('chan-tap-trung', { ten_mien: [...def] }).ok, false, 'ban ngày không bớt mục đã thêm');
  const dir = day.dir;
  const night = S.openSettings({ dir, now: () => NIGHT });
  assert.equal(night.put('chan-tap-trung', { ten_mien: ['facebook.com'] }).ok, false);
  assert.ok(night.put('chan-tap-trung', { ten_mien: [...def, 'vidu.com', 'them.vn'] }).ok);
  for (const [svc, k] of [['khoa-dien-thoai', 'app_mxh'], ['khoa-dien-thoai', 'app_game']]) {
    const f = S.SCHEMA[svc].fields[k];
    assert.equal(f.guard, 'add-only');
    assert.ok(day.put(svc, { [k]: [...f.def, 'com.vidu.app'] }).ok, k);
    assert.equal(day.put(svc, { [k]: [...f.def] }).ok, false, k);
  }
  writeFileSync(join(dir, 'chan-tap-trung.json'), JSON.stringify({ v: 1, values: { ten_mien: ['vidu.com'] } }));
  assert.ok(def.every(x => S.openSettings({ dir, now: () => DAY }).get('chan-tap-trung').ten_mien.includes(x)), 'tệp sửa tay không bớt được mặc định');
  assert.equal(S.inNight(new Date('2026-11-25T14:45:00Z')), true);    // 21:45 VN, khung tạm
  assert.equal(S.inNight(new Date('2026-11-28T14:45:00Z')), false);   // 21:45 VN sau 27/11
});

test('theo dõi thay đổi: put báo ngay; sửa tệp bên ngoài thì poll báo', () => {
  const st = open(), got = [];
  st.onChange((svc, v) => got.push([svc, v.quet_tai_lieu_phut]));
  st.put('viec-nen', { quet_tai_lieu_phut: 20 });
  assert.deepEqual(got, [['viec-nen', 20]]);
  st.poll(); assert.equal(got.length, 1);
  const f = join(st.dir, 'viec-nen.json');
  writeFileSync(f, JSON.stringify({ values: { quet_tai_lieu_phut: 45 } }));
  utimesSync(f, new Date(), new Date(Date.now() + 5000));
  st.poll();
  assert.deepEqual(got[1], ['viec-nen', 45]);
});

test('lược đồ công khai không có chốt an toàn (mật khẩu, MSSV, tự đăng nhập)', () => {
  const txt = JSON.stringify(S.publicSchema()).toLowerCase();
  for (const bad of ['mat_khau', 'password', 'mssv', 'autologin', 'tu_dang_nhap']) assert.ok(!txt.includes(bad), bad);
});

function call(port, path, { method = 'GET', body, headers = {} } = {}) {
  return new Promise((ok, fail) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers } }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => ok({ code: res.statusCode, body: Buffer.concat(parts).toString() }));
    });
    r.on('error', fail); r.end(body ? JSON.stringify(body) : undefined);
  });
}

test('API: GET lược đồ + giá trị, PUT sai kiểu 400, PUT đúng 200 và đọc lại thấy giá trị mới, Origin lạ 403', async () => {
  const srv = createServer(localHandler());
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;
  try {
    const a = JSON.parse((await call(port, '/api/settings')).body);
    assert.ok(a.schema['gio-ngu'] && a.services['viec-nen'].values.quet_tai_lieu_phut === 15);
    assert.equal((await call(port, '/api/settings/khong-co')).code, 404);
    const bad = await call(port, '/api/settings/phong-hop', { method: 'PUT', body: { values: { max_luot: 99 } } });
    assert.equal(bad.code, 400); assert.ok(JSON.parse(bad.body).errors.max_luot);
    const ok = await call(port, '/api/settings/phong-hop', { method: 'PUT', body: { values: { max_luot: 3 } } });
    assert.equal(ok.code, 200);
    assert.equal(JSON.parse((await call(port, '/api/settings/phong-hop')).body).values.max_luot, 3);
    assert.equal((await call(port, '/api/settings/phong-hop', { method: 'PUT', body: { values: { max_luot: 4 } },
      headers: { Origin: 'http://evil.example' } })).code, 403);
    assert.equal((await call(port, '/api/settings/gio-ngu', { method: 'PUT', body: { values: { dem_ngu: '23:00' } } })).code, 400);
  } finally { srv.close(); }
});

test('API cài đặt không có ở lối Tailscale (điện thoại), kể cả có mã thiết bị', async () => {
  const srv = createServer(remoteHandler('127.0.0.1'));
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;
  try {
    const token = loadOrCreateToken(PHONE_TOKEN_FILE);
    assert.equal((await call(port, '/api/settings', { headers: { [TOKEN_HEADER]: token } })).code, 404);
    assert.equal((await call(port, '/api/settings/viec-nen', { headers: { [TOKEN_HEADER]: token } })).code, 404);
  } finally { srv.close(); }
});

test('khung ngày: mặc định ăn 6:00 / 11:00 / 18:00, ăn trưa xong trước ngủ trưa 30 phút, khoá tối 21:00 / 21:30', async () => {
  const { mealsOf } = await import('../core/src/time/meals.ts');
  const st = open(), f = S.dayFrames(st);
  assert.deepEqual(f.quiet, { sleep: '22:00', wake: '06:00', periods: [] });
  assert.deepEqual(f.nap, ['13:00', '15:00']);
  assert.deepEqual(f.evening, { focus: '21:00', nap: '21:30' });
  assert.deepEqual(mealsOf('2030-01-07', 'normal', f.meals).map(m => [m.start, m.end]), [['06:00', '06:30'], ['11:00', '12:30'], ['18:00', '18:30']]);
  assert.equal(mealsOf('2030-01-12', 'normal', f.meals)[0].start, '06:00');
  assert.ok(st.put('gio-ngu', { trua_bat_dau: '12:00', dem_ngu: '21:30', toi_ngu_trua: '20:30' }).ok);
  const g = S.dayFrames(st);
  assert.deepEqual(g.meals.lunch, { start: '11:00', end: '11:30' }, 'ngủ trưa 12:00 → ăn trưa phải xong 11:30');
  assert.equal(g.quiet.sleep, '21:30');
  assert.deepEqual(g.evening, { focus: '20:30', nap: '20:30' }, 'bậc tập trung không muộn hơn bậc ngủ trưa');
  assert.ok(st.put('gio-ngu', { trua_bat_dau: '11:00' }).ok);
  assert.deepEqual(S.dayFrames(st).meals.lunch, { start: '10:00', end: '10:30' }, 'khung trưa nằm sau mốc cắt: giữ 30 phút sát mốc');
});

test('API khung ngày: chỉ GET ở lối máy, đổi Cài đặt thấy ngay không khởi động lại', async () => {
  const srv = createServer(localHandler());
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;
  try {
    const a = JSON.parse((await call(port, '/api/settings/khung-ngay')).body);
    assert.ok(a.meals.lunch && a.quiet.sleep && a.nap.length === 2);
    assert.equal((await call(port, '/api/settings/bua-an', { method: 'PUT', body: { values: { an_toi: ['18:15', '18:45'] } } })).code, 200);
    assert.deepEqual(JSON.parse((await call(port, '/api/settings/khung-ngay')).body).meals.dinner, { start: '18:15', end: '18:45' });
    assert.equal((await call(port, '/api/settings/khung-ngay', { method: 'PUT', body: { values: {} } })).code, 404);
  } finally { srv.close(); }
  const rs = createServer(remoteHandler('127.0.0.1'));
  await new Promise(ok => rs.listen(0, '127.0.0.1', ok));
  const token = loadOrCreateToken(PHONE_TOKEN_FILE);
  try { assert.equal((await call(rs.address().port, '/api/settings/khung-ngay', { headers: { [TOKEN_HEADER]: token } })).code, 404); } finally { rs.close(); }
});

test('giao diện: ngôn ngữ vi|en, múi giờ kiểm bằng Intl, khối đại học bật/tắt, thứ tự + ẩn khối', () => {
  const s = open();
  assert.deepEqual(s.get('giao-dien'), { ngon_ngu: 'vi', mui_gio: 'Asia/Ho_Chi_Minh', khoi_dai_hoc: true, thu_tu_trang_chu: [], an_khoi: [] });
  assert.ok(s.put('giao-dien', { ngon_ngu: 'en', mui_gio: 'Europe/Paris', khoi_dai_hoc: false, thu_tu_trang_chu: ['lich', 'ai_nhanh'], an_khoi: ['goi_y'] }).ok);
  for (const [k, v] of [['ngon_ngu', 'fr'], ['mui_gio', 'Mars/Olympus'], ['mui_gio', '../x'], ['khoi_dai_hoc', 'co'], ['thu_tu_trang_chu', ['Lich!']]])
    assert.equal(s.put('giao-dien', { [k]: v }).ok, false, k);
});

test('verify: luật ngoài (logo bật phải có ảnh) chặn khi lưu với mã riêng, chỉ khi ô đó được đổi', () => {
  const s = S.openSettings({ dir: mkdtempSync(join(T, 'set-')), now: () => DAY, verify: (svc, v, patch) => (svc === 'truong' && patch.logo_bat === true ? { code: 409, error: 'can_chon_anh', field: 'logo_bat' } : null) });
  const r = s.put('truong', { logo_bat: true });
  assert.deepEqual([r.ok, r.code, r.error], [false, 409, 'can_chon_anh']);
  assert.ok(s.put('truong', { logo_bat: false }).ok);
  assert.ok(s.put('truong', { ten_truong: 'Trường Giả' }).ok, 'sửa ô khác không bị chặn');
  const [c, b] = S.createSettingsApi({ settings: s }).put('/api/settings/truong', { values: { logo_bat: true } });
  assert.deepEqual([c, b.error], [409, 'can_chon_anh']);
});

test('múi giờ: một nơi đọc (muiGio), mặc định Asia/Ho_Chi_Minh, đổi trong Cài đặt thì đọc theo', () => {
  const s = open();
  assert.equal(S.muiGio(s), 'Asia/Ho_Chi_Minh');
  assert.ok(s.put('giao-dien', { mui_gio: 'Asia/Tokyo' }).ok);
  assert.equal(S.muiGio(s), 'Asia/Tokyo');
  assert.equal(S.muiGio(null), 'Asia/Ho_Chi_Minh');
});
