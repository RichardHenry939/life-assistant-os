// Danh sách vá P1.S nhóm 1 (22/11/2026). Mỗi mục: tệp, dòng (đếm từ 1), hàm, các trường đổi {path, old, new}, lý do.
// old = giá trị bản cũ sinh (P1.1); new = theo đáp án chủ trong QUESTIONS.md "TRẢ LỜI CỦA CHỦ".

const NAP_WHY = "câu 4 = 33: buổi chen tan sang ngày sau, giờ tan '24:00' = 1440 (bản cũ ném TypeError)";
const NAP_WIN = 'Dời ngủ trưa sang 12:30–14:30 vì Qua nửa đêm 14:30–24:00';
const RAISE_T = { raises: 'TypeError' };
const LATE_WHY = 'câu 11 = 37: lọc ngày theo ngày GMT+7 của giờ bắt đầu (bản cũ so chuỗi start[:10])';
const LATE_EV = { id: 'u', kind: 'Class', start: '2026-12-01T23:30:00+00:00', title: 'UTC' };

export const PATCHES = [
  // ---- nap (câu 4 = 33) ----
  { file: 'nap.jsonl', line: 111, fn: 'options', why: NAP_WHY,
    edits: [{ path: 'out', old: RAISE_T, new: [[['12:30', '14:30']], [['14:30', '24:00', 'Qua nửa đêm']]] }] },
  { file: 'nap.jsonl', line: 112, fn: 'window', why: NAP_WHY,
    edits: [{ path: 'out', old: RAISE_T, new: ['12:30', '14:30', NAP_WIN] }] },
  { file: 'nap.jsonl', line: 113, fn: 'spans', why: NAP_WHY,
    edits: [{ path: 'out', old: RAISE_T, new: [[['12:30', '14:30']], [NAP_WIN]] }] },
  { file: 'nap.jsonl', line: 114, fn: 'spans', why: NAP_WHY,
    edits: [{ path: 'out', old: RAISE_T, new: [[['00:00', '05:00'], ['12:30', '14:30'], ['21:30', '24:00']], [NAP_WIN]] }] },
  { file: 'nap.jsonl', line: 115, fn: 'wake_min', why: NAP_WHY,
    edits: [{ path: 'out', old: RAISE_T, new: '14:00' }] },

  // ---- walk (câu 5) ----
  // Tuần 05/10: 5 ngày ≥ 2200 → 2420. Tuần 12/10 có thi 14/10 (đã cắt 10 ký tự) → không tăng. Tuần 19/10 không thi → 2420.
  { file: 'walk.jsonl', line: 10, fn: 'target_for',
    why: 'câu 5: ngày thi có giờ cắt 10 ký tự đầu, ở cả tuần thi lẫn luật tăng (bản cũ ném ValueError)',
    edits: [{ path: 'out', old: { raises: 'ValueError' }, new: 2420 }] },

  // ---- focusday.eligible (câu 10): 21:29 chỉ còn 1 phút khung học (< 10) → không được ----
  ...[117, 119].map((line) => ({
    file: 'focusday.jsonl', line, fn: 'eligible',
    why: 'câu 10: còn dưới 10 phút khung học thì không được bấm (bản cũ: còn 1 phút vẫn được)',
    edits: [{ path: 'out', old: [true, ''], new: [false, 'Hôm nay không còn khung học nào.'] }],
  })),

  // ---- late (câu 11 = 37): buổi 23:30 UTC 01/12 = 06:30 GMT+7 02/12 → thuộc ngày 02/12 ----
  { file: 'late.jsonl', line: 73, fn: 'offline_classes', why: LATE_WHY,
    edits: [{ path: 'out', old: [], new: [LATE_EV] }] },
  // buổi trực tiếp đầu tiên 06:30 < 08:00 → tím từ giờ dậy 06:00 (02/12 ngoài đợt quân sự)
  { file: 'late.jsonl', line: 74, fn: 'prep_spans', why: LATE_WHY,
    edits: [{ path: 'out', old: [], new: [['2026-12-02T06:00+07:00', '2026-12-02T06:30+07:00']] }] },

  // ===== P1.S nhóm 2 (22/11/2026) =====
  // ---- walk (câu 44): app_at '2026-11-30T06:20:30' không múi giờ → lõi báo lỗi (bản cũ / P1.7: coi GMT+7 → true) ----
  { file: 'walk.jsonl', line: 112, fn: 'need_new_slot', note: 'app_at không múi giờ (coi GMT+7)',
    why: 'câu 44: thời điểm thiếu múi giờ thì lõi báo lỗi (TzError), không ngầm coi GMT+7',
    edits: [{ path: 'out', old: true, new: { raises: 'TzError' } }] },
];
