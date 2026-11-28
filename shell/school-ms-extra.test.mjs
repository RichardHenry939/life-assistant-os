// Bộ đọc thêm Teams/Assignments/SharePoint/qldt/Sheet qua DevTools GIẢ (dữ liệu mẫu tự bịa, không nối Chrome thật).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { runMsExtra, register, regopLatest, assignDate, parseCsv, offlineSchedule, pickRecordings, maskId, mergePosts, normPosts, csvUrl } from './school-ms-extra.mjs';

const NOW = Date.parse('2026-11-26T20:00:00+07:00');
const MID = String(Date.parse('2026-11-25T09:00:00+07:00'));
const SHEET = 'https://docs.google.com/spreadsheets/d/GIA_sheet-1/edit?usp=sharing';
const VTT = 'WEBVTT\r\n\r\na/1-0\r\n00:00:01.000 --> 00:00:02.000\r\nCâu giả một.\r\n\r\na/2-0\r\n00:00:03.000 --> 00:00:04.000\r\nCâu giả hai.\r\n';
const CSV = '"DANH SÁCH GIẢ","",""\n"MSSV","Họ tên","Buổi học offline"\n"20990001","SV Giả A","B1: 10/09/2026, B7: 29/10/2026"\n"20990002","SV Giả B","B2: 17/09/2026"\n';

const OK = {
  state: { url: 'https://x/', ready: 'complete' },
  'ms.grid': { url: 'https://teams.cloud.microsoft/', nhom: [{ id: '19:gia1@thread.tacv2', ten: 'Lớp giả XX1234' }, { id: '19:gia2@thread.tacv2', ten: 'Nhóm giả 2' }] },
  'ms.open': a => ({ url: 'https://teams.cloud.microsoft/', kenh: a.id === '19:gia1@thread.tacv2' ? ['General', '01. Lịch học', '05. Trao đổi'] : ['General'] }),
  'ms.channel': a => ({ url: 'https://teams.cloud.microsoft/', tab: a.timTab ? SHEET : null,
    tin: [{ mid: MID, tac_gia: 'Trợ giảng Giả 20991234', tieu_de: a.kenh === 'General' ? 'THÔNG BÁO ĐỔI LỊCH' : '', noi_dung: 'Buổi 7 chuyển sang CN. SV 20995678 lưu ý', the: '', sua: false, links: ['https://example.com/a'], tra_loi: 2 }] }),
  'ms.assign': { url: 'https://assignments.onenote.com/classes/all/list', the: [
    { id: 'a1', the_loc: 'Upcoming', ngay: 'Nov 28th Saturday', tieu_de: 'Quiz giả 10', lop: 'Lớp giả XX1234', trang_thai: '' },
    { id: 'a2', the_loc: 'Completed', ngay: 'Nov 11th Wednesday', tieu_de: 'Quiz giả 08', lop: 'Lớp giả XX1234', trang_thai: 'Turned in' }] },
  'ms.splist': { url: 'https://husteduvn.sharepoint.com/', nhom: [{ team: 'Lớp giả XX1234', web: '/sites/gia', rel: 'General/Recordings',
    tep: [{ id: 'R1', drive: 'b!d', ten: 'ghi-hinh-1.mp4', tao: '2026-11-20T02:00:00Z', co: 10 }, { id: 'R2', drive: 'b!d', ten: 'ghi-hinh-2.mp4', tao: '2026-11-25T02:00:00Z', co: 10 }] }] },
  'ms.spvtt': [{ id: 'R2', status: 200, lang: 'vi-VN', vtt: VTT }, { id: 'R1', status: 200 }],
  'ms.qldt': a => a.tong_hop
    ? { url: 'https://qldt.hust.edu.vn/students/learn/personal-transcript', bang: { heads: ['STT', 'Mã HP', 'Tên HP', 'Điểm'], rows: [['1', 'XX1234', 'Môn giả', '8.5']] }, tong_hop: { heads: ['Kỳ', 'GPA'], rows: [['20261', '3.2', 'x']] } }
    : { url: 'https://qldt.hust.edu.vn/students/learn/education-program', bang: { heads: ['Mã HP', 'Tên', 'TC'], rows: [['XX1234', 'Môn giả', '3']] } },
};

function fakeCdp(answers = OK) {
  const log = { opened: [], closed: [], evals: [] };
  let n = 0;
  const cdp = {
    pages: async () => [],
    evaluate: async (id, expr) => {
      const mark = expr.match(/^\/\*uc:([\w.]+)\*\//)?.[1];
      const arg = (expr.match(/\)\(([\s\S]*)\)$/) || [])[1];
      log.evals.push(mark);
      let v = answers[mark];
      if (typeof v === 'function') v = v(arg ? JSON.parse(arg) : undefined);
      if (v instanceof Error) throw v;
      return structuredClone(v);
    },
    open: async url => { log.opened.push(url); return `own${++n}`; },
    closeTab: async id => { log.closed.push(id); },
    close: () => { log.closedWs = true; },
  };
  return { cdp, log };
}
const fakeFetch = (body = CSV, status = 200) => async () => ({ ok: status === 200, status, text: async () => body });

function withStore(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-msx-'));
  return Promise.resolve(fn(openStore(dir), dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}
const opt = { sleepFn: async () => {} };

test('một lượt đủ 5 phần: ghi tệp riêng + khoá ms_extra trong school-latest, giữ khoá cũ của bộ đọc chính', () => withStore(async (store, dir) => {
  store.writeJson('school-latest', { tkb: { rows: [] }, ok: true });
  const { cdp, log } = fakeCdp();
  const r = await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt });
  for (const k of ['teams_kenh', 'assignments', 'ban_chep_loi', 'qldt', 'hoc_offline']) assert.equal(r.phan[k].trang_thai, 'ok', k);
  const L = store.readJson('school-latest');
  assert.deepEqual(L.tkb, { rows: [] });
  assert.equal(L.ms_extra.at, r.at);
  assert.equal(L.ms_extra.assignments.length, 2);
  assert.equal(L.ms_extra.qldt.ctdt.rows.length, 1);
  assert.deepEqual(L.ms_extra.hoc_offline.buoi, { 1: '2026-09-10', 7: '2026-10-29', 2: '2026-09-17' });
  assert.equal(L.ms_extra.hoc_offline.cua_ban, null);
  assert.equal(log.opened.length, log.closed.length, 'mọi cửa sổ tự mở đều đóng');
  assert.ok(log.closedWs);
}));

test('kênh: General + kênh ẩn khớp mẫu (bỏ "05. Trao đổi"), tìm tab học offline chỉ ở kênh Lịch học', () => withStore(async store => {
  const seen = [];
  const { cdp } = fakeCdp({ ...OK, 'ms.channel': a => { seen.push(a); return OK['ms.channel'](a); } });
  await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt, only: ['teams_kenh'] });
  assert.deepEqual(seen.map(a => a.kenh), ['General', '01. Lịch học', 'General']);
  assert.deepEqual(seen.map(a => !!a.timTab), [false, true, false]);
  const p = store.readJson('school-ms-extra').data.teams_kenh.bai_dang;
  assert.equal(p.length, 3);
  assert.equal(p[0].luc, new Date(+MID).toISOString());
}));

test('mã sinh viên trong tên / nội dung bài đăng bị che trước khi lưu và đưa vào thông báo', () => withStore(async store => {
  const { cdp } = fakeCdp();
  await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt, only: ['teams_kenh'] });
  const raw = readFileSync(join(store.dir, 'school-ms-extra.json'), 'utf8') + readFileSync(join(store.dir, 'thong-bao.json'), 'utf8');
  assert.doesNotMatch(raw, /2099\d{4}/);
  assert.equal(maskId('Ai đó 202416406'), 'Ai đó •');
}));

test('bảng học offline: chỉ giữ buổi → ngày chung, không giữ MSSV / tên của ai', () => withStore(async store => {
  const { cdp } = fakeCdp();
  await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt });
  const raw = readFileSync(join(store.dir, 'school-ms-extra.json'), 'utf8');
  assert.doesNotMatch(raw, /SV Giả|2099000/);
}));

test('bản chép lời: tải .vtt mới nhất vào data/school-ms-vtt, bản chưa có chép lời ghi trạng thái và lượt sau thử lại', () => withStore(async (store, dir) => {
  const { cdp } = fakeCdp();
  await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt, only: ['teams_kenh', 'ban_chep_loi'] });
  const s = store.readJson('school-ms-extra');
  assert.equal(s.vtt.R2.trang_thai, 'ok');
  assert.equal(s.vtt.R2.so_doan, 2);
  assert.ok(existsSync(join(dir, 'school-ms-vtt', 'R2.vtt')));
  assert.equal(s.vtt.R1.trang_thai, 'chua_co_chep_loi');
  const again = pickRecordings(OK['ms.splist'].nhom, s.vtt, NOW);
  assert.deepEqual(again.map(x => x.id), [], 'R1 quá 3 ngày từ lúc ghi → thôi thử');
  assert.deepEqual(pickRecordings(OK['ms.splist'].nhom, s.vtt, Date.parse('2026-11-21T00:00:00Z')).map(x => x.id), ['R1']);
  const f = store.readJson('thong-bao');
  assert.ok(f.items.some(i => i.nguon === 'ban_chep_loi' && /ghi-hinh-2/.test(i.tieu_de)));
}));

test('phần lỗi / hết phiên giữ dữ liệu cũ của phần đó, phần khác vẫn chạy', () => withStore(async store => {
  const { cdp } = fakeCdp();
  await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt });
  const { cdp: c2 } = fakeCdp({ ...OK, 'ms.qldt': { url: 'https://qldt.hust.edu.vn/', relogin: true }, 'ms.assign': new Error('trang treo') });
  const r = await runMsExtra({ store, connect: async () => c2, fetch: fakeFetch(), now: () => NOW + 3600e3, opt });
  assert.equal(r.phan.qldt.trang_thai, 'can_dang_nhap_lai');
  assert.equal(r.phan.assignments.trang_thai, 'loi');
  assert.equal(r.phan.teams_kenh.trang_thai, 'ok');
  const d = store.readJson('school-ms-extra').data;
  assert.equal(d.qldt.bang_diem.rows.length, 1);
  assert.equal(d.assignments.length, 2);
}));

test('không nối được Chrome: các phần trình duyệt báo lỗi, không ném', () => withStore(async store => {
  const r = await runMsExtra({ store, connect: async () => { throw new Error('ECONNREFUSED'); }, fetch: fakeFetch(), now: () => NOW, opt });
  assert.equal(r.phan.teams_kenh.trang_thai, 'loi');
  assert.match(r.phan.teams_kenh.loi, /không nối được Chrome/);
}));

test('thông báo: bài tập chưa nộp còn hạn là quan trọng, đã nộp thì không; lần đầu đọc vào nền', () => withStore(async store => {
  const { cdp } = fakeCdp();
  await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt, only: ['assignments'] });
  const it = store.readJson('thong-bao').items.filter(i => i.nguon === 'assignments');
  assert.equal(it.find(i => /Quiz giả 10/.test(i.tieu_de)).quan_trong, true);
  assert.equal(it.find(i => /Quiz giả 08/.test(i.tieu_de)).quan_trong, false);
  assert.ok(it.every(i => i.nen));
}));

test('assignDate suy năm gần nhất và hiểu Today/Tomorrow', () => {
  assert.equal(assignDate('Nov 11th Wednesday', NOW), '2026-11-11');
  assert.equal(assignDate('Jan 5th Tuesday', NOW), '2027-01-05');
  assert.equal(assignDate('Tomorrow', NOW), '2026-11-27');
  assert.equal(assignDate('???', NOW), null);
});

test('CSV có ngoặc kép / dấu phẩy trong ô; bảng thiếu cột buổi báo lỗi', () => {
  assert.deepEqual(parseCsv('a,"b,c","d""e"\r\n1,2,3'), [['a', 'b,c', 'd"e'], ['1', '2', '3']]);
  assert.equal(offlineSchedule([['x', 'y']]).ok, false);
  assert.equal(csvUrl(SHEET), 'https://docs.google.com/spreadsheets/d/GIA_sheet-1/gviz/tq?tqx=out:csv');
  assert.equal(csvUrl('https://evil.example/spreadsheets/d/x'), null);
});

test('mergePosts giữ bài cũ, ghi đè bản mới cùng mid, mới nhất trước', () => {
  const t = { id: 'T', ten: 'Lớp' };
  const a = normPosts(t, 'General', [{ mid: '1790000000000', noi_dung: 'cũ' }]);
  const b = normPosts(t, 'General', [{ mid: '1790000000000', noi_dung: 'đã sửa', sua: true }, { mid: '1791000000000', noi_dung: 'mới' }]);
  const m = mergePosts(a, b);
  assert.deepEqual(m.map(p => p.noi_dung), ['mới', 'đã sửa']);
});

test('regopLatest gộp lại khi bộ đọc chính ghi đè mất khoá ms_extra', () => withStore(async store => {
  const { cdp } = fakeCdp();
  await runMsExtra({ store, connect: async () => cdp, fetch: fakeFetch(), now: () => NOW, opt, only: ['assignments'] });
  store.writeJson('school-latest', { tkb: 1 });
  assert.equal(await regopLatest(store), true);
  assert.equal(store.readJson('school-latest').ms_extra.assignments.length, 2);
  assert.equal(await regopLatest(store), false);
}));

test('register thêm 2 việc hẹn giờ, nhịp tối thiểu 15 phút', () => {
  const added = {};
  const sch = { add(name, j) { added[name] = j; return sch; } };
  register({ scheduler: sch, store: {}, everyMin: () => 5 });
  assert.deepEqual(Object.keys(added), ['doc_ms_them', 'gop_ms_them']);
  assert.equal(added.doc_ms_them.everyMs, 15 * 60e3);
  register({ scheduler: { add(n, j) { added[n + '2'] = j; return this; } }, store: {} });
  assert.equal(added.doc_ms_them2.everyMs, 60 * 60e3);
});
