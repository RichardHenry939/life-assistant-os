// Trang xem MỘT LẦN trên máy chủ 8420 (lối Tailscale) để điện thoại lấy địa chỉ máy chủ + mã thiết bị + kênh thông báo.
// Tệp chờ data/phone/mot-lan.json chỉ giữ băm của mã trong URL; trang tự tắt sau 1 lần xem thành công hoặc 15 phút.
//   node tools/trang-ma-mot-lan.mjs [--huy]
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadOrCreateToken, tailscaleIp } from '../shell/phone-gate.mjs';
import { readTopic, DEFAULT_SERVER } from '../shell/ntfy-push.mjs';

export const TTL_MS = 15 * 60 * 1000;
const PATH_RE = /^\/mot-lan\/([A-Za-z0-9_-]{22})$/;
const sha = s => createHash('sha256').update(s).digest('hex');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const pendingFile = dir => join(dir, 'phone', 'mot-lan.json');

export function createPending(dir, now = Date.now()) {
  const code = randomBytes(16).toString('base64url');
  const f = pendingFile(dir);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ sha256: sha(code), het_han: new Date(now + TTL_MS).toISOString() }) + '\n', { encoding: 'utf8', mode: 0o600 });
  return code;
}

// Cùng cách đặt tên kênh với tools/the-dien-thoai.mjs --kenh (kênh ntfy.sh công khai: tên phải ngẫu nhiên đủ dài).
export function ensureTopic(dir) {
  const f = join(dir, 'phone', 'ntfy.json'), cur = readTopic(f);
  if (cur) return cur.topic;
  const t = 'uc2-' + randomBytes(18).toString('base64url');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ topic: t, server: DEFAULT_SERVER }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  return t;
}

function page({ server, token, topic }) {
  const row = (id, label, v) => `<label for="${id}">${label}</label><div class="r"><input id="${id}" readonly value="${esc(v)}"><button data-c="${id}">Chép</button></div>`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>UC mới — kết nối điện thoại</title><style>body{font:16px system-ui,sans-serif;margin:16px;color:#1d1b2e;background:#f6f4fb}h1{font-size:19px}
label{display:block;margin:14px 0 4px;font-weight:600}.r{display:flex;gap:8px}input{flex:1;min-width:0;font:14px monospace;padding:8px;border:1px solid #bbb;border-radius:6px;background:#fff}
button{padding:8px 14px;border-radius:6px;border:0;background:#5b3fa6;color:#fff;font-weight:600}p{color:#555;font-size:14px}#m{color:#1f7a3d;min-height:1.4em}</style></head><body>
<h1>Kết nối app UC mới</h1><p>Trang này chỉ mở được một lần và đã tự tắt. Chép từng ô, dán vào app UC mới › Cài đặt › Kết nối laptop, rồi bấm Lưu và Thử kết nối. Lỡ đóng trang thì chạy lại lệnh trên laptop.</p>
${row('sv', 'Địa chỉ máy chủ', server)}${row('tk', 'Mã thiết bị', token)}${row('tp', 'Kênh thông báo', topic)}<p id="m" role="status"></p>
<script>
// http qua IP Tailscale không phải "ngữ cảnh an toàn" nên navigator.clipboard thường không có: dùng execCommand.
document.querySelectorAll('button[data-c]').forEach(b => b.onclick = async () => {
  const i = document.getElementById(b.dataset.c), m = document.getElementById('m');
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(i.value); m.textContent = 'Đã chép.'; return; } } catch {}
  i.focus(); i.select(); i.setSelectionRange(0, i.value.length);
  m.textContent = document.execCommand('copy') ? 'Đã chép.' : 'Không chép được: giữ ngón tay trên ô để chép tay.';
});
</script></body></html>`;
}

// Gọi trước phoneGate trong remoteHandler. true = đã trả lời (mã đúng: trang; mã sai/hết hạn/đã xem: 404 như đường không tồn tại).
export function register({ dir, tokenFile = join(dir, 'phone', 'token.txt'), port = 8420, now = () => Date.now() }) {
  return (req, res, ip) => {
    const m = String(req.url || '').split('?')[0].match(PATH_RE);
    if (!m && !String(req.url || '').startsWith('/mot-lan/')) return false;
    const out = (code, body, type) => {
      const buf = Buffer.from(body);
      res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
      res.end(buf);
      return true;
    };
    const nf = () => out(404, '{"error":"khong co"}', 'application/json; charset=utf-8');
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!m || host !== ip || req.method !== 'GET') return nf();
    const f = pendingFile(dir);
    let p; try { p = JSON.parse(readFileSync(f, 'utf8')); } catch { return nf(); }
    const want = Buffer.from(String(p?.sha256 ?? ''), 'hex'), got = Buffer.from(sha(m[1]), 'hex');
    if (want.length !== got.length || !timingSafeEqual(want, got)) return nf();
    // Xoá trước khi trả trang: hai yêu cầu song song không cùng xem được.
    try { rmSync(f, { force: true }); } catch {}
    if (!(Date.parse(p.het_han) > now())) return nf();
    let token; try { token = loadOrCreateToken(tokenFile); } catch { return nf(); }
    let topic = ''; try { topic = readTopic(join(dir, 'phone', 'ntfy.json'))?.topic ?? ''; } catch {}
    return out(200, page({ server: `http://${ip}:${port}`, token, topic }), 'text/html; charset=utf-8');
  };
}

async function main() {
  const { DEFAULT_DATA_DIR } = await import('../shell/store.mjs');
  const dir = process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, port = Number(process.env.UC_PORT || 8420);
  // Tệp tạm của cách giao mã cũ: xoá không đọc.
  const old = join(process.env.TEMP || tmpdir(), 'uc-moi-ket-noi.txt');
  if (existsSync(old)) { rmSync(old, { force: true }); console.log('da xoa tep tam cu uc-moi-ket-noi.txt'); }
  if (process.argv.includes('--huy')) { rmSync(pendingFile(dir), { force: true }); console.log('da huy trang mot lan.'); return; }
  ensureTopic(dir);
  const ip = await tailscaleIp();
  if (!ip) { console.log('Chua lay duoc IP Tailscale (Tailscale tat?). Khong tao trang.'); process.exitCode = 1; return; }
  // Máy chủ cũ (chưa nạp đường /mot-lan) trả 401 của phoneGate; bản mới trả 404 cho mã sai.
  let ok = null;
  try { ok = (await fetch(`http://${ip}:${port}/mot-lan/${'x'.repeat(22)}`, { signal: AbortSignal.timeout(8000) })).status === 404; } catch {}
  if (ok === false) { console.log(`May chu ${port} chua co duong /mot-lan: can khoi dong lai tac vu "UC moi - may chu" roi chay lai lenh nay.`); process.exitCode = 1; return; }
  const code = createPending(dir);
  console.log('Mo tren dien thoai (trinh duyet, mang Tailscale bat), dung 1 lan, het han sau 15 phut:');
  console.log(`  http://${ip}:${port}/mot-lan/${code}`);
  if (ok === null) console.log(`(Chua thu duoc may chu ${ip}:${port}; neu trang bao loi thi kiem may chu UC moi dang chay.)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
