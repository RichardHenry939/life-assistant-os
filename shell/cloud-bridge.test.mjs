import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { verify, check, createBridge, register } from './cloud-bridge.mjs';

const KEY = 's'.repeat(43), PULL = 'p'.repeat(43), T0 = Date.parse('2026-11-27T10:00:00+07:00');
const sign = (p, k = KEY) => createHmac('sha256', k).update(p).digest('base64url');
const lenh = (o, k) => { const payload = JSON.stringify({ at: new Date(T0).toISOString(), ttl: 3600, args: {}, ...o }); return { payload, sig: sign(payload, k) }; };
const tmp = () => mkdtempSync(join(tmpdir(), 'uc-cau-'));

test('chữ ký: đúng khoá mới nhận, sửa một ký tự payload là hỏng', () => {
  const l = lenh({ id: 'a', cmd: 'xem_lich' });
  assert.ok(verify(l.payload, l.sig, KEY));
  assert.ok(!verify(l.payload.replace('xem_lich', 'xem_lichh'), l.sig, KEY));
  assert.ok(!verify(l.payload, l.sig, 'k'.repeat(43)));
  assert.ok(!verify(l.payload, undefined, KEY));
});

test('kiểm lệnh: ngoài danh sách cho phép, hết hạn, giờ tương lai đều bị từ chối', () => {
  assert.equal(check(lenh({ id: 'a', cmd: 'xoa_het' }), KEY, T0).loi, 'lệnh không có trong danh sách cho phép');
  assert.equal(check(lenh({ id: 'a', cmd: 'them_lich', ttl: 60 }), KEY, T0 + 61000).loi, 'lệnh hết hạn');
  assert.equal(check(lenh({ id: 'a', cmd: 'them_lich', at: new Date(T0 + 10 * 60000).toISOString() }), KEY, T0).loi, 'giờ lệnh sai');
  assert.equal(check(lenh({ id: 'a', cmd: 'them_lich' }, 'k'.repeat(43)), KEY, T0).loi, 'sai chữ ký');
  assert.deepEqual(check(lenh({ id: 'a', cmd: 'huy_lich', args: { id: 'ev_1', reason: 'x' } }), KEY, T0), { id: 'a', cmd: 'huy_lich', args: { id: 'ev_1', reason: 'x' } });
});

function fakeCloud(items) {
  const acks = [];
  const fetchImpl = async (url, o) => {
    assert.equal(o.headers['X-UC2-Bridge'], PULL);
    const body = JSON.parse(o.body);
    if (url.endsWith('/bridge/pull')) return { ok: true, json: async () => ({ lenh: items.splice(0) }) };
    acks.push(body); return { ok: true, json: async () => ({ ok: true }) };
  };
  return { fetchImpl, acks };
}

test('kéo → chạy đúng hàm → báo; gửi lại cùng lệnh không chạy lần hai; lệnh sai chữ ký bị bỏ, không báo', async () => {
  const dir = tmp(), goi = [];
  const mods = { now: () => T0, events: async () => ({
    addEvent: o => { goi.push(['them', o]); return { ok: true, event: { id: 'ev_x', title: o.title } }; },
    cancelEvent: (id, r, opt) => { goi.push(['huy', id, r, opt]); return { ok: false, code: 'khoa_30p', msg: 'Không huỷ được trong 30 phút cuối trước giờ hẹn.' }; },
    listEvents: () => [] }) };
  const l1 = lenh({ id: 'c1', cmd: 'them_lich', args: { title: 'Xem phim', start: '2026-11-27T19:30:00+07:00', place: { name: 'CGV' } } });
  const l2 = lenh({ id: 'c2', cmd: 'huy_lich', args: { id: 'ev_x', reason: 'bận', da_bao: 'chưa' } });
  const gia = lenh({ id: 'c3', cmd: 'them_lich' }, 'k'.repeat(43));
  const cloud = fakeCloud([l1, l2, gia]);
  const br = createBridge({ cfg: { base_url: 'https://uc-thu.example/', pull_key: PULL, sign_key: KEY }, dir, fetchImpl: cloud.fetchImpl, mods, now: () => T0 });
  assert.deepEqual(await br.tick(), { so_lenh: 2 });
  assert.deepEqual(goi[0], ['them', { title: 'Xem phim', start: '2026-11-27T19:30:00+07:00', place: { name: 'CGV' }, source: 'connector' }]);
  assert.deepEqual(goi[1], ['huy', 'ev_x', 'bận', { da_bao: 'chưa' }]);
  assert.deepEqual(cloud.acks[0], { id: 'c1', ok: true, ket_qua: { ok: true, event: { id: 'ev_x', title: 'Xem phim' } } });
  assert.equal(cloud.acks[1].ok, false, 'máy từ chối theo luật → ok:false');
  assert.match(cloud.acks[1].loi, /30 phút/);
  assert.equal(cloud.acks[1].ket_qua.code, 'khoa_30p');

  // máy chết trước khi báo → đám mây giao lại: báo lại kết quả cũ, không thêm lịch lần hai (sổ đã-chạy nằm trên đĩa)
  const cloud2 = fakeCloud([l1]);
  const br2 = createBridge({ cfg: { base_url: 'https://uc-thu.example', pull_key: PULL, sign_key: KEY }, dir, fetchImpl: cloud2.fetchImpl, mods, now: () => T0 });
  await br2.tick();
  assert.equal(goi.length, 2);
  assert.deepEqual(cloud2.acks[0], cloud.acks[0]);
  rmSync(dir, { recursive: true, force: true });
});

test('mô-đun thiếu hàm → báo lỗi chạy, không sập vòng kéo', async () => {
  const dir = tmp(), cloud = fakeCloud([lenh({ id: 'c9', cmd: 'xem_lich' })]);
  const br = createBridge({ cfg: { base_url: 'https://x', pull_key: PULL, sign_key: KEY }, dir, fetchImpl: cloud.fetchImpl, mods: { now: () => T0, events: async () => ({}) }, now: () => T0 });
  await br.tick();
  assert.equal(cloud.acks[0].ok, false);
  assert.match(cloud.acks[0].loi, /listEvents/);
  rmSync(dir, { recursive: true, force: true });
});

test('register: không có cấu hình hoặc enabled=false thì không chạy gì', () => {
  const dir = tmp();
  let hen = 0; const setTimer = () => { hen++; return null; };
  assert.equal(register({ dir, setTimer }).enabled, false);
  writeFileSync(join(dir, 'bridge.json'), JSON.stringify({ enabled: false, base_url: 'https://x', pull_key: PULL, sign_key: KEY }));
  assert.equal(register({ dir, setTimer }).enabled, false);
  writeFileSync(join(dir, 'bridge.json'), JSON.stringify({ enabled: true, base_url: 'https://x', pull_key: PULL, sign_key: KEY }));
  const r = register({ dir, setTimer });
  assert.equal(r.enabled, true); assert.equal(hen, 1);
  r.stop();
  rmSync(dir, { recursive: true, force: true });
});

// Giả lập trọn đường: connector gọi công cụ ghi trên đám mây → máy kéo qua HTTP giả → chạy freerevision.mjs THẬT trên thư mục tạm → kết quả về connector.
const CLOUD = 'D:/Tools/uc-cloud/functions/bridge.js';
test('trọn đường đám mây ↔ máy với freerevision.mjs thật', { skip: !existsSync(CLOUD) && 'không có uc-cloud' }, async () => {
  const req = createRequire(import.meta.url);
  const { createBridge: cloudBridge } = req(CLOUD), { memStore, fakeReq, fakeRes } = req('D:/Tools/uc-cloud/functions/test-memstore.js');
  const dataDir = tmp(), dir = join(dataDir, 'cloud-bridge');
  writeFileSync(join(dataDir, 'exams.json'), JSON.stringify({ items: [{ code: 'MI1111', name: 'Giải tích', start: '2026-12-05T07:00:00+07:00' }] }));
  let t = T0;
  const cloud = cloudBridge({ env: { BRIDGE_PULL_KEY: PULL, BRIDGE_SIGN_KEY: KEY }, store: memStore(), now: () => t, sleep: async ms => { t += ms; await may.tick(); } });
  const fetchImpl = async (url, o) => {
    const res = fakeRes();
    await cloud.handle(fakeReq({ method: 'POST', path: new URL(url).pathname, body: JSON.parse(o.body), headers: o.headers }), res);
    return { ok: res.code === 200, status: res.code, json: async () => res.body };
  };
  const { openFreeRevision } = await import('./freerevision.mjs');
  const fr = openFreeRevision({ dir: join(dataDir, 'freerevision'), dataDir, now: () => new Date(t) });
  const may = createBridge({ cfg: { base_url: 'https://uc-thu.example', pull_key: PULL, sign_key: KEY }, dir, fetchImpl, now: () => t,
    mods: { now: () => t, freerevision: async () => fr } });
  await may.tick();   // máy kéo lần đầu → đám mây biết máy đang bật
  const goi = a => cloud.callTool('uc_freerevision', a);
  let r = await goi({ buoc: 'mo_phien', session_id: 'phien-1', course: 'MI1111' });
  assert.equal(r.ok, true, JSON.stringify(r));
  r = await goi({ buoc: 'xin_tu_do', session_id: 'phien-1', quiz_id: 'q1' });
  assert.equal(r.ok, false, 'chưa đủ điều kiện thì máy từ chối');
  assert.ok(r.ket_qua.thieu.length >= 1);
  r = await goi({ buoc: 'trang_thai' });
  assert.equal(r.ok, true); assert.ok(r.ket_qua.sessions['phien-1']);
  assert.ok(readFileSync(join(dataDir, 'freerevision', 'nhat-ky.jsonl'), 'utf8').includes('"action":"free"'), 'máy ghi nhật ký lần bị từ chối');
  rmSync(dataDir, { recursive: true, force: true });
});

test('them_lich bằng câu thường đi qua events-classify + events.mjs thật (kho tạm)', async () => {
  const dir = tmp(), ev = await import('./events.mjs'), { openStore } = await import('./store.mjs');
  const now = Date.parse('2026-11-27T09:00:00+07:00');
  ev.configure({ store: openStore(dir), now: () => new Date(now) });
  const mods = { now: () => now, events: async () => ev, classify: () => import('./events-classify.mjs') };
  const cloud = fakeCloud([lenh({ id: 'e1', cmd: 'them_lich', at: new Date(now).toISOString(), args: { cau: 'xem phim CGV Times City với lớp 19h30 hôm nay' } }),
    lenh({ id: 'e2', cmd: 'them_lich', at: new Date(now).toISOString(), args: { cau: 'đi chơi' } })]);
  const br = createBridge({ cfg: { base_url: 'https://x', pull_key: PULL, sign_key: KEY }, dir: join(dir, 'cloud-bridge'), fetchImpl: cloud.fetchImpl, mods, now: () => now });
  await br.tick();
  const [a, b] = cloud.acks;
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(a.ket_qua.event.source, 'connector');
  assert.equal(a.ket_qua.event.start, '2026-11-27T19:30:00+07:00');
  assert.deepEqual(a.ket_qua.event.place, { name: 'CGV Times City' });
  assert.equal(b.ok, false, 'câu thiếu giờ → máy trả lại để hỏi');
  assert.equal(b.ket_qua.code, 'can_hoi');
  rmSync(dir, { recursive: true, force: true });
});
