// Tự do ôn tập (uc_freerevision): UC ghi sổ NotebookLM ↔ môn, phiên ôn dùng sổ nào, bài kiểm tra do phiên tạo + điểm.
// Đủ 2 điều kiện mới huỷ ngày tập trung D-2/D-1 của kỳ thi gần nhất môn đó. UC không tạo bài, không chấm; API chỉ 127.0.0.1.
import { mkdirSync, writeFileSync, renameSync, readFileSync, rmSync, existsSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DEFAULT_DATA_DIR } from './store.mjs';
import { isoLocal, focusDoc } from './locks-signal.mjs';
import { DAYS_BEFORE } from '../core/src/exam/exam.ts';
import { plan as fdPlan } from '../core/src/focusday/focusday.ts';
import { DEFAULT_QUIET, nightEnd, nightStart } from '../core/src/time/quiet.ts';
import { addDays, dayOfInstant, hmToMin, minuteOfDay } from '../core/src/time/clock.ts';

export const PREFIX = '/api/freerevision';
export const PASS = 0.8;
// Chặn lối "bài 1 câu đúng 1/1 = 100%". Chốt an toàn, không đưa ra Cài đặt.
export const MIN_QUESTIONS = 10;
export const SESSION_TTL_MS = 24 * 3600 * 1000;
export const STATUS_DONE = 'on tap xong, ket qua dam bao';
const MAX_OPS = 500;
// Trùng bộ lọc hust.test-util.ts của lõi (môn tự bật ngày tập trung); khi có gói trường thật thì import từ đó.
export const HUST_COUNTS = code => /^(MI|PH|IT|EE|ET)\d/i.test(code);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const COURSE_RE = /^[A-Z]{2,4}\d{4}[A-Z]?$/;
const course = v => (typeof v === 'string' ? v.trim().toUpperCase() : '');
const okId = v => typeof v === 'string' && ID_RE.test(v);
const keyOf = (code, date) => `${code}|${date}`;

// Lịch thi: FAMI (school-latest.json) + nhập tay (exams.json). Chỉ lấy mã, tên, ngày.
export function loadExams(dataDir) {
  const rd = f => { try { return JSON.parse(readFileSync(join(dataDir, f), 'utf8')); } catch { return null; } };
  const out = new Map();
  const add = (code, name, date, src) => {
    code = course(code);
    if (!COURSE_RE.test(code) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return;
    const k = keyOf(code, date);
    if (!out.has(k)) out.set(k, { code, name: String(name ?? ''), date, src });
  };
  for (const e of rd('school-latest.json')?.fami?.exams ?? []) add(e.ma_hp, e.ten_hp, String(e.ngay ?? '').slice(0, 10), 'fami');
  for (const e of rd('exams.json')?.items ?? []) add(e.code, e.name, String(e.start ?? '').slice(0, 10), 'tay');
  return [...out.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function nearestExam(code, today, exams) {
  return exams.find(e => e.code === code && e.date > today) ?? null;
}

// Mọi kỳ thi mà hôm nay là D-1/D-2 (không chỉ ngày gần nhất như exam.upcoming): huỷ môn A không được tắt luôn môn B.
export function autoFocus(now, exams, freed = {}, { quiet = DEFAULT_QUIET, counts = HUST_COUNTS } = {}) {
  const today = dayOfInstant(now);
  const days = new Map(DAYS_BEFORE.map(n => [addDays(today, n), n]));
  const list = exams.filter(e => counts(e.code) && days.has(e.date))
    .map(e => ({ ...e, d: `D-${days.get(e.date)}`, freed: Boolean(freed[keyOf(e.code, e.date)]) }));
  const active = list.filter(e => !e.freed);
  const hm = minuteOfDay(now), wake = nightEnd(today, quiet), sleep = nightStart(today, quiet);
  const awake = hm >= hmToMin(wake) && hm < hmToMin(sleep);
  let until = null;
  if (active.length && awake) {
    const end = Date.parse(`${today}T${sleep}:00+07:00`);
    until = new Date(Math.min(end, now.getTime() + 9 * 3600e3));
  }
  const focusDay = list.length ? {
    date: today, ...fdPlan(today, [], quiet),
    off: active.length ? null : { at: isoLocal(now), loai: 'freerevision' },
    source: `tu bat ${list.map(e => `${e.d} ${e.code}`).join(', ')}`,
  } : null;
  return { date: today, exams: list, on: active.length > 0, focusDay, focus: focusDoc(until) };
}

function readState(file) {
  try { const s = JSON.parse(readFileSync(file, 'utf8')); if (s && s.v === 1) return s; } catch {}
  return { v: 1, notebooks: {}, sessions: {}, quizzes: {}, freed: {}, ops: {} };
}
function writeAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try { writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' }); renameSync(tmp, file); }
  catch (e) { try { rmSync(tmp, { force: true }); } catch {} throw e; }
}

export function openFreeRevision({ dir, dataDir, now = () => new Date(), exams = () => loadExams(dataDir), quiet = () => DEFAULT_QUIET } = {}) {
  if (!dir) throw new Error('thiếu thư mục');
  mkdirSync(dir, { recursive: true });
  const FILE = join(dir, 'state.json'), LOG = join(dir, 'nhat-ky.jsonl');
  const log = rec => { try { appendFileSync(LOG, JSON.stringify(rec) + '\n', 'utf8'); } catch {} };

  const sessionOf = (st, sid, t) => {
    const s = st.sessions[sid];
    if (!s) return [null, [404, 'phien chua khai bao']];
    if (t - Date.parse(s.at) > SESSION_TTL_MS) return [null, [409, 'phien qua han, mo phien moi']];
    return [s, null];
  };

  const ACTIONS = {
    notebook(st, b, t) {
      const id = b.notebook_id, c = course(b.course);
      if (!okId(id)) return [400, 'notebook_id'];
      if (!COURSE_RE.test(c)) return [400, 'course'];
      const used = Object.values(st.sessions).some(s => s.used.includes(id));
      const cur = st.notebooks[id];
      const next = { course: c, title: String(b.title ?? cur?.title ?? '').slice(0, 200), bao_tron: b.bao_tron === true };
      if (cur && cur.course === next.course && cur.bao_tron === next.bao_tron && cur.title === next.title) return [200, { lap: true, notebook: cur }];
      // Sổ đã dùng mà đổi môn / phạm vi thì điều kiện phiên cũ đổi theo → đóng băng.
      if (cur && used) return [409, 'so da dung trong phien, khong doi duoc'];
      st.notebooks[id] = { ...next, at: isoLocal(new Date(t)) };
      return [200, { notebook: st.notebooks[id] }];
    },
    session(st, b, t, ex) {
      const sid = b.session_id, c = course(b.course);
      if (!okId(sid)) return [400, 'session_id'];
      if (b.context !== 'on_thi') return [400, 'context phai la on_thi'];
      if (!COURSE_RE.test(c)) return [400, 'course'];
      const cur = st.sessions[sid];
      if (cur) return cur.course === c ? [200, { lap: true, session: cur }] : [409, 'phien da khai bao mon khac'];
      const e = nearestExam(c, dayOfInstant(new Date(t)), ex);
      if (!e) return [409, 'mon khong co lich thi sap toi'];
      st.sessions[sid] = { course: c, context: 'on_thi', exam: keyOf(e.code, e.date), used: [], at: isoLocal(new Date(t)) };
      return [200, { session: st.sessions[sid] }];
    },
    use(st, b, t) {
      const [s, err] = sessionOf(st, b.session_id, t); if (err) return err;
      const nb = st.notebooks[b.notebook_id];
      if (!nb) return [404, 'so chua gan mon'];
      if (nb.course !== s.course) return [409, 'so gan mon khac'];
      if (s.used.includes(b.notebook_id)) return [200, { lap: true, used: s.used }];
      s.used.push(b.notebook_id);
      return [200, { used: s.used }];
    },
    quiz(st, b, t) {
      const [s, err] = sessionOf(st, b.session_id, t); if (err) return err;
      const qid = b.quiz_id, ids = Array.isArray(b.notebook_ids) ? [...new Set(b.notebook_ids)] : [];
      if (!okId(qid)) return [400, 'quiz_id'];
      if (!Number.isInteger(b.so_cau) || b.so_cau < MIN_QUESTIONS || b.so_cau > 500) return [400, `so_cau >= ${MIN_QUESTIONS}`];
      if (!ids.length) return [400, 'notebook_ids'];
      const cur = st.quizzes[qid];
      if (cur) return cur.session_id === b.session_id && cur.so_cau === b.so_cau && cur.notebook_ids.join() === ids.join()
        ? [200, { lap: true, quiz: cur }] : [409, 'quiz_id da dung'];
      if (ids.some(id => st.notebooks[id]?.course !== s.course)) return [409, 'co so khong thuoc mon cua phien'];
      if (ids.some(id => !s.used.includes(id))) return [409, 'co so phien chua dung'];
      st.quizzes[qid] = { session_id: b.session_id, course: s.course, notebook_ids: ids, so_cau: b.so_cau, at: isoLocal(new Date(t)), diem: null };
      return [200, { quiz: st.quizzes[qid] }];
    },
    score(st, b, t) {
      const [s, err] = sessionOf(st, b.session_id, t); if (err) return err;
      const q = st.quizzes[b.quiz_id];
      if (!q) return [404, 'bai chua dang ky'];
      if (q.session_id !== b.session_id) return [403, 'bai khong do phien nay tao'];
      const { dung, tong } = b;
      if (!Number.isInteger(dung) || !Number.isInteger(tong) || tong !== q.so_cau || dung < 0 || dung > tong) return [400, 'dung / tong'];
      // Một bài chỉ nhận điểm một lần: trượt thì phiên phải tạo bài mới, không gửi lại điểm cho bài cũ.
      if (q.diem) return q.diem.dung === dung && q.diem.tong === tong ? [200, { lap: true, quiz: q }] : [409, 'bai da co diem'];
      q.diem = { dung, tong, ty_le: Math.round(dung / tong * 1000) / 1000, at: isoLocal(new Date(t)) };
      return [200, { quiz: q, dat: q.diem.ty_le >= PASS }];
    },
    free(st, b, t, ex) {
      const [s, err] = sessionOf(st, b.session_id, t); if (err) return err;
      const today = dayOfInstant(new Date(t));
      const e = nearestExam(s.course, today, ex);
      if (!e) return [409, 'mon khong con lich thi sap toi'];
      const key = keyOf(e.code, e.date);
      if (st.freed[key]) return [200, { lap: true, trang_thai: STATUS_DONE, freed: st.freed[key] }];
      const thieu = [];
      const cover = s.used.filter(id => st.notebooks[id]?.course === s.course && st.notebooks[id]?.bao_tron);
      if (s.context !== 'on_thi') thieu.push('phien khong o ngu canh on thi');
      if (!cover.length) thieu.push('phien chua dung so bao tron noi dung thi');
      const q = st.quizzes[b.quiz_id];
      if (!q || q.session_id !== b.session_id) thieu.push('bai kiem tra khong do phien nay tao');
      else if (!q.diem) thieu.push('bai chua co diem');
      else if (q.diem.ty_le < PASS) thieu.push(`diem ${q.diem.dung}/${q.diem.tong} duoi ${PASS * 100}%`);
      if (thieu.length) return [409, { error: 'chua du dieu kien', thieu }];
      st.freed[key] = { code: e.code, date: e.date, session_id: b.session_id, quiz_id: b.quiz_id, so: cover, ty_le: q.diem.ty_le, at: isoLocal(new Date(t)) };
      return [200, { trang_thai: STATUS_DONE, freed: st.freed[key] }];
    },
  };

  function act(action, body) {
    const fn = ACTIONS[action];
    if (!fn) return [404, { error: 'khong co' }];
    const t = now().getTime(), b = body && typeof body === 'object' ? body : {};
    const st = readState(FILE);
    const op = okId(b.op_id) ? b.op_id : null;
    // Cầu đẩy từ connector có thể gửi lại cùng lệnh: trả đúng kết quả cũ, không làm lại.
    if (op && st.ops[op]) {
      const o = st.ops[op];
      log({ at: isoLocal(new Date(t)), action, op_id: op, lap_op: true, code: o.code });
      return [o.code, { ...o.body, lap_op: true }];
    }
    let code, out;
    try { [code, out] = fn(st, b, t, exams()); } catch (e) { code = 500; out = String(e?.message ?? e); }
    const res = typeof out === 'string' ? { error: out } : out;
    if (op) {
      st.ops[op] = { code, body: res, at: t };
      const ks = Object.keys(st.ops);
      if (ks.length > MAX_OPS) for (const k of ks.sort((a, z) => st.ops[a].at - st.ops[z].at).slice(0, ks.length - MAX_OPS)) delete st.ops[k];
    }
    if (code === 200 || op) writeAtomic(FILE, st);
    const pick = ['session_id', 'notebook_id', 'quiz_id', 'course', 'so_cau', 'dung', 'tong', 'bao_tron'];
    log({ at: isoLocal(new Date(t)), action, op_id: op, code, ...Object.fromEntries(pick.filter(k => k in b).map(k => [k, b[k]])),
      ...(res.lap ? { lap: true } : {}), ...(res.error ? { error: res.error, thieu: res.thieu } : {}), ...(res.trang_thai ? { trang_thai: res.trang_thai } : {}) });
    return [code, res];
  }

  function status() {
    const st = readState(FILE), n = now();
    const tail = existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean).slice(-50).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
    return { auto: autoFocus(n, exams(), st.freed, { quiet: quiet() }), notebooks: st.notebooks, sessions: st.sessions,
      quizzes: st.quizzes, freed: st.freed, nhat_ky: tail, nguong: PASS, so_cau_toi_thieu: MIN_QUESTIONS };
  }

  const isFreed = (code, date) => Boolean(readState(FILE).freed[keyOf(course(code), date)]);
  const auto = () => autoFocus(now(), exams(), readState(FILE).freed, { quiet: quiet() });
  return { act, status, isFreed, auto };
}

// Máy chủ gọi một lần: register({dir, dataDir}) → route(req, res, ctx) trả true nếu đã xử lý. Lối Tailscale (điện thoại) không thấy.
export function register({ dir, dataDir = process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, now, quiet } = {}) {
  const fr = openFreeRevision({ dir: dir ?? join(dataDir, 'freerevision'), dataDir, now, quiet });
  const route = async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (p !== PREFIX && !p.startsWith(PREFIX + '/')) return false;
    if (remote) { send(res, 404, { error: 'khong co api' }); return true; }
    if (p === PREFIX) {
      if (req.method !== 'GET') send(res, 405, { error: 'chi GET' }); else send(res, 200, fr.status());
      return true;
    }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi POST' }); return true; }
    const why = allowWrite(req); if (why) { send(res, 403, { error: why }); return true; }
    let body;
    try { body = JSON.parse(await readBody(req, 16384)); } catch { send(res, 400, { error: 'than JSON' }); return true; }
    const [c, r] = fr.act(p.slice(PREFIX.length + 1), body);
    send(res, c, r); return true;
  };
  route.api = fr;
  return route;
}
