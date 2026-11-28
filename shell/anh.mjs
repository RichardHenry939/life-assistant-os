// Ảnh người dùng đổi trong Cài đặt (logo, ảnh tên trường, ảnh nền): data/anh/<loại>.<png|jpg|webp>; xoá = về ảnh mặc định của ui/.
// Chỉ nhận PNG / JPEG / WebP, kiểm bằng byte đầu tệp (không tin đuôi / MIME). SVG bị từ chối: có thể chứa script.
import { mkdirSync, writeFileSync, renameSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PREFIX = '/api/anh';
export const LOAI = Object.freeze({ logo: 'Logo trường', 'ten-truong': 'Ảnh dòng tên trường', nen: 'Ảnh nền trang chủ (ngang)', 'nen-doc': 'Ảnh nền trang chủ (dọc, điện thoại)' });
export const MAX_BYTES = 5 * 1024 * 1024;
const EXT = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
// Ảnh mặc định khi chưa đặt: tệp trong ui/assets-private (chỉ bản riêng có). ui/settings.js ANH_MAC_DINH đang chép bảng này — đổi sang đọc từ đây.
export const MAC_DINH = Object.freeze({ logo: 'school-logo.png', 'ten-truong': 'hust-name.png', nen: 'hero.jpg', 'nen-doc': 'hero-portrait.jpg' });
const UI_PRIVATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'assets-private');

/** Ảnh đã đặt, không có thì ảnh mặc định (nếu có tệp); trả { buf, type, mac_dinh } | null. */
export function readOrDefault(A, loai, privDir = UI_PRIVATE) {
  if (!Object.hasOwn(LOAI, loai)) return null;
  const r = A.read(loai);
  if (r) return { ...r, mac_dinh: false };
  const f = join(privDir, MAC_DINH[loai]);
  if (!existsSync(f)) return null;
  const buf = readFileSync(f), ext = sniff(buf);
  return ext ? { buf, type: EXT[ext], mac_dinh: true } : null;
}

/** Đoán định dạng từ byte đầu; không phải PNG / JPEG / WebP → null. */
export function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export function openAnh(dir) {
  mkdirSync(dir, { recursive: true });
  const fileOf = (loai) => { for (const e of Object.keys(EXT)) { const f = join(dir, `${loai}.${e}`); if (existsSync(f)) return [f, e]; } return null; };
  function list() {
    return Object.fromEntries(Object.entries(LOAI).map(([k, ten]) => {
      const f = fileOf(k);
      return [k, { ten, co: !!f, luc: f ? new Date(statSync(f[0]).mtimeMs).toISOString() : null }];
    }));
  }
  function read(loai) { const f = fileOf(loai); return f ? { buf: readFileSync(f[0]), type: EXT[f[1]] } : null; }
  function save(loai, buf) {
    if (!Object.hasOwn(LOAI, loai)) return [404, { error: 'khong co loai anh nay' }];
    if (!Buffer.isBuffer(buf) || !buf.length) return [400, { error: 'thieu anh' }];
    if (buf.length > MAX_BYTES) return [413, { error: `anh qua ${MAX_BYTES / 1048576} MB` }];
    const ext = sniff(buf);
    if (!ext) return [415, { error: 'chi nhan PNG, JPEG, WebP' }];
    const tmp = join(dir, `.${loai}.${process.pid}.tmp`);
    writeFileSync(tmp, buf);
    for (const e of Object.keys(EXT)) rmSync(join(dir, `${loai}.${e}`), { force: true });
    renameSync(tmp, join(dir, `${loai}.${ext}`));
    return [200, { ok: true, loai, dinh_dang: ext, bytes: buf.length }];
  }
  function remove(loai) {
    if (!Object.hasOwn(LOAI, loai)) return [404, { error: 'khong co loai anh nay' }];
    for (const e of Object.keys(EXT)) rmSync(join(dir, `${loai}.${e}`), { force: true });
    return [200, { ok: true, loai, mac_dinh: true }];
  }
  return { list, read, save, remove };
}

/** Đường /api/anh: GET danh sách | GET /<loại> trả ảnh | PUT /<loại> {data: base64} | DELETE /<loại>. Ghi chỉ từ 127.0.0.1 (allowWrite). */
// tat(loai) = true → ảnh đó đang tắt trong Cài đặt (logo): GET trả 404 {error:'tat'}.
export function register({ dir, tat = () => false }) {
  const A = openAnh(dir);
  return async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (p !== PREFIX && !p.startsWith(PREFIX + '/')) return false;
    if (remote) { send(res, 404, { error: 'khong co api' }); return true; }
    if (p === PREFIX) { if (req.method === 'GET') send(res, 200, { loai: A.list(), max_bytes: MAX_BYTES }); else send(res, 405, { error: 'chi GET' }); return true; }
    let loai; try { loai = decodeURIComponent(p.slice(PREFIX.length + 1)); } catch { send(res, 400, { error: 'ten' }); return true; }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (Object.hasOwn(LOAI, loai) && tat(loai)) { send(res, 404, { error: 'tat' }); return true; }
      const r = Object.hasOwn(LOAI, loai) ? A.read(loai) : null;
      if (!r) send(res, 404, { error: 'chua co anh' }); else send(res, 200, r.buf, r.type);
      return true;
    }
    if (req.method !== 'PUT' && req.method !== 'DELETE') { send(res, 405, { error: 'chi GET / PUT / DELETE' }); return true; }
    const why = allowWrite(req);
    if (why) { send(res, 403, { error: why }); return true; }
    if (req.method === 'DELETE') { const [c, r] = A.remove(loai); send(res, c, r); return true; }
    let body;
    try { body = JSON.parse(await readBody(req, Math.ceil(MAX_BYTES * 4 / 3) + 4096)); } catch { send(res, 413, { error: 'than JSON hoac anh qua lon' }); return true; }
    const b64 = String(body?.data ?? '').replace(/^data:[^,]*,/, '');
    if (!/^[A-Za-z0-9+/=\s]*$/.test(b64)) { send(res, 400, { error: 'data phai la base64' }); return true; }
    const [c, r] = A.save(loai, Buffer.from(b64, 'base64'));
    send(res, c, r);
    return true;
  };
}
