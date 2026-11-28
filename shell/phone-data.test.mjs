import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request, createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { loadCore, ensureKho, KHO_RONG, today, classes, focus, fitness, slots, parseWhen, deadlines, PHONE_DATA, lockLevel, ngoaiKhoa } from './phone-data.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
process.env.UC_DATA_DIR = mkdtempSync(join(T, 'phone-data-'));
const { remoteHandler, PHONE_TOKEN_FILE } = await import('./server.mjs');
const core = await loadCore();
const tmpStore = t => { const d = mkdtempSync(join(T, 'pd-')); t.after(() => rmSync(d, { recursive: true, force: true })); return openStore(d); };
// Thứ Tư 25/11/2026 10:00 GMT+7
const NOW = new Date('2026-11-25T03:00:00Z');

const ROW = ['1', '123456 - XX9991 (LT)', 'Môn giả A', '', 'Sáng T4, Tuần: 2-9\n10:15 - 11:45\nD9-101\nChiều T6, Tuần: 3\n13:00 - 14:30\nOnline', '0'];

test('kho rỗng: cả bốn mục trả cấu trúc rỗng hợp lệ', t => {
  const s = tmpStore(t); ensureKho(s);
  for (const k of Object.keys(KHO_RONG)) assert.deepEqual(s.readJson(k), KHO_RONG[k]);
  const a = today(s, NOW, core);
  assert.equal(a.ngay, '2026-11-25'); assert.deepEqual([a.viec, a.han], [[], []]);
  const c = classes(s, NOW, core);
  assert.deepEqual([c.buoi, c.thi, c.nguon.tkb_at], [[], [], null]);
  const f = focus(s, NOW, core);
  assert.deepEqual([f.co_du_lieu, f.phut_hom_nay, f.so_du_vi, f.dang_chay], [false, 0, 0, null]);
  const ft = fitness(s, NOW, core);
  assert.deepEqual([ft.co_du_lieu, ft.buoc, ft.muc_tieu], [false, null, 10000]);
});

test('ensureKho không đè kho đã có', t => {
  const s = tmpStore(t);
  s.writeJson('tasks', { v: 1, items: [{ id: 'a', title: 'x' }] });
  ensureKho(s);
  assert.equal(s.readJson('tasks').items.length, 1);
});

test('việc hôm nay + hạn gộp từ kho việc và nguồn trường, bỏ hạn đã qua / quá 14 ngày', t => {
  const s = tmpStore(t);
  s.writeJson('tasks', { v: 1, items: [
    { id: '1', title: 'Việc giả hôm nay', day: '2026-11-25' },
    { id: '2', title: 'Việc giả có hạn', due: '2026-11-26T08:00:00+07:00' },
    { id: '3', title: 'Đã xong', day: '2026-11-25', done: true },
    { id: '4', title: 'Hạn đã qua', due: '2026-11-24T08:00:00+07:00' }] });
  s.writeJson('school-latest', { at: 'x', ctsv: { open: [{ id: 9, name: 'Hoạt động giả', deadline: '2026-11-27T17:00:00' }],
    scholarships: [{ id: 5, name: 'Học bổng giả', deadline: '/Date(1795000000000)/', expired: false }] },
  sis_tuition: { hoc_ky: '20261', con_phai_dong: 1, han: { tu: '12/11/2026', den: '30/11/2026' } } });
  const a = today(s, NOW, core);
  assert.deepEqual(a.viec.map(x => x.id), ['1']);
  assert.deepEqual(a.han.map(x => x.nguon), ['viec', 'ctsv', 'hoc_phi']);
  assert.equal(a.han[1].due, '2026-11-27T17:00:00+07:00');
  assert.equal(a.han[0].con_gio, 22);
});

test('parseWhen đọc ISO / ISO không múi giờ / dd/mm/yyyy / /Date()/', () => {
  assert.equal(parseWhen('2026-11-25T10:00:00'), Date.parse('2026-11-25T03:00:00Z'));
  assert.equal(parseWhen('30/11/2026'), Date.parse('2026-11-30T16:59:00Z'));
  assert.equal(parseWhen('/Date(1000)/'), 1000);
  assert.equal(parseWhen(''), null); assert.equal(parseWhen('rác'), null);
});

test('ô lịch qldt tách thành buổi; buổi tới trong 7 ngày, bỏ buổi đã xong hôm nay', t => {
  assert.deepEqual(slots({ rows: [ROW, ['x', 'không phải lớp']] }).map(x => [x.mon, x.thu, x.bat_dau, x.phong]),
    [['XX9991', 2, '10:15', 'D9-101'], ['XX9991', 4, '13:00', 'Online']]);
  const s = tmpStore(t);
  s.writeJson('school-latest', { at: '2026-11-25T00:00:00Z', tkb: { sem: '20261', rows: [ROW] } });
  s.writeJson('exams', { v: 1, items: [{ code: 'XX9991', name: 'Thi giả', start: '2026-12-01T08:00:00+07:00' }, { code: 'OLD', start: '2026-11-01T08:00:00+07:00' }] });
  const c = classes(s, NOW, core);
  assert.deepEqual(c.buoi.map(b => b.bat_dau), ['2026-11-25T10:15:00+07:00', '2026-11-27T13:00:00+07:00']);
  assert.deepEqual(c.thi.map(x => x.code), ['XX9991']);
  const late = classes(s, new Date('2026-11-25T05:00:00Z'), core);
  assert.equal(late.buoi[0].bat_dau, '2026-11-27T13:00:00+07:00');
});

test('tập trung + ví đọc WalletState của lõi', t => {
  const s = tmpStore(t);
  s.writeJson('wallet', { v: 1, state: { active: null, held: null,
    sessions: [{ id: 's', start: '2026-11-25T08:00:00+07:00', end: '2026-11-25T08:50:00+07:00', total: 50, subject: 'XX', focus_min: 50, blocks: 2 }],
    ledger: [{ id: 'l1', at: '2026-11-25T08:50:00+07:00', kind: 'focus', min: 10, ref: 's', note: '' },
      { id: 'l2', at: '2026-11-24T20:00:00+07:00', kind: 'fun', min: -4, ref: '', note: '' }] } });
  const f = focus(s, NOW, core);
  assert.deepEqual([f.co_du_lieu, f.phut_hom_nay, f.so_phien, f.so_du_vi, f.kiem_hom_nay], [true, 50, 1, 6, 10]);
});

test('Fitness lấy số bước lớn nhất trong ngày', t => {
  const s = tmpStore(t);
  s.writeJson('fitness', { v: 1, goal: 8000, days: { '2026-11-25': { app: 4200, tay: 5100 } } });
  const f = fitness(s, NOW, core);
  assert.deepEqual([f.buoc, f.muc_tieu, f.co_du_lieu], [5100, 8000, true]);
});

function call(port, path, token) {
  return new Promise((ok, fail) => {
    const headers = { host: `127.0.0.1:${port}` };
    if (token) headers['x-uc-token'] = token;
    const r = request({ host: '127.0.0.1', port, path, headers }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => ok({ code: res.statusCode, body: Buffer.concat(parts).toString() }));
    });
    r.on('error', fail); r.end();
  });
}

test('API điện thoại qua lối Tailscale: không mã 401, có mã 200 + JSON, ngoài danh sách 404', async () => {
  const srv = createServer(remoteHandler('127.0.0.1'));
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;
  try {
    for (const p of Object.keys(PHONE_DATA)) assert.equal((await call(port, p)).code, 401, p);
    const token = readFileSync(PHONE_TOKEN_FILE, 'utf8').trim();
    for (const p of Object.keys(PHONE_DATA)) {
      const r = await call(port, p, token);
      assert.equal(r.code, 200, p);
      const j = JSON.parse(r.body);
      assert.ok(j.at, p);
    }
    for (const p of ['/api/phone/x', '/api/phone', '/api/phone/today/..', '/api/data/tasks', '/api/data/wallet', '/api/data/ntfy-sent'])
      assert.equal((await call(port, p, token)).code, 404, p);
  } finally { srv.close(); }
});

test('/api/phone/punctual qua lối Tailscale: không mã 401, có mã 200 + nội dung punctual-state (thiếu tệp → {})', async () => {
  const srv = createServer(remoteHandler('127.0.0.1'));
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;
  const file = join(process.env.UC_DATA_DIR, 'punctual-state.json');
  try {
    assert.equal((await call(port, '/api/phone/punctual')).code, 401);
    const token = readFileSync(PHONE_TOKEN_FILE, 'utf8').trim();
    rmSync(file, { force: true });
    let r = await call(port, '/api/phone/punctual', token);
    assert.equal(r.code, 200); assert.deepEqual(JSON.parse(r.body), {});
    writeFileSync(file, JSON.stringify({ lock_until_event: '2026-12-01T21:30:00+07:00' }));
    r = await call(port, '/api/phone/punctual', token);
    assert.equal(r.code, 200); assert.equal(JSON.parse(r.body).lock_until_event, '2026-12-01T21:30:00+07:00');
  } finally { srv.close(); rmSync(file, { force: true }); }
});

const fakeSettings = v => ({ get: svc => v[svc] ?? {} });
const GIO_NGU = { dem_ngu: '22:00', dem_day: '06:00', trua_bat_dau: '13:00', trua_ket_thuc: '15:00', toi_tap_trung: '21:00', toi_ngu_trua: '21:30' };
const BUA = { an_sang: ['06:00', '06:30'], an_sang_cuoi_tuan: ['06:00', '07:00'], an_trua: ['11:00', '12:30'], an_toi: ['18:00', '18:30'], an_toi_camp: ['17:30', '18:30'] };
const vn = s => new Date(`${s}+07:00`);

test('cảnh báo: hạn < 24 h, thi < 48 h, học phí sắp hạn, dữ liệu trường cũ; xa hơn thì không', t => {
  const s = tmpStore(t);
  s.writeJson('tasks', { v: 1, items: [{ id: 'g', title: 'Hạn giả gấp', due: '2026-11-25T20:00:00+07:00' }, { id: 'x', title: 'Hạn giả xa', due: '2026-11-28T20:00:00+07:00' }] });
  s.writeJson('exams', { v: 1, items: [{ code: 'XX1', name: 'Thi giả gần', start: '2026-11-26T08:00:00+07:00' }, { code: 'XX2', start: '2026-12-05T08:00:00+07:00' }] });
  s.writeJson('school-latest', { at: '2026-11-23T00:00:00Z', sis_tuition: { hoc_ky: '20261', con_phai_dong: 5, han: { den: '30/11/2026' } } });
  const a = today(s, NOW, core);
  assert.deepEqual(a.canh_bao.map(x => x.loai), ['du_lieu_cu', 'han_gap', 'thi_gan', 'hoc_phi']);
  assert.equal(a.canh_bao.find(x => x.loai === 'han_gap').id, 'viec:g');
  s.writeJson('school-latest', { at: '2026-11-25T02:00:00Z' });
  s.writeJson('exams', KHO_RONG.exams); s.writeJson('tasks', KHO_RONG.tasks);
  assert.deepEqual(today(s, NOW, core).canh_bao, []);
});

test('tuần học chỉ theo eHUST: chưa đọc được thì báo chua_doc_duoc_ehust và không lọc (bỏ qua mốc Cài đặt); có mốc eHUST thì lọc', t => {
  const s = tmpStore(t);
  s.writeJson('school-latest', { at: '2026-11-25T00:00:00Z', tkb: { sem: '20261', rows: [ROW] } });
  const c = classes(s, NOW, core, 7, { settings: fakeSettings({ 'hoc-ky': { ngay_dau_ky: '2026-11-16' } }) });
  assert.deepEqual([c.loc_tuan, c.tuan_hoc, c.tuan_nguon, c.buoi.length], [false, null, 'chua_doc_duoc_ehust', 2]);
  s.writeJson('school-latest', { at: '2026-11-25T00:00:00Z', tkb: { sem: '20261', rows: [ROW] }, ehust: { tuan_1: '2026-11-16' } });
  const c2 = PHONE_DATA['/api/phone/classes'](s, NOW, core, {});
  // Mốc eHUST 16/11 → 25/11 và 27/11 thuộc tuần 2: buổi T4 (tuần 2-9) giữ, buổi T6 (chỉ tuần 3) bỏ.
  assert.deepEqual([c2.loc_tuan, c2.tuan_hoc, c2.tuan_nguon, c2.buoi.map(b => b.bat_dau)], [true, 2, 'ehust', ['2026-11-25T10:15:00+07:00']]);
});

test('mức khoá theo lịch: mặc định, tập trung, ngủ trưa, 2 bậc tối, đêm', t => {
  const s = tmpStore(t);
  const st = fakeSettings({ 'gio-ngu': GIO_NGU, 'bua-an': BUA });
  const m = at => { const r = lockLevel(s, vn(at), core, { settings: st }); return [r.muc, r.ly_do, r.khoa_toi.bac]; };
  assert.deepEqual(m('2026-11-30T10:00:00'), ['default', null, 0]);
  assert.deepEqual(m('2026-11-30T13:30:00'), ['nap', 'trua', 0]);
  assert.deepEqual(m('2026-11-30T20:59:00'), ['default', null, 0]);
  assert.deepEqual(m('2026-11-30T21:00:00'), ['focus', 'toi_bac_1', 1]);
  assert.deepEqual(m('2026-11-30T21:30:00'), ['nap', 'toi_bac_2', 2]);
  assert.deepEqual(m('2026-11-30T22:00:00'), ['night', 'dem', 3]);
  assert.deepEqual(m('2026-12-01T05:59:00'), ['night', 'dem', 3]);
  const som = fakeSettings({ 'gio-ngu': { ...GIO_NGU, toi_tap_trung: '20:00', toi_ngu_trua: '20:30' }, 'bua-an': BUA });
  assert.equal(lockLevel(s, vn('2026-11-30T20:15:00'), core, { settings: som }).muc, 'focus');
  s.writeJson('wallet', { v: 1, state: { active: { type: 'focus', id: 'a', start: '2026-11-30T09:00:00+07:00', total: 50, paused_at: null }, held: null, ledger: [], sessions: [] } });
  const r = lockLevel(s, vn('2026-11-30T10:00:00'), core, { settings: st });
  assert.deepEqual([r.muc, r.ly_do, r.nguon], ['focus', 'tap_trung', 'lich_uc']);
  assert.deepEqual(lockLevel(s, vn('2026-11-30T22:30:00'), core, { settings: st }).ly_do_khac, ['tap_trung']);
});

test('thẻ tập trung kèm mức khoá; không có settings thì dùng bậc tối mặc định', t => {
  const s = tmpStore(t);
  assert.deepEqual(focus(s, vn('2026-11-30T21:10:00'), core).khoa, { muc: 'focus', ly_do: 'toi_bac_1', khoa_toi: { bac: 1, tap_trung_tu: '21:00', ngu_trua_tu: '21:30' } });
});

test('ngoại khoá: trạng thái + địa điểm từ hoạt động của tôi; hoạt động mở bỏ cái đã hết hạn', t => {
  const s = tmpStore(t);
  s.writeJson('school-latest', { at: 'x', ctsv: { mine_error: null,
    mine: [{ id: 1, name: 'HĐ giả A', place: 'Phòng giả 1', start: '/Date(1795000000000)/', ua: 2 }, { id: 2, name: 'HĐ giả B', ua: 1 }, { id: 3, name: 'HĐ giả C', ua: 7 }],
    open: [{ id: 4, name: 'Mở giả', place: 'Sân giả', deadline: '2026-11-30T17:00:00' }, { id: 5, name: 'Hết hạn giả', deadline: '2026-11-01T17:00:00' }] } });
  const n = ngoaiKhoa(s, NOW);
  assert.deepEqual(n.cua_toi.map(x => [x.id, x.trang_thai, x.dia_diem]), [['1', 'da_tham_gia', 'Phòng giả 1'], ['2', 'cho_xac_nhan', null], ['3', 'khac', null]]);
  assert.deepEqual(n.mo.map(x => [x.id, x.dia_diem, x.han_dk]), [['4', 'Sân giả', '2026-11-30T17:00:00+07:00']]);
  assert.equal(n.co_du_lieu_cua_toi, true);
  s.writeJson('school-latest', { at: 'x', ctsv: { mine: null, mine_error: 'lỗi giả', open: [] } });
  assert.deepEqual([ngoaiKhoa(s, NOW).co_du_lieu_cua_toi, ngoaiKhoa(s, NOW).loi_cua_toi], [false, 'lỗi giả']);
});

test('Fitness: khung đi bộ, bài tập, km CTSV chỉ khi có dữ liệu; không có thì null', t => {
  const s = tmpStore(t);
  let f = fitness(s, NOW, core);
  assert.deepEqual([f.khung_di_bo, f.bai_tap, f.km_ctsv], [null, null, null]);
  s.writeJson('fitness', { v: 1, goal: 10000, days: { '2026-11-25': { khung_di_bo: { bat_dau: '2026-11-25T17:00:00+07:00', ket_thuc: '2026-11-25T17:40:00+07:00' },
    bai_tap: [{ ten: 'Bài giả', phut: 5 }, { phut: 3 }] } } });
  s.writeJson('school-latest', { at: 'x', ctsv: { di_bo: [{ ngay: '2026-11-25T00:00:00', km: 1.5 }, { ngay: '2026-11-24T00:00:00', km: 9 }] } });
  f = fitness(s, NOW, core);
  assert.deepEqual(f.khung_di_bo, { bat_dau: '2026-11-25T17:00:00+07:00', ket_thuc: '2026-11-25T17:40:00+07:00' });
  assert.deepEqual(f.bai_tap, [{ ten: 'Bài giả', phut: 5, lieu: null }]);
  assert.equal(f.km_ctsv, 1.5);
});

test('buổi dựng theo thứ khi chưa có mốc tuần eHUST bị đánh dấu tuan_xac_minh=false; có mốc thì true', async () => {
  const row = ['1', 'Môn giả\n100001 - XYZ1240 (TH)', 'Offline', '', 'Sáng T7, Tuần: 11\n06:45 - 11:05\nSanA\nKỳ AB'];
  const mk = ehust => ({ readJson: k => k === 'school-latest' ? { tkb: { rows: [row] }, ...(ehust ? { ehust } : {}) } : null });
  const now = new Date('2026-11-13T20:00:00+07:00');
  const a = classes(mk(null), now, core, 3);
  assert.deepEqual(a.buoi.map(b => [b.bat_dau.slice(0, 10), b.tuan_xac_minh]), [['2026-11-14', false]]);
  const b = classes(mk({ tuan_1: '2026-08-31' }), now, core, 3);
  assert.deepEqual(b.buoi.map(x => [x.bat_dau.slice(0, 10), x.tuan_xac_minh]), [['2026-11-14', true]]);
});
