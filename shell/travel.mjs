// Thời gian đi: Google Routes (mặc định) → OpenRouteService (dự phòng) → ước lượng theo khoảng cách. Không bao giờ ném lỗi ra ngoài.
// Khoá API chỉ đọc từ Credential Manager (mục KEY_TARGETS), giữ trong bộ nhớ; không đưa vào lời lỗi / log / tệp.
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { runHelper } from './school-cred.mjs';
import { DEFAULT_DATA_DIR } from './store.mjs';

export const KEY_TARGETS = Object.freeze({ google: 'uc2-maps-google', ors: 'uc2-maps-ors' });
export const MODES = Object.freeze({
  two_wheeler: { google: 'TWO_WHEELER', ors: 'driving-car', kmh: 22, detour: 1.4, extraS: 180 },
  walk: { google: 'WALK', ors: 'foot-walking', kmh: 4.5, detour: 1.3, extraS: 0 },
});
// Không rõ toạ độ một đầu: trả số an toàn (dư) để M08 nhắc sớm hơn là muộn.
export const UNKNOWN_SECONDS = 1800;
const GEO_TTL_MS = 90 * 864e5, ROUTE_TTL_MS = 20 * 60e3, KEY_TTL_MS = 10 * 60e3, HTTP_TIMEOUT_MS = 8000;

const unb64 = s => Buffer.from(String(s || ''), 'base64').toString('utf8');
export const normName = s => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const okPoint = p => p && Number.isFinite(+p.lat) && Number.isFinite(+p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

export function haversineM(a, b) {
  const R = 6371e3, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function estimateSeconds(from, to, mode = 'two_wheeler') {
  const m = MODES[mode] || MODES.two_wheeler;
  const metres = haversineM(from, to) * m.detour;
  return Math.round(metres / (m.kmh / 3.6) + (metres > 50 ? m.extraS : 0));
}

/** Đọc khoá từ Credential Manager qua cred-helper.ps1. Trả { google, ors } (null nếu chưa nhập). */
export async function readKeysFromCred(helper = runHelper) {
  const names = Object.keys(KEY_TARGETS);
  const r = await helper(names.map(n => ({ op: 'read', target: KEY_TARGETS[n] })));
  return Object.fromEntries(names.map((n, i) => [n, r[i]?.found ? unb64(r[i].secret64) || null : null]));
}

export function openTravel({ fetch: f = globalThis.fetch, getKeys = readKeysFromCred, now = () => new Date(),
  dataDir = process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, timeoutMs = HTTP_TIMEOUT_MS } = {}) {
  const dir = join(dataDir, 'travel'), geoFile = join(dir, 'geocode.json');
  let geo = null, keys = null, keysAt = 0;
  const routes = new Map();

  function loadGeo() {
    if (geo) return geo;
    try { geo = JSON.parse(readFileSync(geoFile, 'utf8')); } catch { geo = {}; }
    if (!geo || typeof geo !== 'object' || Array.isArray(geo)) geo = {};
    return geo;
  }
  function saveGeo() {
    try {
      mkdirSync(dir, { recursive: true });
      const tmp = `${geoFile}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(geo) + '\n', 'utf8');
      renameSync(tmp, geoFile);
    } catch {}
  }
  async function key(name) {
    if (!keys || now() - keysAt > KEY_TTL_MS) {
      try { keys = await getKeys(); } catch { keys = {}; }
      keysAt = +now();
    }
    return keys?.[name] || null;
  }
  async function http(url, init) {
    const r = await f(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    // Lời lỗi chỉ có mã HTTP: URL Geocoding chứa khoá.
    if (!r.ok) throw new Error(`http ${r.status}`);
    return r.json();
  }

  async function googleGeocode(name) {
    const k = await key('google'); if (!k) return null;
    const u = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    u.search = new URLSearchParams({ address: name, region: 'vn', language: 'vi', key: k });
    const j = await http(u, { method: 'GET' });
    const loc = j?.status === 'OK' && j.results?.[0]?.geometry?.location;
    return loc && okPoint(loc) ? { lat: +loc.lat, lng: +loc.lng } : null;
  }
  async function orsGeocode(name) {
    const k = await key('ors'); if (!k) return null;
    const u = new URL('https://api.openrouteservice.org/geocode/search');
    u.search = new URLSearchParams({ text: name, 'boundary.country': 'VN', size: '1' });
    const j = await http(u, { method: 'GET', headers: { Authorization: k } });
    const c = j?.features?.[0]?.geometry?.coordinates;
    const p = Array.isArray(c) ? { lat: +c[1], lng: +c[0] } : null;
    return okPoint(p) ? p : null;
  }

  /** Tên địa điểm → {lat,lng,src} | null. Có bộ nhớ đệm trên tệp (cả kết quả "không tìm thấy", để không gọi lại tốn tiền). */
  async function geocode(name) {
    const n = normName(name); if (!n) return null;
    const c = loadGeo()[n];
    if (c && now() - new Date(c.at) < GEO_TTL_MS && (c.lat != null || now() - new Date(c.at) < 864e5))
      return c.lat == null ? null : { lat: c.lat, lng: c.lng, src: c.src };
    let p = null, src = null, failed = false;
    for (const [s, fn] of [['google', googleGeocode], ['ors', orsGeocode]]) {
      try { p = await fn(n); if (p) { src = s; break; } } catch { failed = true; }
    }
    if (p || !failed) { geo[n] = { lat: p?.lat ?? null, lng: p?.lng ?? null, src, at: now().toISOString() }; saveGeo(); }
    return p ? { ...p, src } : null;
  }

  async function google(from, to, departAt, mode) {
    const k = await key('google'); if (!k) return null;
    const m = MODES[mode];
    const body = {
      origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
      destination: to.lat != null ? { location: { latLng: { latitude: to.lat, longitude: to.lng } } } : { address: to.name },
      travelMode: m.google, languageCode: 'vi', regionCode: 'VN',
    };
    // Routes từ chối departureTime ở quá khứ (trừ TRANSIT); WALK không nhận routingPreference.
    if (m.google !== 'WALK') {
      body.routingPreference = 'TRAFFIC_AWARE';
      if (departAt && departAt - now() > 60e3) body.departureTime = departAt.toISOString();
    }
    const j = await http('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': k, 'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters' },
    });
    const s = /^(\d+(?:\.\d+)?)s$/.exec(j?.routes?.[0]?.duration || '');
    return s ? Math.round(+s[1]) : null;
  }
  async function ors(from, to, mode) {
    const k = await key('ors'); if (!k || to.lat == null) return null;
    const j = await http(`https://api.openrouteservice.org/v2/directions/${MODES[mode].ors}`, {
      method: 'POST', body: JSON.stringify({ coordinates: [[from.lng, from.lat], [to.lng, to.lat]] }),
      headers: { 'Content-Type': 'application/json', Authorization: k },
    });
    const d = j?.routes?.[0]?.summary?.duration;
    if (!Number.isFinite(d)) return null;
    // ORS không có hồ sơ xe máy: dùng ô tô + phí gửi xe như phần ước lượng.
    return Math.round(d + (mode === 'two_wheeler' ? MODES.two_wheeler.extraS : 0));
  }

  async function travelSeconds({ from, to, departAt, mode = 'two_wheeler' } = {}) {
    if (!MODES[mode]) mode = 'two_wheeler';
    const dep = departAt ? new Date(departAt) : null;
    const depOk = dep && !Number.isNaN(+dep) ? dep : null;
    if (!okPoint(from)) return { seconds: UNKNOWN_SECONDS, src: 'uoc_luong', reason: 'thieu_diem_di' };
    from = { lat: +from.lat, lng: +from.lng };
    let dest = okPoint(to) ? { lat: +to.lat, lng: +to.lng } : null;
    const name = to?.name ? String(to.name) : '';
    if (!dest && name) { const g = await geocode(name); if (g) dest = { lat: g.lat, lng: g.lng }; }

    const bucket = depOk ? Math.floor(depOk / 6e5) : 'now';
    const ck = [mode, from.lat.toFixed(3), from.lng.toFixed(3), dest ? `${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}` : normName(name), bucket].join('|');
    const hit = routes.get(ck);
    if (hit && now() - hit.at < ROUTE_TTL_MS) return hit.v;

    let v = null;
    if (dest || name) {
      try { const s = await google(from, dest || { name }, depOk, mode); if (s != null) v = { seconds: s, src: 'google' }; } catch {}
    }
    if (!v && dest) {
      try { const s = await ors(from, dest, mode); if (s != null) v = { seconds: s, src: 'ors' }; } catch {}
    }
    if (!v) v = dest ? { seconds: estimateSeconds(from, dest, mode), src: 'uoc_luong' }
      : { seconds: UNKNOWN_SECONDS, src: 'uoc_luong', reason: 'khong_ro_dia_diem' };
    // Không đệm kết quả ước lượng: lần sau còn thử lại API.
    if (v.src !== 'uoc_luong') routes.set(ck, { at: +now(), v });
    return v;
  }

  /** Có khoá hay chưa (không trả khoá). */
  async function status() { await key('google'); return { google: !!keys?.google, ors: !!keys?.ors }; }
  const forgetKeys = () => { keys = null; keysAt = 0; };

  return { travelSeconds, geocode, status, forgetKeys };
}

let shared = null;
export const travelSeconds = args => (shared ||= openTravel()).travelSeconds(args);
