// Vị trí điện thoại: nhận toạ độ qua POST /api/phone/location (đã qua phone-gate), giữ 24 giờ trong data/location/.
// Thư mục con vì GET /api/data/<tên> chỉ đọc tệp cấp gốc → lịch sử toạ độ không lộ ra đó. Đặc tả gói: .tmp/dac-ta-goi-vi-tri.md
import { mkdirSync, writeFileSync, renameSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DEFAULT_DATA_DIR } from './store.mjs';

export const PATH = '/api/phone/location';
const KEEP_MS = 24 * 3600 * 1000, MAX_POINTS = 5000, MAX_BATCH = 100;
const MAX_ACC = 1000, MAX_SPEED = 60, FUTURE_MS = 2 * 60 * 1000;
const FILE = 'lich-su.json';

export function distanceM(a, b) {
  const R = 6371000, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Tốc độ ngầm sau khi trừ sai số hai đầu: điểm GPS rung trong nhà không bị coi là "nhảy".
const impliedSpeed = (a, b) => Math.max(0, distanceM(a, b) - a.acc - b.acc) / Math.max(1, (b.at - a.at) / 1000);

function parseAt(v) {
  const t = typeof v === 'number' ? v : typeof v === 'string' && /\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : NaN;
}

// Trả [điểm chuẩn hoá, null] hoặc [null, lý do].
export function normalize(p, nowMs) {
  if (!p || typeof p !== 'object') return [null, 'khuon'];
  const lat = Number(p.lat), lng = Number(p.lng), acc = Number(p.acc), at = parseAt(p.at);
  if (typeof p.lat !== 'number' || typeof p.lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)
    || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0) || !Number.isFinite(acc) || acc <= 0
    || !Number.isFinite(at)) return [null, 'khuon'];
  if (acc > MAX_ACC) return [null, 'kem'];
  if (at > nowMs + FUTURE_MS) return [null, 'tuong_lai'];
  if (at < nowMs - KEEP_MS) return [null, 'qua_cu'];
  const o = { lat, lng, acc: Math.round(acc * 10) / 10, at };
  const sp = Number(p.speed);
  if (p.speed != null && Number.isFinite(sp) && sp >= 0 && sp < 100) o.speed = sp;
  if (typeof p.src === 'string' && /^[a-z]{1,16}$/.test(p.src)) o.src = p.src;
  return [o, null];
}

const out = p => ({ lat: p.lat, lng: p.lng, at: new Date(p.at).toISOString(), acc: p.acc });

export function openLocation({ dir, now = () => Date.now() } = {}) {
  const file = join(dir, FILE);
  let pts = null, cand = null; // cand: điểm bị "nhay" gần nhất, dùng để gỡ kẹt khi điểm cũ mới là điểm sai

  function load() {
    if (pts) return pts;
    try { pts = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).points ?? [] : []; } catch { pts = []; }
    pts = pts.filter(p => Number.isFinite(p?.at)).sort((a, b) => a.at - b.at);
    return pts;
  }

  function save() {
    mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try { writeFileSync(tmp, JSON.stringify({ points: pts }) + '\n', { encoding: 'utf8', flag: 'wx' }); renameSync(tmp, file); }
    catch (e) { try { rmSync(tmp, { force: true }); } catch {} throw e; }
  }

  function prune(n) {
    const cut = n - KEEP_MS;
    pts = pts.filter(p => p.at >= cut);
    if (pts.length > MAX_POINTS) pts = pts.slice(-MAX_POINTS);
  }

  // [mã HTTP, thân] — thuần với đĩa của chính nó, test được không cần máy chủ.
  function ingest(body) {
    const list = Array.isArray(body?.points) ? body.points : body && typeof body === 'object' && 'lat' in body ? [body] : null;
    if (!list || !list.length) return [400, { error: 'khong co diem' }];
    if (list.length > MAX_BATCH) return [400, { error: `toi da ${MAX_BATCH} diem` }];
    const n = now(); load();
    const rejected = []; let saved = 0;
    const items = list.map((p, i) => [i, ...normalize(p, n)]);
    if (items.every(([, p]) => !p) && items.every(([, , w]) => w === 'khuon')) return [400, { error: 'sai khuon', rejected: items.map(([i, , why]) => ({ i, why })) }];
    items.sort((a, b) => (a[1]?.at ?? 0) - (b[1]?.at ?? 0));
    for (const [i, p, why] of items) {
      if (!p) { rejected.push({ i, why }); continue; }
      const last = pts[pts.length - 1];
      if (last && p.at <= last.at) { rejected.push({ i, why: 'trung' }); continue; }
      if (last && impliedSpeed(last, p) > MAX_SPEED) {
        if (cand && cand.at < p.at && impliedSpeed(cand, p) <= MAX_SPEED) { pts.push(cand, p); cand = null; saved += 2; continue; }
        cand = p; rejected.push({ i, why: 'nhay' }); continue;
      }
      pts.push(p); saved++; cand = null;
    }
    if (saved) { prune(n); save(); }
    return [200, { ok: true, saved, rejected }];
  }

  function latest() {
    const p = load()[pts.length - 1];
    return p ? out(p) : null;
  }

  function isMoving(windowMin = 5) {
    const n = now(), from = n - windowMin * 60000;
    const w = load().filter(p => p.at >= from && p.at <= n + FUTURE_MS);
    if (w.length < 2) return false;
    const a = w[0], b = w[w.length - 1];
    if (distanceM(a, b) > Math.max(50, a.acc + b.acc)) return true;
    const tail = w.slice(-2);
    return tail.every(p => (p.speed ?? 0) >= 1.5);
  }

  function isAt(place, radiusM = 150, { maxAgeMin = 15 } = {}) {
    const pl = place?.lat != null ? place : place?.place;
    const lat = Number(pl?.lat), lng = Number(pl?.lng);
    // null = không phán được (địa điểm thiếu toạ độ / vị trí cũ): bên gọi phải tha, không giữ khoá oan.
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const p = load()[pts.length - 1];
    if (!p || p.at < now() - maxAgeMin * 60000) return null;
    return distanceM(p, { lat, lng }) <= radiusM + Math.min(p.acc, 100);
  }

  const history = () => load().map(out);
  return { ingest, latest, isMoving, isAt, history, file };
}

// Bản mặc định cho các module khác (punctual, wake…) gọi thẳng latest()/isMoving()/isAt().
let def = null;
const inst = () => (def ??= openLocation({ dir: join(process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, 'location') }));
export const latest = () => inst().latest();
export const isMoving = windowMin => inst().isMoving(windowMin);
export const isAt = (place, radiusM, opt) => inst().isAt(place, radiusM, opt);

// Máy chủ gọi một lần: register({dir}) → route(req, res, ctx) trả true nếu đã xử lý.
// POST từ điện thoại: phone-gate đã kiểm mã thiết bị. POST từ máy: theo allowWrite như các API ghi khác.
export function register({ dir, now } = {}) {
  def = openLocation({ dir: dir ?? join(process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, 'location'), now });
  return async function route(req, res, { remote, send, readBody, allowWrite }) {
    if ((req.url || '/').split('?')[0] !== PATH) return false;
    if (req.method === 'GET' && !remote) { send(res, 200, { latest: def.latest(), moving: def.isMoving(5) }); return true; }
    if (req.method !== 'POST') { send(res, remote ? 404 : 405, { error: remote ? 'khong co' : 'chi GET / POST' }); return true; }
    if (!remote) { const why = allowWrite(req); if (why) { send(res, 403, { error: why }); return true; } }
    let body;
    try { body = JSON.parse(await readBody(req, 65536)); }
    catch (e) { send(res, /qua lon/.test(e?.message) ? 413 : 400, { error: 'than JSON' }); return true; }
    const [c, r] = def.ingest(body);
    send(res, c, r); return true;
  };
}
