import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { wakeWindow, bedtimeOf, phase, makeTask, sameName, openWake, guardPendingDir, register, UNITS, PATHS, OBJECTS, isPrivateBuild, alarmFor, checkAlarms, pickAlarm, normAlarm } from './wake.mjs';
import { bell } from './wake.mjs';

const T = s => new Date(s);
const BASE = join(fileURLToPath(new URL('..', import.meta.url)), '.tmp', 'm12-data');
mkdirSync(BASE, { recursive: true });
const tmp = () => mkdtempSync(join(BASE, 'wake-'));
// rnd giả: luôn chọn phần tử đầu / số nhỏ nhất → kết quả xác định.
const rnd0 = (a) => a;

test('giờ ngủ: tối 26/11 theo khung đêm tạm 21:30; từ tối 27/11 theo cài đặt 22:00', () => {
  assert.equal(bedtimeOf('2026-11-26', '22:00'), '21:30');
  assert.equal(bedtimeOf('2026-11-27', '22:00'), '22:00');
  assert.equal(bedtimeOf('2026-11-28', '21:00'), '21:00');
});

test('T2–T6 không học sáng: sớm nhất 05:00, tối đa 07:00 (mốc đồng hồ)', () => {
  const w = wakeWindow('2026-12-01', { bedHm: '22:00' }); // thứ Ba
  assert.equal(w.bedtime, '2026-11-30T22:00:00+07:00');
  assert.equal(w.min_wake, '2026-12-01T05:00:00+07:00');
  assert.equal(w.max_wake, '2026-12-01T07:00:00+07:00');
  assert.equal(w.ly_do, 'ngay_thuong_khong_hoc_sang');
});

test('T7 và CN không lịch sáng: tối đa 08:00', () => {
  for (const d of ['2026-12-05', '2026-12-06']) {
    const w = wakeWindow(d, { bedHm: '22:00' });
    assert.equal(w.max_hours, 8);
    assert.equal(w.max_wake, `${d}T08:00:00+07:00`);
  }
});

test('ca sáng 6:45 (kể cả cuối tuần): tối đa 06:00; buổi 06:46 không tính là ca 6:45', () => {
  assert.equal(wakeWindow('2026-12-02', { morning: [{ start: '06:45', kind: 'hoc' }] }).max_wake, '2026-12-02T06:00:00+07:00');
  assert.equal(wakeWindow('2026-12-06', { morning: [{ start: '06:45', kind: 'hoc' }] }).max_hours, 6);
  assert.equal(wakeWindow('2026-12-02', { morning: [{ start: '06:46' }] }).max_hours, 7);
  assert.equal(wakeWindow('2026-12-06', { morning: [{ start: '09:20' }] }).max_hours, 8);
  assert.equal(wakeWindow('2026-12-06', { morning: [{ start: '12:00' }] }).max_hours, 8, 'từ 12:00 không còn là lịch sáng');
});

test('mốc dậy không phụ thuộc giờ ngủ: ngủ 21:30 tối 26/11 vẫn sớm nhất 05:00, tối đa 07:00 sáng 27/11 (thứ Sáu)', () => {
  const w = wakeWindow('2026-11-27', { bedHm: '22:00' });
  assert.equal(w.bedtime, '2026-11-26T21:30:00+07:00');
  assert.equal(w.min_wake, '2026-11-27T05:00:00+07:00');
  assert.equal(w.max_wake, '2026-11-27T07:00:00+07:00');
});

test('giai đoạn ở mốc biên: trước tối thiểu ngủ, đúng tối thiểu mở sớm, đúng tối đa vẫn im, quá tối đa mới gọi dậy', () => {
  const w = wakeWindow('2026-12-01');
  assert.equal(phase(w, T('2026-12-01T04:59:59+07:00'), false), 'ngu');
  assert.equal(phase(w, T('2026-12-01T05:00:00+07:00'), false), 'mo_som');
  assert.equal(phase(w, T('2026-12-01T06:59:59+07:00'), false), 'mo_som');
  assert.equal(phase(w, T('2026-12-01T07:00:00+07:00'), false), 'mo_som');
  assert.equal(phase(w, T('2026-12-01T07:00:01+07:00'), false), 'goi_day');
  assert.equal(phase(w, T('2026-12-01T09:00:00+07:00'), true), 'xong');
});

test('nhiệm vụ toán có đáp án đúng; câu trường không phân biệt hoa thường, gạch nối và khoảng trắng', () => {
  assert.equal(makeTask('toan', rnd0).expect, String(12 * 3 + 10));
  assert.ok(sameName('trường điện-điện tử', UNITS.EE.name));
  assert.ok(sameName('  TRƯỜNG CÔNG NGHỆ THÔNG TIN VÀ TRUYỀN THÔNG ', UNITS.IT.name));
  assert.ok(!sameName('Trường Điện', UNITS.EE.name));
  assert.ok(!sameName('', ''));
});

test('câu trường chỉ hỏi mã đã có nguồn', () => {
  const seen = new Set();
  for (let i = 0; i < 10; i++) seen.add(makeTask('truong', (a, b) => a + (i % (b - a))).code);
  for (const k of seen) assert.ok(UNITS[k].ok && UNITS[k].src);
});

test('không cho ghi tín hiệu vào data/locks thật', () => {
  const d = tmp();
  assert.throws(() => guardPendingDir(join(d, 'locks'), d));
  assert.throws(() => guardPendingDir(join(d, 'locks', 'con'), d));
  assert.doesNotThrow(() => guardPendingDir(join(d, 'locks-pending'), d));
  assert.throws(() => openWake({ dataDir: d, pendingDir: join(d, 'locks') }));
});

function fixture({ mssvOk = null, start = '2026-12-01T06:00:00+07:00' } = {}) {
  const d = tmp();
  let n = T(start);
  const mssv = { available: async () => mssvOk !== null, check: async s => s === mssvOk };
  const w = openWake({ dataDir: d, now: () => n, mssv, rnd: rnd0 });
  return { d, w, set: s => { n = T(s); } };
}

test('trước giờ tối thiểu không nhận nhiệm vụ', async () => {
  const { w } = fixture({ start: '2026-12-01T02:59:00+07:00' });
  const [c, r] = await w.newTask();
  assert.equal(c, 409); assert.equal(r.error, 'chua_toi_gio_toi_thieu');
});

test('chứng minh dậy = qua nhiệm vụ + nhảy đủ 55 s liên tục; ghi tín hiệu vào locks-pending', async () => {
  const { d, w, set } = fixture();
  const [c, t] = await w.newTask();
  assert.equal(c, 200); assert.equal(t.kind, 'toan'); assert.ok(!('expect' in t));
  assert.equal((await w.verify(t.id, '1'))[1].ok, false);
  assert.equal((await w.verify(t.id, '46'))[1].ok, true);
  assert.equal(w.proofDone('2026-12-01').done, false, 'chưa nhảy thì chưa xong');
  assert.equal((await w.jump({ seconds: 54, maxGapSec: 1 }))[1].ok, false);
  assert.equal((await w.jump({ seconds: 60, maxGapSec: 4 }))[1].ok, false, 'ngắt quãng > 3 s không tính');
  set('2026-12-01T06:05:00+07:00');
  const [, j] = await w.jump({ seconds: 61, maxGapSec: 2 });
  assert.equal(j.ok, true); assert.equal(j.proof.done, true);
  const sig = JSON.parse(readFileSync(join(d, 'locks-pending', 'wake.json'), 'utf8'));
  assert.equal(sig.proof, true); assert.equal(sig.hold_until_proof, true); assert.equal(sig.min_wake, '05:00');
  assert.ok(!existsSync(join(d, 'locks')));
  assert.equal((await w.newTask())[1].error, 'da_chung_minh');
});

test('nhiệm vụ và nhảy cách nhau quá 30 phút thì chưa tính', async () => {
  const { w, set } = fixture();
  const [, t] = await w.newTask();
  await w.verify(t.id, '46');
  set('2026-12-01T06:31:00+07:00');
  await w.jump({ seconds: 60, maxGapSec: 0 });
  assert.equal(w.proofDone('2026-12-01').done, false);
});

test('sai 3 lần thì hết lượt; quá 10 phút thì hết hạn', async () => {
  const { w, set } = fixture();
  const [, t] = await w.newTask();
  for (let i = 0; i < 3; i++) await w.verify(t.id, 'x');
  assert.equal((await w.verify(t.id, '46'))[0], 429);
  const [, t2] = await w.newTask();
  set('2026-12-01T06:10:01+07:00');
  assert.equal((await w.verify(t2.id, '46'))[0], 410);
});

test('MSSV chỉ vào bộ ngẫu nhiên khi đã lưu; so qua hàm kiểm, không lưu đáp án', async () => {
  const pick = (a, b) => b - 1; // chọn loại cuối
  const d = tmp();
  const w1 = openWake({ dataDir: d, now: () => T('2026-12-01T06:00:00+07:00'), mssv: { available: async () => false, check: async () => true }, rnd: pick, banRieng: () => true });
  assert.equal((await w1.newTask())[1].kind, 'truong');
  const w2 = openWake({ dataDir: tmp(), now: () => T('2026-12-01T06:00:00+07:00'), mssv: { available: async () => true, check: async s => s === '20990001' }, rnd: pick });
  const [, t] = await w2.newTask();
  assert.equal(t.kind, 'mssv');
  assert.equal((await w2.verify(t.id, '20990002'))[1].ok, false);
  assert.equal((await w2.verify(t.id, '20990001'))[1].ok, true);
});

test('vật: nhận khi nhãn đúng và độ tin ≥ 0.6', async () => {
  const pick = (a, b) => (b === 3 ? 1 : a); // loại "vat", vật đầu (Cup)
  const w = openWake({ dataDir: tmp(), now: () => T('2026-12-01T06:00:00+07:00'), mssv: { available: async () => false }, rnd: pick, banRieng: () => true });
  const [, t] = await w.newTask();
  assert.equal(t.kind, 'vat');
  assert.equal((await w.verify(t.id, { labels: [{ label: 'cup', conf: 0.5 }] }))[1].ok, false);
  assert.equal((await w.verify(t.id, { labels: [{ label: 'Cup', conf: 0.8 }] }))[1].ok, true);
});

// Các nhãn dưới đây chép từ 0-labels-en.txt của mô hình ML Kit image-labeling 17.0.9 (446 nhãn); nhãn ngoài bộ này không bao giờ khớp.
const MLKIT_SUBSET = new Set(['Cup', 'Shoe', 'Sneakers', 'Sink', 'Helmet', 'Bag', 'Handbag', 'Jacket', 'Outerwear', 'Umbrella', 'Chair', 'Desk', 'Computer']);
test('vật: mọi nhãn trong bảng là nhãn ML Kit, có tên tiếng Việt', () => {
  assert.ok(OBJECTS.length >= 6);
  for (const o of OBJECTS) { assert.ok(o.vi); assert.ok(o.labels.length > 0); for (const l of o.labels) assert.ok(MLKIT_SUBSET.has(l), l); }
});

test('vật: nhãn thay thế (Sneakers cho giày) cũng nhận, nhãn vật khác thì không', async () => {
  const shoe = OBJECTS.findIndex(o => o.labels.includes('Sneakers'));
  const pick = (a, b) => (b === 3 ? 1 : b === OBJECTS.length ? shoe : a);
  const w = openWake({ dataDir: tmp(), now: () => T('2026-12-01T06:00:00+07:00'), mssv: { available: async () => false }, rnd: pick, banRieng: () => true });
  const [, t] = await w.newTask();
  assert.match(t.prompt, /giày/);
  assert.equal((await w.verify(t.id, { labels: [{ label: 'Cup', conf: 0.9 }] }))[1].ok, false);
  assert.equal((await w.verify(t.id, { labels: [{ label: 'Person', conf: 0.9 }, { label: 'Sneakers', conf: 0.71 }] }))[1].ok, true);
});

test('sau 12:00 trạng thái nói về sáng mai; trước giờ đi ngủ là chua_ngu, không phải ngu', async () => {
  const { w, set } = fixture({ start: '2026-12-01T16:31:00+07:00' });
  let s = await w.state();
  assert.equal(s.window.date, '2026-12-02'); assert.equal(s.phase, 'chua_ngu');
  set('2026-12-01T21:59:59+07:00'); assert.equal((await w.state()).phase, 'chua_ngu');
  set('2026-12-01T22:00:00+07:00'); assert.equal((await w.state()).phase, 'ngu');
  set('2026-12-02T02:59:00+07:00'); assert.equal((await w.state()).phase, 'ngu');
  set('2026-12-02T11:59:00+07:00'); assert.equal((await w.state()).phase, 'goi_day');
});

test('giai đoạn: ban ngày trước giờ đi ngủ không bao giờ là ngu', () => {
  const w = wakeWindow('2026-12-02');
  for (const hm of ['12:00', '16:31', '20:00', '21:59']) assert.equal(phase(w, T(`2026-12-01T${hm}:00+07:00`), false), 'chua_ngu', hm);
  assert.equal(phase(w, T('2026-12-01T16:31:00+07:00'), true), 'xong');
});

const kindsSeen = async banRieng => {
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    const w = openWake({ dataDir: tmp(), now: () => T('2026-12-01T06:00:00+07:00'), mssv: { available: async () => false }, banRieng,
      rnd: (a, b) => a + (i % (b - a)) });
    seen.add((await w.newTask())[1].kind);
  }
  return seen;
};

test('bản publish (không có thư mục riêng tư): không bao giờ hỏi câu trường thành viên', async () => {
  const seen = await kindsSeen(() => false);
  assert.ok(!seen.has('truong')); assert.deepEqual([...seen].sort(), ['toan', 'vat']);
});

test('bản riêng (có thư mục riêng tư): có câu trường thành viên', async () => {
  assert.ok((await kindsSeen(() => true)).has('truong'));
});

test('cờ bản riêng đọc theo sự có mặt của thư mục, không phụ thuộc máy thật', () => {
  const d = tmp();
  assert.equal(isPrivateBuild(join(d, 'assets-private')), false);
  mkdirSync(join(d, 'assets-private'));
  assert.equal(isPrivateBuild(join(d, 'assets-private')), true);
});

test('route: GET trạng thái; POST lối máy bị chặn khi allowWrite từ chối', async () => {
  const d = tmp();
  const route = register({ dataDir: d, now: () => T('2026-12-01T06:00:00+07:00'), mssv: { available: async () => false }, signalEveryMs: 0 });
  const sent = [];
  const ctx = (remote, why = null) => ({ remote, send: (res, c, b) => sent.push([c, b]), readBody: async () => '{}', allowWrite: () => why });
  assert.equal(await route({ url: '/api/khac', method: 'GET' }, {}, ctx(true)), false);
  await route({ url: PATHS.state, method: 'GET' }, {}, ctx(true));
  assert.equal(sent.at(-1)[0], 200); assert.equal(sent.at(-1)[1].window.date, '2026-12-01');
  await route({ url: PATHS.task, method: 'POST' }, {}, ctx(false, 'origin'));
  assert.equal(sent.at(-1)[0], 403);
  await route({ url: PATHS.task, method: 'POST' }, {}, ctx(true));
  assert.equal(sent.at(-1)[0], 200);
});

// 2026-12-01 là thứ Ba (2). Khung mặc định ngủ 22:00: tối thiểu 03:00, tối đa 05:00 (T2–T6), 06:00 (T7/CN).
test('báo thức tuỳ chỉnh = giờ dậy tối đa (sớm hay muộn hơn gợi ý đều được); sớm hơn tối thiểu thì mở từ báo thức', () => {
  const w1 = wakeWindow('2026-12-01', { alarm: '04:30' });
  assert.deepEqual([w1.min_wake.slice(11, 16), w1.max_wake.slice(11, 16), w1.bao_thuc], ['04:30', '04:30', { gio: '04:30', kep: false }]);
  const w2 = wakeWindow('2026-12-01', { alarm: '02:30' });
  assert.deepEqual([w2.min_wake.slice(11, 16), w2.max_wake.slice(11, 16)], ['02:30', '02:30']);
  const w3 = wakeWindow('2026-12-01', { alarm: '07:30' });
  assert.deepEqual([w3.max_wake.slice(11, 16), w3.bao_thuc.kep], ['07:30', false]);
  assert.equal(alarmFor('2026-12-01', [{ gio: '04:40', thu: [2], bat: true }, { gio: '04:10', thu: [1, 2], bat: true }, { gio: '03:00', thu: [2], bat: false }]), '04:10');
  assert.equal(alarmFor('2026-12-01', [{ gio: '04:40', thu: [3], bat: true }]), null);
});

test('kiểm báo thức: khuôn + bản publish giữ ≥ 4 giờ ngủ; muộn hơn gợi ý không còn bị chặn ở bước kiểm', async () => {
  const win = async d => wakeWindow(d);
  const today = '2026-12-01';
  assert.equal((await checkAlarms([{ gio: '01:00', thu: [2], bat: true }], { win, today, priv: true }))[0], 200);
  assert.equal((await checkAlarms([{ gio: '07:30', thu: [2], bat: true }], { win, today, priv: true }))[0], 200);
  assert.equal((await checkAlarms([{ gio: '01:00', thu: [2], bat: true }], { win, today, priv: false }))[1].error, 'som_hon_khung_an_toan');
  assert.equal((await checkAlarms([{ gio: '07:00', thu: [2], bat: true }], { win, today, priv: false }))[0], 200);
  for (const bad of [[{ gio: '13:00', thu: [2], bat: true }], [{ gio: '04:00', thu: [7], bat: true }], [{ gio: '04:00', thu: [], bat: true }], [{ gio: '04:00', thu: [2] }], 'x',
    Array.from({ length: 11 }, () => ({ gio: '04:00', thu: [2], bat: true }))]) assert.equal((await checkAlarms(bad, { win, today, priv: true }))[0], 400, JSON.stringify(bad).slice(0, 40));
});

test('rào khung đêm: trong đêm chỉ đổi SỚM hơn (409); ngoài đêm đổi muộn được nhưng đêm đã bắt đầu giữ mốc sớm', async () => {
  const d = tmp();
  let t = '2026-11-30T23:00:00+07:00';
  const route = register({ dataDir: d, now: () => T(t), mssv: { available: async () => false }, signalEveryMs: 0 });
  const post = async list => { let out; await route({ method: 'POST', url: '/api/phone/wake/alarms' }, {}, { remote: true, send: (r, c, b) => { out = [c, b]; }, readBody: async () => JSON.stringify({ bao_thuc: list }), allowWrite: () => null }); return out; };
  const max = async () => { let out; await route({ method: 'GET', url: '/api/phone/wake' }, {}, { remote: true, send: (r, c, b) => { out = b; }, readBody: async () => '', allowWrite: () => null }); return out.window.max_wake.slice(11, 16); };
  // 23:00 (trong đêm): muộn hơn gợi ý 05:00 bị từ chối, sớm hơn thì nhận ngay
  const r1 = await post([{ gio: '07:30', thu: [2], bat: true }]);
  assert.deepEqual([r1[0], r1[1].error], [409, 'trong_khung_dem_chi_som_hon']);
  assert.equal((await post([{ gio: '04:30', thu: [2], bat: true }]))[0], 200);
  assert.equal(await max(), '04:30');
  // 06:30 sáng (ngoài khung đêm, đêm của sáng nay đã bắt đầu): đặt muộn 07:30 được lưu nhưng sáng nay vẫn 04:30
  t = '2026-12-01T06:30:00+07:00';
  assert.equal((await post([{ gio: '07:30', thu: [2], bat: true }]))[0], 200);
  assert.equal(await max(), '04:30');
  // tuần sau (đêm bắt đầu sau lúc đổi) thì áp 07:30
  t = '2026-12-07T20:00:00+07:00';
  assert.equal(await max(), '07:30');
});


test('báo thức tuỳ chỉnh: lưu + trạng thái dùng giờ của ngày đó; route máy cần allowWrite, lối điện thoại có đường phone', async () => {
  const d = tmp();
  const route = register({ dataDir: d, now: () => T('2026-11-30T20:00:00+07:00'), mssv: { available: async () => false }, signalEveryMs: 0 });
  route.wake && Object.assign(route, {});
  const call = async (method, url, { remote = false, body = '', why = null } = {}) => {
    let out; await route({ method, url }, {}, { remote, send: (r, c, b) => { out = [c, b]; }, readBody: async () => body, allowWrite: () => why });
    return out;
  };
  const body = JSON.stringify({ bao_thuc: [{ gio: '04:15', thu: [2], bat: true }] });
  assert.equal((await call('POST', '/api/wake/alarms', { body, why: 'origin' }))[0], 403);
  assert.equal((await call('POST', '/api/wake/alarms', { remote: true, body }))[0], 404);
  const [c, r] = await call('POST', '/api/phone/wake/alarms', { remote: true, body });
  assert.equal(c, 200, JSON.stringify(r));
  assert.equal((await call('GET', '/api/wake/alarms'))[1].bao_thuc[0].gio, '04:15');
  const s = (await call('GET', '/api/phone/wake'))[1];
  assert.deepEqual([s.window.date, s.window.max_wake.slice(11, 16), s.window.bao_thuc.gio], ['2026-12-01', '04:15', '04:15']);
});

test('lịch sáng gọi dậy: buổi TKB chỉ tính khi biết chắc tuần học theo eHUST (bẫy 28/11 MIL thứ Bảy hết đợt)', async () => {
  const { defaultMorning } = await import('./wake.mjs');
  const row = ['1', 'Môn giả\n100001 - XYZ1240 (TH)', 'Offline', '',
    'Sáng T7, Tuần: 11\n06:45 - 11:05\nSanA\nKỳ AB\nSáng T7, Tuần: 12\n06:45 - 11:05\nSanA\nKỳ AB\nSáng T6, Tuần: 13\n06:45 - 11:05\nSanA\nKỳ AB'];
  const mk = ehust => ({ readJson: k => k === 'school-latest' ? { tkb: { rows: [row] }, ...(ehust ? { ehust } : {}) } : null });
  const ev = async () => [
    { start: '2026-11-28T06:45:00+07:00', kind: 'hoc', source: 'truong', title: 'XYZ1240 (TH)' },
    { start: '2026-11-28T07:30:00+07:00', kind: 'thi', source: 'truong', title: 'Thi giả' },
  ];
  const evHoc = async () => [{ start: '2026-11-28T06:45:00+07:00', kind: 'hoc', source: 'truong', title: 'XYZ1240 (TH)' }];
  // chưa có mốc eHUST: không tính buổi TKB nào, kể cả bản dựng sẵn từ listEvents
  const m0 = await defaultMorning(mk(null), { listEvents: evHoc })('2026-11-28');
  assert.deepEqual(m0, []);
  const w0 = wakeWindow('2026-11-28', { bedHm: '22:00', morning: m0 });
  assert.equal(w0.ly_do, 'cuoi_tuan_khong_lich_sang');
  assert.equal(w0.max_wake.slice(11, 16), '08:00');
  // có mốc eHUST (tuần 1 = 31/08): 28/11 là tuần 13, thứ Bảy tuần 13 không có buổi
  const m1 = await defaultMorning(mk({ tuan_1: '2026-08-31' }), { listEvents: async () => [] })('2026-11-28');
  assert.deepEqual(m1, []);
  // 21/11 là tuần 12, thứ Bảy có buổi 06:45
  const m2 = await defaultMorning(mk({ tuan_1: '2026-08-31' }), { listEvents: async () => [] })('2026-11-21');
  assert.deepEqual(m2.map(x => x.start), ['06:45']);
  // lịch thi có ngày thật vẫn tính, buổi học dựng theo thứ thì bỏ
  const m3 = await defaultMorning(mk(null), { listEvents: ev })('2026-11-28');
  assert.deepEqual(m3.map(x => [x.start, x.kind]), [['07:30', 'thi']]);
});

test('chuông 28/11 (T7, không lịch sáng): im lặng tới hết 08:00, chỉ quá 08:00 mà chưa chứng minh mới to, một id mỗi ngày', () => {
  const w = wakeWindow('2026-11-28', { bedHm: '22:00', morning: [] });
  assert.equal(w.max_wake.slice(11, 16), '08:00');
  const at = h => bell(w, T('2026-11-28T' + h + ':00+07:00'), false);
  assert.deepEqual([at('03:00'), at('04:00'), at('06:00'), at('08:00')].map(b => b.chuong), ['im_lang', 'im_lang', 'im_lang', 'im_lang']);
  assert.deepEqual(at('08:05'), { chuong: 'to', chuong_id: '2026-11-28|qua_max' });
  assert.equal(bell(w, T('2026-11-28T08:05:00+07:00'), true).chuong, 'im_lang');
});


// Báo thức kiểu Samsung Clock (28/11 ~06:55). 2026-12-05 = T7, 2026-12-07 = T2.
const wakeAt = (d, now, morning = () => []) => openWake({ dataDir: d, now: () => T(now), mssv: { available: async () => false }, morningEvents: morning });
test('báo thức mặc định (chưa có tệp): T7 08:00, T2 07:00, ngày có lịch ĐÃ XÁC MINH 06:45 → 06:00; lịch chưa xác minh không tính', async () => {
  const d = tmp();
  const w = wakeAt(d, '2026-12-04T20:00:00+07:00');
  assert.equal((await w.wakeWindow('2026-12-05')).max_wake.slice(11, 16), '08:00');
  assert.equal((await w.wakeWindow('2026-12-07')).max_wake.slice(11, 16), '07:00');
  const sang = wakeAt(d, '2026-12-06T20:00:00+07:00', () => [{ start: '06:45', kind: 'hoc', title: 'XX1001', xac_minh: true }]);
  const w645 = await sang.wakeWindow('2026-12-07');
  assert.deepEqual([w645.max_wake.slice(11, 16), w645.bao_thuc.id, w645.bao_thuc.am.ten], ['06:00', 'mac-dinh-hen-som', 'Homecoming']);
  const chua = wakeAt(d, '2026-12-06T20:00:00+07:00', () => [{ start: '06:45', kind: 'hoc', title: 'XX1001', xac_minh: false }]);
  assert.equal((await chua.wakeWindow('2026-12-07')).max_wake.slice(11, 16), '07:00');
  const [, a] = await w.alarms();
  assert.deepEqual([a.mac_dinh, a.bao_thuc.map(x => [x.gio, x.lap.kieu])], [true, [['08:00', 'thu'], ['07:00', 'thu'], ['06:00', 'hen_som']]]);
  assert.deepEqual(a.bao_thuc[0].thu, [6, 0], 'thu khuôn cũ: T7, CN');
});

test('báo thức: một lần chỉ áp đúng ngày; hằng ngày; nhiều cái lấy sớm nhất; tắt thì bỏ; không cái nào áp → gợi ý', () => {
  const L = [{ id: 'a', gio: '06:20', bat: true, lap: { kieu: 'mot_lan', ngay: '2026-12-07' } }, { id: 'b', gio: '06:50', bat: true, lap: { kieu: 'hang_ngay' } },
    { id: 'c', gio: '05:00', bat: false, lap: { kieu: 'hang_ngay' } }];
  assert.equal(pickAlarm('2026-12-07', L).id, 'a');
  assert.equal(pickAlarm('2026-12-08', L).id, 'b');
  assert.equal(pickAlarm('2026-12-08', [L[2]]), null);
  assert.equal(pickAlarm('2026-12-08', [{ id: 'h', gio: '06:00', bat: true, lap: { kieu: 'hen_som' } }]), null, 'hen_som chỉ áp ngày có lịch sớm');
  assert.equal(pickAlarm('2026-12-08', [{ id: 'h', gio: '06:00', bat: true, lap: { kieu: 'hen_som' } }], { henSom: true }).id, 'h');
});

test('báo thức: hen_som muộn hơn 06:30 → 400 hen_som_qua_0630; khuôn sai 400; âm chỉ giữ tên + nguồn (không nhận URI)', async () => {
  const win = async x => wakeWindow(x), today = '2026-12-01';
  const r = await checkAlarms([{ id: 'h', gio: '06:45', bat: true, lap: { kieu: 'hen_som' } }], { win, today, priv: true });
  assert.deepEqual([r[0], r[1].error], [400, 'hen_som_qua_0630']);
  assert.equal((await checkAlarms([{ id: 'h', gio: '06:30', bat: true, lap: { kieu: 'hen_truoc_7h' } }], { win, today, priv: true }))[1][0].lap.kieu, 'hen_som');
  for (const bad of [{ gio: '07:00', bat: true, lap: { kieu: 'thu', thu: [0] } }, { gio: '07:00', bat: true, lap: { kieu: 'mot_lan' } }, { gio: '07:00', bat: true, lap: { kieu: 'tuan' } },
    { gio: '07:00', bat: true, lap: { kieu: 'hang_ngay' }, am: { nguon: 'web' } }, { id: '../x', gio: '07:00', bat: true, lap: { kieu: 'hang_ngay' } }])
    assert.equal((await checkAlarms([bad], { win, today, priv: true }))[0], 400, JSON.stringify(bad));
  assert.equal((await checkAlarms([{ id: 'a', gio: '07:00', bat: true, lap: { kieu: 'hang_ngay' } }, { id: 'a', gio: '06:00', bat: true, lap: { kieu: 'hang_ngay' } }], { win, today, priv: true }))[1].error, 'trung_id');
  const x = normAlarm({ id: 'a', gio: '07:00', bat: true, lap: { kieu: 'hang_ngay' }, am: { ten: 'Chim', nguon: 'tep', uri: 'content://x' } });
  assert.deepEqual(x.am, { ten: 'Chim', nguon: 'tep', bat: true });
  assert.equal(normAlarm({ gio: '07:00', bat: true, lap: { kieu: 'hang_ngay' }, am: { nguon: 'tat' } }).am.bat, false);
});

test('chuyển tệp v2 (thu 0 = CN … 6 = T7) sang khuôn mới không mất mốc, đúng thứ', async () => {
  const d = tmp();
  mkdirSync(join(d, 'wake'), { recursive: true });
  writeFileSync(join(d, 'wake', 'alarms.json'), JSON.stringify({ v: 2, bao_thuc: [{ gio: '06:40', thu: [0, 6], bat: true }, { gio: '06:10', thu: [1], bat: false }], truoc: [], luc: '2026-11-28T06:00:00+07:00' }));
  const w = wakeAt(d, '2026-12-04T20:00:00+07:00');
  const [, a] = await w.alarms();
  assert.deepEqual(a.bao_thuc.map(x => [x.gio, x.bat, x.lap.thu]), [['06:40', true, [6, 7]], ['06:10', false, [1]]]);
  assert.equal((await w.wakeWindow('2026-12-05')).max_wake.slice(11, 16), '06:40', 'T7');
  assert.equal((await w.wakeWindow('2026-12-07')).max_wake.slice(11, 16), '07:00', 'T2: mốc đã tắt → gợi ý');
});

test('rào khung đêm với khuôn mới: trong đêm muộn hơn → 409; ngoài đêm muộn hơn → 200 + ap_dung_tu; state có báo thức áp hôm nay', async () => {
  const d = tmp();
  let t = '2026-12-06T23:00:00+07:00';
  const route = register({ dataDir: d, now: () => T(t), mssv: { available: async () => false }, signalEveryMs: 0 });
  const call = async (method, url, body) => { let out; await route({ method, url }, {}, { remote: true, send: (r, c, b) => { out = [c, b]; }, readBody: async () => JSON.stringify(body ?? {}), allowWrite: () => null }); return out; };
  const L = g => ({ bao_thuc: [{ id: 'nt', gio: g, ten: 'Đi học', bat: true, lap: { kieu: 'thu', thu: [1, 2, 3, 4, 5] }, am: { ten: 'Homecoming', nguon: 'may' } }] });
  assert.equal((await call('POST', '/api/phone/wake/alarms', L('07:30')))[1].error, 'trong_khung_dem_chi_som_hon');
  assert.equal((await call('POST', '/api/phone/wake/alarms', L('06:40')))[0], 200);
  const s = (await call('GET', '/api/phone/wake'))[1];
  assert.deepEqual([s.window.max_wake.slice(11, 16), s.bao_thuc_hom_nay], ['06:40', { id: 'nt', ten: 'Đi học', am: { ten: 'Homecoming', nguon: 'may', bat: true }, gio: '06:40' }]);
  t = '2026-12-07T09:00:00+07:00';
  const r = await call('POST', '/api/phone/wake/alarms', L('07:30'));
  assert.deepEqual([r[0], r[1].ap_dung_tu], [200, '2026-12-07T22:00:00+07:00']);
});

test('lịch sáng không phải ca 6:45: chậm nhất = trước buổi đầu 1 tiếng, không muộn hơn 07:00 (T2–T6) / 08:00 (T7–CN)', () => {
  const mx = (d, st) => wakeWindow(d, { bedHm: '22:00', morning: [{ start: st, kind: 'hoc' }] }).max_wake.slice(11, 16);
  assert.equal(mx('2026-12-02', '06:46'), '05:46');
  assert.equal(mx('2026-12-02', '07:30'), '06:30');
  assert.equal(mx('2026-12-02', '08:25'), '07:00');
  assert.equal(mx('2026-12-06', '08:30'), '07:30');
  assert.equal(mx('2026-12-06', '09:20'), '08:00');
  assert.equal(wakeWindow('2026-12-02', { bedHm: '22:00', morning: [{ start: '07:30' }], alarm: '06:50' }).max_wake.slice(11, 16), '06:50', 'báo thức người dùng thay mặc định');
});
