// Máy chủ cục bộ UC mới: một tiến trình Node, 127.0.0.1:8420 + IP Tailscale (chỉ lối đọc cho điện thoại qua phone-gate). Không thư viện ngoài.
// Phục vụ tĩnh ui/ (chặn đi ngược thư mục, kể cả %2e%2e / %5c) + API; POST chỉ từ 127.0.0.1. Không gọi mạng ngoài máy trừ tầng dùng khoá khi chủ đã nhập khoá.
// Chống chạy trùng: cổng 8420 đã có UC mới → bản sau thoát êm (mã 0).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openStore } from './store.mjs';
import { step, overall, nextDue } from './health.mjs';
import { allowWrite, createModelsApi } from './models-api.mjs';
import { phoneGate, loadOrCreateToken, tailscaleIp } from './phone-gate.mjs';
import * as PD from './phone-data.mjs';
import { openSettings, createSettingsApi } from './settings.mjs';
import { register as dangKyViTri } from './location.mjs';
import { register as dangKyDay } from './wake.mjs';
import { register as dangKyTuDoOn } from './freerevision.mjs';
import { register as dangKyBuoiSang } from './morning.mjs';
import { register as dangKyMotLan } from '../tools/trang-ma-mot-lan.mjs';
import { register as dangKyLich } from './events.mjs';
import { register as dangKyCauMay } from './cloud-bridge.mjs';
import { register as dangKyDuLieu } from './du-lieu.mjs';
import { register as dangKyAnh, openAnh, readOrDefault } from './anh.mjs';
import { register as dangKyNguSom } from './ngu-som.mjs';
import { createPhoneApi } from './phone-api.mjs';
import { register as dangKyVi, openWallet, loadWalletCore } from './wallet-api.mjs';
import { register as dangKyInbox, openInboxUpload } from './inbox-upload.mjs';
import { register as dangKyHe } from './summer-api.mjs';
import { credMssv } from './wake.mjs';
import { register as dangKyConnect, openConnect, credVault as khoVault } from './connect-keys.mjs';
import { register as dangKyDungLuong, openDungLuong } from './dung-luong.mjs';
import { createBusy, startLoopLag } from './loop-lag.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const UI = join(ROOT, 'ui');
const HOST = '127.0.0.1';
const PORT = Number(process.env.UC_PORT || 8420);
const TMP = join(ROOT, '.tmp');
mkdirSync(TMP, { recursive: true });
const LOG = join(TMP, 'uc2-server.log');
const log = s => { try { appendFileSync(LOG, `${new Date().toISOString()} pid=${process.pid} ${s}\n`); } catch {} };

// Mốc khởi động (27/11: tiến trình từng mất ~5,5 phút trước khi nghe cổng): uptime lúc nạp xong module.
const napXongS = process.uptime();
const store = openStore();
const startedAt = new Date().toISOString();
// Cài đặt người dùng (data/settings/): dịch vụ đọc settings.get(...) lúc chạy; sửa qua trang Cài đặt có hiệu lực không cần khởi động lại.
// Logo bật thì phải có ảnh (đã đặt hoặc mặc định của bản riêng).
const settings = openSettings({ dir: join(store.dir, 'settings'), log: s => log(s), verify: (svc, v, patch) => {
  if (svc !== 'truong' || patch?.logo_bat !== true) return null;
  return readOrDefault(openAnh(join(store.dir, 'anh')), 'logo') ? null : { code: 409, error: 'can_chon_anh', field: 'logo_bat' };
} });
const settingsApi = createSettingsApi({ settings });
const viTri = dangKyViTri({ dir: join(store.dir, 'location') });
const nguSom = dangKyNguSom({ store, settings, signalEveryMs: 60e3 });
const day = dangKyDay({ store, settings, nguSom: nguSom.nguSom });
const tuDoOn = dangKyTuDoOn({ dir: join(store.dir, 'freerevision'), dataDir: store.dir });
const buoiSang = dangKyBuoiSang({ store, send, readBody, allowWrite, port: PORT });
const motLan = dangKyMotLan({ dir: store.dir, port: PORT });
const lich = dangKyLich({ store, send, readBody, allowWrite, port: PORT, log, freeApi: async () => (await tang()).freeApi });
const duLieu = dangKyDuLieu({ file: process.env.UC_DB_PATH || join(store.dir, 'uc.sqlite'), send, readBody, allowWrite: r => allowWrite(r, PORT) });
const anh = dangKyAnh({ dir: join(store.dir, 'anh'), tat: loai => loai === 'logo' && settings.get('truong').logo_bat === false });
// Ví: máy chủ giữ trạng thái + chạy nhịp 30 s (cộng khối, chốt phiên, ngày tập trung). Lịch hôm nay từ /api/events (dạng lõi như ui/wallet.js).
const lichLoi = async d => {
  const { listEvents } = await import('./events.mjs');
  return listEvents({ from: `${d}T00:00:00+07:00`, to: `${d}T23:59:00+07:00` })
    .map(e => ({ kind: e.kind === 'hoc' ? 'Class' : e.kind === 'thi' ? 'Exam' : 'Event', title: e.title, start: e.start, end: e.end ?? e.start }));
};
const vi = dangKyVi({ open: async () => openWallet({ store, settings, core: await loadWalletCore(), events: lichLoi, mssv: credMssv() }), tickMs: 30e3 });
const inboxUp = dangKyInbox({ open: () => openInboxUpload({ root: () => settings.get('tai-lieu').thu_muc_goc, inboxName: () => settings.get('tai-lieu').thu_muc_inbox,
  tmpDir: join(store.dir, 'inbox-upload') }) });
const he = dangKyHe({ store });
const dungLuong = dangKyDungLuong({ open: () => openDungLuong({ dataDir: store.dir, dbFile: process.env.UC_DB_PATH || join(store.dir, 'uc.sqlite') }) });
const ketNoi = dangKyConnect({ open: async () => openConnect({ keys: (await tang()).keys, vault: khoVault() }) });
let phoneApiP = null;
const phoneApi = () => (phoneApiP ??= (async () => {
  const [{ openAnh }, { moDuLieu }] = await Promise.all([import('./anh.mjs'), import('./du-lieu.mjs')]);
  return createPhoneApi({ store, settings, core, anh: openAnh(join(store.dir, 'anh')), du: moDuLieu(process.env.UC_DB_PATH || join(store.dir, 'uc.sqlite')),
    lectureDir: join(store.dir, 'lectures'), meeting: phongHop, lecture: baiGiang });
})());
setInterval(() => { try { settings.poll(); } catch (e) { log(`cai dat poll loi ${e?.message}`); } }, 5000).unref?.();
const hm2min = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
try { PD.ensureKho(store); } catch (e) { log(`tao kho dien thoai loi ${e?.message}`); }
let coreP = null;
const core = () => (coreP ??= PD.loadCore());

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
};

// Trả đường dẫn tuyệt đối trong ui/ hoặc null nếu bị chặn.
export function resolveUi(rawPath, uiRoot = UI) {
  let p;
  try { p = decodeURIComponent(rawPath); } catch { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  if (p.split('/').some(seg => seg === '..')) return null;
  if (p.endsWith('/')) p += 'index.html';
  const full = resolve(uiRoot, '.' + p);
  if (full !== uiRoot && !full.startsWith(uiRoot + sep)) return null;
  return full;
}

let comps = {};
let lastClock = null;
let coreMod = null;
const CHECKS = {
  async kho() {
    const at = new Date().toISOString();
    store.writeJson('health-probe', { at });
    return store.readJson('health-probe')?.at === at;
  },
  async ui() { return existsSync(join(UI, 'index.html')) && existsSync(join(UI, 'nav.js')); },
  // Lõi đã build sẵn ở ui/lib (tsc -p core/tsconfig.ui.json). Nạp một lần để chắc bản build chạy được trong Node.
  async loi() {
    coreMod ??= await import(pathToFileURL(join(UI, 'lib', 'index.js')).href);
    return Object.keys(coreMod).length > 0;
  },
  // Đồng hồ: năm hợp lý và không lùi quá 5 phút so với lần kiểm trước (lùi giờ máy làm sai mọi luật giờ).
  async dong_ho() {
    const now = Date.now();
    const ok = new Date(now).getUTCFullYear() >= 2026 && (lastClock === null || now > lastClock - 5 * 60000);
    lastClock = now;
    return ok;
  },
};

let timer = null;
async function kiem(onlyDue = true) {
  const now = Date.now();
  for (const [name, fn] of Object.entries(CHECKS)) {
    if (onlyDue && comps[name] && comps[name].nextAt > now) continue;
    let ok = false, detail = null;
    try { ok = await fn(); } catch (e) { detail = String(e?.message || e).slice(0, 200); }
    const prev = comps[name];
    comps[name] = step(prev, ok, Date.now(), detail);
    if (comps[name].status !== (prev?.status ?? 'tot')) log(`suc khoe ${name}: ${prev?.status ?? '-'} -> ${comps[name].status}`);
  }
  const snap = healthSnapshot();
  try { store.writeJson('health', snap); } catch (e) { log(`ghi health.json loi ${e?.message}`); }
  clearTimeout(timer);
  timer = setTimeout(() => kiem(true).catch(e => log(`kiem loi ${e?.message}`)), Math.max(1000, nextDue(comps, Date.now()) - Date.now()));
  timer.unref?.();
}

function healthSnapshot() {
  const iso = x => (Number.isFinite(x) ? new Date(x).toISOString() : x ?? null);
  const c = Object.fromEntries(Object.entries(comps).map(([k, v]) => [k, {
    status: v.status, fails: v.fails, checkedAt: iso(v.checkedAt), lastOkAt: iso(v.lastOkAt),
    brokenSince: iso(v.brokenSince), nextAt: iso(v.nextAt), detail: v.detail,
  }]));
  // app = định danh nội bộ (bước khởi động dò đúng 'uc-moi'); ten = tên người dùng thấy.
  return { app: 'uc-moi', ten: 'LifeAOS', ten_day_du: 'Life Assistant OS', version: 'M2a-P3.6', pid: process.pid, startedAt, at: new Date().toISOString(),
    status: overall(comps), components: c, mem_mb: Math.round(process.memoryUsage().rss / 1048576 * 10) / 10 };
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(buf);
}

async function handle(req, res, remote = false) {
  // Chặn DNS rebinding: chỉ nhận Host là 127.0.0.1 / localhost (lối Tailscale đã qua phoneGate).
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (!remote && host && host !== '127.0.0.1' && host !== 'localhost') return send(res, 403, { error: 'host' });
  const rawPath = (req.url || '/').split('?')[0];
  if (await viTri(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await day(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await tuDoOn(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await buoiSang(req, res, rawPath, remote)) return;
  if (await lich(req, res, rawPath, remote)) return;
  if (await duLieu(req, res, rawPath, remote)) return;
  if (await anh(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await nguSom(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await vi(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await inboxUp(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await he(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await ketNoi(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  if (await dungLuong(req, res, { remote, send, readBody, allowWrite: r => allowWrite(r, PORT) })) return;
  // Đường điện thoại thêm (phone-api.mjs): lối máy ghi cần allowWrite; lối Tailscale đã qua phone-gate.
  if ((rawPath.startsWith('/api/phone/') || rawPath === '/api/study-plan') && (req.method === 'POST' || req.method === 'GET' || req.method === 'HEAD')) {
    const P = await phoneApi();
    if (req.method === 'POST') {
      if (P.paths.post.includes(rawPath)) {
        if (!remote) { const why = allowWrite(req, PORT); if (why) return send(res, 403, { error: why }); }
        let body; try { body = JSON.parse((await readBody(req, 16384)) || '{}'); } catch { return send(res, 400, { error: 'than JSON' }); }
        const r = await P.post(rawPath, body);
        if (r) return send(res, r[0], r[1]);
      }
    } else {
      const r = await P.get(rawPath, req.url, remote);
      if (r) return send(res, r[0], r[1], r[2]);
    }
  }
  // Cài đặt chỉ cho chính máy: lối Tailscale (điện thoại) không thấy API này.
  if (rawPath === '/api/settings' || rawPath.startsWith('/api/settings/')) {
    if (remote) return send(res, 404, { error: 'khong co api' });
    if (req.method === 'PUT') {
      const why = allowWrite(req, PORT);
      if (why) return send(res, 403, { error: why });
      let body; try { body = JSON.parse(await readBody(req, 65536)); } catch { return send(res, 400, { error: 'than JSON' }); }
      const [c, r] = settingsApi.put(rawPath, body);
      return send(res, c, r);
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'chi GET / PUT' });
    const r = settingsApi.get(rawPath) ?? [404, { error: 'khong co' }];
    return send(res, r[0], r[1]);
  }
  const pm = rawPath.match(/^\/api\/models\/(load|unload)$/);
  if (req.method === 'POST' && pm) {
    const why = allowWrite(req, PORT);
    if (why) return send(res, 403, { error: why });
    if (!modelsApi) return send(res, 503, { error: 'bo nap chua san sang' });
    let body; try { body = JSON.parse(await readBody(req, 4096)); } catch { return send(res, 400, { error: 'than JSON' }); }
    const [code, r] = await modelsApi.post(pm[1], body);
    return send(res, code, r);
  }
  if (req.method === 'POST' && rawPath === '/api/ai/nhanh') {
    const why = allowWrite(req, PORT);
    if (why) return send(res, 403, { error: why });
    let body; try { body = JSON.parse(await readBody(req, 16384)); } catch { return send(res, 400, { error: 'than JSON' }); }
    const [code, r] = await (await phongHop()).quick(body);
    return send(res, code, r);
  }
  if (req.method === 'POST' && rawPath === '/api/meeting/message') {
    const why = allowWrite(req, PORT);
    if (why) return send(res, 403, { error: why });
    let body; try { body = JSON.parse(await readBody(req, 16384)); } catch { return send(res, 400, { error: 'than JSON' }); }
    const [code, r] = await (await phongHop()).post(body);
    return send(res, code, r);
  }
  const pl = rawPath.match(/^\/api\/lecture\/(start|stop)$/);
  if (req.method === 'POST' && pl) {
    const why = allowWrite(req, PORT);
    if (why) return send(res, 403, { error: why });
    let body; try { body = JSON.parse(await readBody(req, 262144)); } catch { return send(res, 400, { error: 'than JSON' }); }
    const [code, r] = await (await baiGiang()).post(pl[1], body);
    return send(res, code, r);
  }
  const pk = rawPath.match(/^\/api\/keys\/([a-z-]{1,32})$/);
  if (req.method === 'POST' && pk) {
    const why = allowWrite(req, PORT);
    if (why) return send(res, 403, { error: why });
    let body; try { body = JSON.parse(await readBody(req, 4096)); } catch { return send(res, 400, { error: 'than JSON' }); }
    const [code, r] = (await tang()).api.post(pk[1], body);
    return send(res, code, r);
  }
  if (req.method === 'POST' && rawPath === '/api/school-cred/open') {
    const why = allowWrite(req, PORT);
    if (why) return send(res, 403, { error: why });
    const [code, r] = await (await truong()).api.post(rawPath);
    return send(res, code, r);
  }
  // Nguồn tin: danh sách miền | chủ đề ở data/settings/nguon-tin.json; chỉ cho chính máy.
  if (rawPath === '/api/nguon-tin' || rawPath === '/api/nguon-tin/dang-nhap-lai' || rawPath === '/api/nguon-tin/hoan-tac') {
    if (remote) return send(res, 404, { error: 'khong co api' });
    const N = (await nguonTin()).api;
    if (req.method === 'GET' && rawPath === '/api/nguon-tin') { const [c, r] = N.get(); return send(res, c, r); }
    if (req.method !== 'POST' && req.method !== 'DELETE' && req.method !== 'PATCH') return send(res, 405, { error: 'chi GET / POST / PATCH / DELETE' });
    const why = allowWrite(req, PORT);
    if (why) return send(res, 403, { error: why });
    let body; try { body = JSON.parse((await readBody(req, 4096)) || '{}'); } catch { return send(res, 400, { error: 'than JSON' }); }
    const [c, r] = rawPath.endsWith('/hoan-tac') ? (req.method === 'POST' ? N.undo() : [405, { error: 'chi POST' }])
      : rawPath.endsWith('/dang-nhap-lai') ? (req.method === 'POST' ? await N.relogin(body) : [405, { error: 'chi POST' }])
      : req.method === 'POST' ? N.add(body) : req.method === 'PATCH' ? N.update(body) : N.remove(body);
    return send(res, c, r);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'chi GET' });
  if (rawPath === '/api/school-sync/status') { const [c, r] = await (await truong()).api.get(rawPath); return send(res, c, r); }
  const tg = /^\/api\/(free-api|web-search|tang)\//.test(rawPath + '/') ? (await tang()).api.get(rawPath) : null;
  if (tg) return send(res, tg[0], tg[1]);
  if (rawPath === '/api/lecture') { const [c, r] = (await baiGiang()).get(rawPath); return send(res, c, r); }
  if (rawPath === '/api/meeting') return send(res, 200, await (await phongHop()).get());
  if (rawPath === '/api/models') {
    if (!modelsApi) return send(res, 503, { error: 'bo nap chua san sang' });
    return send(res, 200, await modelsApi.get({ refresh: /[?&]refresh=1/.test(req.url || '') }));
  }

  if (rawPath === '/api/health') return send(res, 200, healthSnapshot());
  // M11 (app 0.3.0): trạng thái "đúng giờ" do punctual.mjs ghi; thiếu tệp → {}.
  if (rawPath === '/api/phone/punctual') return send(res, 200, store.readJson('punctual-state') ?? {});
  if (Object.hasOwn(PD.PHONE_DATA, rawPath)) return send(res, 200, PD.PHONE_DATA[rawPath](store, new Date(), await core(), { settings, nguSom: nguSom.nguSom }));
  const m = rawPath.match(/^\/api\/data\/([^/]+)$/);
  if (m) {
    let name; try { name = decodeURIComponent(m[1]); } catch { return send(res, 400, { error: 'ten' }); }
    try {
      const r = store.read(name);
      return r ? send(res, 200, r) : send(res, 404, { error: 'khong co' });
    } catch { return send(res, 400, { error: 'ten khong hop le' }); }
  }
  if (rawPath.startsWith('/api/')) return send(res, 404, { error: 'khong co api' });

  const file = resolveUi(rawPath);
  if (!file) return send(res, 403, { error: 'bi chan' });
  try {
    const st = await stat(file);
    if (!st.isFile()) return send(res, 404, 'khong co', 'text/plain; charset=utf-8');
    const body = await readFile(file);
    return send(res, 200, req.method === 'HEAD' ? Buffer.alloc(0) : body, TYPES[extname(file).toLowerCase()] || 'application/octet-stream');
  } catch { return send(res, 404, 'khong co', 'text/plain; charset=utf-8'); }
}

function readBody(req, max) {
  return new Promise((ok, fail) => {
    let n = 0; const parts = [];
    req.on('data', c => { n += c.length; if (n > max) { fail(new Error('qua lon')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
    req.on('error', fail);
  });
}

// Bộ nạp mô hình. Kho = LM Studio (chỉ đọc: lms ls / lms ps); nhân = llama-server.exe độc lập.
// Đi tắt: KHÔNG tự nạp ô "Đọc việc" khi khởi động; bật bằng UC_AUTOLOAD_READER=1.
let modelsApi = null, runner = null;
async function batMoHinh() {
  const M = await import(pathToFileURL(join(UI, 'lib', 'models', 'index.js')).href);
  const S = await import('./model-store.mjs');
  const R = await import('./model-runner.mjs');
  const paths = S.lmstudioPaths({ lmsBin: await S.findLms() });
  const engine = paths ? R.findEngine(paths.backendsDir) : null;
  runner = R.createRunner({ engine, models: M, catalog: () => modelsApi.catalog(), log, minFreeGB: () => settings.get('mo-hinh').ram_trong_gb });
  modelsApi = createModelsApi({ models: M, readCatalog: () => S.readCatalog({ paths }), lmsLoaded: () => S.lmstudioLoaded({ paths }),
    runner, engine, store, free: R.freeGB,
    night: () => { const m = settings.get('mo-hinh'); return { start: hm2min(m.dem_bat_dau), end: hm2min(m.dem_ket_thuc) }; } });
  const c = await modelsApi.refresh();
  log(`mo hinh: kho ${c.source} ${c.models.length} mo hinh; nhan ${engine ? engine.name : 'khong co'}`);
  process.on('exit', () => runner.killAllSync());
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => { runner.killAllSync(); process.exit(0); });
  if (process.env.UC_AUTOLOAD_READER === '1') {
    const id = M.DEFAULT_ASSIGNMENT.reader;
    const r = await runner.load(id, { frame: 'day', readerId: id });
    log(`tu nap doc viec ${id}: ${r.ok ? 'ok pid=' + r.pid : r.reason}`);
  }
}

// Tầng dùng khoá: API miễn phí (Gemini) + tra web (Brave). Chưa có khoá → TẮT, không gọi mạng. Nạp lười một lần.
let tangMods = null;
let tangP = null;
function tang() { return (tangP ??= taoTang()); }
async function taoTang() {
  const B = await import(pathToFileURL(join(UI, 'lib', 'freeapi', 'index.js')).href);
  const { openKeys } = await import('./keys.mjs');
  const { credVault } = await import('./connect-keys.mjs');
  const { createFreeApi } = await import('./free-api.mjs');
  const { createWebSearch } = await import('./web-search.mjs');
  const { createTangApi } = await import('./tang-api.mjs');
  // Khoá trong Credential Manager (DPAPI); tệp chữ thường cũ được chuyển vào rồi xoá. Không phải Windows thì dùng tệp.
  const keys = openKeys(join(store.dir, 'keys'), { vault: process.platform === 'win32' ? credVault() : null });
  try { await keys.load(); } catch (e) { log(`khoa: nap kho loi ${e?.message}`); }
  const freeApi = createFreeApi({ keys, store, B, log, settings: () => settings.get('api-mien-phi') });
  const webSearch = createWebSearch({ keys, store, B, log });
  tangMods = { keys, freeApi, webSearch, api: createTangApi({ keys, freeApi, webSearch, log }) };
  return tangMods;
}

// Nguồn trường cần đăng nhập: mặc định TẮT (UC_SCHOOL_SYNC=1). UC_SCHOOL_REAL=1: đọc trang thật qua Chrome hồ sơ trường (không đọc Credential Manager);
// không cờ này thì đường fetch chỉ gọi 127.0.0.1 (máy chủ giả).
let schoolMods = null;
async function truong() {
  if (schoolMods) return schoolMods;
  const { openCred } = await import('./school-cred.mjs');
  const { createSchoolSync } = await import('./school-sync.mjs');
  const { createSchoolApi } = await import('./school-api.mjs');
  const real = process.env.UC_SCHOOL_REAL === '1';
  const runB = real ? (await import('./school-browser.mjs')).runBrowserSync : null;
  // Danh sách nguồn đọc lại mỗi lượt từ Trợ lý › Nguồn tin (thêm/bỏ miền không cần khởi động lại).
  const run = runB ? async o => runB({ ...o, sources: (await nguonTin()).sources(), retryMin: settings.get('viec-nen').thu_lai_nguon_phut }) : undefined;
  const sync = createSchoolSync({ store, cred: openCred(), enabled: process.env.UC_SCHOOL_SYNC === '1', allowReal: real, needCreds: !real, run });
  schoolMods = { sync, api: createSchoolApi({ sync, log }) };
  return schoolMods;
}
let nguonTinMods = null;
async function nguonTin() {
  if (nguonTinMods) return nguonTinMods;
  const { createNguonTinRuntime } = await import('./nguon-tin.mjs');
  const real = process.env.UC_SCHOOL_REAL === '1';
  const connect = real ? (await import('./cdp.mjs')).connectCdp : null;
  const ssoLogin = real ? (await import('./school-login.mjs')).ssoLogin : null;
  nguonTinMods = createNguonTinRuntime({ store, log, connect, ssoLogin });
  return nguonTinMods;
}

// Phòng họp AI. Ghế local = mô hình UC đang nạp + mô hình gắn Ghế chat (tắt nếu chưa nạp); ghế api_mien_phi bật khi có khoá free-api.
let meeting = null;
async function phongHop() {
  if (meeting) return meeting;
  const Mt = await import(pathToFileURL(join(UI, 'lib', 'meeting', 'index.js')).href);
  const { createMeeting, seatsFrom, callLocal, callLms, lmStudioState } = await import('./meeting.mjs');
  const T = await tang();
  const lim = { ...Mt.LIMITS };
  Object.defineProperty(lim, 'maxTurns', { get: () => settings.get('phong-hop').max_luot });
  Object.defineProperty(lim, 'maxPerSeat', { get: () => settings.get('phong-hop').max_moi_ghe });
  meeting = createMeeting({ Mt, store, log, limits: lim,
    seats: async () => seatsFrom({ Mt, loaded: runner ? await runner.status() : [],
      chatModel: modelsApi?.assignment().chat ?? null, hasApiKey: () => T.keys.has('free-api'),
      lm: await lmStudioState(), lmAuto: settings.get('phong-hop').lms_tu_nap }),
    call: (seat, ctx) => {
      if (seat.kind === 'api') return T.freeApi.chat(ctx);
      if (seat.kind === 'lms' && seat.model) return callLms(seat.model, ctx);
      if (seat.kind !== 'local' || !seat.port) throw new Error('ghế chưa nối');
      return callLocal(seat.port, ctx);
    } });
  return meeting;
}

let lectureApi = null;
async function baiGiang() {
  if (lectureApi) return lectureApi;
  const L = await import(pathToFileURL(join(UI, 'lib', 'lecture', 'index.js')).href);
  const O = await import(pathToFileURL(join(UI, 'lib', 'overrides', 'index.js')).href);
  const { createLecture, createLectureApi, makeClaudeRunner } = await import('./lecture.mjs');
  const runClaude = makeClaudeRunner({ model: () => settings.get('bai-giang').mo_hinh_claude });
  lectureApi = createLectureApi({ lecture: createLecture({ store, L, O, log, runClaude }) });
  return lectureApi;
}

const SAMPLE_MS = 10 * 60 * 1000;
const busy = createBusy();
async function layMau() {
  const end = busy.begin('lay_mau_ram');
  try {
    const { layMauVaGhi } = await import(pathToFileURL(join(ROOT, 'tools', 'so-sanh-m2a.mjs')).href);
    const r = await layMauVaGhi();
    log(`lay mau ram ${r.gio}: uc_cu=${r.tong.uc_cu?.mb ?? 0}MB uc_moi=${r.tong.uc_moi?.mb ?? 0}MB`);
  } catch (e) { log(`lay mau loi ${e?.message}`); } finally { end(); }
}

// Bộ hẹn giờ thay n8n (nguồn không cần đăng nhập). Tắt cả bộ bằng UC_NO_JOBS=1 (test).
// Đi tắt: mô-đun việc nạp một lần (bộ nhớ đệm ESM) → sửa mã việc thì phải khởi động lại tác vụ máy chủ.
const MIN = 60 * 1000;
let scheduler = null;
async function batHenGio() {
  const { createScheduler } = await import('./scheduler.mjs');
  const { scanDocs } = await import('./scan-docs.mjs');
  const { makeWeatherJob, makeCloudStatusJob } = await import('./viec-nen.mjs');
  scheduler = createScheduler({ store, log });
  // Nhịp + bật/tắt từng việc đọc từ cài đặt 'viec-nen' (<việc>_phut, <việc>_bat); tắt = bỏ lượt, vẫn hẹn lượt kế.
  const vn = () => settings.get('viec-nen');
  const every = name => (vn()[`${name}_phut`] ?? 0) * MIN;
  const gated = (name, run) => async ctx => (vn()[`${name}_bat`] === false ? { status: 'tat_boi_cai_dat' } : run(ctx));
  settings.onChange(svc => {
    if (svc !== 'viec-nen') return;
    for (const name of ['quet_tai_lieu', 'doi_chieu_inbox', 'dong_bo_cloud', 'thong_bao', 'dong_bo_truong', 'do_dang_xuat'])
      if (scheduler.has(name) && every(name) > 0 && scheduler.setEvery(name, every(name))) log(`hen gio: ${name} doi nhip ${every(name) / MIN}p`);
  });
  const tl = () => settings.get('tai-lieu');
  scheduler
    .add('quet_tai_lieu', { everyMs: every('quet_tai_lieu'), firstDelayMs: 30 * 1000,
      run: gated('quet_tai_lieu', () => scanDocs({ store, root: tl().thu_muc_goc, inbox: tl().thu_muc_inbox, danhMuc: tl().danh_muc })) })
    .add('doi_chieu_inbox', { everyMs: every('doi_chieu_inbox'), firstDelayMs: 3 * MIN, run: gated('doi_chieu_inbox', async () => {
      const { doiChieu } = await import(pathToFileURL(join(ROOT, 'tools', 'doi-chieu-inbox.mjs')).href);
      return doiChieu({ store });
    }) })
    .add('dong_bo_cloud', { everyMs: every('dong_bo_cloud'), firstDelayMs: 20 * 1000,
      run: makeCloudStatusJob({ store, logFile: join(TMP, 'uc2-agent.log') }) })
    .add('thoi_tiet', { everyMs: 6 * 60 * MIN, firstDelayMs: 10 * 1000, run: makeWeatherJob({ store }) });
  const { createNtfyPush } = await import('./ntfy-push.mjs');
  const push = createNtfyPush({ store, core: await core(), log });
  scheduler.add('thong_bao', { everyMs: every('thong_bao'), firstDelayMs: MIN, run: gated('thong_bao', () => push.tick()) });
  try { await (await import('./punctual.mjs')).register({ scheduler, store, core, log }); } catch (e) { log(`dung gio: dang ky loi ${e?.message}`); }
  if (process.env.UC_SCHOOL_SYNC === '1') {
    scheduler.add('dong_bo_truong', { everyMs: every('dong_bo_truong'), firstDelayMs: 2 * MIN, run: async () => (await truong()).sync.tick() });
    log('hen gio: bat them dong_bo_truong 5p');
    if (process.env.UC_SCHOOL_REAL === '1') {
      const { runLoginWatch } = await import('./school-login.mjs');
      const { openCred } = await import('./school-cred.mjs');
      const cred = openCred(), autologin = process.env.UC_SCHOOL_AUTOLOGIN === '1';
      // Đường 365 (chỉ bấm nút, không gõ) mặc định BẬT; UC_SCHOOL_SSO=0 để tắt.
      const sso = process.env.UC_SCHOOL_SSO !== '0';
      scheduler.add('do_dang_xuat', { everyMs: every('do_dang_xuat'), firstDelayMs: 60 * 1000,
        run: async () => runLoginWatch({ store, cred, autologin, sso, sources: (await nguonTin()).sources(), ssoEveryMs: vn().thu_lai_dang_nhap_phut * MIN }) });
      log(`hen gio: bat them do_dang_xuat 3p (tu dang nhap ${autologin ? 'BAT' : 'TAT'}, duong 365 ${sso ? 'BAT' : 'TAT'})`);
      try { (await import('./school-ms-extra.mjs')).register({ scheduler, store, log, everyMin: () => vn().doc_ms_them_phut }); } catch (e) { log(`ms-extra: dang ky loi ${e?.message}`); }
    }
  }
  log('hen gio: da bat 5 viec (quet_tai_lieu 15p, doi_chieu_inbox 60p, dong_bo_cloud 5p, thoi_tiet TAT, thong_bao 1p)');
}

async function daCoBanChay() {
  try {
    const r = await fetch(`http://${HOST}:${PORT}/api/health`, { signal: AbortSignal.timeout(5000) });
    return (await r.json())?.app === 'uc-moi';
  } catch { return false; }
}

// Hàm thuần (test được): lỗi nghe cổng → mã thoát + lời ghi log.
// Trigger lặp 5 phút của tác vụ "UC moi - may chu" dựa vào nhánh mã 0 này để không chạy trùng.
export function quyetDinhLoiNghe(code, laUcMoi, port = PORT) {
  if (code === 'EADDRINUSE') {
    return laUcMoi ? { exitCode: 0, msg: 'cong da co UC moi chay, ban nay thoat em' }
      : { exitCode: 1, msg: `cong ${port} bi chiem boi chuong trinh khac` };
  }
  return { exitCode: 1, msg: `server loi ${code ?? 'khong ro'}` };
}

// Lối điện thoại qua Tailscale: đọc lại tệp mã mỗi yêu cầu để đổi mã (tools/the-dien-thoai.mjs --doi) có hiệu lực không cần khởi động lại.
export const PHONE_TOKEN_FILE = join(store.dir, 'phone', 'token.txt');
const onError = res => e => { log(`loi ${e?.message}`); try { send(res, 500, { error: 'loi' }); } catch {} };

export function localHandler() { return (req, res) => handle(req, res).catch(onError(res)); }

export function remoteHandler(ip, tokenFile = PHONE_TOKEN_FILE) {
  return (req, res) => {
    if (motLan(req, res, ip)) return;
    let token; try { token = loadOrCreateToken(tokenFile); } catch { token = null; }
    const g = phoneGate(req, { token, ip });
    if (g) return send(res, g[0], g[1]);
    return handle(req, res, true).catch(onError(res));
  };
}

// IP Tailscale chưa có / đổi → thử lại mỗi phút. Không bao giờ nghe 0.0.0.0.
let remote = null;
async function batTailscale() {
  const ip = await tailscaleIp();
  if (ip && remote?.ip !== ip) {
    remote?.server.close();
    const s = createServer(remoteHandler(ip));
    s.on('error', e => { log(`tailscale nghe loi ${e?.code || e?.message}`); if (remote?.server === s) remote = null; });
    s.listen(PORT, ip, () => log(`nghe them tailscale cong ${PORT}`));
    remote = { ip, server: s };
  }
  setTimeout(() => batTailscale().catch(e => log(`tailscale loi ${e?.message}`)), 60 * 1000).unref?.();
}

export function start() {
  const server = createServer(localHandler());
  server.on('error', async e => {
    const laUcMoi = e.code === 'EADDRINUSE' ? await daCoBanChay() : false;
    const d = quyetDinhLoiNghe(e.code, laUcMoi);
    log(e.code === 'EADDRINUSE' ? d.msg : `server loi ${e?.message}`); process.exit(d.exitCode);
  });
  server.listen(PORT, HOST, () => {
    log(`nghe http://${HOST}:${PORT} (nap module ${napXongS.toFixed(1)}s, nghe sau ${process.uptime().toFixed(1)}s tu luc tien trinh chay)`);
    kiem(false).catch(e => log(`kiem loi ${e?.message}`));
    if (!process.env.UC_NO_LAG) startLoopLag({ log, busy: () => [...(scheduler?.running() ?? []), ...busy.list()] });
    if (!process.env.UC_NO_SAMPLE) {
      setTimeout(layMau, 60 * 1000).unref?.();
      setInterval(layMau, SAMPLE_MS).unref?.();
    }
    if (!process.env.UC_NO_MODELS) batMoHinh().catch(e => log(`mo hinh loi ${e?.message}`));
    if (!process.env.UC_NO_JOBS) batHenGio().catch(e => log(`hen gio loi ${e?.message}`));
    if (!process.env.UC_NO_TAILSCALE) batTailscale().catch(e => log(`tailscale loi ${e?.message}`));
    if (!process.env.UC_NO_JOBS) dangKyCauMay({ dir: join(store.dir, 'cloud-bridge'), log });
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
