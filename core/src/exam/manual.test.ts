// Lịch thi nhập tay. Dữ liệu tự bịa (mã MAU1xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExamError, review, subject, upcoming } from './exam.ts';
import { type ManualExam, checkManual, manualEvents, manualStatus, manualStatusOf, mergeManual } from './manual.ts';

const ITEMS: ManualExam[] = [
  { id: 'man-1', code: 'MAU201', name: 'Môn mẫu E', kind: 'GK', date: '2026-11-16', room: 'Sân mẫu', format: 'Thực hành', score: '7/10' },
  { id: 'man-2', code: 'MAU202', name: 'Môn mẫu F', kind: 'CK', date: '2026-11-18', slot: 'buổi tối', room: 'Nhà mẫu', source: 'Teams lớp' },
  { id: 'man-3', code: 'MAU203', name: 'Môn mẫu G', kind: 'GK', date: '', expected: 'dự kiến 25/11 – sáng 27/11' },
  { id: 'man-4', code: 'MAU204', name: 'Môn mẫu H', kind: 'CK', date: '2026-11-27', slot: '8h10-9h40', room: 'P-1' },
];
const TODAY = '2026-11-25';

test('thi nhập tay: chưa rõ ngày không thành mục lịch (không bịa ngày)', () => {
  const evs = manualEvents(ITEMS, TODAY);
  assert.deepEqual(evs.map((e) => e.start), ['2026-11-16', '2026-11-18', '2026-11-27T08:10:00+07:00']);
  assert.equal(evs.every((e) => e.kind === 'Exam' && e.source === 'manual'), true);
});

test('thi nhập tay: tên, ghi chú có hình thức + điểm + đã thi + nguồn; kíp chữ giữ trong ghi chú', () => {
  const [a, b, c] = manualEvents(ITEMS, TODAY);
  assert.equal(a!.title, 'Thi GK: Môn mẫu E');
  assert.equal(a!.notes, 'MAU201 · GK · Thực hành · điểm 7/10 · đã thi · nguồn: lời chủ');
  assert.equal(a!.end, '2026-11-16');
  assert.equal(b!.notes, 'MAU202 · CK · buổi tối · đã thi · nguồn: Teams lớp');
  assert.equal(c!.title, 'Thi CK: Môn mẫu H');
  assert.equal(c!.end, '2026-11-27T09:40:00+07:00');
  assert.equal(c!.location, 'P-1');
  assert.equal(c!.notes, 'MAU204 · CK · nguồn: lời chủ');
});

test('thi nhập tay: đi được qua luật ôn thi cũ (mã môn đọc từ notes)', () => {
  const evs = manualEvents(ITEMS, TODAY);
  assert.deepEqual(upcoming(TODAY, evs).map((e) => e.notes!.split(' · ')[0]), ['MAU204']); // 27/11 = D-2
  // `examName` chỉ bỏ tiền tố "Thi:" / "Thi GK:" nên "Thi CK:" còn sót (giống bản cũ).
  // Sửa examName thì đổi dòng dưới thành 'Ôn thi: Môn mẫu H (27/11)'.
  assert.equal(subject(TODAY, evs), 'Ôn thi: Thi CK: Môn mẫu H (27/11)');
  assert.deepEqual(review(TODAY, evs).map((r) => r.course), ['MAU204']);
});

test('thi nhập tay: trạng thái du_kien / da_thi; còn tới → không có dòng', () => {
  assert.equal(manualStatusOf(ITEMS[2]!, TODAY), 'du_kien');
  assert.equal(manualStatusOf(ITEMS[0]!, TODAY), 'da_thi');
  assert.equal(manualStatusOf(ITEMS[3]!, TODAY), null);
  assert.equal(manualStatusOf(ITEMS[3]!, '2026-11-28'), 'da_thi');
  const rows = manualStatus(ITEMS, TODAY);
  assert.deepEqual(rows.map((r) => [r.code, r.status]), [['MAU203', 'du_kien'], ['MAU201', 'da_thi'], ['MAU202', 'da_thi']]);
  assert.equal(rows[0]!.name, 'Môn mẫu G (giữa kỳ)');
  assert.equal(rows[0]!.note, 'dự kiến 25/11 – sáng 27/11');
  assert.equal(rows[0]!.date, null);
  assert.equal(rows[1]!.note, 'Sân mẫu; Thực hành; điểm 7/10');
  assert.equal(rows[1]!.format, 'Thực hành');
  assert.equal(rows[1]!.score, '7/10');
  assert.equal(rows[2]!.source, 'Teams lớp');
});

test('thi nhập tay: gộp với nguồn số — trùng mã + ngày thì giữ nguồn số', () => {
  const digital = [{ ma: 'MAU204', ngay: '2026-11-27', phong: 'P-số' }];
  const out = mergeManual(digital, ITEMS, (x) => [x.ma, x.ngay]);
  assert.equal(out.length, 4);
  assert.equal(out[0], digital[0]);
  assert.deepEqual(out.slice(1).map((x) => (x as ManualExam).id), ['man-1', 'man-2', 'man-3']);
  assert.equal((out[1] as ManualExam).source, 'lời chủ');
  // chưa rõ ngày không bao giờ bị nguồn số nuốt
  assert.equal(mergeManual([{ ma: 'MAU203', ngay: '' }], ITEMS, (x) => [x.ma, x.ngay]).length, 5);
});

test('thi nhập tay: kiểm dữ liệu', () => {
  assert.throws(() => checkManual({ id: '', code: 'X' }), ExamError);
  assert.throws(() => checkManual({ id: 'a', code: '' }), ExamError);
  assert.throws(() => checkManual({ id: 'a', code: 'X', date: '2026-02-30' }), ExamError);
  assert.throws(() => checkManual({ id: 'a', code: 'X', date: '27/11' }), ExamError);
  assert.doesNotThrow(() => checkManual({ id: 'a', code: 'X', date: '' }));
  assert.doesNotThrow(() => checkManual({ id: 'a', code: 'X', date: null }));
});
