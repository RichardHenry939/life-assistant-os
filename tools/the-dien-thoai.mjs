// Chép mã thiết bị cho app điện thoại vào clipboard (không in ra màn hình). --doi: đổi mã mới, app cũ mất quyền đọc.
// --kenh: chép tên kênh ntfy riêng của UC mới (tạo ngẫu nhiên lần đầu, cất data/phone/ntfy.json) để dán vào ô Kênh thông báo.
//   node tools/the-dien-thoai.mjs [--doi | --kenh]
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_DATA_DIR } from '../shell/store.mjs';
import { loadOrCreateToken, rotateToken, tailscaleIp } from '../shell/phone-gate.mjs';
import { readTopic, DEFAULT_SERVER } from '../shell/ntfy-push.mjs';

const dir = join(process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, 'phone');
const kenh = process.argv.includes('--kenh');

function topic() {
  const f = join(dir, 'ntfy.json'), cur = readTopic(f);
  if (cur) return cur.topic;
  // Kênh ntfy.sh công khai: ai biết tên là đọc được, nên tên phải ngẫu nhiên đủ dài.
  const t = 'uc2-' + randomBytes(18).toString('base64url');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ topic: t, server: DEFAULT_SERVER }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  return t;
}

const file = join(dir, 'token.txt');
const value = kenh ? topic() : process.argv.includes('--doi') ? rotateToken(file) : loadOrCreateToken(file);
const clip = spawn('clip.exe', [], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
clip.on('error', () => { console.log('loi: khong mo duoc clip.exe'); process.exitCode = 1; });
clip.on('close', async code => {
  if (code !== 0) { console.log('loi: clip.exe that bai'); process.exitCode = 1; return; }
  if (kenh) { console.log('da chep ten kenh thong bao vao clipboard; dan vao o "Kenh thong bao" cua app.'); return; }
  const ip = await tailscaleIp();
  console.log(`da chep ma thiet bi vao clipboard${process.argv.includes('--doi') ? ' (ma moi)' : ''}.`);
  console.log(ip ? `Dia chi may chu cho app: http://${ip}:8420` : 'Chua lay duoc IP Tailscale (Tailscale tat?).');
});
clip.stdin.end(value);