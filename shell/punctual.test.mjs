import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { loadCore } from './phone-data.mjs';
import { DEFAULTS, readConfig, hasPlace, collectEvents, plan, decide, setHardLock, clearHardLock, createPunctual, makeNtfySender, register } from './punctual.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const MIN = 60e3;
const START = '2026-12-01T19:30:00+07:00', S = Date.parse(START);

function tmp(t) { const d = mkdtempSync(join(T, 'punctual-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; }

test('readConfig: thiếu tệp → mặc định TẮT; chỉ nhận enabled === true', t => {
  const d = tmp(t);
  assert.equal(readConfig(join(d, 'khong.json')).enabled, false);
  writeFileSync(join(d, 'a.json'), JSON.stringify({ enabled: 'true', lock_lead_min: -3, radius_m: 80 }));
  const c = readConfig(join(d, 'a.json'));
  assert.equal(c.enabled, false); assert.equal(c.lock_lead_min, 15); assert.equal(c.radius_m, 80);
  writeFileSync(join(d, 'b.json'), '{hỏng'); assert.deepEqual(readConfig(join(d, 'b.json')), { ...DEFAULTS });
});

test('hasPlace: tên rỗng / online / Teams không tính; toạ độ thì tính', () => {
  assert.equal(hasPlace(null), false); assert.equal(hasPlace({ name: '  ' }), false);
  assert.equal(hasPlace({ name: 'Online' }), false); assert.equal(hasPlace({ name: 'Học trực tuyến Teams' }), false);
  assert.equal(hasPlace({ name: 'D5-101' }), true); assert.equal(hasPlace({ name: '', lat: 21, lng: 105.8 }), true);
});

test('collectEvents: bỏ lịch huỷ, không địa điểm, quá xa; gộp trùng buổi học với sự kiện cùng giờ + chỗ', () => {
  const now = new Date(S - 3600e3);
  const events = [
    { id: 'e1', title: 'Phim', start: START, place: { name: 'CGV Times City' }, kind: 'hen' },
    { id: 'e2', title: 'Huỷ', start: START, place: { name: 'Quán' }, cancelled: { at: 'x', reason: 'y' } },
    { id: 'e3', title: 'Đọc sách', start: START, kind: 'ca_nhan' },
    { id: 'e4', title: 'Xa', start: '2026-12-20T08:00:00+07:00', place: { name: 'A' } },
    { id: 'e5', title: 'Học trùng', start: '2026-12-01T20:00:00+07:00', place: { name: 'D9-101' }, kind: 'hoc' },
  ];
  const classes = { buoi: [{ mon: 'XX9991', phong: 'd9-101', bat_dau: '2026-12-01T20:00:00+07:00', ket_thuc: '2026-12-01T21:30:00+07:00' },
    { mon: 'XX9992', phong: '', bat_dau: '2026-12-01T20:00:00+07:00', ket_thuc: '2026-12-01T21:00:00+07:00' }],
  thi: [{ code: 'XX9993', name: 'Thi giả', start: '2026-12-01T22:00:00+07:00', end: null, room: 'D3-201' }] };
  const r = collectEvents({ events, classes, now });
  assert.deepEqual(r.map(e => e.id), ['e1', 'e5', 'thi:XX9993:2026-12-01T22:00:00+07:00']);
  assert.equal(r[2].kind, 'thi');
});

test('plan: nhắc = hẹn − đường; khoá = nhắc − 15 phút; không giờ kết thúc → giữ tối đa 120 phút', () => {
  const p = plan({ start: START, travelS: 1200 });
  assert.equal(p.remindAt, S - 20 * MIN); assert.equal(p.lockAt, S - 35 * MIN); assert.equal(p.holdUntil, S + 120 * MIN);
  assert.equal(plan({ start: START, end: '2026-12-01T21:00:00+07:00', travelS: 0 }).holdUntil, S + 90 * MIN);
  assert.equal(plan({ start: START, end: START, travelS: 0 }).holdUntil, S + 120 * MIN, 'kết thúc ≤ bắt đầu → coi như không có');
});

test('decide: các mốc biên từng mili-giây', () => {
  const p = plan({ start: START, travelS: 1200 });
  const at = (nowMs, o = {}) => decide({ p, nowMs, moving: false, atPlace: false, locKnown: true, movedAt: null, ...o });
  assert.equal(at(p.lockAt - 1).phase, 'cho');
  assert.deepEqual(at(p.lockAt), { phase: 'khoa_truoc', lock: true, spam: false });
  assert.deepEqual(at(p.remindAt - 1), { phase: 'khoa_truoc', lock: true, spam: false });
  assert.deepEqual(at(p.remindAt), { phase: 'nhac', lock: true, spam: true });
  assert.deepEqual(at(p.remindAt, { moving: true }), { phase: 'tha_tam', lock: false, spam: false });
  assert.deepEqual(at(p.remindAt + MIN, { movedAt: 'x' }), { phase: 'nhac', lock: true, spam: false }, 'đã đi rồi dừng → khoá lại, hết spam');
  assert.deepEqual(at(S - 1, { atPlace: true }), { phase: 'da_toi', lock: false, spam: false });
  assert.deepEqual(at(S), { phase: 'giu_khoa', lock: true, spam: true }, 'tới giờ mà vẫn lệch → giữ');
  assert.equal(at(S, { atPlace: null }).phase, 'toi_gio', 'không phán được chỗ → tha khi tới giờ');
  assert.equal(at(S, { locKnown: false }).phase, 'toi_gio');
  assert.equal(at(S - 1, { locKnown: false, atPlace: null }).lock, true, 'trước giờ hẹn: không biết chỗ vẫn khoá');
  assert.equal(at(p.holdUntil - 1).lock, true);
  assert.deepEqual(at(p.holdUntil), { phase: 'het', lock: false, spam: false });
});

test('setHardLock / clearHardLock: ghi qua locks/hardlock.mjs đúng định dạng M09, until sai → lỗi', t => {
  const dir = join(tmp(t), 'locks'), f = join(dir, 'hardlock.json'), now = () => S;
  const v = setHardLock({ until: S + 3 * MIN, reason: 'dung_gio:e1' }, { dir, now });
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), v);
  assert.equal(v.on, true); assert.equal(v.until, '2026-12-01T19:33:00+07:00'); assert.equal(v.at, '2026-12-01T19:30:00+07:00');
  assert.deepEqual(v.allow, ['uc', 'moonlight', 'tailscale']);
  assert.throws(() => setHardLock({ until: 'xx' }, { dir, now }));
  const c = clearHardLock('da_toi:e1', { dir, now });
  assert.equal(c.on, false); assert.equal(c.until, null); assert.equal(JSON.parse(readFileSync(f, 'utf8')).reason, 'da_toi:e1');
});

// Bộ giả cho toàn vòng: đồng hồ, lịch, đường, vị trí, ntfy, khoá.
function rig(t, { enabled = true, travel = 1200, events = null, cfg = {} } = {}) {
  const d = tmp(t), store = openStore(d);
  const cfgFile = join(d, 'punctual.json');
  writeFileSync(cfgFile, JSON.stringify({ enabled, ...cfg }));
  const w = { now: S - 60 * MIN, moving: false, atPlace: false, loc: { lat: 21, lng: 105.8 }, travelCalls: 0, travelErr: false,
    events: events ?? [{ id: 'e1', title: 'Phim', start: START, end: '2026-12-01T21:30:00+07:00', place: { name: 'CGV Times City' }, kind: 'hen' }],
    sent: [], locks: [] };
  const deps = {
    listEvents: async () => w.events.filter(e => !e.cancelled),
    travelSeconds: async () => { w.travelCalls++; if (w.travelErr) throw new Error('mất mạng'); return { seconds: travel, src: 'google' }; },
    location: { latest: async () => w.loc && { ...w.loc, at: new Date(w.now).toISOString(), acc: 10 }, isMoving: async () => w.moving, isAt: async () => w.atPlace },
    send: async m => { w.sent.push(m); },
    lock: { set: a => w.locks.push({ set: a }), clear: r => w.locks.push({ clear: r }) },
  };
  const p = createPunctual({ store, deps, configFile: cfgFile, now: () => new Date(w.now) });
  return { w, p, store, cfgFile, at: async ms => { w.now = ms; return p.tick(); } };
}

test('cờ TẮT: không gọi bản đồ, không gửi, không khoá', async t => {
  const { w, at } = rig(t, { enabled: false });
  for (const m of [-60, -35, -20, 0]) assert.equal((await at(S + m * MIN)).status, 'tat');
  assert.equal(w.travelCalls, 0); assert.equal(w.sent.length, 0); assert.equal(w.locks.length, 0);
});

test('vòng đủ: chờ → khoá trước → spam mỗi phút → đi thì tha tạm → dừng thì khoá lại không spam → tới nơi gỡ', async t => {
  const { w, at, store } = rig(t);
  let r = await at(S - 60 * MIN);
  assert.equal(r.khoa, false); assert.equal(w.travelCalls, 1, 'tính đường ngay khi thấy lịch');
  await at(S - 35 * MIN - 1); assert.equal(w.locks.length, 0);
  r = await at(S - 35 * MIN);
  assert.equal(r.khoa, true); assert.equal(w.sent.length, 1); assert.match(w.sent[0].title, /^Laptop khoá/);
  const l0 = w.locks.at(-1).set;
  assert.equal(l0.until, S - 32 * MIN, 'hạn thuê 3 phút'); assert.equal(store.readJson('punctual-state').lock_until_event, '2026-12-01T21:30:00+07:00');
  assert.equal(l0.reason, 'dung_gio:e1');
  await at(S - 21 * MIN); assert.equal(w.sent.length, 1, 'trước mốc nhắc không spam');
  await at(S - 20 * MIN); await at(S - 19 * MIN);
  assert.equal(w.sent.filter(m => /^Đi ngay/.test(m.title)).length, 2);
  await at(S - 19 * MIN + 1000); assert.equal(w.sent.length, 3, 'cùng phút không gửi lặp');
  w.moving = true; await at(S - 18 * MIN);
  assert.deepEqual(w.locks.at(-1), { clear: 'tha_tam:e1' }); assert.equal(w.sent.length, 3);
  w.moving = false; await at(S - 10 * MIN);
  assert.ok(w.locks.at(-1).set, 'dừng lại chưa tới nơi → khoá lại'); assert.equal(w.sent.length, 3, 'đã bắt đầu đi → hết spam');
  w.atPlace = true; await at(S - 2 * MIN);
  assert.deepEqual(w.locks.at(-1), { clear: 'da_toi:e1' });
  const log = store.readJsonl('punctual-log');
  assert.deepEqual(log.map(x => x.khoa ?? x.mo), ['e1', 'tha_tam', 'e1', 'da_toi']);
  assert.equal(w.travelCalls, 1, 'trong khung khoá không tính lại đường');
});

test('tới giờ hẹn vẫn lệch chỗ → giữ khoá + spam; hết giờ kết thúc → gỡ', async t => {
  const { w, at } = rig(t);
  await at(S); assert.ok(w.locks.at(-1).set); assert.equal(w.sent.length, 1);
  await at(S + 60 * MIN); assert.ok(w.locks.at(-1).set);
  await at(Date.parse('2026-12-01T21:30:00+07:00')); assert.deepEqual(w.locks.at(-1), { clear: 'het:e1' });
});

test('tới giờ hẹn mà mất toạ độ → tha', async t => {
  const { w, at } = rig(t);
  await at(S - 5 * MIN); assert.ok(w.locks.at(-1).set);
  w.loc = null; await at(S); assert.deepEqual(w.locks.at(-1), { clear: 'toi_gio:e1' });
});

test('huỷ lịch giữa khung khoá → gỡ ngay', async t => {
  const { w, at } = rig(t);
  await at(S - 20 * MIN); assert.ok(w.locks.at(-1).set);
  w.events[0].cancelled = { at: 'x', reason: 'ốm' }; await at(S - 19 * MIN);
  assert.deepEqual(w.locks.at(-1), { clear: 'khong_con_lich' });
});

test('tắt cờ khi đang khoá → gỡ', async t => {
  const { w, at, cfgFile } = rig(t);
  await at(S - 20 * MIN); assert.ok(w.locks.at(-1).set);
  writeFileSync(cfgFile, JSON.stringify({ enabled: false }));
  assert.equal((await at(S - 19 * MIN)).status, 'tat'); assert.deepEqual(w.locks.at(-1), { clear: 'tat_co' });
});

test('bản đồ lỗi → dùng 30 phút mặc định', async t => {
  const { w, at } = rig(t);
  w.travelErr = true;
  await at(S - 45 * MIN - 1); assert.equal(w.locks.length, 0);
  await at(S - 45 * MIN); assert.ok(w.locks.at(-1).set, 'khoá = hẹn − 30 − 15');
});

test('hai lịch chồng khung: khoá báo hạn theo lịch kết thúc muộn nhất', async t => {
  const ev2 = { id: 'e2', title: 'Ăn', start: '2026-12-01T20:00:00+07:00', end: '2026-12-01T22:00:00+07:00', place: { name: 'Quán B' } };
  const { w, at, store } = rig(t, { events: [{ id: 'e1', title: 'Phim', start: START, end: '2026-12-01T21:00:00+07:00', place: { name: 'A' } }, ev2] });
  await at(S - 2 * MIN);
  assert.ok(w.locks.at(-1).set); assert.equal(store.readJson('punctual-state').lock_until_event, '2026-12-01T22:00:00+07:00');
  w.atPlace = true; await at(S - MIN);
  assert.ok(w.locks.at(-1).clear, 'giả lập isAt đúng cho mọi chỗ → gỡ');
});

test('tính đường ngay khi thấy lịch xa; chỉ tính lại khi còn ≤ 3 giờ, mỗi 30 phút, chưa vào khung khoá', async t => {
  const { w, at, store } = rig(t);
  await at(S - 3 * 24 * 3600e3); assert.equal(w.travelCalls, 1);
  const pl = store.readJson('punctual-state').plans['e1|' + START];
  assert.equal(pl.nhac_luc, '2026-12-01T19:10:00+07:00'); assert.equal(pl.khoa_luc, '2026-12-01T18:55:00+07:00'); assert.equal(pl.di_phut, 20);
  await at(S - 4 * 3600e3); assert.equal(w.travelCalls, 1, 'còn > 3 giờ → không tính lại');
  await at(S - 180 * MIN); assert.equal(w.travelCalls, 2);
  await at(S - 160 * MIN); assert.equal(w.travelCalls, 2);
  await at(S - 150 * MIN); assert.equal(w.travelCalls, 3);
});

test('makeNtfySender: chưa có kênh → lỗi; có kênh → POST đúng topic', async t => {
  const d = tmp(t), f = join(d, 'ntfy.json'), calls = [];
  const fetch = async (url, o) => { calls.push({ url, body: JSON.parse(o.body) }); return { ok: true }; };
  await assert.rejects(makeNtfySender({ topicFile: f, fetch })({ title: 'x' }));
  writeFileSync(f, JSON.stringify({ topic: 'uc2-kenh-gia-test-1234' }));
  await makeNtfySender({ topicFile: f, fetch })({ title: 'Đi ngay', priority: 5 });
  assert.equal(calls[0].url, 'https://ntfy.sh'); assert.equal(calls[0].body.topic, 'uc2-kenh-gia-test-1234'); assert.equal(calls[0].body.priority, 5);
});

test('register: thêm việc dung_gio 1 phút; cờ mặc định tắt → không ghi tệp khoá', async t => {
  const d = tmp(t), store = openStore(d), added = [];
  const scheduler = { add: (name, o) => { added.push({ name, ...o }); return scheduler; } };
  const core = await loadCore();
  const p = await register({ scheduler, store, core: async () => core });
  assert.equal(added[0].name, 'dung_gio'); assert.equal(added[0].everyMs, MIN);
  assert.equal((await added[0].run()).status, 'tat');
  assert.equal(existsSync(join(d, 'locks', 'hardlock.json')), false);
  assert.ok(p.tick);
});

test('đúng giờ bỏ qua buổi chưa xác minh tuần (dựng theo thứ khi chưa có mốc eHUST)', async () => {
  const { collectEvents } = await import('./punctual.mjs');
  const now = new Date('2026-11-28T05:00:00+07:00');
  const out = collectEvents({ now, events: [
    { id: 'a', start: '2026-11-28T06:45:00+07:00', place: { name: 'SanB13' }, kind: 'hoc', source: 'truong', tuan_xac_minh: false },
    { id: 'b', start: '2026-11-28T07:30:00+07:00', place: { name: 'D9-101' }, kind: 'hen' } ],
    classes: { buoi: [{ mon: 'XYZ', bat_dau: '2026-11-28T08:00:00+07:00', ket_thuc: '2026-11-28T09:00:00+07:00', phong: 'D3', tuan_xac_minh: false }] } });
  assert.deepEqual(out.map(e => e.id), ['b']);
});
