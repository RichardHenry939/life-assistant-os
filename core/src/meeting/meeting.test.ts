import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  USER, LIMITS, fold, handleOf, rawMentions, mentions, checkText, startTurns, peek, afterReply, buildContext, clipReply,
  type Seat, type Msg, type TurnState,
} from './meeting.ts';

const S = (id: string, name: string, enabled = true, kind: Seat['kind'] = 'local'): Seat =>
  ({ id, name, handle: handleOf(name), kind, enabled });
const SEATS: Seat[] = [S('local:a', 'qwen3-8b'), S('local:b', 'liquid/lfm2.5-1.2b'), S('api:free', 'API miễn phí', false, 'api'), S('claude', 'Claude', false, 'claude')];
let n = 0;
const msg = (from: string, text: string, extra: Partial<Msg> = {}): Msg => ({ id: 'm' + (++n), at: '2026-11-25T10:00:00+07:00', from, text, ...extra });

test('meeting: tên gọi @ chuẩn hoá', () => {
  assert.equal(handleOf('liquid/lfm2.5-1.2b'), 'lfm2.5-1.2b');
  assert.equal(handleOf('API miễn phí'), 'api-mien-phi');
  assert.equal(handleOf('Claude'), 'claude');
  assert.equal(handleOf('///'), 'ghe');
  assert.equal(fold('Đường'), 'duong');
});

test('meeting: tách @tên, bỏ dấu chấm cuối, không lặp, không bắt email', () => {
  assert.deepEqual(rawMentions('@qwen3-8b hỏi @Claude. rồi @qwen3-8b'), ['qwen3-8b', 'claude']);
  assert.deepEqual(rawMentions('mail a@b.com'), []);
  assert.deepEqual(rawMentions('@lfm2.5-1.2b, xem'), ['lfm2.5-1.2b']);
});

test('meeting: mentions phân loại bật / tắt / lạ; @tatca chỉ cho chủ', () => {
  const r = mentions('@claude @qwen3-8b @khongco', SEATS);
  assert.deepEqual(r.ids, ['local:a']);
  assert.deepEqual(r.disabled, ['claude']);
  assert.deepEqual(r.unknown, ['khongco']);
  assert.deepEqual(mentions('@tatca', SEATS).ids, ['local:a', 'local:b']);
  assert.deepEqual(mentions('@tatca', SEATS, false).ids, []);
});

test('meeting: kiểm câu', () => {
  assert.deepEqual(checkText('  hi '), { ok: true, text: 'hi' });
  assert.equal(checkText('   ').ok, false);
  assert.equal(checkText(42).ok, false);
  assert.equal(checkText('x'.repeat(LIMITS.maxText + 1)).ok, false);
});

test('meeting: không gọi ai → mọi ghế bật lần lượt; gọi đích danh → chỉ ghế đó', () => {
  assert.deepEqual(startTurns(msg(USER, 'chào'), SEATS).queue, ['local:a', 'local:b']);
  assert.deepEqual(startTurns(msg(USER, '@lfm2.5-1.2b chào'), SEATS).queue, ['local:b']);
  const off = startTurns(msg(USER, '@claude chào'), SEATS);
  assert.deepEqual(off.queue, []);
  assert.equal(off.stopped, 'khong_ai');
  assert.deepEqual(off.skipped, ['claude']);
  const none = startTurns(msg(USER, 'chào'), SEATS.map(s => ({ ...s, enabled: false })));
  assert.equal(none.stopped, 'khong_ai');
});

test('meeting: ghế gọi ghế khác thì thêm vào hàng; không tự gọi mình', () => {
  let st = startTurns(msg(USER, '@qwen3-8b ?'), SEATS);
  assert.equal(peek(st), 'local:a');
  st = afterReply(st, msg('local:a', 'mình nghĩ vậy, @lfm2.5-1.2b thấy sao? @qwen3-8b'), SEATS);
  assert.deepEqual(st.queue, ['local:b']);
  st = afterReply(st, msg('local:b', 'đồng ý.'), SEATS);
  assert.equal(st.stopped, 'xong');
  assert.equal(peek(st), null);
});

test('meeting: hai ghế gọi nhau mãi → dừng theo trần mỗi ghế / tổng lượt (chống vòng lặp)', () => {
  let st: TurnState = startTurns(msg(USER, '@qwen3-8b'), SEATS);
  let spoken = 0;
  for (let guard = 0; guard < 100; guard++) {
    const who = peek(st);
    if (!who) break;
    const other = who === 'local:a' ? '@lfm2.5-1.2b' : '@qwen3-8b';
    st = afterReply(st, msg(who, `ý bạn ${other}?`), SEATS);
    spoken++;
  }
  assert.ok(spoken <= LIMITS.maxTurns);
  assert.ok(Object.values(st.perSeat).every(x => x <= LIMITS.maxPerSeat));
  assert.ok(st.stopped);
});

test('meeting: trần tổng lượt nhỏ → het_luot', () => {
  const L = { ...LIMITS, maxTurns: 1 };
  let st = startTurns(msg(USER, 'chào'), SEATS, L);
  st = afterReply(st, msg('local:a', 'x'), SEATS, L);
  assert.equal(st.stopped, 'het_luot');
  assert.deepEqual(st.queue, []);
});

test('meeting: tin lỗi không kéo ghế khác vào, không vào ngữ cảnh', () => {
  let st = startTurns(msg(USER, '@qwen3-8b'), SEATS);
  st = afterReply(st, msg('local:a', '@lfm2.5-1.2b', { error: true }), SEATS);
  assert.equal(st.stopped, 'xong');
  const ctx = buildContext([msg(USER, 'hỏi'), msg('local:b', 'LOI', { error: true })], SEATS[0]!, SEATS);
  assert.ok(!ctx.some(c => c.content.includes('LOI')));
});

test('meeting: ngữ cảnh — vai, nhãn, gộp vai liền nhau, cắt theo ngân sách, tin cuối là user', () => {
  const a = SEATS[0]!;
  const h = [msg(USER, 'câu 1'), msg('local:a', 'đáp 1'), msg('local:b', 'ý của b'), msg(USER, 'câu 2')];
  const ctx = buildContext(h, a, SEATS);
  assert.equal(ctx[0]!.role, 'system');
  assert.ok(ctx[0]!.content.includes('@lfm2.5-1.2b'));
  assert.deepEqual(ctx.slice(1).map(c => c.role), ['user', 'assistant', 'user']);
  assert.ok(ctx[3]!.content.includes('[liquid/lfm2.5-1.2b]: ý của b') && ctx[3]!.content.includes('[Chủ]: câu 2'));
  // ngân sách nhỏ: chỉ giữ tin cuối
  const small = buildContext([msg(USER, 'x'.repeat(500)), msg(USER, 'cuối')], a, SEATS, { ...LIMITS, ctxChars: 100 });
  assert.equal(small.length, 2);
  assert.ok(small[1]!.content.endsWith('cuối'));
  // tin cuối là của chính ghế → thêm lượt user
  const own = buildContext([msg(USER, 'q'), msg('local:a', 'a')], a, SEATS);
  assert.equal(own[own.length - 1]!.role, 'user');
  // tin cuối quá dài vẫn có (bị cắt)
  const long = buildContext([msg(USER, 'y'.repeat(9000))], a, SEATS);
  assert.ok(long[1]!.content.length <= LIMITS.ctxChars);
});

test('meeting: cắt trả lời dài', () => {
  assert.equal(clipReply('  ok '), 'ok');
  assert.equal(clipReply('z'.repeat(10), 4), 'zzzz …');
});
