// Ảnh bìa hoạt động CTSV: tải trong lượt đọc iCTSV có đăng nhập (school-browser), lưu data/anh-bia/<id>.<ext>; đường điện thoại chỉ đọc đệm.
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sniff } from './anh.mjs';

export const BIA = Object.freeze({ maxBytes: 2 * 1024 * 1024, maxPerRun: 6, timeoutMs: 15000 });
export const BIA_TYPE = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' });
const ID_RE = /^\d{1,12}$/;
const dirOf = store => join(store.dir, 'anh-bia');

export function coverIds(store) {
  try { return existsSync(dirOf(store)) ? readdirSync(dirOf(store)).map(f => f.split('.')[0]).filter(x => ID_RE.test(x)) : []; } catch { return []; }
}

/** list: [{id, b64}] từ trang → lưu cái là ảnh thật (magic byte) và ≤ maxBytes. Trả số ảnh đã lưu. */
export function saveCovers(store, list) {
  let n = 0;
  for (const x of Array.isArray(list) ? list : []) {
    const id = String(x?.id ?? '');
    if (!ID_RE.test(id) || typeof x?.b64 !== 'string' || x.b64.length > Math.ceil(BIA.maxBytes * 4 / 3) + 8) continue;
    const buf = Buffer.from(x.b64, 'base64'), ext = sniff(buf);
    if (!ext || buf.length > BIA.maxBytes) continue;
    mkdirSync(dirOf(store), { recursive: true });
    for (const e of Object.keys(BIA_TYPE)) rmSync(join(dirOf(store), `${id}.${e}`), { force: true });
    writeFileSync(join(dirOf(store), `${id}.${ext}`), buf);
    n++;
  }
  return n;
}

/** Chỉ đọc đệm, không bao giờ gọi mạng. -> [200, buf, type] | [400|404, {error}]. */
export function readCover(store, id) {
  if (!ID_RE.test(String(id))) return [400, { error: 'id' }];
  for (const e of Object.keys(BIA_TYPE)) {
    try { return [200, readFileSync(join(dirOf(store), `${id}.${e}`)), BIA_TYPE[e]]; } catch {}
  }
  return [404, { error: 'chua_tai' }];
}
