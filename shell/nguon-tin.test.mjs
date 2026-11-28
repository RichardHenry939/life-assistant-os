// Danh sách nguồn tin (thêm/bỏ/chặn miền xấu), bóc chung, luồng thông báo bỏ trùng. Dữ liệu mẫu tự bịa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { parseSource, openSettings, readList, activeSources, createNguonTinApi, createNguonTinRuntime, MAC_DINH } from './nguon-tin.mjs';
import { mergeFeed, feedEvents, pickNews, looseDate, forgetSource } from './notify-feed.mjs';
import { runBrowserSync, SOURCES } from './school-browser.mjs';

function tmp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-nt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('nguon-tin: chỉ nhận https + tên miền công khai; chặn localhost, IP, miền nội bộ, cổng riêng', () => {
  for (const bad of ['http://example.org', 'https://localhost', 'https://127.0.0.1/', 'https://10.0.0.5', 'https://[::1]/', 'https://0x7f.1',
    'https://router.local', 'https://a.internal', 'https://example.org:8443', 'https://u:p@example.org', 'ftp://example.org', 'https://intranet', '', 'javascript:alert(1)', 'https://ex ample.org'])
    assert.equal(parseSource(bad)[0], false, bad);
  assert.deepEqual(parseSource('example.org'), [true, { host: 'example.org', home: 'https://example.org/' }]);
  assert.deepEqual(parseSource('https://Fami.HUST.edu.vn/sohoa'), [true, { host: 'fami.hust.edu.vn', home: 'https://fami.hust.edu.vn/sohoa' }]);
});

test('nguon-tin: lần đầu điền sẵn kiểm kê; thêm / trùng / bỏ; bỏ miền thì bộ đọc không đọc miền đó nữa', async t => {
  const dir = tmp(t);
  const settings = openSettings(dir);
  assert.equal(readList(settings).length, MAC_DINH.length);
  assert.ok(existsSync(join(dir, 'settings', 'nguon-tin.json')));
  const api = createNguonTinApi({ settings });
  assert.equal(api.add({ url: 'https://example.org', chu_de: 'Thử' })[0], 201);
  assert.equal(api.add({ url: 'example.org', chu_de: 'Thử' })[0], 409);
  assert.equal(api.add({ url: 'https://127.0.0.1', chu_de: 'x' })[0], 400);
  assert.equal(api.add({ url: 'https://example.net', chu_de: '' })[0], 400);
  const [, g] = api.get();
  const ex = g.nguon.find(n => n.host === 'example.org');
  assert.deepEqual([ex.bo_doc, g.nguon.find(n => n.host === 'fami.hust.edu.vn').bo_doc], ['chung', 'rieng']);
  const act = activeSources(readList(settings));
  assert.ok(act['example.org'].generic && act.fami === SOURCES.fami);
  assert.equal(api.remove({ host: 'example.org' })[0], 200);
  assert.equal(api.remove({ host: 'example.org' })[0], 404);
  assert.equal(activeSources(readList(settings))['example.org'], undefined);
  assert.equal(api.remove({ host: 'hustack.soict.ai' })[0], 409, 'nguồn gốc không xoá được');
  assert.equal(api.update({ host: 'hustack.soict.ai', bat: false })[0], 200);
  assert.equal(activeSources(readList(settings)).hustack, undefined);
});

test('nguon-tin: sửa bật/tắt, chu kỳ, địa chỉ có kiểm; bộ đọc nhận ngay; hoàn tác từng bước', t => {
  const settings = openSettings(tmp(t));
  const api = createNguonTinApi({ settings });
  assert.equal(api.update({ host: 'khong.co', bat: false })[0], 404);
  assert.equal(api.update({ host: 'fami.hust.edu.vn' })[0], 400);
  for (const v of [4, 1441, 30.5, '30']) assert.equal(api.update({ host: 'fami.hust.edu.vn', chu_ky_phut: v })[0], 400, String(v));
  assert.equal(api.update({ host: 'fami.hust.edu.vn', bat: 'co' })[0], 400);
  assert.equal(api.update({ host: 'fami.hust.edu.vn', home: 'http://fami.hust.edu.vn/x' })[0], 400, 'chỉ https');
  assert.equal(api.update({ host: 'fami.hust.edu.vn', home: 'https://example.org/x' })[0], 400, 'khác tên miền');
  assert.equal(api.update({ host: 'fami.hust.edu.vn', mac_dinh: false })[0], 400, 'trường không cho sửa');
  assert.equal(api.update({ host: 'fami.hust.edu.vn', chu_ky_phut: 120, home: 'https://fami.hust.edu.vn/khac' })[0], 200);
  let a = activeSources(readList(settings)).fami;
  assert.deepEqual([a.everyMin, a.home, a.own], [120, 'https://fami.hust.edu.vn/khac', SOURCES.fami.own]);
  assert.equal(SOURCES.fami.everyMin, 30, 'không sửa bảng mặc định của bộ đọc');
  assert.equal(api.update({ host: 'fami.hust.edu.vn', bat: false })[0], 200);
  assert.equal(activeSources(readList(settings)).fami, undefined);
  assert.equal(api.undo()[0], 200);
  assert.equal(activeSources(readList(settings)).fami.everyMin, 120);
  assert.equal(api.undo()[0], 200);
  assert.equal(activeSources(readList(settings)).fami, SOURCES.fami);
  assert.equal(api.undo()[0], 404);
  assert.equal(api.add({ url: 'https://example.org', chu_de: 'Thử' })[0], 201);
  assert.equal(api.update({ host: 'example.org', chu_ky_phut: 60 })[0], 200);
  assert.equal(activeSources(readList(settings))['example.org'].everyMin, 60);
});

test('nguon-tin: bóc chung giữ dòng có ngày, bỏ trùng chữ / link, bỏ dòng cha chứa dòng con', () => {
  const r = pickNews([
    { text: 'Trang chủ', href: 'https://x.vn/' },
    { text: 'Thông báo lịch nghỉ Tết 20/01/2027', href: 'https://x.vn/a' },
    { text: 'Thông báo lịch nghỉ Tết 20/01/2027', href: 'https://x.vn/a' },
    { text: 'Tin A: Thông báo lịch nghỉ Tết 20/01/2027 Xem thêm', href: 'https://x.vn/a' },
    { text: '2026-11-20 Kế hoạch học tập kỳ 2', href: 'http://x.vn/b' },
    { text: 'Ngày sai 45/13/2026 abcdef', href: '' },
  ]);
  assert.deepEqual(r, [{ tieu_de: 'Thông báo lịch nghỉ Tết', luc: '2027-01-20', link: 'https://x.vn/a' },
    { tieu_de: 'Kế hoạch học tập kỳ 2', luc: '2026-11-20', link: null }]);
  assert.equal(looseDate('Tue 11/24', new Date('2026-11-25T12:00:00Z')), '2026-11-24T00:00:00+07:00');
  assert.equal(looseDate('24/11/2026'), '2026-11-24T00:00:00+07:00');
});

test('nguon-tin: luồng thông báo bỏ trùng (cùng nguồn + khác nguồn), lần đầu là nền không đẩy, tin sau quan trọng thì đẩy 1 lần', t => {
  const store = openStore(tmp(t));
  const now = new Date('2026-11-25T12:00:00Z');
  assert.equal(mergeFeed(store, 'outlook', [{ tieu_de: 'Đổi lịch thi giữa kỳ', luc: '2026-11-24' }, { tieu_de: 'Thư thường' }], now), 2);
  assert.equal(feedEvents(store, now).length, 0, 'lần đầu đọc nguồn = nền');
  assert.equal(mergeFeed(store, 'outlook', [{ tieu_de: 'Đổi  lịch thi giữa kỳ ', luc: '2026-11-24' }], now), 0);
  assert.equal(mergeFeed(store, 'outlook', [{ tieu_de: 'Hạn nộp bài tập tuần 10', link: 'https://x.vn/h' }], now), 1);
  assert.equal(mergeFeed(store, 'teams', [{ tieu_de: 'Hạn nộp bài tập tuần 10' }], now), 0, 'trùng với Outlook');
  const f = store.readJson('thong-bao');
  assert.deepEqual(f.items.find(i => i.tieu_de.startsWith('Hạn')).cung_o, ['teams']);
  const ev = feedEvents(store, now);
  assert.equal(ev.length, 1);
  assert.deepEqual(feedEvents(store, now).map(e => e.key), [ev[0].key], 'khoá ổn định → ntfy-sent chặn gửi lặp');
  assert.equal(feedEvents(store, new Date(now.getTime() + 3 * 864e5)).length, 0, 'quá 2 ngày thì thôi');
  forgetSource(store, 'outlook');
  assert.equal(store.readJson('thong-bao').items.length, 0);
});

test('nguon-tin: bộ đọc chung mở trang gốc của miền tự thêm, đưa tin vào luồng; trang đăng nhập → can_dang_nhap_lai', async t => {
  const store = openStore(tmp(t));
  const sources = activeSources([{ host: 'example.org', home: 'https://example.org/' }]);
  const mk = v => ({ pages: async () => [], open: async () => 'own1', closeTab: async () => {}, close: () => {},
    evaluate: async (id, e) => (/uc:state/.test(e) ? { url: 'https://example.org/', ready: 'complete' } : v) });
  const ok = { url: 'https://example.org/', pass: false, entries: [{ text: 'Thông báo đổi phòng học 25/11/2026', href: 'https://example.org/1' }] };
  const l = await runBrowserSync({ store, now: () => Date.now(), connect: async () => mk(ok), sources, opt: { sleepFn: async () => {} } });
  assert.deepEqual([l.nguon['example.org'].trang_thai, l.nguon['example.org'].so_muc], ['ok', 1]);
  assert.equal(store.readJson('thong-bao').items[0].nguon, 'example.org');
  const lg = { url: 'https://login.microsoftonline.com/x', pass: true, entries: [] };
  const l2 = await runBrowserSync({ store, now: () => Date.now(), force: true, connect: async () => mk(lg), sources, opt: { sleepFn: async () => {} } });
  assert.equal(l2.nguon['example.org'].trang_thai, 'can_dang_nhap_lai');
});

test('nguon-tin: trạng thái phiên gộp lượt đọc + bộ dò; "Đăng nhập lại" đi đường 365 với nguồn đang bật, để cửa sổ cho chủ', async t => {
  const store = openStore(tmp(t));
  store.writeJson('school-last', { nguon: { sis: { trang_thai: 'can_dang_nhap_lai', thu_luc: '2026-11-25T12:00:00Z' }, mooc: { trang_thai: 'ok', so_muc: 13 } } });
  store.writeJson('school-login', { nguon: { sis: { trang_thai: 'bi_dang_xuat', bao: { ly_do: 'Microsoft đòi gõ mật khẩu' } } } });
  const calls = [];
  const R = createNguonTinRuntime({ store, connect: async () => ({ close: () => calls.push('close') }),
    ssoLogin: async (cdp, key, o) => { calls.push([key, !!o.sources[key], o.keepOpen]); return { ket_qua: 'can_mat_khau', tab: 'x' }; } });
  const [, g] = R.api.get();
  const by = Object.fromEntries(g.nguon.map(n => [n.khoa, n]));
  assert.equal(by.sis.phien, 'can_ban');
  assert.equal(by.mooc.phien, 'ok');
  assert.equal(by.mooc.so_muc, 13);
  assert.equal(by.fami.phien ?? 'chua_ro', 'chua_ro');
  const [c, r] = await R.api.relogin({ host: 'ctt-sis.hust.edu.vn' });
  assert.equal(c, 200);
  assert.deepEqual(r, { ket_qua: 'can_mat_khau', de_mo: true });
  assert.deepEqual(calls, [['sis', true, true], 'close']);
  assert.equal((await R.api.relogin({ host: 'khong-co.example.org' }))[0], 404);
});

test('nguon-tin: Đăng nhập lại khi Chrome không trả lời → 503 lỗi rõ ràng (không 500), không kẹt cờ đang chạy', async t => {
  const store = openStore(tmp(t));
  let tries = 0;
  const to = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const R = createNguonTinRuntime({ store, connect: async () => { tries++; throw to; }, ssoLogin: async () => ({ ket_qua: 'ok' }) });
  const [c, r] = await R.api.relogin({ host: 'ctt-sis.hust.edu.vn' });
  assert.equal(c, 503);
  assert.equal(r.buoc, 'khong_noi_chrome');
  assert.match(r.error, /không trả lời kịp/);
  const [c2, r2] = await R.api.relogin({ host: 'ctt-sis.hust.edu.vn' });
  assert.deepEqual([c2, r2.buoc, tries], [503, 'khong_noi_chrome', 2]);
  const R2 = createNguonTinRuntime({ store, connect: async () => ({ close() {} }), ssoLogin: async () => { throw new Error('DevTools quá giờ: Runtime.evaluate'); } });
  const [c3, r3] = await R2.api.relogin({ host: 'ctt-sis.hust.edu.vn' });
  assert.deepEqual([c3, r3.buoc], [503, 'trang_khong_tra_loi']);
});
