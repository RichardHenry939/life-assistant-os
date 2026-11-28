import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { openFreeRevision, autoFocus, loadExams, register, MIN_QUESTIONS, STATUS_DONE } from './freerevision.mjs';

const at = s => new Date(s);
function mk(nowIso = '2030-01-08T09:00:00+07:00', exams = [{ code: 'MI1111', name: 'Giải tích mẫu', date: '2030-01-10' }]) {
  const dir = mkdtempSync(join(tmpdir(), 'fr-'));
  let now = at(nowIso);
  const fr = openFreeRevision({ dir, dataDir: dir, now: () => now, exams: () => exams });
  return { dir, fr, set: s => { now = at(s); }, done: () => rmSync(dir, { recursive: true, force: true }) };
}
function happy(fr, { dung = 9, tong = 10, sid = 's1', qid = 'q1' } = {}) {
  assert.equal(fr.act('notebook', { notebook_id: 'nb1', course: 'mi1111', title: 'Sổ mẫu', bao_tron: true })[0], 200);
  assert.equal(fr.act('session', { session_id: sid, course: 'MI1111', context: 'on_thi' })[0], 200);
  assert.equal(fr.act('use', { session_id: sid, notebook_id: 'nb1' })[0], 200);
  assert.equal(fr.act('quiz', { session_id: sid, quiz_id: qid, notebook_ids: ['nb1'], so_cau: tong })[0], 200);
  assert.equal(fr.act('score', { session_id: sid, quiz_id: qid, dung, tong })[0], 200);
  return fr.act('free', { session_id: sid, quiz_id: qid });
}

test('đủ hai điều kiện và điểm >= 80% thì ôn tập xong, ngày tập trung D-2 tắt', () => {
  const t = mk();
  assert.equal(t.fr.auto().on, true);
  const [c, r] = happy(t.fr, { dung: 8 });
  assert.equal(c, 200); assert.equal(r.trang_thai, STATUS_DONE);
  const a = t.fr.auto();
  assert.equal(a.on, false); assert.equal(a.focus.focus, false); assert.equal(a.focusDay.off.loai, 'freerevision');
  assert.equal(t.fr.isFreed('MI1111', '2030-01-10'), true);
  t.done();
});

test('điểm dưới 80% không tự do, và không gửi lại điểm khác cho cùng bài', () => {
  const t = mk();
  const [c, r] = happy(t.fr, { dung: 7 });
  assert.equal(c, 409); assert.match(r.thieu.join(), /duoi 80%/);
  assert.equal(t.fr.act('score', { session_id: 's1', quiz_id: 'q1', dung: 10, tong: 10 })[0], 409);
  assert.equal(t.fr.auto().on, true);
  t.done();
});

test('sổ không bao trọn nội dung thi thì chưa đủ điều kiện 1', () => {
  const t = mk();
  t.fr.act('notebook', { notebook_id: 'nb1', course: 'MI1111', bao_tron: false });
  t.fr.act('session', { session_id: 's1', course: 'MI1111', context: 'on_thi' });
  t.fr.act('use', { session_id: 's1', notebook_id: 'nb1' });
  t.fr.act('quiz', { session_id: 's1', quiz_id: 'q1', notebook_ids: ['nb1'], so_cau: 10 });
  t.fr.act('score', { session_id: 's1', quiz_id: 'q1', dung: 10, tong: 10 });
  const [c, r] = t.fr.act('free', { session_id: 's1', quiz_id: 'q1' });
  assert.equal(c, 409); assert.match(r.thieu.join(), /bao tron/);
  t.done();
});

test('bài do phiên khác tạo không dùng được để tự do', () => {
  const t = mk();
  happy(t.fr, { dung: 7, sid: 's1', qid: 'q1' });
  t.fr.act('session', { session_id: 's2', course: 'MI1111', context: 'on_thi' });
  t.fr.act('use', { session_id: 's2', notebook_id: 'nb1' });
  assert.equal(t.fr.act('score', { session_id: 's2', quiz_id: 'q1', dung: 10, tong: 10 })[0], 403);
  const [c, r] = t.fr.act('free', { session_id: 's2', quiz_id: 'q1' });
  assert.equal(c, 409); assert.match(r.thieu.join(), /khong do phien nay tao/);
  t.done();
});

test('phiên sai môn / không có lịch thi / sổ môn khác bị từ chối', () => {
  const t = mk();
  assert.equal(t.fr.act('session', { session_id: 's1', course: 'IT1108', context: 'on_thi' })[0], 409);
  assert.equal(t.fr.act('session', { session_id: 's1', course: 'MI1111', context: 'chat' })[0], 400);
  t.fr.act('notebook', { notebook_id: 'nbX', course: 'IT1108', bao_tron: true });
  t.fr.act('session', { session_id: 's1', course: 'MI1111', context: 'on_thi' });
  assert.equal(t.fr.act('use', { session_id: 's1', notebook_id: 'nbX' })[0], 409);
  assert.equal(t.fr.act('quiz', { session_id: 's1', quiz_id: 'q1', notebook_ids: ['nbX'], so_cau: 10 })[0], 409);
  t.done();
});

test('bài quá ít câu bị từ chối; sổ phiên chưa dùng không được làm nguồn bài', () => {
  const t = mk();
  t.fr.act('notebook', { notebook_id: 'nb1', course: 'MI1111', bao_tron: true });
  t.fr.act('notebook', { notebook_id: 'nb2', course: 'MI1111' });
  t.fr.act('session', { session_id: 's1', course: 'MI1111', context: 'on_thi' });
  t.fr.act('use', { session_id: 's1', notebook_id: 'nb1' });
  assert.equal(t.fr.act('quiz', { session_id: 's1', quiz_id: 'q1', notebook_ids: ['nb1'], so_cau: MIN_QUESTIONS - 1 })[0], 400);
  assert.equal(t.fr.act('quiz', { session_id: 's1', quiz_id: 'q1', notebook_ids: ['nb1', 'nb2'], so_cau: 10 })[0], 409);
  t.done();
});

test('gọi lặp: free lần hai trả lap, op_id trùng trả đúng kết quả cũ, nhật ký ghi đủ', () => {
  const t = mk();
  happy(t.fr);
  const [c2, r2] = t.fr.act('free', { session_id: 's1', quiz_id: 'q1' });
  assert.equal(c2, 200); assert.equal(r2.lap, true);
  const a = t.fr.act('notebook', { notebook_id: 'nb9', course: 'MI1111', op_id: 'op-1' });
  const b = t.fr.act('notebook', { notebook_id: 'nb9', course: 'IT1108', op_id: 'op-1' });
  assert.equal(b[1].lap_op, true); assert.equal(b[1].notebook.course, a[1].notebook.course);
  const log = readFileSync(join(t.dir, 'nhat-ky.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.ok(log.length >= 8);
  assert.ok(log.some(x => x.action === 'free' && x.trang_thai === STATUS_DONE));
  assert.ok(log.some(x => x.lap_op));
  t.done();
});

test('sổ đã dùng trong phiên không đổi môn / phạm vi được', () => {
  const t = mk();
  happy(t.fr, { dung: 7 });
  assert.equal(t.fr.act('notebook', { notebook_id: 'nb1', course: 'MI1111', bao_tron: false })[0], 409);
  t.done();
});

test('phiên quá 24 giờ hết hạn', () => {
  const t = mk('2030-01-07T08:00:00+07:00');
  t.fr.act('notebook', { notebook_id: 'nb1', course: 'MI1111', bao_tron: true });
  t.fr.act('session', { session_id: 's1', course: 'MI1111', context: 'on_thi' });
  t.set('2030-01-08T09:00:00+07:00');
  assert.equal(t.fr.act('use', { session_id: 's1', notebook_id: 'nb1' })[0], 409);
  t.done();
});

test('tự bật D-2/D-1, không bật D-0 / D-3, chỉ môn MI|PH|IT|EE|ET, đêm thì không tập trung', () => {
  const ex = [{ code: 'MI1111', date: '2030-01-10' }, { code: 'SSH1111', date: '2030-01-10' }];
  for (const [d, on] of [['2030-01-07', false], ['2030-01-08', true], ['2030-01-09', true], ['2030-01-10', false]]) {
    const r = autoFocus(at(`${d}T14:00:00+07:00`), ex);
    assert.equal(r.on, on, d);
    if (on) { assert.equal(r.exams.length, 1); assert.equal(r.focus.until, `${d}T22:00:00+07:00`); }
  }
  assert.equal(autoFocus(at('2030-01-08T09:00:00+07:00'), ex).focus.until, '2030-01-08T18:00:00+07:00');
  const n = autoFocus(at('2030-01-09T23:00:00+07:00'), ex);
  assert.equal(n.on, true); assert.equal(n.focus.focus, false);
});

test('tự do môn A không tắt ngày tập trung của môn B cùng khung', () => {
  const ex = [{ code: 'MI1111', date: '2030-01-09' }, { code: 'IT1108', date: '2030-01-10' }];
  const r = autoFocus(at('2030-01-08T09:00:00+07:00'), ex, { 'MI1111|2030-01-09': {} });
  assert.equal(r.on, true); assert.deepEqual(r.exams.map(e => [e.code, e.freed]), [['MI1111', true], ['IT1108', false]]);
});

test('lịch thi dời ngày thì tự do cũ không còn hiệu lực', () => {
  const r = autoFocus(at('2030-01-10T09:00:00+07:00'), [{ code: 'MI1111', date: '2030-01-12' }], { 'MI1111|2030-01-10': {} });
  assert.equal(r.on, true);
});

test('loadExams gộp FAMI và nhập tay, bỏ dòng hỏng', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fr-'));
  writeFileSync(join(dir, 'school-latest.json'), JSON.stringify({ fami: { exams: [{ ma_hp: 'MI1111', ten_hp: 'A', ngay: '2030-01-10' }, { ma_hp: 'x', ngay: '?' }] } }));
  writeFileSync(join(dir, 'exams.json'), JSON.stringify({ v: 1, items: [{ code: 'IT1108', name: 'B', start: '2030-01-11T08:00:00+07:00' }, { code: 'MI1111', start: '2030-01-10' }] }));
  assert.deepEqual(loadExams(dir).map(e => [e.code, e.date, e.src]), [['MI1111', '2030-01-10', 'fami'], ['IT1108', '2030-01-11', 'tay']]);
  rmSync(dir, { recursive: true, force: true });
});

test('API: chỉ 127.0.0.1, lối điện thoại 404, POST cần JSON + allowWrite', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fr-'));
  const route = register({ dir: join(dir, 'fr'), dataDir: dir, now: () => at('2030-01-08T09:00:00+07:00') });
  const send = (res, c, b) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
  const readBody = req => new Promise(r => { let s = ''; req.on('data', d => { s += d; }); req.on('end', () => r(s)); });
  const srv = createServer(async (req, res) => {
    const remote = req.headers['x-remote'] === '1';
    const allowWrite = r => (/^application\/json/.test(r.headers['content-type'] ?? '') ? null : 'can JSON');
    if (!(await route(req, res, { remote, send, readBody, allowWrite }))) send(res, 404, { error: 'ngoai' });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const j = { 'Content-Type': 'application/json' };
  assert.equal((await fetch(base + '/api/freerevision')).status, 200);
  assert.equal((await fetch(base + '/api/freerevision', { headers: { 'x-remote': '1' } })).status, 404);
  assert.equal((await fetch(base + '/api/freerevision/notebook', { method: 'POST', body: '{}' })).status, 403);
  const r = await fetch(base + '/api/freerevision/notebook', { method: 'POST', headers: j, body: JSON.stringify({ notebook_id: 'nb1', course: 'MI1111' }) });
  assert.equal(r.status, 200);
  assert.equal((await fetch(base + '/api/freerevision/khong-co', { method: 'POST', headers: j, body: '{}' })).status, 404);
  assert.equal((await fetch(base + '/api/khac')).status, 404);
  await new Promise(r => srv.close(r));
  rmSync(dir, { recursive: true, force: true });
});
