// Gửi tệp vào Inbox (thư mục Inbox trong Uni-Documents): từng khúc base64 có id + thứ tự, ghép đủ mới lưu. Máy tính và điện thoại dùng chung.
// Tên tệp: chỉ lấy tên (bỏ thư mục), chặn ký tự Windows cấm / tên dành riêng; không ghi đè tệp có sẵn (thêm " (2)").
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { join, resolve, sep, extname, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const I = await import(pathToFileURL(join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib', 'inbox', 'index.js')).href);

export const UPLOAD_MAX = 25 * 1024 * 1024;
export const CHUNK_MAX = 512 * 1024;
export const MAX_CHUNKS = Math.ceil(UPLOAD_MAX / CHUNK_MAX);
export const PART_TTL_MS = 30 * 60e3;
export const EXT_OK = Object.freeze(['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.zip', '.rar', '.7z']);
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const BAD = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** -> [true, tên an toàn] | [false, lý do]. */
export function safeName(raw) {
  const n = I.baseName(raw).normalize('NFC');
  if (!n || n === '.' || n === '..') return [false, 'tên tệp trống'];
  if (n.length > 150) return [false, 'tên tệp quá dài'];
  if (BAD.test(n) || RESERVED.test(n) || /[. ]$/.test(n) || n.startsWith('.')) return [false, 'tên tệp có ký tự không cho phép'];
  if (!EXT_OK.includes(extname(n).toLowerCase())) return [false, `chỉ nhận ${EXT_OK.join(' ')}`];
  return [true, n];
}

function freePath(dir, name) {
  const ext = extname(name), stem = name.slice(0, name.length - ext.length);
  for (let i = 1; i < 1000; i++) { const p = join(dir, i === 1 ? name : `${stem} (${i})${ext}`); if (!existsSync(p)) return p; }
  throw new Error('quá nhiều tệp trùng tên');
}

/** deps: root() = thư mục Uni-Documents, inboxName() = tên thư mục Inbox, tmpDir = chỗ để khúc tạm, now(). */
export function openInboxUpload({ root, inboxName, tmpDir, now = () => Date.now() }) {
  const inboxDir = () => {
    const r = resolve(root()), d = resolve(r, inboxName());
    if (d === r || !d.startsWith(r + sep)) throw new Error('thư mục Inbox sai');
    return d;
  };
  const sweep = () => {
    if (!existsSync(tmpDir)) return;
    for (const e of readdirSync(tmpDir)) { try { if (now() - statSync(join(tmpDir, e)).mtimeMs > PART_TTL_MS) rmSync(join(tmpDir, e), { recursive: true, force: true }); } catch {} }
  };

  /** Một khúc: {id, thu_tu (0..tong-1), tong, ten, kich_thuoc, data (base64)}. Đủ khúc → lưu, trả {xong:true, ten, duong_dan}. */
  function chunk(b) {
    const id = String(b?.id ?? ''), i = b?.thu_tu, n = b?.tong, size = b?.kich_thuoc;
    if (!ID_RE.test(id)) return [400, { ok: false, error: 'id 8–64 ký tự chữ / số / - _' }];
    if (!Number.isInteger(n) || n < 1 || n > MAX_CHUNKS) return [400, { ok: false, error: `tong phải là 1–${MAX_CHUNKS}` }];
    if (!Number.isInteger(i) || i < 0 || i >= n) return [400, { ok: false, error: 'thu_tu ngoài khoảng' }];
    if (!Number.isInteger(size) || size < 1 || size > UPLOAD_MAX) return [413, { ok: false, error: `tệp phải từ 1 byte tới ${UPLOAD_MAX / 1048576} MB` }];
    const [okName, name] = safeName(b?.ten);
    if (!okName) return [400, { ok: false, error: name }];
    const b64 = String(b?.data ?? '');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return [400, { ok: false, error: 'data phải là base64' }];
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length || buf.length > CHUNK_MAX) return [413, { ok: false, error: `mỗi khúc 1 byte – ${CHUNK_MAX / 1024} KB` }];
    sweep();
    const dir = join(tmpDir, id);
    mkdirSync(dir, { recursive: true });
    const metaF = join(dir, 'meta.json');
    const meta = existsSync(metaF) ? JSON.parse(readFileSync(metaF, 'utf8')) : { ten: name, tong: n, kich_thuoc: size };
    if (meta.ten !== name || meta.tong !== n || meta.kich_thuoc !== size) return [409, { ok: false, error: 'khúc không khớp tệp đang gửi cùng id' }];
    writeFileSync(metaF, JSON.stringify(meta));
    writeFileSync(join(dir, `${i}.part`), buf);
    const have = readdirSync(dir).filter(f => f.endsWith('.part'));
    const bytes = have.reduce((a, f) => a + statSync(join(dir, f)).size, 0);
    if (bytes > size) { rmSync(dir, { recursive: true, force: true }); return [413, { ok: false, error: 'các khúc vượt kích thước đã khai' }]; }
    if (have.length < n) return [202, { ok: true, xong: false, da_nhan: have.length, tong: n }];
    if (bytes !== size) { rmSync(dir, { recursive: true, force: true }); return [400, { ok: false, error: 'đủ khúc nhưng sai kích thước' }]; }
    const all = Buffer.concat(Array.from({ length: n }, (_, k) => readFileSync(join(dir, `${k}.part`))));
    const d = inboxDir();
    mkdirSync(d, { recursive: true });
    const out = freePath(d, name);
    writeFileSync(out, all, { flag: 'wx' });
    rmSync(dir, { recursive: true, force: true });
    return [200, { ok: true, xong: true, ten: out.slice(d.length + 1), bytes: all.length }];
  }
  return { chunk, inboxDir };
}

export const PATHS = Object.freeze(['/api/inbox/upload', '/api/phone/inbox/upload']);

export function register({ open } = {}) {
  let u = null;
  return async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (!PATHS.includes(p)) return false;
    if (remote && p !== '/api/phone/inbox/upload') { send(res, 404, { error: 'khong co api' }); return true; }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi POST' }); return true; }
    if (!remote) { const why = allowWrite(req); if (why) { send(res, 403, { error: why }); return true; } }
    let body;
    try { body = JSON.parse((await readBody(req, Math.ceil(CHUNK_MAX * 4 / 3) + 4096)) || '{}'); }
    catch (e) { send(res, /qua lon/.test(e?.message) ? 413 : 400, { error: 'than JSON' }); return true; }
    u ??= open();
    try { const [c, r] = u.chunk(body); send(res, c, r); } catch (e) { send(res, 500, { ok: false, error: String(e?.message ?? e).slice(0, 160) }); }
    return true;
  };
}
