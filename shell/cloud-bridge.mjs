// Cầu đám mây → máy: kéo lệnh connector đã ký (uc-cloud/functions/bridge.js), kiểm chữ ký + hạn + danh sách cho phép, chạy, báo kết quả.
// Cấu hình data/cloud-bridge/bridge.json (script tao-tai-khoan-oauth.js của uc-cloud ghi); không có / enabled=false thì không làm gì.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';

const SKEW_MS = 5 * 60000, SEEN_MAX = 500, SEEN_DAYS = 7;
const BACKOFF_MAX_S = 300;

export function verify(payload, sig, key) {
  if (typeof payload !== 'string' || typeof sig !== 'string' || !key) return false;
  const want = Buffer.from(createHmac('sha256', key).update(payload).digest('base64url')), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

// Danh sách lệnh cho phép: tên lệnh → hàm chạy trên mô-đun của UC mới. Lệnh ngoài danh sách bị từ chối kể cả khi chữ ký đúng.
// Luật nghiệp vụ (huỷ 30 phút cuối, điểm ≥ 80%) nằm trong events.mjs / freerevision.mjs, không chép sang đây.
// Hàm trả { ok:false, msg|error } = máy từ chối theo luật (báo về connector kèm chi tiết), không phải lỗi chạy.
export const ALLOW = Object.freeze({
  them_lich: async (a, m) => {
    let ev = a;
    if (a.cau) {
      const d = need(await m.classify(), 'parseSentence')(a.cau, new Date(m.now()));
      if (!d.la_lich || d.thieu?.length || d.gio_mo_ho) return { ok: false, code: 'can_hoi', msg: 'Câu chưa đủ để thêm lịch: hỏi lại người dùng.', nhap: d };
      ev = { title: d.title, start: d.start, end: d.end, place: d.place, kind: d.kind, voi: d.voi };
    }
    return need(await m.events(), 'addEvent')({ ...ev, source: 'connector' });
  },
  huy_lich: async (a, m) => need(await m.events(), 'cancelEvent')(a.id, a.reason, a.da_bao != null ? { da_bao: a.da_bao } : {}),
  xem_lich: async (a, m) => {
    const from = a.from || new Date(m.now()).toISOString(), to = a.to || new Date(m.now() + 14 * 86400000).toISOString();
    return { ok: true, items: await need(await m.events(), 'listEvents')({ from, to }) };
  },
  freerevision: async (a, m, id) => {
    const fr = await m.freerevision();
    if (a.action === 'status') return { ok: true, ...fr.status() };
    const [code, res] = fr.act(a.action, { ...(a.body || {}), op_id: id });   // op_id = id lệnh: gửi lại không làm lại
    return { ok: code === 200, code, ...res };
  },
});

function need(mod, fn) {
  if (!mod || typeof mod[fn] !== 'function') throw new Error(`mô-đun chưa có ${fn}()`);
  return mod[fn];
}

const defaultMods = (now, dataDir) => {
  let fr = null;
  return {
    now,
    events: () => import('./events.mjs'),
    classify: () => import('./events-classify.mjs'),
    // Bản riêng trên cùng tệp trạng thái với API /api/freerevision (mỗi act đọc lại tệp). Đi tắt: giờ yên lặng mặc định, chỉ ảnh hưởng mục "auto" của trang_thai.
    freerevision: async () => (fr ??= (await import('./freerevision.mjs')).openFreeRevision({ dir: join(dataDir, 'freerevision'), dataDir, now: () => new Date(now()) })),
  };
};

/** Kiểm một lệnh → {id, cmd, args} hoặc {loi}. Không chạy gì. */
export function check(item, key, nowMs) {
  if (!item || !verify(item.payload, item.sig, key)) return { loi: 'sai chữ ký' };
  let p; try { p = JSON.parse(item.payload); } catch { return { loi: 'payload hỏng' }; }
  if (!p || typeof p.id !== 'string' || !Object.hasOwn(ALLOW, p.cmd)) return { id: p?.id, loi: 'lệnh không có trong danh sách cho phép' };
  const at = Date.parse(p.at);
  if (!Number.isFinite(at) || at > nowMs + SKEW_MS) return { id: p.id, loi: 'giờ lệnh sai' };
  if (at + Number(p.ttl || 0) * 1000 < nowMs) return { id: p.id, loi: 'lệnh hết hạn' };
  return { id: p.id, cmd: p.cmd, args: p.args && typeof p.args === 'object' ? p.args : {} };
}

export function createBridge({ cfg, dir, fetchImpl = fetch, mods, now = Date.now, log = () => {} }) {
  const m = mods || defaultMods(now, dirname(dir));
  const seenFile = join(dir, 'seen.json');
  let seen = {};
  try { if (existsSync(seenFile)) seen = JSON.parse(readFileSync(seenFile, 'utf8')) || {}; } catch { seen = {}; }

  function saveSeen() {
    const cut = now() - SEEN_DAYS * 86400000;
    seen = Object.fromEntries(Object.entries(seen).filter(([, v]) => v.t > cut).sort((a, b) => b[1].t - a[1].t).slice(0, SEEN_MAX));
    mkdirSync(dir, { recursive: true });
    const tmp = `${seenFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(seen) + '\n', 'utf8'); renameSync(tmp, seenFile);
  }

  const post = async (p, body) => {
    const r = await fetchImpl(cfg.base_url.replace(/\/+$/, '') + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-UC2-Bridge': cfg.pull_key },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };

  async function runOne(item) {
    const c = check(item, cfg.sign_key, now());
    if (!c.id) { log(`cau: bo lenh (${c.loi})`); return null; }   // không có id đáng tin: không báo về để khỏi bị dùng dò
    if (seen[c.id]) return { id: c.id, ...seen[c.id].r };            // đã chạy (máy chết trước khi báo): báo lại kết quả cũ, không chạy lần hai
    let r;
    if (c.loi) r = { ok: false, loi: c.loi };
    else {
      try {
        const kq = (await ALLOW[c.cmd](c.args, m, c.id)) ?? null;
        r = kq && kq.ok === false ? { ok: false, loi: String(kq.msg || kq.error || 'máy từ chối').slice(0, 300), ket_qua: kq } : { ok: true, ket_qua: kq };
      }
      catch (e) { r = { ok: false, loi: String(e?.message || e).slice(0, 300) }; }
    }
    seen[c.id] = { t: now(), cmd: c.cmd ?? null, r }; saveSeen();
    log(`cau: ${c.cmd ?? '?'} ${c.id} ${r.ok ? 'xong' : 'loi ' + r.loi}`);
    return { id: c.id, ...r };
  }

  async function tick() {
    const { lenh = [] } = await post('/bridge/pull', {});
    let n = 0;
    for (const item of lenh.slice(0, 20)) {
      const a = await runOne(item);
      if (a) { await post('/bridge/ack', a); n++; }
    }
    return { so_lenh: n };
  }

  return { tick, runOne };
}

/** Gọi từ server.mjs. Đọc cấu hình mỗi lượt (tắt / đổi khoá không cần khởi động lại); lỗi mạng thì giãn nhịp tới 5 phút. */
export function register({ dir, log = () => {}, fetchImpl, mods, setTimer = setTimeout } = {}) {
  const file = join(dir, 'bridge.json');
  const readCfg = () => { try { const j = JSON.parse(readFileSync(file, 'utf8')); return j?.enabled && j.base_url && j.pull_key && j.sign_key ? j : null; } catch { return null; } };
  if (!readCfg()) return { enabled: false };
  let delayS = 10, stopped = false, timer = null, key = '';
  let br = null;
  const loop = async () => {
    const cfg = readCfg();
    if (!cfg) { delayS = 60; }
    else {
      const k = cfg.base_url + cfg.pull_key + cfg.sign_key;
      if (k !== key) { key = k; br = createBridge({ cfg, dir, fetchImpl, mods, log }); }
      try { await br.tick(); delayS = Math.max(5, Number(cfg.every_s) || 10); }
      catch (e) { delayS = Math.min(BACKOFF_MAX_S, delayS * 2); log(`cau: keo loi ${e?.message} (thu lai sau ${delayS}s)`); }
    }
    if (!stopped) { timer = setTimer(loop, delayS * 1000); timer?.unref?.(); }
  };
  timer = setTimer(loop, 15000); timer?.unref?.();
  return { enabled: true, stop: () => { stopped = true; if (timer) clearTimeout(timer); } };
}
