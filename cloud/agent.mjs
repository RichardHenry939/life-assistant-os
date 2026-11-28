// Tác nhân tín hiệu sống của UC mới: mỗi 60 s gửi { at, ma_kiem_tra } lên uc2mcp/push.
// ma_kiem_tra sinh ngẫu nhiên lúc khởi động, chỉ nằm trong bộ nhớ (không ghi đĩa, không in log).
// Đi tắt: bản đại diện "UC mới đang bật" cho bài test; có vỏ Electron thì việc gửi chuyển vào tiến trình chính.
import { readFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(readFileSync(join(here, '.agent.env'), 'utf8').split(/\r?\n/)
  .filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const logDir = join(here, '..', '.tmp');
mkdirSync(logDir, { recursive: true });
const LOG = join(logDir, 'uc2-agent.log');
const ma = randomBytes(9).toString('hex');
const log = s => { try { appendFileSync(LOG, `${new Date().toISOString()} pid=${process.pid} ${s}\n`); } catch {} };

async function guiMotLan() {
  const at = new Date().toISOString();
  try {
    const r = await fetch(env.PUSH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-UC2-Push': env.PUSH_KEY },
      body: JSON.stringify({ at, ma_kiem_tra: ma }), signal: AbortSignal.timeout(20000) });
    log(`push ${r.status}`);
  } catch (e) { log(`push loi ${e && e.message}`); }
}

log('khoi dong');
guiMotLan();
setInterval(guiMotLan, 60000);
