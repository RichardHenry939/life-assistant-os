// Luật môn thi gói HUST lúc sinh ví dụ, dùng chung cho exam.test.ts và focusday.test.ts.
// Ở đồ nghề test vì lõi không ghi cứng mã môn; dựng gói HUST thì chuyển sang gói.
// exam_focus.DEPTS: tiền tố MI, PH, IT, EE, ET ngay sau là chữ số, không phân biệt hoa thường.
import { type ExamEvent, examCode } from './exam.ts';

export const hustCounts = (e: ExamEvent): boolean => /^(MI|PH|IT|EE|ET)\d/i.test(examCode(e));
