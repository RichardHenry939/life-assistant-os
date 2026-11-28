// Luật ghi bài giảng. Lịch tự bịa (mã MAU1xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TzError } from '../time/instant.ts';
import { type ClassOverride, type OverridableEvent } from '../overrides/overrides.ts';
import { chooseProcessor, sessionAt, mergeSegments, mergeSpans, renderBlocks, clock } from './lecture.ts';

const D = '2026-11-30';
const at = (hm: string, d = D) => `${d}T${hm}:00+07:00`;
const EVS: OverridableEvent[] = [
  { kind: 'Class', title: 'MAU101 · Môn mẫu A · LT', start: at('08:00'), end: at('09:30') },
  { kind: 'Class', title: 'MAU102 · Môn mẫu B', start: at('13:00'), end: at('14:30') },
  { kind: 'Exam', title: 'Thi: Môn mẫu C', start: at('15:00'), end: at('16:00') },
];

test('lecture: dừng ghi trong buổi học → Claude; đúng giờ hết tiết → Gemini (mốc cuối tính là "sau")', () => {
  const a = chooseProcessor({ stopAt: at('08:45'), source: 'recorder', events: EVS });
  assert.equal(a.processor, 'claude');
  assert.equal(a.session?.title, 'MAU101 · Môn mẫu A · LT');
  assert.equal(a.fellBack, false);
  assert.equal(chooseProcessor({ stopAt: at('08:00'), source: 'live_caption', events: EVS }).processor, 'claude');
  const b = chooseProcessor({ stopAt: at('09:30'), source: 'recorder', events: EVS });
  assert.equal(b.processor, 'gemini');
  assert.equal(b.session, null);
  assert.match(b.reason, /ngoài khung buổi học/);
});

test('lecture: buổi thi / không có buổi / file .vtt → Gemini', () => {
  assert.equal(chooseProcessor({ stopAt: at('15:30'), source: 'recorder', events: EVS }).processor, 'gemini');
  assert.equal(chooseProcessor({ stopAt: at('20:00'), source: 'recorder', events: [] }).processor, 'gemini');
  const v = chooseProcessor({ stopAt: at('08:45'), source: 'vtt', events: EVS });
  assert.equal(v.processor, 'gemini');
  assert.match(v.reason, /cuối buổi/);
});

test('lecture: áp ghi đè trước khi đối chiếu — NGHỈ không tính khung học, DỜI dùng giờ mới', () => {
  const nghi: ClassOverride = { id: 'o1', date: D, code: 'MAU101', action: 'nghi', reason: 'GV báo nghỉ', source: 'lời chủ' };
  assert.equal(chooseProcessor({ stopAt: at('08:45'), source: 'recorder', events: EVS, overrides: [nghi] }).processor, 'gemini');
  const doi: ClassOverride = { id: 'o2', date: D, code: 'MAU102', hm: '13:00', action: 'doi', newStart: at('18:00'), reason: 'đổi giờ', source: 'Teams' };
  assert.equal(chooseProcessor({ stopAt: at('13:30'), source: 'recorder', events: EVS, overrides: [doi] }).processor, 'gemini');
  const c = chooseProcessor({ stopAt: at('19:00'), source: 'live_caption', events: EVS, overrides: [doi] });
  assert.equal(c.processor, 'claude');
  assert.match(c.session!.title, /DỜI/);
  // danh sách gốc có chữ NGHỈ do nguồn trường ghi cũng bỏ
  assert.equal(sessionAt([{ kind: 'Class', title: 'MAU103 · ❌ NGHỈ', start: at('10:00'), end: at('11:00') }], Date.parse(at('10:30'))), null);
});

test('lecture: Claude không chạy được → rơi về Gemini, ghi lý do; giờ thiếu múi giờ → TzError', () => {
  const r = chooseProcessor({ stopAt: at('13:10'), source: 'recorder', events: EVS, claude: { ok: false, reason: 'hạn mức tuần ≥ trần' } });
  assert.deepEqual([r.processor, r.fellBack], ['gemini', true]);
  assert.match(r.reason, /hạn mức tuần/);
  assert.match(chooseProcessor({ stopAt: at('13:10'), source: 'recorder', events: EVS, claude: { ok: false } }).reason, /không rõ lý do/);
  assert.throws(() => chooseProcessor({ stopAt: '2026-11-30T13:10', source: 'recorder', events: EVS }), TzError);
  assert.throws(() => chooseProcessor({ stopAt: 'hôm nay', source: 'recorder', events: EVS }), /không hợp lệ/);
});

test('lecture: ghép — phụ đề giữ, âm thanh trùng khoảng phụ đề bị bỏ, ngoài khoảng giữ; khối liền cùng nguồn gộp', () => {
  const cap = [{ from: 60, to: 70, text: 'chào cả lớp' }, { from: 75, to: 90, text: 'hôm nay học chương 2' }];
  const aud = [{ from: 0, to: 55, text: 'tiếng ồn đầu giờ' }, { from: 62, to: 88, text: 'chao ca lop hom nay' }, { from: 200, to: 230, text: 'mất phụ đề, máy chép' }];
  const b = mergeSegments(cap, aud);
  assert.deepEqual(b.map((x) => [x.source, x.from, x.to]), [['audio', 0, 55], ['caption', 60, 90], ['audio', 200, 230]]);
  assert.equal(b[1]!.text, 'chào cả lớp hôm nay học chương 2');
  assert.equal(renderBlocks(b).split('\n')[1], '[phụ đề 01:00–01:30] chào cả lớp hôm nay học chương 2');
});

test('lecture: khoảng phụ đề do lớp quét báo được ưu tiên; đoạn âm thanh trùng < 50% giữ; đoạn rỗng / sai bị bỏ', () => {
  const cap = [{ from: 10, to: 20, text: 'a' }];
  const spans = [{ from: 0, to: 100 }];
  assert.deepEqual(mergeSegments(cap, [{ from: 50, to: 60, text: 'b' }], spans).map((x) => x.source), ['caption']);
  const keep = mergeSegments(cap, [{ from: 15, to: 40, text: 'c' }]);   // trùng 5/25 = 20%
  assert.deepEqual(keep.map((x) => x.source), ['caption', 'audio']);
  assert.deepEqual(mergeSegments([{ from: 5, to: 1, text: 'x' }, { from: 1, to: 2, text: '  ' }], [{ from: 3, to: 3, text: 'y' }]).map((x) => x.text), ['y']);
  assert.deepEqual(mergeSpans([{ from: 0, to: 10 }, { from: 20, to: 30 }, { from: 5, to: 12 }], 8), [{ from: 0, to: 30 }]);
  assert.equal(clock(3725), '01:02:05');
  assert.equal(clock(-3), '00:00');
});
