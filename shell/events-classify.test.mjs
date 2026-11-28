import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSentence, canCancel, punctualApplies, RULES, KINDS, chuaBao } from './events-classify.mjs';

// Thứ Năm 26/11/2026 15:00 GMT+7
const NOW = new Date('2026-11-26T15:00:00+07:00');
const P = s => parseSentence(s, NOW);

test('câu mẫu xem phim: giờ 7h30 đã qua buổi sáng → 19:30, địa điểm ghép CGV, loại hẹn, có lựa chọn giờ khác', () => {
  const d = P('Hôm nay đi xem phim CGV tại Times City với lớp lúc 7h30');
  assert.equal(d.la_lich, true);
  assert.equal(d.title, 'Xem phim CGV');
  assert.equal(d.start, '2026-11-26T19:30:00+07:00');
  assert.deepEqual(d.place, { name: 'CGV Times City' });
  assert.equal(d.kind, 'hen');
  assert.equal(d.voi, 'lớp');
  assert.equal(d.gio_mo_ho.khac, '07:30');
});

test('câu mẫu hẹn game: nhận là lịch, thiếu giờ, loại hẹn, không địa điểm', () => {
  const d = P('đi hẹn bạn bè 1 ván game3');
  assert.equal(d.la_lich, true);
  assert.equal(d.start, null);
  assert.deepEqual(d.thieu, ['gio']);
  assert.equal(d.kind, 'hen');
  assert.equal(d.place, undefined);
});

test('ngày mai + mã phòng không cần "tại": buổi học có địa điểm', () => {
  const d = P('Mai 9h học bù D3-101');
  assert.equal(d.start, '2026-11-27T09:00:00+07:00');
  assert.equal(d.kind, 'hoc');
  assert.equal(d.place.name, 'D3-101');
});

test('buổi "tối" + "rưỡi"; "tôi" không bị hiểu là buổi tối', () => {
  assert.equal(P('tối nay 8 giờ rưỡi tập gym ở California Fitness').start, '2026-11-26T20:30:00+07:00');
  const d = P('Tôi đi chợ lúc 17:15');
  assert.equal(d.start, '2026-11-26T17:15:00+07:00');
  assert.equal(d.title, 'Chợ');
  assert.equal(d.kind, 'ca_nhan');
});

test('gõ không dấu: thứ 6, "toi" = tối, "voi" = với', () => {
  const d = P('thu 6 7h toi di an voi Nam tai pho co');
  assert.equal(d.start, '2026-11-27T19:00:00+07:00');
  assert.equal(d.kind, 'hen');
  assert.equal(d.voi, 'Nam');
  assert.equal(d.place.name, 'pho co');
});

test('dd/mm + khoảng giờ từ…đến; tự tổ chức có địa điểm khi không có người khác', () => {
  const d = P('28/11 từ 14h đến 16h chạy bộ tại sân Bách khoa');
  assert.equal(d.start, '2026-11-28T14:00:00+07:00');
  assert.equal(d.end, '2026-11-28T16:00:00+07:00');
  assert.equal(d.kind, 'tu_to_chuc');
  assert.equal(d.place.name, 'sân Bách khoa');
});

test('"1h đêm" là rạng sáng hôm sau; giờ đã qua không ghi ngày → hôm sau', () => {
  assert.equal(P('1h đêm xem bóng đá').start, '2026-11-27T01:00:00+07:00');
  assert.equal(P('lúc 14h gọi điện về nhà').start, '2026-11-27T14:00:00+07:00');
});

test('câu hỏi không bị nhận là lịch', () => {
  assert.equal(P('Ngày mai học gì, phòng nào?').la_lich, false);
  assert.equal(P('Mấy giờ thi Giải tích?').la_lich, false);
});

test('thi được nhận diện; "thì" không phải thi', () => {
  assert.equal(P('Mai 7h thi giữa kỳ ở D5-101').kind, 'thi');
  assert.notEqual(P('Mai 8h rảnh thì đi bơi ở hồ Hoàng Cầu').kind, 'thi');
});

const ev = (kind, startMin, extra = {}) => ({ id: 'x', title: 't', kind, start: new Date(NOW.getTime() + startMin * 60e3).toISOString(), ...extra });

test('luật huỷ: ngoài 30 phút huỷ tự do (hẹn phải trả lời đã báo ai)', () => {
  assert.equal(canCancel(ev('ca_nhan', 120), NOW.getTime()).ok, true);
  assert.equal(canCancel(ev('hen', 120), NOW.getTime()).code, 'hoi_bao');
  assert.equal(canCancel(ev('hen', 120), NOW.getTime(), { da_bao: 'Nam' }).ok, true);
});

test('luật huỷ: trong 30 phút cuối chặn mọi loại trừ buổi học có lý do', () => {
  for (const k of ['hen', 'tu_to_chuc', 'ca_nhan']) assert.equal(canCancel(ev(k, 20), NOW.getTime(), { da_bao: 'x', reason: 'lý do dài đủ' }).code, 'khoa_30p');
  assert.equal(canCancel(ev('hoc', 20), NOW.getTime(), { da_bao: 'cô' }).code, 'can_ly_do');
  assert.equal(canCancel(ev('hoc', 20), NOW.getTime(), { da_bao: 'cô', reason: 'ốm sốt 39 độ' }).ok, true);
});

test('luật huỷ: thi không huỷ; đã huỷ / đã qua không huỷ lại', () => {
  assert.equal(canCancel(ev('thi', 600), NOW.getTime()).code, 'thi');
  assert.equal(canCancel(ev('ca_nhan', 60, { cancelled: { at: 'x' } }), NOW.getTime()).code, 'da_huy');
  assert.equal(canCancel(ev('ca_nhan', -90), NOW.getTime()).code, 'da_qua');
});

test('luật đúng giờ chỉ áp khi có địa điểm và loại cho khoá; mọi loại đều có luật', () => {
  assert.equal(punctualApplies(ev('hen', 60, { place: { name: 'CGV' } })), true);
  assert.equal(punctualApplies(ev('hen', 60)), false);
  assert.equal(punctualApplies(ev('ca_nhan', 60, { place: { name: 'nhà' } })), false);
  assert.equal(punctualApplies(ev('hoc', 60, { place: { name: 'D3' }, cancelled: { at: 'x' } })), false);
  for (const k of KINDS) assert.ok(RULES[k]);
  assert.equal(chuaBao('chưa'), true); assert.equal(chuaBao('Nam'), false);
});
