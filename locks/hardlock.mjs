// Phía UC mới của khoá cứng laptop (M09): shell/punctual.mjs (M08) gọi setHardLock / clearHardLock; locks/hardlock.py đọc tệp.
// Thư mục đích luôn là tham số (như shell/locks-signal.mjs): chưa ghi thật vào data/locks tới khi đổi ca. Cờ bật nằm phía bộ khoá.
import { mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const HARDLOCK_FILE = 'hardlock.json';
export const MAX_SECONDS = 3 * 3600;   // trùng TRAN_GIO bên Python: khoá đúng giờ là khoá ngắn
const ALLOWED = new Set(['uc', 'moonlight', 'tailscale']);

const pad = (n) => String(n).padStart(2, '0');
function isoLocal(at) {
  const t = new Date(at.getTime() + 7 * 3600e3);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}+07:00`;
}

function writeAtomic(dir, doc) {
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.${HARDLOCK_FILE}.${randomBytes(4).toString('hex')}.tmp`);
  writeFileSync(tmp, JSON.stringify(doc), 'utf8');
  try { renameSync(tmp, join(dir, HARDLOCK_FILE)); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  return doc;
}

/** Bật khoá tới `until` (Date|ISO). allow mặc định uc+moonlight+tailscale; tên lạ bị bỏ (bộ khoá cũng bỏ). */
export function setHardLock({ until, reason = '', allow = ['uc', 'moonlight', 'tailscale'] } = {}, { dir, now = new Date() } = {}) {
  if (!dir) throw new Error('hardlock: thiếu dir');
  const u = until instanceof Date ? until : new Date(until);
  if (Number.isNaN(u.getTime())) throw new Error('hardlock: until sai');
  if (u <= now) return clearHardLock('until đã qua', { dir, now });
  const capped = new Date(Math.min(u.getTime(), now.getTime() + MAX_SECONDS * 1000));
  return writeAtomic(dir, {
    on: true, at: isoLocal(now), until: isoLocal(capped), reason: String(reason).slice(0, 200),
    allow: [...new Set(allow)].filter((a) => ALLOWED.has(a)),
  });
}

export function clearHardLock(reason = '', { dir, now = new Date() } = {}) {
  if (!dir) throw new Error('hardlock: thiếu dir');
  return writeAtomic(dir, { on: false, at: isoLocal(now), until: null, reason: String(reason).slice(0, 200) });
}
