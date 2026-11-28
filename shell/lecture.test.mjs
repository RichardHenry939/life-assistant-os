import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../ui/lib/lecture/index.js';
import * as O from '../ui/lib/overrides/index.js';
import { openStore } from './store.mjs';
import { relate, captionStep, flushCaption, newCaptionState, sessionFolder, safeCode, isoLocal, runCaptionScan,
  makeClaudeRunner, createLecture, createLectureApi, claudeStateFromStore, CLAUDE_PROMPT } from './lecture.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-store'); mkdirSync(T, { recursive: true });
const tmp = t => { const d = mkdtempSync(join(T, 'lec-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };

// Chạy captionStep qua chuỗi lượt quét; trả mọi đoạn / khoảng đã ghi.
function play(seq, st = newCaptionState()) {
  const caps = [], spans = [];
  for (const [t, scan] of seq) { const r = captionStep(st, scan, t); st = r.state; caps.push(...r.captions); spans.push(...r.spans); }
  return { st, caps, spans };
}
const tm = text => ({ nenTang: 'teams', text });

test('relate: same / revise (lớn dần, sửa chữ, dấu câu) / roll / new', () => {
  assert.equal(relate('Hôm nay', 'hôm nay.').kind, 'same');
  assert.equal(relate('Hôm nay chúng', 'Hôm nay chúng ta học').kind, 'revise');
  assert.equal(relate('Hôm nay chúng ta học đệ', 'Hôm nay chúng ta học').kind, 'revise');
  assert.equal(relate('hôm nai chúng ta', 'hôm nay chúng ta học').kind, 'revise');
  assert.deepEqual(relate('a b c d e', 'c d e f g'), { kind: 'roll', k: 3 });
  assert.equal(relate('Bài tập nộp thứ sáu', 'Tiếp theo là phần hai').kind, 'new');
  assert.equal(relate('', 'x').kind, 'new');
});

test('captionStep: câu tự sửa nhiều lần chỉ ghi một đoạn, bản cuối, mốc từ lần đầu tới lần cuối còn hiện', () => {
  const { caps, st } = play([[0, tm('Hôm nay')], [2.5, tm('Hôm nay chúng')], [5, tm('Hôm nai chúng ta học')], [7.5, tm('Hôm nay chúng ta học đệ quy.')],
    [10, tm('Hôm nay chúng ta học đệ quy.\nBài tập nộp thứ sáu')]]);
  assert.deepEqual(caps, [{ from: 0, to: 10, text: 'Hôm nay chúng ta học đệ quy.', nenTang: 'teams' }]);
  assert.equal(st.cur.win, 'Bài tập nộp thứ sáu');
});

test('captionStep: dòng cũ còn trên khung không ghi lại; khung cuộn mất dòng đầu vẫn đúng', () => {
  const { caps } = play([[0, tm('Câu một ở đây')], [3, tm('Câu một ở đây\nCâu hai khác hẳn')], [6, tm('Câu một ở đây\nCâu hai khác hẳn\nCâu ba nữa nhé')],
    [9, tm('Câu hai khác hẳn\nCâu ba nữa nhé')]]);
  assert.deepEqual(caps.map(c => c.text), ['Câu một ở đây', 'Câu hai khác hẳn']);
  const f = flushCaption(play([[0, tm('x y z')]]).st);
  assert.deepEqual(f.captions.map(c => c.text), ['x y z']);
  assert.deepEqual(f.spans, [{ from: 0, to: 0 }]);
});

test('captionStep: phụ đề cuộn (chữ cũ trôi khỏi đầu) ghép lại không mất chữ', () => {
  const z = text => ({ nenTang: 'zoom', text });
  const { st } = play([[0, z('a b c d e')], [3, z('c d e f g')], [6, z('f g h i')]]);
  assert.deepEqual(flushCaption(st).captions.map(c => c.text), ['a b c d e f g h i']);
});

test('captionStep: phần trôi dài quá ngưỡng thì ghi thành đoạn riêng', () => {
  let st = newCaptionState(); const caps = [];
  const w = i => `từ${i}`;
  let line = Array.from({ length: 8 }, (_, i) => w(i));
  for (let i = 0; i < 200; i++) {
    const r = captionStep(st, { nenTang: 'meet', text: line.join(' ') }, i); st = r.state; caps.push(...r.captions);
    line = [...line.slice(4), w(8 + i * 4), w(9 + i * 4), w(10 + i * 4), w(11 + i * 4)];
  }
  assert.ok(caps.length >= 2);
  assert.ok(caps.every(c => c.text.length > 400 && c.nenTang === 'meet'));
  const all = [...caps, ...flushCaption(st).captions].map(c => c.text).join(' ').split(' ');
  assert.deepEqual(all, Array.from({ length: all.length }, (_, i) => w(i)));
});

test('captionStep: mất phụ đề 2 lượt liền → chốt câu + đóng khoảng; một lượt trượt không đóng', () => {
  const r = play([[0, tm('Một hai ba')], [2.5, null], [5, tm('Một hai ba bốn')], [7.5, null], [10, { nenTang: 'teams', text: '  ' }], [12.5, null],
    [20, tm('Quay lại rồi đây')]]);
  assert.deepEqual(r.caps.map(c => [c.from, c.to, c.text]), [[0, 5, 'Một hai ba bốn']]);
  assert.deepEqual(r.spans, [{ from: 0, to: 5 }]);
  assert.deepEqual(r.st.span, { from: 20, to: 20 });
  assert.equal(r.st.cur.win, 'Quay lại rồi đây');
});

test('captionStep: đổi nền tảng là câu mới', () => {
  const { caps } = play([[0, tm('cùng một câu')], [3, { nenTang: 'meet', text: 'cùng một câu nữa' }]]);
  assert.deepEqual(caps.map(c => c.nenTang), ['teams']);
});

test('tên thư mục phiên, mã môn an toàn, giờ địa phương có múi giờ', () => {
  const d = new Date(2026, 10, 25, 9, 5);
  assert.equal(sessionFolder(d, 'IT2000'), '2026-11-25_IT2000_0905');
  assert.equal(sessionFolder(d, null), '2026-11-25_ngoai-gio_0905');
  assert.equal(safeCode('../Đại số\\x'), 'Dai-so-x');
  assert.match(isoLocal(d), /^2026-11-25T09:05:00[+-]\d\d:\d\d$/);
  assert.equal(new Date(isoLocal(d)).getTime(), d.getTime());
});

// ---------- caption-scan.ps1 trên cây giả (chạy PowerShell thật, không đụng cửa sổ thật) ----------
const node = (name, controlType, children, extra = {}) => ({ name, controlType, children, ...extra });
const txt = name => node(name, 'Text');
function fake(t, windows) { const f = join(tmp(t), 'tree.json'); writeFileSync(f, JSON.stringify({ windows }), 'utf8'); return f; }
const scanFake = f => runCaptionScan({ extraArgs: ['-FakeTree', f], timeoutMs: 20000 });

test('caption-scan: Teams app — chỉ chữ khung phụ đề, bỏ chat, bỏ tên người nói, bỏ nút bật phụ đề', async t => {
  const f = fake(t, [{ process: 'ms-teams', title: 'IT2000 | Microsoft Teams', root: node('w', 'Window', [
    node('Chat', 'Group', [txt('tin nhắn chat')]),
    node('Turn on live captions', 'Button'),
    node('Live captions', 'Group', [node('', 'Group', [txt('Giảng viên X')], { automationId: 'author-3' }), txt('Hôm nay  học'), txt('đệ quy')]),
  ]) }]);
  assert.deepEqual(await scanFake(f), { nenTang: 'teams', text: 'Hôm nay học\nđệ quy' });
});

test('caption-scan: Meet trong trình duyệt, Zoom app, khung tên tiếng Việt, AutomationId', async t => {
  const f1 = fake(t, [{ process: 'chrome', title: 'Meet - abc-defg-hij - Google Chrome', root: node('w', 'Pane', [node('Captions', 'Region', [txt('xin chào')])]) }]);
  assert.deepEqual(await scanFake(f1), { nenTang: 'meet', text: 'xin chào' });
  const f2 = fake(t, [{ process: 'Zoom', title: 'Zoom Meeting', root: node('w', 'Window', [node('Phụ đề', 'Group', [txt('một'), txt('hai')])]) }]);
  assert.deepEqual(await scanFake(f2), { nenTang: 'zoom', text: 'một\nhai' });
  const f3 = fake(t, [{ process: 'msedge', title: 'Lớp | Microsoft Teams - Microsoft Edge', root: node('w', 'Pane', [node('', 'Group', [txt('web teams')], { automationId: 'closed-captions-renderer' })]) }]);
  assert.deepEqual(await scanFake(f3), { nenTang: 'teams', text: 'web teams' });
});

test('caption-scan: không nền tảng / khung rỗng / tab trình duyệt khác → không có gì', async t => {
  const f = fake(t, [
    { process: 'notepad', title: 'Microsoft Teams ghi chép', root: node('w', 'Window', [node('Live captions', 'Group', [txt('không đọc')])]) },
    { process: 'chrome', title: 'YouTube - Google Chrome', root: node('w', 'Pane', [node('Captions', 'Region', [txt('không đọc')])]) },
    { process: 'ms-teams', title: 'Microsoft Teams', root: node('w', 'Window', [node('Live captions', 'Group', [])]) },
  ]);
  assert.equal(await scanFake(f), null);
});

const EV = [{ kind: 'Class', title: 'IT2000 · Nhập môn', start: '2026-11-25T09:00:00+07:00', end: '2026-11-25T11:00:00+07:00' }];
function setup(t, { scans = [], claude = async () => 'TÓM TẮT GIẢ', state = { ok: true }, startAt = '2026-11-25T02:30:00Z' } = {}) {
  const store = openStore(tmp(t));
  let clock = Date.parse(startAt), i = 0;
  const calls = [];
  const lec = createLecture({ store, L, O, now: () => new Date(clock), scan: async () => scans[i++] ?? null,
    runClaude: async s => { calls.push(s); return claude(s); }, claudeState: () => state,
    schedule: () => ({ events: EV, overrides: [] }), setTimer: () => null, clearTimer: () => {} });
  return { store, lec, calls, adv: s => { clock += s * 1000; } };
}
const readL = (dir, f) => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));

test('phiên: dừng trong giờ học → Claude ghi nhanh; đủ tệp phiên, JSONL ghi nối, note có nguồn từng khối', async t => {
  const { store, lec, calls, adv } = setup(t, { scans: [tm('Hôm nay học'), tm('Hôm nay học đệ quy'), tm('Hôm nay học đệ quy\nBài tập nộp thứ sáu')] });
  const [c, r] = lec.start();
  assert.equal(c, 200);
  assert.match(r.id, /^2026-11-25_IT2000_\d{4}$/);
  assert.equal(r.meta.buoi.title, 'IT2000 · Nhập môn');
  const dir = join(store.dir, 'lectures', r.id);
  for (const f of ['meta.json', 'caption.jsonl', 'caption-spans.jsonl', 'audio.jsonl']) assert.ok(existsSync(join(dir, f)), f);
  for (let k = 0; k < 3; k++) { adv(2.5); await lec.tick(); }
  assert.deepEqual(readL(dir, 'caption.jsonl').map(x => x.text), ['Hôm nay học đệ quy']);
  assert.equal(lec.status().phuDe.dangBat, true);
  adv(60);
  const [c2, s] = await lec.stop();
  assert.equal(c2, 200);
  assert.equal(s.meta.boXuLy, 'claude');
  assert.equal(s.meta.nguonDung, 'live_caption');
  assert.deepEqual(readL(dir, 'caption.jsonl').map(x => x.text), ['Hôm nay học đệ quy', 'Bài tập nộp thứ sáu']);
  assert.deepEqual(readL(dir, 'caption-spans.jsonl'), [{ from: 2.5, to: 7.5 }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^\[phụ đề 00:02–00:07\] Hôm nay học đệ quy Bài tập nộp thứ sáu$/);
  const note = readFileSync(join(dir, 'note.md'), 'utf8');
  assert.match(note, /Claude \(ghi nhanh\)/);
  assert.match(note, /TÓM TẮT GIẢ/);
  assert.match(note, /\[phụ đề /);
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  assert.ok(meta.dungLuc && meta.lyDo);
  assert.equal(store.readJsonl('lecture-queue').length, 0);
  assert.equal(lec.status().dangGhi, false);
});

test('phiên: Claude lỗi / hết giờ → rơi Gemini, ghi lý do, xếp hàng lecture', async t => {
  const { store, lec } = setup(t, { scans: [tm('một câu đủ dài')], claude: async () => { throw new Error('hết giờ 120 s'); } });
  lec.start(); await lec.tick();
  const [, s] = await lec.stop();
  assert.equal(s.meta.boXuLy, 'gemini');
  assert.match(s.meta.lyDo, /Claude lỗi \(hết giờ 120 s\)/);
  assert.deepEqual(store.readJsonl('lecture-queue').map(q => [q.thuMuc, q.caller]), [[s.id, 'lecture']]);
});

test('phiên: dừng sau giờ học → Gemini, không gọi Claude; Claude không chạy được → Gemini có lý do', async t => {
  const a = setup(t, { scans: [tm('chữ')] });
  a.lec.start(); await a.lec.tick(); a.adv(3 * 3600);
  const [, s] = await a.lec.stop();
  assert.equal(s.meta.boXuLy, 'gemini');
  assert.equal(a.calls.length, 0);
  assert.match(s.meta.lyDo, /ngoài khung buổi học/);
  const b = setup(t, { scans: [tm('chữ')], state: { ok: false, reason: 'hạn mức tuần ≥ trần' } });
  b.lec.start(); await b.lec.tick();
  const [, s2] = await b.lec.stop();
  assert.equal(s2.meta.boXuLy, 'gemini');
  assert.match(s2.meta.lyDo, /hạn mức tuần ≥ trần/);
  assert.equal(b.calls.length, 0);
});

test('phiên: không bắt được phụ đề nào → nguồn recorder, không có chữ thì không gọi Claude', async t => {
  const { lec, calls } = setup(t, { scans: [null, null] });
  const [, r] = lec.start({ maMon: 'MI1111' });
  assert.match(r.id, /_MI1111_/);
  await lec.tick(); await lec.tick();
  const [, s] = await lec.stop();
  assert.equal(s.meta.nguonDung, 'recorder');
  assert.equal(s.meta.boXuLy, 'gemini');
  assert.match(s.meta.lyDo, /Không có chữ/);
  assert.equal(calls.length, 0);
  assert.match(s.meta.amThanh, /chưa làm/);
});

test('phiên: lỗi quét được đếm, không làm hỏng phiên; ngoài giờ → thư mục ngoai-gio; trùng tên thêm hậu tố', async t => {
  const store = openStore(tmp(t));
  const lec = createLecture({ store, L, O, now: () => new Date('2026-11-25T14:00:00Z'), scan: async () => { throw new Error('UIA hỏng'); },
    runClaude: async () => 'x', claudeState: () => ({ ok: true }), schedule: () => ({ events: EV, overrides: [] }), setTimer: () => null, clearTimer: () => {} });
  const [, r] = lec.start();
  assert.match(r.id, /_ngoai-gio_/);
  await lec.tick();
  assert.equal(lec.status().loiQuet, 1);
  assert.match(lec.status().loiCuoi, /UIA hỏng/);
  await lec.stop();
  const [, r2] = lec.start();
  assert.equal(r2.id, `${r.id}-2`);
  await lec.stop();
});

test('lecture-api: GET trạng thái, bắt đầu hai lần → 409, dừng khi không ghi → 409, đường lạ → null/404', async t => {
  const { lec } = setup(t);
  const api = createLectureApi({ lecture: lec });
  assert.deepEqual(api.get('/api/lecture'), [200, { dangGhi: false, cuoi: null }]);
  assert.equal(api.get('/api/khac'), null);
  assert.equal((await api.post('start', {}))[0], 200);
  assert.equal((await api.post('start', {}))[0], 409);
  assert.equal(api.get('/api/lecture')[1].dangGhi, true);
  assert.equal((await api.post('stop', {}))[0], 200);
  assert.equal((await api.post('stop', {}))[0], 409);
  assert.equal((await api.post('xoa', {}))[0], 404);
});

test('trạng thái Claude từ kho: thiếu / cũ → không chạy được; mới + ok → chạy', t => {
  const store = openStore(tmp(t));
  const now = () => new Date('2026-11-25T05:00:00Z');
  assert.equal(claudeStateFromStore(store, now).ok, false);
  store.writeJson('claude-state', { ok: true, at: '2026-11-25T04:50:00Z' });
  assert.deepEqual(claudeStateFromStore(store, now), { ok: true });
  store.writeJson('claude-state', { ok: true, at: '2026-11-25T03:00:00Z' });
  assert.equal(claudeStateFromStore(store, now).ok, false);
  store.writeJson('claude-state', { ok: false, reason: 'extra usage bật', at: '2026-11-25T04:59:00Z' });
  assert.deepEqual(claudeStateFromStore(store, now), { ok: false, reason: 'extra usage bật' });
});

// ---------- Trình chạy claude: tệp chạy giả, không gọi claude thật ----------
test('makeClaudeRunner: -p --model qua stdin, nhận chữ; hết giờ → lỗi; mã thoát ≠ 0 → lỗi', async t => {
  const d = tmp(t);
  const ok = join(d, 'fake-claude.mjs');
  writeFileSync(ok, `let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{process.stdout.write('GIA args='+process.argv.slice(2).join(',')+' len='+(s.includes('---')?'co':'khong'))})`);
  const slow = join(d, 'slow.mjs'); writeFileSync(slow, 'setTimeout(()=>{}, 10000)');
  const bad = join(d, 'bad.mjs'); writeFileSync(bad, "process.stderr.write('hong');process.exit(3)");
  const run = f => makeClaudeRunner({ cmd: process.execPath, prefixArgs: [f], model: 'haiku', timeoutMs: 1500 });
  assert.equal(await run(ok)('chữ bài giảng'), 'GIA args=-p,--model,haiku len=co');
  await assert.rejects(run(slow)('x'), /hết giờ/);
  await assert.rejects(run(bad)('x'), /mã thoát 3: hong/);
  assert.match(CLAUDE_PROMPT, /KHÔNG làm bài tập/);
});
