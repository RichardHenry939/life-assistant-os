// CTSV phần thêm (ĐRL + đặt vé) qua DevTools GIẢ; dữ liệu mẫu tự bịa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { runBrowserSync } from './school-browser.mjs';
import { ctsvExtra, parseDrl, parseTickets, EVERY_MIN } from './school-ctsv-extra.mjs';

const NOW = Date.parse('2026-11-26T23:00:00+07:00');
const DRL_TEXT = 'CHẤM ĐIỂM\n Bảng điểm chi tiết (Tổng SV: 28 - GV: 0)\nChấm tự động\n Chấp hành nội quy giả (Tối đa: 25)\n15 đ\n Mục con giả (Tối đa: 6)\n6 đ\n';
const EVENTS = { RespCode: 0, Events: [
  { Id: 1, Title: 'Hoà nhạc giả', Location: 'Hội trường giả', StartTime: '2026-12-05T19:00:00', Capacity: 300, Registered: 120, IsOpen: true, MyTicket: null },
  { Id: 2, Title: 'Hội thảo giả', Location: 'Phòng giả', StartTime: '2026-12-02T08:00:00', Capacity: 50, Registered: 50, IsOpen: false,
    MyTicket: { SeatNo: 'A12', TicketCode: 'VEGIA', CheckedIn: false } },
  { Id: 3, Title: 'Đã đóng giả', StartTime: '2026-11-01T08:00:00', IsOpen: false, MyTicket: null }] };

const ANS = {
  'ctsvx.probe': { url: 'https://ctsv.hust.edu.vn/' },
  'ctsvx.drl': { url: 'https://ctsv.hust.edu.vn/cham-diem-ren-luyen', ready: 'complete', pass: false, text: DRL_TEXT },
  'ctsvx.vehook': { url: 'https://ctsv.hust.edu.vn/cham-diem-ren-luyen', bam: true },
  'ctsvx.ve': { url: 'https://ctsv.hust.edu.vn/dat-ve', cap: [JSON.stringify(EVENTS)], can365: false, rong: false, rows: [] },
};

function fake(answers = ANS) {
  const log = { opened: [], closed: [], evals: [] };
  let n = 0;
  const cdp = {
    pages: async () => [{ targetId: 'tab-ctsv', url: 'https://ctsv.hust.edu.vn/', type: 'page' }],
    evaluate: async (id, expr) => {
      const mark = expr.match(/^\/\*uc:([\w.]+)\*\//)?.[1] ?? 'raw';
      log.evals.push(mark);
      if (/Chấm tự động|Lưu lại|Đăng ký/.test(expr.replace(/\/\/.*$/gm, ''))) throw new Error('bấm nút ghi');
      const q = answers[mark], v = typeof q === 'function' ? q() : q;
      if (v instanceof Error) throw v;
      return structuredClone(v);
    },
    open: async url => { log.opened.push(url); return `own${++n}`; },
    closeTab: async id => { log.closed.push(id); },
    close: () => {},
  };
  return { cdp, log };
}
const opt = { sleepFn: async () => {} };
const fresh = () => ({ last: 0, data: null });

test('ctsv-extra: parseDrl đọc tổng SV/GV và từng mục; chữ lạ → null', () => {
  const d = parseDrl(DRL_TEXT);
  assert.deepEqual([d.sv, d.gv, d.toi_da, d.muc.length], [28, 0, 100, 2]);
  assert.deepEqual(d.muc[0], { ten: 'Chấp hành nội quy giả', toi_da: 25, diem: 15 });
  assert.equal(parseDrl('Tổng SV: 70 - GV: ').gv, null);
  assert.equal(parseDrl('trang khác'), null);
});

test('ctsv-extra: parseTickets lấy danh sách trong phản hồi, vé của tôi có ghế / mã', () => {
  const e = parseTickets(EVENTS);
  assert.equal(e.length, 3);
  assert.deepEqual([e[0].ten, e[0].dang_mo, e[0].cho, e[0].da_dang_ky, e[0].ve_cua_toi], ['Hoà nhạc giả', true, 300, 120, null]);
  assert.deepEqual(e[1].ve_cua_toi, { ghe: 'A12', ma: 'VEGIA', da_soat: false });
  assert.deepEqual(parseTickets(null), []);
});

test('ctsv-extra: đọc ĐRL + vé trong cửa sổ riêng, đóng cửa sổ, đẩy tin (sự kiện đang mở + vé của tôi)', async () => {
  const { cdp, log } = fake();
  const tin = [];
  const st = fresh();
  const r = await ctsvExtra(cdp, 'tab-ctsv', opt, tin, { now: () => NOW, state: st });
  assert.deepEqual([r.drl.trang_thai, r.drl.sv, r.ve.trang_thai, r.ve.nguon, r.ve.su_kien.length], ['ok', 28, 'ok', 'bknexus', 3]);
  assert.deepEqual(log.opened, ['https://ctsv.hust.edu.vn/cham-diem-ren-luyen']);
  assert.deepEqual(log.closed, ['own1']);
  assert.deepEqual(tin.map(x => x.tieu_de), ['Điểm rèn luyện đã lưu: SV 28/100', 'Mở đặt vé: Hoà nhạc giả', 'Bạn có vé: Hội thảo giả']);
  assert.match(tin[1].noi_dung, /còn 180\/300 chỗ/);
  assert.ok(!tin.some(x => /VEGIA/.test(JSON.stringify(x))), 'mã vé không vào thông báo');
});

test('ctsv-extra: chưa tới nhịp → trả bản cũ, không mở cửa sổ; tới nhịp → đọc lại', async () => {
  const st = fresh();
  await ctsvExtra(fake().cdp, 't', opt, [], { now: () => NOW, state: st });
  const f2 = fake();
  const r2 = await ctsvExtra(f2.cdp, 't', opt, [], { now: () => NOW + 30 * 60e3, state: st });
  assert.equal(r2.drl.sv, 28);
  assert.deepEqual([f2.log.opened.length, f2.log.evals.length], [0, 0]);
  const f3 = fake();
  await ctsvExtra(f3.cdp, 't', opt, [], { now: () => NOW + EVERY_MIN * 60e3, state: st });
  assert.equal(f3.log.opened.length, 1);
});

test('ctsv-extra: phiên iCTSV (không phải 365) → vé can_dang_nhap_365, ĐRL vẫn đọc', async () => {
  const { cdp } = fake({ ...ANS, 'ctsvx.ve': { url: 'https://ctsv.hust.edu.vn/dat-ve', cap: [], can365: true, rong: true, rows: [] } });
  const r = await ctsvExtra(cdp, 't', opt, [], { now: () => NOW, state: fresh() });
  assert.deepEqual([r.drl.trang_thai, r.ve.trang_thai, r.ve.su_kien.length], ['ok', 'can_dang_nhap_365', 0]);
});

test('ctsv-extra: không bấm được menu → chuyển trang thẳng; trang rỗng → ok 0 sự kiện', async () => {
  const { cdp, log } = fake({ ...ANS, 'ctsvx.vehook': { url: 'x', bam: false }, 'ctsvx.ve': { url: 'https://ctsv.hust.edu.vn/dat-ve', cap: [], can365: false, rong: true, rows: [] } });
  const r = await ctsvExtra(cdp, 't', opt, [], { now: () => NOW, state: fresh() });
  assert.ok(log.evals.includes('raw'));
  assert.deepEqual([r.ve.trang_thai, r.ve.nguon, r.ve.su_kien.length], ['ok', 'trang', 0]);
});

test('ctsv-extra: lượt lỗi giữ số đọc tốt lần trước, cửa sổ vẫn đóng; tab không trả lời → bỏ lượt', async () => {
  const st = fresh();
  await ctsvExtra(fake().cdp, 't', opt, [], { now: () => NOW, state: st });
  const bad = fake({ ...ANS, 'ctsvx.drl': { url: 'https://login.microsoftonline.com/', pass: true, text: '' }, 'ctsvx.vehook': new Error('tab sập'), 'ctsvx.ve': new Error('tab sập') });
  const r = await ctsvExtra(bad.cdp, 't', opt, [], { now: () => NOW + 2 * 3600e3, state: st });
  assert.deepEqual([r.drl.sv, typeof r.drl.loi_moi, r.ve.su_kien.length], [28, 'string', 3]);
  assert.deepEqual(bad.log.closed, ['own1']);
  const mute = fake({ ...ANS, 'ctsvx.probe': undefined });
  const r3 = await ctsvExtra(mute.cdp, 't', opt, [], { now: () => NOW, state: fresh() });
  assert.deepEqual([r3, mute.log.opened.length], [{}, 0]);
});

test('ctsv-extra: qua runBrowserSync — school-latest có ctsv.drl + ctsv.ve, khoá cũ còn nguyên, tin vào luồng thông báo', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'uc-cx-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir);
  const ans = { ...ANS, state: { url: 'https://x/', ready: 'complete' },
    'ctsv.api': { url: 'https://ctsv.hust.edu.vn/', pub: { list: [{ AId: 7, AName: 'Hoạt động giả', Deadline: '2026-11-27T17:00:00' }] }, sch: { list: [] }, mine: { list: [] } } };
  const last = await runBrowserSync({ store, now: () => NOW + 99 * 3600e3, connect: async () => fake(ans).cdp, opt, only: ['ctsv'], force: true });
  assert.equal(last.nguon.ctsv.trang_thai, 'ok');
  const L = store.readJson('school-latest');
  assert.equal(L.ctsv.open[0].name, 'Hoạt động giả');
  assert.deepEqual([L.ctsv.drl.sv, L.ctsv.ve.trang_thai, L.ctsv.ve.su_kien.length], [28, 'ok', 3]);
  const items = store.readJson('thong-bao').items.filter(i => i.nguon === 'ctsv').map(i => i.tieu_de);
  assert.ok(items.includes('Mở đặt vé: Hoà nhạc giả') && items.includes('Điểm rèn luyện đã lưu: SV 28/100'));
});

test('ctsv-extra: trang vẽ "Tổng SV: 0" trước khi tải bảng → chờ tới khi có mục mới tin', async () => {
  const seq = [{ url: 'https://ctsv.hust.edu.vn/cham-diem-ren-luyen', pass: false, text: 'Bảng điểm chi tiết (Tổng SV: 0 - GV: 0)\nChấm tự động' }];
  const { cdp } = fake({ ...ANS, 'ctsvx.drl': () => seq.shift() ?? ANS['ctsvx.drl'] });
  const r = await ctsvExtra(cdp, 't', opt, [], { now: () => NOW, state: fresh() });
  assert.equal(r.drl.sv, 28);
  const { cdp: c2 } = fake({ ...ANS, 'ctsvx.drl': { url: 'https://ctsv.hust.edu.vn/cham-diem-ren-luyen', pass: false, text: 'Tổng SV: 0 - GV: 0' } });
  assert.equal((await ctsvExtra(c2, 't', opt, [], { now: () => NOW, state: fresh() })).drl.trang_thai, 'loi');
});
