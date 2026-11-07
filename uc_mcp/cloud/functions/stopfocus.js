// (chủ 07/11) Luật của công cụ uc_stopfocus. Tách riêng để thử bằng node, không cần Firestore: node functions/test-stopfocus.js
// Giờ luôn tính ở máy chủ theo GMT+7, không tin giờ người gọi gửi lên.
// Đi tắt: "chính đáng hay bịa" không kiểm được bằng mã; ở đây chỉ kiểm hình thức + giờ, phần còn lại do Claude hỏi lại theo skill uc-assistant.
const LOAI = ['benh', 'buon_ngu', 'sinh_hoat'];
const BUA = { sang: ['ăn sáng', '06:30', '08:30'], trua: ['ăn trưa', '11:30', '13:30'], toi: ['ăn tối', '17:30', '21:00'] };
const MIN_TU_BUON_NGU = 60, MIN_KY_TU_BENH = 10;
const LUOI = ['lười', 'luoi', 'muốn chơi', 'muon choi', 'muốn giải trí', 'giải trí', 'giai tri', 'muốn xem', 'muốn lướt', 'lướt', 'chơi game', 'choi game',
  'không thích', 'ko thích', 'không muốn học', 'ko muốn học', 'khong muon hoc', 'chán học', 'chán quá', 'chan hoc'];

const vnHM = ms => new Date(ms + 7 * 3600000).toISOString().slice(11, 16);

function demTu(s) { return String(s || '').trim().split(/\s+/).filter(Boolean).length; }

// -> chuỗi lỗi nếu từ chối, null nếu nhận. now = mili giây.
function kiemDung(args, now) {
  const loai = String((args && args.loai) || '').trim(), ly_do = String((args && args.ly_do) || '').trim(), bua = String((args && args.bua) || '').trim();
  if (!ly_do) return 'Thiếu lý do. Dừng tập trung phải có lý do: bệnh tật, buồn ngủ, hoặc đang ăn đúng giờ.';
  const thuong = ly_do.normalize('NFC').toLowerCase();
  const bat = LUOI.find(w => thuong.includes(w));
  if (bat) return `Từ chối: "${bat}" không phải lý do dừng tập trung. Chỉ nhận bệnh tật, buồn ngủ, hoặc đang ăn đúng giờ.`;
  if (!LOAI.includes(loai)) return 'Từ chối: loai phải là benh (bệnh tật), buon_ngu (buồn ngủ) hoặc sinh_hoat (đang ăn).';
  if (loai === 'benh' && ly_do.length < MIN_KY_TU_BENH) return `Bệnh tật: cần ghi triệu chứng cụ thể (ít nhất ${MIN_KY_TU_BENH} ký tự).`;
  if (loai === 'buon_ngu') {
    const n = demTu(ly_do);
    if (n < MIN_TU_BUON_NGU) return `Buồn ngủ: phải giải trình ít nhất ${MIN_TU_BUON_NGU} từ (đếm theo khoảng trắng), hiện có ${n} từ.`;
  }
  if (loai === 'sinh_hoat') {
    const b = BUA[bua];
    if (!b) return 'Đang sinh hoạt: bua phải là sang, trua hoặc toi.';
    const hm = vnHM(now);
    if (hm < b[1] || hm > b[2]) return `Từ chối: bây giờ là ${hm}, không phải giờ ${b[0]} (${b[1]}–${b[2]}).`;
  }
  return null;
}

module.exports = { kiemDung, demTu, vnHM, BUA };
