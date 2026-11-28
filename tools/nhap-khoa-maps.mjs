// Trang nhập khoá Google Maps / OpenRouteService dùng MỘT LẦN: ghi thẳng Credential Manager (mục KEY_TARGETS), không log nội dung.
// Như nhap-tai-khoan.mjs: nghe 127.0.0.1 hoặc IP truyền vào, đường dẫn có mã ngẫu nhiên, sai mã → 404, tự tắt sau 1 lần cất hoặc 20 phút.
//   node tools/nhap-khoa-maps.mjs [--host <ip>] [--port <n>] [--json]
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runHelper } from '../shell/school-cred.mjs';
import { checkKey } from '../shell/keys.mjs';
import { KEY_TARGETS } from '../shell/travel.mjs';

const TTL_MS = 20 * 60 * 1000;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');

function page(body) {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>UC mới · khoá bản đồ</title><style>body{font:16px system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px;color:#1f1d2b;background:#faf8f4}
label{display:block;margin:14px 0 4px}input,select,button{font:inherit;width:100%;padding:8px;box-sizing:border-box}button{margin-top:18px}
.err{color:#b42318}.ok{color:#067647}</style></head><body>${body}</body></html>`;
}

function form(msg = '') {
  return page(`<h1>Nhập khoá bản đồ</h1><p>Khoá ghi thẳng vào Windows Credential Manager của máy này, không hiện lại.</p>${msg}
<form method="post" autocomplete="off"><label for="n">Dịch vụ</label><select id="n" name="dich_vu">
<option value="google">Google Maps (Routes + Geocoding)</option><option value="ors">OpenRouteService (dự phòng)</option></select>
<label for="k">Khoá API</label><input id="k" name="khoa" type="password" autocomplete="new-password" spellcheck="false" required>
<button type="submit">Cất</button></form>`);
}

function send(res, code, html) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" });
  res.end(html);
}

const sameCode = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function checkMapsKey(dv, k) {
  const s = checkKey(k);
  // Khoá Google luôn bắt đầu "AIza" (39 ký tự); bắt nhầm ô sớm thay vì để Routes báo 400 về sau.
  if (dv === 'google' && !/^AIza[\w-]{35}$/.test(s)) throw new Error('khoá Google phải bắt đầu "AIza", dài 39 ký tự');
  return s;
}

/** -> { ready, server, done: Promise<'da_cat'|'het_gio'|...>, stop }. `say` chỉ nhận "da cat" / "loi". */
export function startNhapMaps({ host = '127.0.0.1', port = 0, helper = runHelper, targets = KEY_TARGETS, ttlMs = TTL_MS, say = () => {} } = {}) {
  if (['0.0.0.0', '::', ''].includes(host)) throw new Error('không nghe mọi địa chỉ: truyền 127.0.0.1 hoặc IP Tailscale');
  const path = '/' + randomBytes(16).toString('base64url');
  let finish, busy = false, closed = false;
  const done = new Promise(r => { finish = r; });
  const server = createServer((req, res) => {
    const p = (req.url || '/').split('?')[0];
    if (!sameCode(p, path)) return send(res, 404, page('<p>Không có.</p>'));
    if (req.method === 'GET') return send(res, 200, form());
    if (req.method !== 'POST') return send(res, 405, page('<p>Chỉ GET / POST.</p>'));
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, page('<p>Sai nguồn gửi.</p>'));
    if (busy) return send(res, 409, page('<p>Đang cất, chờ chút.</p>'));
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > 4096) req.destroy(); else parts.push(c); });
    req.on('end', async () => {
      busy = true;
      const f = new URLSearchParams(Buffer.concat(parts).toString('utf8'));
      parts.length = 0;
      const dv = f.get('dich_vu');
      try {
        if (!Object.hasOwn(targets, dv)) throw new Error('dịch vụ không có');
        const k = checkMapsKey(dv, f.get('khoa') || '');
        await helper([{ op: 'write', target: targets[dv], user64: b64('api-key'), secret64: b64(k) }]);
        say('da cat');
        send(res, 200, page(`<h1 class="ok">Đã cất.</h1><p>Trang này đã tắt. Muốn nhập khoá còn lại thì chạy lại lệnh.</p>`));
        stop('da_cat');
      } catch (e) {
        say('loi');
        // Lời lỗi của checkKey / runHelper không chứa khoá.
        send(res, 400, form(`<p class="err">Lỗi: ${esc(e?.message || 'không cất được')}</p>`));
      } finally { busy = false; }
    });
  });
  const timer = setTimeout(() => stop('het_gio'), ttlMs);
  timer.unref?.();
  function stop(why) {
    if (closed) return;
    closed = true; clearTimeout(timer);
    server.close(); server.closeAllConnections?.();
    finish(why);
  }
  const ready = new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => {
      const a = server.address();
      ok(`http://${host.includes(':') ? `[${host}]` : host}:${a.port}${path}`);
    });
  });
  return { ready, server, done, stop };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const json = process.argv.includes('--json');
  // --muc-google / --muc-ors: tên mục Credential Manager khác (test dùng "uc2-test-*").
  const targets = { google: arg('--muc-google') || KEY_TARGETS.google, ors: arg('--muc-ors') || KEY_TARGETS.ors };
  const n = startNhapMaps({ host: arg('--host') || '127.0.0.1', port: Number(arg('--port') || 0), targets,
    say: s => console.log(json ? JSON.stringify({ ket_qua: s }) : s) });
  n.ready.then(url => console.log(json ? JSON.stringify({ url }) : `Mở (dùng một lần, tự tắt sau 20 phút): ${url}`),
    () => { console.log(json ? JSON.stringify({ ket_qua: 'loi_nghe' }) : 'loi: khong nghe duoc cong'); process.exit(1); });
  n.done.then(why => { if (json) console.log(JSON.stringify({ xong: why })); else console.log(why === 'da_cat' ? 'da cat, tat trang' : 'het 20 phut, tat trang'); process.exit(0); });
}
