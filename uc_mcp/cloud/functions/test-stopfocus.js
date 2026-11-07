// Thử luật uc_stopfocus: node functions/test-stopfocus.js (thoát 0 = qua hết). tests/test_stopfocus_cloud.py của UC gọi file này.
const assert = require('assert');
const { kiemDung, demTu } = require('./stopfocus');

const at = hm => Date.parse(`2026-11-09T${hm}:00+07:00`);
const tu = n => Array(n).fill('mệt').join(' ');
const nhan = (a, hm = '10:00') => assert.strictEqual(kiemDung(a, at(hm)), null, JSON.stringify(a) + ' ' + hm);
const chan = (a, hm = '10:00', co = '') => { const r = kiemDung(a, at(hm)); assert.ok(r, 'phải từ chối: ' + JSON.stringify(a) + ' ' + hm); assert.ok(r.includes(co), r); };

// trống, thiếu
chan({}, '10:00', 'Thiếu lý do'); chan({ loai: 'benh', ly_do: '   ' }, '10:00', 'Thiếu lý do');
chan({ loai: 'khac', ly_do: 'có việc gia đình đột xuất' }, '10:00', 'loai');
// bệnh
nhan({ loai: 'benh', ly_do: 'sốt 39 độ, đau đầu từ sáng' }); chan({ loai: 'benh', ly_do: 'ốm' }, '10:00', 'triệu chứng');
// lười, muốn giải trí: chặn ở mọi loại
for (const s of ['lười quá hôm nay không học nổi', 'Muốn giải trí một chút thôi', 'muốn chơi game với bạn', 'không muốn học nữa đâu'])
  for (const loai of ['benh', 'buon_ngu', 'sinh_hoat']) chan({ loai, bua: 'sang', ly_do: s }, '08:05', 'không phải lý do');
// buồn ngủ: đúng 60 từ, đếm theo khoảng trắng
assert.strictEqual(demTu(' a  b\tc\nd '), 4);
nhan({ loai: 'buon_ngu', ly_do: tu(60) }); chan({ loai: 'buon_ngu', ly_do: tu(59) }, '10:00', '59 từ');
chan({ loai: 'buon_ngu', ly_do: 'x'.repeat(300) }, '10:00', '1 từ');   // 60 ký tự không tính là 60 từ
// giờ ăn, gồm ví dụ của chủ
const ly = 'đang ăn cùng gia đình';
for (const [bua, ok, khong] of [['sang', ['06:30', '08:05', '08:30'], ['06:29', '08:31', '09:00']], ['trua', ['11:30', '13:00', '13:30'], ['11:29', '13:31', '14:00']], ['toi', ['17:30', '19:00', '21:00'], ['17:29', '21:01', '23:00']]]) {
  for (const hm of ok) nhan({ loai: 'sinh_hoat', bua, ly_do: ly }, hm);
  for (const hm of khong) chan({ loai: 'sinh_hoat', bua, ly_do: ly }, hm, 'Từ chối');
}
chan({ loai: 'sinh_hoat', ly_do: ly }, '08:05', 'bua'); chan({ loai: 'sinh_hoat', bua: 'khuya', ly_do: ly }, '08:05', 'bua');
// giờ tính theo GMT+7: 01:05 UTC = 08:05 ở VN
assert.strictEqual(kiemDung({ loai: 'sinh_hoat', bua: 'sang', ly_do: ly }, Date.parse('2026-11-09T01:05:00Z')), null);
console.log('stopfocus: qua hết');
