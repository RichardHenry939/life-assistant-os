// Danh sách buổi sáng tự đánh dấu (không ảnh, không chấm điểm). Kho data/morning.json; ngày theo giờ VN của lõi.
// API chỉ cho chính máy: GET /api/morning, POST /api/morning {id, xong}, POST /api/morning/muc {items:[tên,...]}.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';

export const DEFAULT_ITEMS = Object.freeze([
  { id: 'van_dong', ten: 'Vận động cho tỉnh' },
  { id: 've_sinh', ten: 'Vệ sinh cá nhân' },
  { id: 'an_sang', ten: 'Ăn sáng' },
  { id: 'gon_gang', ten: 'Giường + bàn gọn trước khi đi học' },
]);
const MAX_ITEMS = 12, MAX_TEN = 80, KEEP_DAYS = 30;

let T = null;
const time = async () => (T ??= await import(pathToFileURL(join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib', 'time', 'index.js')).href));

function load(store) {
  let k; try { k = store.readJson('morning'); } catch { k = null; }
  const items = Array.isArray(k?.items) && k.items.length ? k.items.filter(x => x && typeof x.id === 'string' && typeof x.ten === 'string') : DEFAULT_ITEMS.map(x => ({ ...x }));
  return { v: 1, items, days: k?.days && typeof k.days === 'object' ? k.days : {} };
}

export function view(store, ngay) {
  const k = load(store), d = k.days[ngay] ?? {};
  const items = k.items.map(x => ({ id: x.id, ten: x.ten, xong: !!d[x.id], luc: d[x.id] ?? null }));
  return { ngay, items, xong_het: items.length > 0 && items.every(x => x.xong) };
}

export function mark(store, ngay, id, xong, at) {
  const k = load(store);
  if (!k.items.some(x => x.id === id)) return null;
  const d = { ...(k.days[ngay] ?? {}) };
  if (xong) d[id] = at; else delete d[id];
  k.days[ngay] = d;
  // Giữ 30 ngày gần nhất: khoá YYYY-MM-DD so được theo chuỗi.
  k.days = Object.fromEntries(Object.entries(k.days).sort(([a], [b]) => b.localeCompare(a)).slice(0, KEEP_DAYS));
  store.writeJson('morning', k);
  return view(store, ngay);
}

// Giữ id của mục trùng tên để dấu hôm nay không mất khi chỉ sắp xếp / thêm mục.
export function setItems(store, names) {
  if (!Array.isArray(names)) return null;
  const clean = [...new Set(names.map(s => String(s ?? '').trim().replace(/\s+/g, ' ')).filter(Boolean))];
  if (!clean.length || clean.length > MAX_ITEMS || clean.some(s => s.length > MAX_TEN)) return null;
  const k = load(store), byName = new Map(k.items.map(x => [x.ten, x.id]));
  k.items = clean.map(ten => ({ id: byName.get(ten) ?? 'm_' + randomBytes(4).toString('hex'), ten }));
  store.writeJson('morning', k);
  return k.items;
}

// true = đã trả lời. Lối Tailscale (remote) không thấy API này.
export function register({ store, send, readBody, allowWrite, port = 8420, now = () => new Date() }) {
  return async (req, res, rawPath, remote) => {
    if (rawPath !== '/api/morning' && rawPath !== '/api/morning/muc') return false;
    if (remote) { send(res, 404, { error: 'khong co api' }); return true; }
    const ngay = (await time()).dayOfInstant(now());
    if (req.method === 'GET' && rawPath === '/api/morning') { send(res, 200, view(store, ngay)); return true; }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi GET / POST' }); return true; }
    const why = allowWrite(req, port);
    if (why) { send(res, 403, { error: why }); return true; }
    let body; try { body = JSON.parse(await readBody(req, 8192)); } catch { send(res, 400, { error: 'than JSON' }); return true; }
    if (rawPath === '/api/morning/muc') {
      const r = setItems(store, body?.items);
      send(res, r ? 200 : 400, r ? view(store, ngay) : { error: `1–${MAX_ITEMS} mục, mỗi mục tối đa ${MAX_TEN} ký tự` });
      return true;
    }
    const r = typeof body?.id === 'string' ? mark(store, ngay, body.id, !!body.xong, now().toISOString()) : null;
    send(res, r ? 200 : 400, r ?? { error: 'id' });
    return true;
  };
}
