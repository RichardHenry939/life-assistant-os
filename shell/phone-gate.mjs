// Cổng cho app điện thoại qua Tailscale: chỉ GET trong danh sách đọc, kèm mã thiết bị ở header X-UC-Token.
// Mã cất ở data/phone/token.txt (thư mục con nên không lọt qua GET /api/data/<tên>).
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { execFile } from 'node:child_process';

export const PHONE_PATHS = new Set(['/api/health', '/api/lecture',
  '/api/data/health', '/api/data/weather', '/api/data/scheduler', '/api/data/cloud-sync',
  '/api/phone/today', '/api/phone/classes', '/api/phone/focus', '/api/phone/fitness', '/api/phone/wake', '/api/phone/punctual',
  '/api/phone/lock', '/api/phone/ngoai-khoa', '/api/phone/ngu-som',
  '/api/phone/settings', '/api/phone/calendar', '/api/phone/wallet', '/api/phone/suggest', '/api/phone/study', '/api/phone/certs',
  '/api/phone/scholarships', '/api/phone/admin', '/api/phone/inbox', '/api/phone/lecture/list', '/api/phone/attend', '/api/phone/study-plan', '/api/phone/wake/alarms']);
// Ảnh logo / nền: tên loại chỉ chữ thường + gạch nối (danh sách thật ở anh.mjs LOAI).
export const PHONE_GET_RE = /^\/api\/phone\/(anh\/[a-z-]{1,20}|ngoai-khoa\/anh\/\d{1,12})$/;
// Đường GHI duy nhất cho điện thoại (M10): gửi toạ độ. Thêm đường ghi khác phải thêm vào đây có chủ ý.
// M12: nhiệm vụ dậy, đáp án, kết quả nhảy 1 phút.
// 27/11: ngủ sớm, chatbot, ghi bài (cần confirm); các thao tác ghi máy tính chưa có hàm phía máy chủ trả 501 (phone-api.mjs CHUA_CO).
export const PHONE_POST_PATHS = new Set(['/api/phone/location', '/api/phone/wake/task', '/api/phone/wake/verify', '/api/phone/wake/jump',
  '/api/phone/ngu-som', '/api/phone/chat', '/api/phone/lecture/start', '/api/phone/lecture/stop',
  '/api/phone/wallet/giai-tri', '/api/phone/camp-rest', '/api/phone/inbox/upload', '/api/phone/drl/cham-lai', '/api/phone/summer',
  '/api/phone/wallet/focus', '/api/phone/wallet/ngay-tap-trung', '/api/phone/translate', '/api/phone/nlm/add', '/api/phone/suggest/run',
  '/api/phone/ai/nhanh', '/api/phone/settings', '/api/phone/wake/alarms']);
export const TOKEN_HEADER = 'x-uc-token';
const TAILSCALE_EXE = 'C:\\Program Files\\Tailscale\\tailscale.exe';

function newToken(file) {
  const t = randomBytes(32).toString('base64url');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, t, { encoding: 'utf8', mode: 0o600 });
  return t;
}

export function loadOrCreateToken(file) {
  try { const t = readFileSync(file, 'utf8').trim(); if (t.length >= 32) return t; } catch {}
  return newToken(file);
}

export const rotateToken = file => newToken(file);

function same(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// null = cho qua; ngược lại [mã HTTP, thân]. Kiểm mã trước đường dẫn để người lạ không dò được danh sách.
export function phoneGate(req, { token, ip }) {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (host !== ip) return [403, { error: 'host' }];
  const got = req.headers[TOKEN_HEADER];
  if (!token || typeof got !== 'string' || !same(got, token)) return [401, { error: 'ma thiet bi' }];
  if (req.method === 'POST' && PHONE_POST_PATHS.has((req.url || '/').split('?')[0])) return null;
  if (req.method !== 'GET' && req.method !== 'HEAD') return [405, { error: 'chi GET' }];
  const p = (req.url || '/').split('?')[0];
  if (!PHONE_PATHS.has(p) && !PHONE_GET_RE.test(p)) return [404, { error: 'khong co' }];
  return null;
}

export const isTailscaleIp = ip => /^100\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(ip || '')
  && ip.split('.').every(n => Number(n) <= 255) && Number(ip.split('.')[1]) >= 64 && Number(ip.split('.')[1]) <= 127;

export function tailscaleIp(exe = TAILSCALE_EXE) {
  return new Promise(ok => execFile(exe, ['ip', '-4'], { timeout: 15000, windowsHide: true }, (e, out) => {
    const ip = e ? '' : String(out).trim().split(/\r?\n/)[0];
    ok(isTailscaleIp(ip) ? ip : null);
  }));
}
