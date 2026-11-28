// Bộ đọc trang trường qua DevTools GIẢ (không nối Chrome thật, dữ liệu mẫu tự bịa).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { runBrowserSync, SOURCES, js, isDue, pickTab } from './school-browser.mjs';
import { deadlines } from './phone-data.mjs';

const NOW = Date.parse('2026-11-25T19:00:00+07:00');
const SIS_HTML = '<table><tr><td>XX1234</td><td>Môn giả</td><td>700,000</td><td>3</td><td>1</td><td>2,100,000 đ</td><td>Chưa</td></tr></table>'
  + '<p>Học kỳ: 20261 Còn phải đóng: 2,100,000 đ</p>';
const OK = {
  state: { url: 'https://x/', ready: 'complete' },
  'qldt.detail': { url: 'https://qldt.hust.edu.vn/students/learn/timetable', bam: true },
  'qldt.rows': { url: 'https://qldt.hust.edu.vn/students/learn/timetable', n: 1, sem: '20261', heads: ['STT', 'Học phần', 'Hình thức', 'Điểm', 'Lịch học'],
    rows: [['1', '999001 - XX1234 (LT)', 'Trực tiếp', '', 'Sáng T4, Tuần: 2-9\n10:10 - 11:45\nD9-101']] },
  'qldt.api': { url: 'https://qldt.hust.edu.vn/', status: 200, sem: '20261' },
  'sis.tuition': { url: 'https://ctt-sis.hust.edu.vn/Students/CheckTuition.aspx', html: SIS_HTML },
  'ctsv.api': { url: 'https://ctsv.hust.edu.vn/', pub: { list: [{ AId: 7, AName: 'Hoạt động giả', Deadline: '2026-11-27T17:00:00' }] },
    sch: { list: [{ DocumentId: 3, Title: 'Học bổng giả', Deadline: '2026-11-30T23:00:00', Expired: false }] }, mine: { list: [] } },
  'teams.cards': { url: 'https://teams.cloud.microsoft/', nhom: [{ id: '19:gia@thread.tacv2', ten: 'Lớp giả' }] },
  'outlook.list': { url: 'https://outlook.cloud.microsoft/mail/inbox', n: 1, empty: false, thu: [{ nguoi_gui: 'Phòng giả', tieu_de: 'Thư giả', ngay: 'Tue 11/24', chua_doc: true }] },
  'mooc.api': { url: 'https://soict.daotao.ai/dashboard', courses: { 'course-v1:GIA+X1+2026': { name: 'Khoá giả', items: [
    { name: 'Bài tuần 9', due: '2026-11-28T16:59:00Z', url: 'https://soict.daotao.ai/b9', earned: 0, possible: 10 }] } } },
  'hustack.dom': { url: 'https://hustack.soict.ai/', heads: ['Bài'], rows: [['Bài giả']] },
  'fami.api': { url: 'https://fami.hust.edu.vn/sohoa/phong-hoc', lops: [{ id: 1, ma: '1', ma_hp: 'XX1111', ten_hp: 'Môn giả', chuongs: [] }],
    exams: [{ ma_hp: 'XX1111', ten_hp: 'Môn giả', ngay: '2026-12-01', kip: '8h', phong: 'D9-101' }] },
};

function fakeCdp(answers = OK, { hosts = ['ctt-sis.hust.edu.vn', 'ctsv.hust.edu.vn', 'teams.cloud.microsoft', 'soict.daotao.ai', 'hustack.soict.ai'] } = {}) {
  const log = { opened: [], closed: [], evals: [] };
  let n = 0;
  const cdp = {
    pages: async () => hosts.map((h, i) => ({ targetId: `t${i}`, url: `https://${h}/`, type: 'page' })),
    evaluate: async (id, expr) => {
      const mark = expr.match(/^\/\*uc:([\w.]+)\*\//)?.[1];
      log.evals.push(mark);
      const v = answers[mark];
      if (v instanceof Error) throw v;
      return structuredClone(v);
    },
    open: async url => { log.opened.push(url); return `own${++n}`; },
    closeTab: async id => { log.closed.push(id); },
    close: () => { log.closedWs = true; },
  };
  return { cdp, log };
}

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-sb-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return openStore(dir);
}
const opt = { sleepFn: async () => {} };

test('school-browser: đủ 7 nguồn thành công, ghi school-latest đúng khoá cũ + khoá mới, đóng mọi cửa sổ tự mở', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp();
  const last = await runBrowserSync({ store, now: () => NOW, connect: async () => cdp, opt });
  assert.deepEqual(Object.fromEntries(Object.entries(last.nguon).map(([k, v]) => [k, [v.trang_thai, v.so_muc]])),
    { qldt: ['ok', 1], sis: ['ok', 1], ctsv: ['ok', 2], teams: ['ok', 1], outlook: ['ok', 1], mooc: ['ok', 1], hustack: ['ok', 1], fami: ['ok', 2] });
  const L = store.readJson('school-latest');
  assert.equal(L.tkb.rows[0][1], '999001 - XX1234 (LT)');
  assert.equal(L.sis_tuition.con_phai_dong, 2100000);
  assert.equal(L.ctsv.open[0].name, 'Hoạt động giả');
  assert.equal(L.ctsv.scholarships[0].name, 'Học bổng giả');
  assert.deepEqual([L.teams.nhom.length, L.outlook.thu.length, L.hustack.rows.length], [1, 1, 1]);
  assert.deepEqual(log.opened, [SOURCES.qldt.home, SOURCES.outlook.home, SOURCES.hustack.home, SOURCES.fami.home]);
  assert.deepEqual(log.closed.sort(), ['own1', 'own2', 'own3', 'own4']);
  assert.equal(store.readJson('thong-bao').items.filter(i => i.nguon === 'fami').length, 1);
  assert.ok(log.closedWs);
  const han = deadlines(store, NOW).map(x => x.nguon);
  assert.ok(han.includes('mooc') && han.includes('ctsv') && han.includes('hoc_bong'));
});

test('school-browser: mất phiên → can_dang_nhap_lai, nguồn lỗi giữ dữ liệu cũ, không mở trang đăng nhập', async t => {
  const store = setup(t);
  await runBrowserSync({ store, now: () => NOW, connect: async () => fakeCdp().cdp, opt });
  const bad = { ...OK,
    'mooc.api': { url: 'https://soict.daotao.ai/login', relogin: true },
    'teams.cards': { url: 'https://login.microsoftonline.com/common/oauth2', nhom: [] },
    'ctsv.api': { url: 'https://ctsv.hust.edu.vn/', pub: { err: 'hết phiên', code: 105 }, sch: { err: 'x', code: 105 }, mine: { err: 'x', code: 105 } },
    'hustack.dom': new Error('tab sập'), 'fami.api': { url: 'https://fami.hust.edu.vn/sohoa/login', relogin: true } };
  const last = await runBrowserSync({ store, now: () => NOW + 3 * 3600e3, connect: async () => fakeCdp(bad).cdp, opt });
  assert.deepEqual(['mooc', 'teams', 'ctsv', 'hustack'].map(k => last.nguon[k].trang_thai), ['can_dang_nhap_lai', 'can_dang_nhap_lai', 'can_dang_nhap_lai', 'loi']);
  assert.deepEqual(last.can_dang_nhap_lai.sort(), ['ctsv', 'fami', 'mooc', 'teams']);
  assert.equal(last.nguon.qldt.trang_thai, 'ok');
  const L = store.readJson('school-latest');
  assert.equal(L.ctsv.open[0].name, 'Hoạt động giả', 'giữ dữ liệu iCTSV cũ');
  assert.equal(Object.keys(L.mooc.courses).length, 1);
});

test('school-browser: theo nhịp từng nguồn — chạy lại ngay thì không gọi trang nào; force / only chạy đúng nguồn', async t => {
  const store = setup(t);
  await runBrowserSync({ store, now: () => NOW, connect: async () => fakeCdp().cdp, opt });
  const f2 = fakeCdp();
  const l2 = await runBrowserSync({ store, now: () => NOW + 60e3, connect: async () => f2.cdp, opt });
  assert.deepEqual([l2.chay, f2.log.evals.length], [[], 0]);
  const f3 = fakeCdp();
  const l3 = await runBrowserSync({ store, now: () => NOW + 11 * 60e3, connect: async () => f3.cdp, opt });
  assert.deepEqual(l3.chay, ['outlook']);
  const f4 = fakeCdp();
  const l4 = await runBrowserSync({ store, now: () => NOW + 12 * 60e3, connect: async () => f4.cdp, opt, only: ['sis'], force: true });
  assert.deepEqual(l4.chay, ['sis']);
  assert.ok(Object.values(SOURCES).every(s => s.everyMin >= 5));
});

test('school-browser: không nối được Chrome → mọi nguồn tới nhịp là lỗi, không đè school-latest', async t => {
  const store = setup(t);
  store.writeJson('school-latest', { cu: true });
  const last = await runBrowserSync({ store, now: () => NOW, connect: async () => { throw new Error('ECONNREFUSED'); }, opt });
  assert.ok(Object.values(last.nguon).every(v => v.trang_thai === 'loi'));
  assert.deepEqual(store.readJson('school-latest'), { cu: true });
});

test('school-browser: nguồn chưa có tab thì mở tab đúng trang gốc rồi đóng', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp(OK, { hosts: [] });
  const last = await runBrowserSync({ store, now: () => NOW, connect: async () => cdp, opt, only: ['mooc', 'hustack'] });
  assert.deepEqual([last.nguon.mooc.trang_thai, last.nguon.hustack.trang_thai], ['ok', 'ok']);
  assert.deepEqual(log.opened, [SOURCES.mooc.home, SOURCES.hustack.home]);
  assert.equal(log.closed.length, 2);
});

test('school-browser: biểu thức gửi vào tab có dấu nguồn và tham số JSON', () => {
  assert.equal(js('a.b', () => 1), '/*uc:a.b*/(() => 1)()');
  assert.equal(js('a', x => x, { k: 1 }), '/*uc:a*/(x => x)({"k":1})');
});

test('school-browser: tab bị Chrome bỏ (evaluate treo) → Page.reload rồi đọc; chết hẳn → thay tab mới và giữ lại', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp();
  const dead = new Set(['t0', 't1']), reloaded = [];   // t0 = SIS: sống lại sau reload; t1 = CTSV: chết hẳn
  const ev = cdp.evaluate;
  cdp.evaluate = async (id, expr, o) => {
    if (dead.has(id)) throw new Error('DevTools quá giờ: Runtime.evaluate');
    return ev(id, expr, o);
  };
  cdp.reload = async id => { reloaded.push(id); if (id === 't0') dead.delete(id); };
  const last = await runBrowserSync({ store, now: () => NOW, connect: async () => cdp, only: ['sis', 'ctsv'], opt });
  assert.deepEqual([last.nguon.sis.trang_thai, last.nguon.ctsv.trang_thai], ['ok', 'ok']);
  assert.deepEqual(reloaded, ['t0', 't1']);
  assert.deepEqual(log.opened, [SOURCES.ctsv.home]);
  assert.ok(log.closed.includes('t1') && !log.closed.includes('own1'), 'tab chết bị đóng, tab thay thế được giữ');
});

test('school-browser: qldt về trang chủ có nút "ĐĂNG NHẬP" (API student.hust vẫn 200) → can_dang_nhap_lai, không phải "không thấy bảng"', async t => {
  const store = setup(t);
  const { cdp } = fakeCdp({ ...OK, 'qldt.detail': { url: 'https://qldt.hust.edu.vn/', bam: false, relogin: true } });
  const last = await runBrowserSync({ store, now: () => NOW, connect: async () => cdp, only: ['qldt'], opt });
  assert.equal(last.nguon.qldt.trang_thai, 'can_dang_nhap_lai');
});

test('school-browser: isDue — ok theo nhịp; mất phiên / lỗi thử lại theo retryMin; đọc ngay khi bộ dò thấy đã đăng nhập lại', () => {
  const S = { everyMin: 60 }, at = '2026-11-27T04:17:00Z', T = Date.parse(at), m = 60e3;
  assert.equal(isDue(null, null, S, T), true);
  assert.equal(isDue({ trang_thai: 'ok', thu_luc: at }, null, S, T + 30 * m, 10), false);
  assert.equal(isDue({ trang_thai: 'ok', thu_luc: at }, null, S, T + 60 * m, 10), true);
  const bad = { trang_thai: 'can_dang_nhap_lai', thu_luc: at };
  assert.equal(isDue(bad, null, S, T + 5 * m, 10), false);
  assert.equal(isDue(bad, null, S, T + 10 * m, 10), true);
  assert.equal(isDue(bad, { trang_thai: 'bi_dang_xuat', luc: '2026-11-27T04:20:00Z' }, S, T + 4 * m, 10), false);
  assert.equal(isDue(bad, { trang_thai: 'dang_nhap', luc: '2026-11-27T04:20:00Z' }, S, T + 4 * m, 10), true);
  assert.equal(isDue(bad, { trang_thai: 'dang_nhap', luc: '2026-11-27T04:10:00Z' }, S, T + 4 * m, 10), false);
  assert.equal(isDue({ trang_thai: 'loi', thu_luc: at }, null, S, T + 20 * m, 20), true);
  assert.equal(isDue({ trang_thai: 'loi', thu_luc: at }, null, S, T + 1 * m, 1), false);
});

test('school-browser: pickTab bỏ tab đang đứng ở trang đăng nhập khi miền còn tab khác', () => {
  const tabs = [{ targetId: 'a', url: 'https://ctt-sis.hust.edu.vn/Account/Login.aspx' }, { targetId: 'b', url: 'https://ctt-sis.hust.edu.vn/Students/CheckTuition.aspx' },
    { targetId: 'c', url: 'https://ctsv.hust.edu.vn/' }];
  assert.equal(pickTab(tabs, 'ctt-sis.hust.edu.vn').targetId, 'b');
  assert.equal(pickTab(tabs.slice(0, 1), 'ctt-sis.hust.edu.vn').targetId, 'a');
  assert.equal(pickTab(tabs, 'qldt.hust.edu.vn'), undefined);
});

test('school-browser: SIS mất phiên tự phục hồi — bộ dò thấy đã đăng nhập lại thì lượt kế đọc lại, xoá cờ, sis_tuition mới', async t => {
  const store = setup(t);
  const relog = { ...OK, 'sis.tuition': { url: 'https://ctt-sis.hust.edu.vn/Account/Login.aspx', html: '' } };
  const l1 = await runBrowserSync({ store, now: () => NOW, connect: async () => fakeCdp(relog).cdp, opt });
  assert.equal(l1.nguon.sis.trang_thai, 'can_dang_nhap_lai');
  const f2 = fakeCdp();
  const l2 = await runBrowserSync({ store, now: () => NOW + 5 * 60e3, connect: async () => f2.cdp, opt, retryMin: 10 });
  assert.ok(!l2.chay.includes('sis'));
  store.writeJson('school-login', { nguon: { sis: { trang_thai: 'dang_nhap', luc: new Date(NOW + 6 * 60e3).toISOString() } } });
  const l3 = await runBrowserSync({ store, now: () => NOW + 7 * 60e3, connect: async () => fakeCdp().cdp, opt, retryMin: 10 });
  assert.deepEqual(l3.chay, ['sis']);
  assert.equal(l3.nguon.sis.trang_thai, 'ok');
  assert.equal(l3.need_login, false);
  assert.equal(store.readJson('school-latest').sis_tuition.at, new Date(NOW + 7 * 60e3).toISOString());
});

test('school-browser: bộ đọc SIS dùng tab đã đăng nhập, không dùng tab Login.aspx', async t => {
  const store = setup(t);
  const { cdp, log } = fakeCdp();
  const used = [];
  cdp.pages = async () => [{ targetId: 'login', url: 'https://ctt-sis.hust.edu.vn/Account/Login.aspx', type: 'page' },
    { targetId: 'in', url: 'https://ctt-sis.hust.edu.vn/Students/CheckTuition.aspx', type: 'page' }];
  const ev = cdp.evaluate;
  cdp.evaluate = async (id, expr) => { used.push(id); return ev(id, expr); };
  const l = await runBrowserSync({ store, now: () => NOW, connect: async () => cdp, opt, only: ['sis'] });
  assert.equal(l.nguon.sis.trang_thai, 'ok');
  assert.ok(used.length && used.every(id => id === 'in'));
  assert.equal(log.opened.length, 0);
});

test('school-browser: ảnh bìa tải trong lượt đọc iCTSV (cùng phiên), gửi danh sách id đã có để bỏ qua; chỉ lưu ảnh thật ≤ 2 MB, không đưa vào school-latest', async t => {
  const store = setup(t);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 3]);
  const exprs = [];
  const { cdp } = fakeCdp({ ...OK, 'ctsv.api': { ...OK['ctsv.api'], anh_bia: [{ id: '7', b64: png.toString('base64') }, { id: '8', b64: Buffer.from('<html>').toString('base64') }] } });
  const ev = cdp.evaluate; cdp.evaluate = async (id, expr) => { exprs.push(expr); return ev(id, expr); };
  await runBrowserSync({ store, now: () => NOW, connect: async () => cdp, opt, only: ['ctsv'], force: true });
  const { readCover } = await import('./anh-bia.mjs');
  assert.equal(readCover(store, '7')[2], 'image/png');
  assert.equal(readCover(store, '8')[1].error, 'chua_tai');
  assert.ok(!JSON.stringify(store.readJson('school-latest')).includes('anh_bia'));
  const arg = exprs.find(e => e.startsWith('/*uc:ctsv.api*/'));
  assert.match(arg, /"skip":\[\],"max":6,"maxBytes":2097152/);
  exprs.length = 0;
  await runBrowserSync({ store, now: () => NOW, connect: async () => cdp, opt, only: ['ctsv'], force: true });
  assert.match(exprs.find(e => e.startsWith('/*uc:ctsv.api*/')), /"skip":\["7"\]/);
});
