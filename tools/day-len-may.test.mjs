import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../shell/store.mjs';
import { dayLenMay, chup, kyDay, linkSach, che, docCauHinh } from './day-len-may.mjs';

const NOW = new Date('2026-01-05T01:00:00.000Z');   // thứ Hai 08:00 GMT+7
const KHOA = 'khoa-day-thu-0123456789abcdef0123456789';

function kho() {
  const dir = mkdtempSync(join(tmpdir(), 'uc-day-'));
  const store = openStore(dir);
  store.writeJson('school-latest', {
    at: '2026-01-05T00:30:00.000Z',
    tkb: { sem: '20251', rows: [['1', '100001 - AB1234 (LT)', '', '', 'Sáng T2, Tuần: 1-20\n09:20 - 11:45\nP-101'],
      ['2', '100002 - AB1234 (LT)', '', '', 'Sáng T2, Tuần: 21-22\n09:20 - 11:45\nOnline']] },
    ctsv: { open: [{ id: 7, name: 'Hoạt động bịa, liên hệ ban@vi-du.test', place: 'Sân', start: '2026-01-07T08:00:00', deadline: '2026-01-06T23:00:00' }],
      mine: [{ id: 9, name: 'Đã đăng ký', ua: 2, start: '2026-01-01T08:00:00' }] },
    fami: { exams: [{ ma_hp: 'AB2000', ten_hp: 'Môn thi bịa', loai: 'CK', ngay: '20/01/2026', kip: 'Kíp 1', phong: 'P-202' }] },
    nguon: { qldt: { trang_thai: 'ok', so_muc: 1, loi: null, thu_luc: '2026-01-05T00:30:00.000Z', ok_luc: '2026-01-05T00:30:00.000Z' } },
  });
  store.writeJson('tasks', { v: 1, items: [{ id: 't1', title: 'Nộp bài bịa (SV 20250000, 0912345678)', due: '2026-01-06T23:59:00+07:00' }] });
  store.writeJson('exams', { v: 1, items: [{ code: 'AB3000', name: 'Chưa rõ ngày' }] });
  const dbPath = join(dir, 'uc.sqlite'), db = new DatabaseSync(dbPath);
  db.exec(`CREATE TABLE drive_files (path TEXT PRIMARY KEY, ten TEXT, mon TEXT, danh_muc TEXT, is_course INTEGER, duoi TEXT, kich_thuoc INTEGER, sua_luc TEXT,
    drive_link TEXT, quet_luc TEXT, da_xoa INTEGER DEFAULT 0);
    CREATE TABLE uccu_course_folders (thu_muc TEXT PRIMARY KEY, ma_mon TEXT, ten_mon TEXT);
    INSERT INTO uccu_course_folders VALUES ('Mon bia', 'AB1234', 'Mon bia');
    INSERT INTO drive_files VALUES ('Mon bia/Bai giang/a.pdf', 'a.pdf', 'Mon bia', 'Bai giang', 1, '.pdf', 10, NULL, 'https://drive.google.com/open?id=ABC&k=bimat', 'x', 0);
    INSERT INTO drive_files VALUES ('Hành chính/b.pdf', 'b.pdf', 'Hành chính', NULL, 0, '.pdf', 5, NULL, NULL, 'x', 0);
    INSERT INTO drive_files VALUES ('Mon bia/cu.pdf', 'cu.pdf', 'Mon bia', NULL, 1, '.pdf', 5, NULL, NULL, 'x', 1);`);
  db.close();
  return { dir, store, dbPath, done: () => rmSync(dir, { recursive: true, force: true }) };
}

function mayGia(code = 200) {
  const nhan = [];
  const fetchImpl = async (url, o) => {
    const h = o.headers, than = o.body;
    nhan.push({ url, kyDung: kyDay(KHOA, h['X-UC-Luc'], h['X-UC-Nonce'], than) === h['X-UC-Ky'], body: JSON.parse(than.toString()) });
    return new Response(JSON.stringify({ ok: code === 200 }), { status: code });
  };
  return { nhan, fetchImpl };
}

test('ảnh chụp: lịch 14 ngày, hạn, thi giữ du_kien/sap_thi, Inbox không link có khoá, Hành chính không là môn', async () => {
  const k = kho();
  try {
    const a = await chup({ store: k.store, dbPath: k.dbPath, now: NOW });
    assert.ok(a.lich.some(x => x.tieu_de === 'AB1234 (LT)' && x.dia_diem === 'P-101' && x.da_huy === false));
    const lt = a.lich.filter(x => x.tieu_de === 'AB1234 (LT)' && x.bat_dau.startsWith('2026-01-05'));
    assert.equal(lt.length, 2, 'cùng môn cùng giờ khác phòng không mất hàng');
    assert.equal(new Set(a.lich.map(x => x.id)).size, a.lich.length);
    assert.equal(a.han.find(x => x.id === 'viec:t1').tieu_de, 'Nộp bài bịa (SV [so], [sdt])');
    assert.deepEqual(a.lich_thi.map(x => [x.ma_mon, x.ngay, x.trang_thai]).sort(), [['AB2000', '2026-01-20', 'sap_thi'], ['AB3000', null, 'du_kien']]);
    assert.deepEqual(a.ngoai_khoa.map(x => x.id).sort(), ['cua_toi:9', 'mo:7']);
    assert.ok(a.ngoai_khoa.find(x => x.id === 'mo:7').ten.includes('[email]'));
    assert.equal(a.inbox_tep.length, 2, 'tệp đã xoá không lên');
    const mon = a.inbox_tep.find(x => x.ten === 'a.pdf'), hc = a.inbox_tep.find(x => x.ten === 'b.pdf');
    assert.equal(mon.drive_link, 'https://drive.google.com/open?id=ABC');
    assert.equal(mon.mon_ma, 'AB1234');
    assert.deepEqual([hc.la_mon, hc.mon_ma], [false, null]);
    const chu = JSON.stringify(a);
    assert.doesNotMatch(chu, /20250000|0912345678|k=bimat|ban@vi-du/);
  } finally { k.done(); }
});

test('đẩy có chữ ký; không đổi thì không đẩy; đổi một bảng thì chỉ đẩy bảng đó', async () => {
  const k = kho(), m = mayGia(), cfg = { url: 'https://may.test', khoa: KHOA };
  try {
    const r1 = await dayLenMay({ store: k.store, dbPath: k.dbPath, cfg, fetchImpl: m.fetchImpl, now: NOW });
    assert.equal(r1.day, true);
    assert.equal(m.nhan.length, 1);
    assert.equal(m.nhan[0].url, 'https://may.test/day');
    assert.ok(m.nhan[0].kyDung);
    assert.deepEqual(Object.keys(m.nhan[0].body.bang).sort(), ['han', 'inbox_tep', 'lich', 'lich_thi', 'ngoai_khoa', 'nguon']);
    for (const g of Object.values(m.nhan[0].body.bang)) assert.match(g.bam, /^[0-9a-f]{64}$/);

    const r2 = await dayLenMay({ store: k.store, dbPath: k.dbPath, cfg, fetchImpl: m.fetchImpl, now: NOW });
    assert.equal(r2.day, false);
    assert.equal(m.nhan.length, 1, 'không đổi thì không gọi mạng');

    k.store.writeJson('tasks', { v: 1, items: [{ id: 't2', title: 'Hạn mới', due: '2026-01-07T23:59:00+07:00' }] });
    await dayLenMay({ store: k.store, dbPath: k.dbPath, cfg, fetchImpl: m.fetchImpl, now: NOW });
    assert.equal(m.nhan.length, 2);
    assert.deepEqual(Object.keys(m.nhan[1].body.bang), ['han']);
  } finally { k.done(); }
});

test('máy chủ từ chối thì không lưu băm (lượt sau đẩy lại); lỗi không chứa khoá', async () => {
  const k = kho(), hong = mayGia(401), cfg = { url: 'https://may.test', khoa: KHOA };
  try {
    await assert.rejects(dayLenMay({ store: k.store, dbPath: k.dbPath, cfg, fetchImpl: hong.fetchImpl, now: NOW }), e => !e.message.includes(KHOA) && /401/.test(e.message));
    assert.equal(k.store.readJson('cloud-cf-bam'), null);
    const ok = mayGia();
    assert.equal((await dayLenMay({ store: k.store, dbPath: k.dbPath, cfg, fetchImpl: ok.fetchImpl, now: NOW })).day, true);
  } finally { k.done(); }
});

test('nguồn chưa có trên máy thì bỏ bảng đó, không đẩy bảng rỗng đè lên mây', async () => {
  const k = kho(), m = mayGia();
  try {
    k.store.writeJson('school-latest', { at: NOW.toISOString() });
    await dayLenMay({ store: k.store, dbPath: join(k.dir, 'khong-co.sqlite'), cfg: { url: 'https://may.test', khoa: KHOA }, fetchImpl: m.fetchImpl, now: NOW });
    const ten = Object.keys(m.nhan[0].body.bang);
    for (const t of ['inbox_tep', 'ngoai_khoa', 'nguon']) assert.ok(!ten.includes(t), t);
  } finally { k.done(); }
});

test('--thu không gọi mạng, không cần cấu hình', async () => {
  const k = kho();
  try {
    const r = await dayLenMay({ store: k.store, dbPath: k.dbPath, cfg: null, fetchImpl: () => { throw new Error('không được gọi'); }, now: NOW, thu: true });
    assert.equal(r.day, false);
    assert.equal(r.so.inbox_tep, 2);
  } finally { k.done(); }
});

test('cấu hình: biến môi trường trước tệp; thiếu khoá → null', () => {
  assert.equal(docCauHinh(tmpdir(), { UC_MAY_URL: 'https://a.test/', UC_MAY_KHOA_DAY: 'k'.repeat(40) }).url, 'https://a.test');
  assert.equal(docCauHinh(join(tmpdir(), 'khong-co-uc'), { UC_MAY_URL: 'https://a.test' }), null);
});

test('link: chỉ Google Drive/Docs, bỏ tham số trừ id; che email / SĐT / số kiểu MSSV', () => {
  assert.equal(linkSach('https://drive.google.com/file/d/X/view?usp=sharing&resourcekey=k'), 'https://drive.google.com/file/d/X/view');
  assert.equal(linkSach('https://vi-du.test/a?k=1'), null);
  assert.equal(che('a@b.vn 0987654321 20251234 IT1108'), '[email] [sdt] [so] IT1108');
});
