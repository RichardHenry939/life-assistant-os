// Ví thời gian phía máy chủ: một nơi giữ trạng thái (data/wallet.json) và gọi luật lõi (wallet, focusday, confirm, plan).
// Máy tính (/api/wallet/*) và điện thoại (/api/phone/wallet/*, /api/phone/camp-rest) dùng chung các hàm dưới; chỉ khác bước xác nhận.
import { randomBytes, randomInt } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dayFrames } from './settings.mjs';

const LIB = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib');
export const loadWalletCore = async () => {
  const [W, FD, C, P, T] = await Promise.all(['wallet', 'focusday', 'confirm', 'plan', 'time'].map(m => import(pathToFileURL(join(LIB, m, 'index.js')).href)));
  return { W, FD, C, P, T };
};

const FILE = 'wallet';
export const MODES = Object.freeze(['normal', 'camp', 'rest']);
// Dải Camp/Rest của máy tính là 2 tuần từ hôm nay.
export const MODE_DAYS = 14;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MSSV_RE = /^\d{6,12}$/;

/**
 * deps: store, settings, core (loadWalletCore()), events(day) -> [{kind,title,start,end}] (lịch hôm nay, dạng lõi),
 * mssv {check(s)} (phone), now(), rnd() ∈ [0,1).
 */
export function openWallet({ store, settings = null, core, events = async () => [], mssv = null, now = () => new Date(),
  rnd = () => randomInt(0, 2 ** 31) / 2 ** 31 } = {}) {
  const { W, FD, C, P, T } = core;
  const newId = () => randomBytes(6).toString('hex');
  const ctx = () => ({ now: now(), newId });
  const frames = () => { try { return settings ? dayFrames(settings) : null; } catch { return null; } };

  function load() {
    let j = null;
    try { j = store.readJson(FILE); } catch {}
    const st = j?.state && typeof j.state === 'object' ? { ...W.empty(), ...j.state } : W.empty();
    return { v: 1, state: st, che_do: j?.che_do && typeof j.che_do === 'object' ? j.che_do : {}, ngay_tap_trung: j?.ngay_tap_trung ?? null,
      tu: typeof j?.tu === 'string' ? j.tu : null };
  }
  const save = k => store.writeJson(FILE, k);
  const today = () => T.dayOfInstant(now());
  const modeOf = (k, d = today()) => (MODES.includes(k.che_do[d]) ? k.che_do[d] : 'normal');

  // Lịch màu của ngày (như đồng hồ máy tính) để focusday.plan chừa giờ học / ngủ / ăn.
  async function busy(k) {
    const f = frames(), d = today();
    const inp = { events: await events(d), napFree: f ? [f.nap] : [['13:00', '15:00']], prep: [], sleepUntil: null, walk: { red: false, slot: null },
      walkActive: null, camp: modeOf(k) === 'camp', quiet: f?.quiet, meals: f?.meals };
    return P.dayPlan(d, inp).filter(s => s.color !== 'white').map(s => [s.start.slice(11, 16), s.end.slice(0, 10) > d ? '24:00' : s.end.slice(11, 16)]);
  }

  // Một nhịp: cộng khối trọn, chốt phiên hết giờ, ngày tập trung tự mở / chốt phiên.
  function step(k) {
    const c = ctx(), st = k.state, fd = k.ngay_tap_trung;
    W.settle(st, c);
    if (fd && !fd.off && fd.date === today()) {
      FD.enforce(st, fd, c);
      const mnow = T.minuteOfDay(c.now), win = fd.study.find(([a, b]) => T.hmToMin(a) <= mnow && mnow < T.hmToMin(b));
      if (win && !st.active && !st.held) {
        const left = T.hmToMin(win[1]) - mnow;
        if (left >= W.TOTAL_MIN) { const a = W.startFocus(st, Math.min(left, W.TOTAL_MAX), 'Ngày tập trung', c); a.day = today(); }
      }
    }
    if (!k.tu) k.tu = C.pickWord(rnd);
    return k;
  }

  async function view() {
    const k = step(load()); save(k);
    const st = k.state, c = ctx(), p = W.progress(st, c), [gate, miss] = W.funGate(st, c);
    const f = frames();
    const [can, why] = FD.eligible({ now: c.now, quiet: f?.quiet, events: await events(today()), exams: [], extracurricular: { items: [] }, focusDay: k.ngay_tap_trung });
    const days = Array.from({ length: MODE_DAYS }, (_, i) => T.addDays(today(), i));
    return { at: c.now.toISOString(), so_du: W.balance(st), dang_chay: st.active ?? null, giu: st.held ?? null, tien_do: p,
      giai_tri: { duoc: gate && W.balance(st) > 0, thieu_khoi: miss }, thong_ke: W.stats(st, c),
      so: st.ledger.slice(-50).reverse(), che_do: Object.fromEntries(days.map(d => [d, modeOf(k, d)])),
      ngay_tap_trung: k.ngay_tap_trung, bat_ngay_tap_trung: { duoc: can, ly_do: why || null },
      tu_xac_nhan: k.tu, ngay_hom_nay: C.ddmmyy(today()) };
  }

  const err = e => [409, { ok: false, error: String(e?.message ?? e).slice(0, 200) }];
  const done = async k => { save(k); return [200, { ok: true, ...(await view()) }]; };

  // Bước xác nhận: máy tính gõ lại từ máy chủ phát (`tu`); điện thoại gõ MSSV (so bằng hàm kiểm sẵn có, không lưu / log / trả lại).
  async function confirmed(k, by, body, twice = false) {
    if (by === 'phone') {
      const a = String(body?.mssv ?? '').trim();
      if (twice && a !== String(body?.mssv2 ?? '').trim()) return 'hai lần MSSV không khớp';
      if (!MSSV_RE.test(a) || !mssv) return 'MSSV chưa đúng';
      let ok = false;
      try { ok = !!(await mssv.check(a)); } catch { ok = false; }
      return ok ? null : 'MSSV chưa đúng';
    }
    if (!C.checkWord(k.tu ?? '', String(body?.tu ?? ''))) return 'từ xác nhận chưa đúng';
    if (twice && !C.checkWord(k.tu ?? '', String(body?.tu2 ?? ''))) return 'từ xác nhận (lần 2) chưa đúng';
    return null;
  }

  /** {action:'start', total, subject?, tu|mssv} | {action:'pause'|'resume'}. */
  async function focus(body, by = 'may') {
    const k = step(load()), c = ctx(), a = body?.action;
    if (a === 'start') {
      const why = await confirmed(k, by, body);
      if (why) return [403, { ok: false, error: why }];
      const total = Number(body?.total);
      if (!Number.isInteger(total)) return [400, { ok: false, error: 'total phải là số phút nguyên' }];
      const subject = body?.subject == null || body.subject === '' ? null : String(body.subject).slice(0, W.TEXT_MAX);
      try { W.startFocus(k.state, total, subject, c); } catch (e) { return err(e); }
      k.tu = C.pickWord(rnd);
      return done(k);
    }
    if (a === 'pause' || a === 'resume') {
      try { (a === 'pause' ? W.pause : W.resume)(k.state, c); } catch (e) { return err(e); }
      return done(k);
    }
    return [400, { ok: false, error: "action phải là 'start' | 'pause' | 'resume'" }];
  }

  /** {action:'start'|'end'} giải trí. */
  async function fun(body) {
    const k = step(load()), c = ctx(), a = body?.action;
    if (a !== 'start' && a !== 'end') return [400, { ok: false, error: "action phải là 'start' | 'end'" }];
    try { if (a === 'start') W.startFun(k.state, c); else W.endFun(k.state, c); } catch (e) { return err(e); }
    return done(k);
  }

  /** {ngay: YYYY-MM-DD trong 14 ngày từ hôm nay, che_do: normal|camp|rest}. */
  async function mode(body) {
    const d = String(body?.ngay ?? ''), m = body?.che_do;
    if (!DAY_RE.test(d) || d < today() || d > T.addDays(today(), MODE_DAYS - 1)) return [400, { ok: false, error: `ngày phải trong ${MODE_DAYS} ngày từ hôm nay` }];
    if (!MODES.includes(m)) return [400, { ok: false, error: `che_do phải là ${MODES.join(' | ')}` }];
    const k = load();
    if (m === 'normal') delete k.che_do[d]; else k.che_do[d] = m;
    for (const x of Object.keys(k.che_do)) if (x < today()) delete k.che_do[x];
    return done(k);
  }

  /** Bật ngày tập trung: {ngay: 'DD/MM/YY' hôm nay, tu, tu2} (máy) | {ngay, mssv, mssv2} (điện thoại). */
  async function focusDay(body, by = 'may') {
    const k = step(load()), c = ctx(), d = today();
    if (String(body?.ngay ?? '').trim() !== C.ddmmyy(d)) return [400, { ok: false, error: 'Ngày chưa đúng (gõ ngày hôm nay dạng DD/MM/YY).' }];
    const why = await confirmed(k, by, body, true);
    if (why) return [403, { ok: false, error: why }];
    const f = frames();
    const [can, reason] = FD.eligible({ now: c.now, quiet: f?.quiet, events: await events(d), exams: [], extracurricular: { items: [] }, focusDay: k.ngay_tap_trung });
    if (!can) return [409, { ok: false, error: reason }];
    const pl = FD.plan(d, await busy(k), f?.quiet);
    k.ngay_tap_trung = { date: d, study: pl.study, fun: pl.fun, off: null, source: by === 'phone' ? 'điện thoại' : 'bấm tay' };
    k.tu = C.pickWord(rnd);
    step(k);
    return done(k);
  }

  return { view, focus, fun, mode, focusDay, tick: () => save(step(load())), load };
}

export const ROUTES = Object.freeze({
  '/api/wallet/focus': ['focus', 'may'], '/api/wallet/giai-tri': ['fun', 'may'], '/api/wallet/che-do': ['mode', 'may'], '/api/wallet/ngay-tap-trung': ['focusDay', 'may'],
  '/api/phone/wallet/focus': ['focus', 'phone'], '/api/phone/wallet/giai-tri': ['fun', 'phone'], '/api/phone/camp-rest': ['mode', 'phone'],
  '/api/phone/wallet/ngay-tap-trung': ['focusDay', 'phone'],
});

/** route(req,res,ctx) → true nếu đã xử lý. GET /api/wallet (máy). POST theo ROUTES; lối máy cần allowWrite, lối điện thoại đã qua phone-gate. */
export function register({ open, tickMs = 0 } = {}) {
  let wP = null;
  const w = () => (wP ??= open());
  if (tickMs > 0) setInterval(() => { w().then(x => x.tick()).catch(() => {}); }, tickMs).unref?.();
  return async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (p === '/api/wallet') {
      if (remote) { send(res, 404, { error: 'khong co api' }); return true; }
      if (req.method !== 'GET') { send(res, 405, { error: 'chi GET' }); return true; }
      send(res, 200, await (await w()).view()); return true;
    }
    const r = ROUTES[p];
    if (!r) return false;
    if (remote && r[1] !== 'phone') { send(res, 404, { error: 'khong co api' }); return true; }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi POST' }); return true; }
    if (!remote) { const why = allowWrite(req); if (why) { send(res, 403, { error: why }); return true; } }
    let body;
    try { body = JSON.parse((await readBody(req, 4096)) || '{}'); } catch { send(res, 400, { error: 'than JSON' }); return true; }
    const [c, out] = await (await w())[r[0]](body, r[1]);
    send(res, c, out); return true;
  };
}
