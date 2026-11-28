// Bộ giám sát máy chủ 8420: "sống mà treo" (giữ cổng, /api/health im) N lần liền → dừng ĐÚNG PID node shell\server.mjs rồi bật lại tác vụ.
// Chỉ đụng một PID đã đối chiếu dòng lệnh; không ai giữ cổng thì để trigger lặp 5 phút của tác vụ máy chủ tự bật.
import { appendFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAC_DINH = {
  port: 8420, nhipMs: 20e3, healthTimeoutMs: 5e3, soLanTreo: 3, nghiMs: 5 * 60e3,
  choCongTrongMs: 15e3, choHealthMs: 120e3, buocChoMs: 5e3, task: 'UC moi - may chu',
};

// Chỉ node.exe chạy ...\shell\server.mjs mới là máy chủ; bản test (node --test) hay node khác không khớp.
export function laMayChu(owner) {
  if (!owner) return false;
  return /^node(\.exe)?$/i.test(owner.name ?? '') && /[\\/]shell[\\/]server\.mjs["']?(\s|$)/i.test(owner.cmd ?? '');
}

/**
 * deps: checkHealth() → bool, findOwners(port) → [{ pid, name, cmd }], killPid(pid), startTask(name),
 *       now() → ms, sleep(ms), log(msg). Trạng thái giữ trong closure; tick() trả mã hành động (để test).
 */
export function createGiamSat(deps, cfg = {}) {
  const c = { ...MAC_DINH, ...cfg };
  const { checkHealth, findOwners, killPid, startTask, now, sleep, log } = deps;
  let treo = 0, nghiDen = 0;

  async function choHealth() {
    const het = now() + c.choHealthMs;
    while (now() < het) {
      if (await checkHealth()) return true;
      await sleep(c.buocChoMs);
    }
    return false;
  }
  async function choCongTrong(pid) {
    const het = now() + c.choCongTrongMs;
    while (now() < het) {
      if (!(await findOwners(c.port)).some(o => o.pid === pid)) return true;
      await sleep(1000);
    }
    return false;
  }

  async function cuu(owner) {
    log(`cuu: treo ${treo} lan lien, dung PID cu ${owner.pid}`);
    try { await killPid(owner.pid); } catch (e) { log(`cuu: dung PID ${owner.pid} loi ${e?.message}`); }
    if (!(await choCongTrong(owner.pid))) log(`cuu: PID ${owner.pid} van giu cong sau ${c.choCongTrongMs / 1000}s`);
    // Bẫy: tác vụ chạy conhost (cha của node); conhost còn sống thì tác vụ vẫn "Running" và IgnoreNew nuốt lệnh bật → log "CHUA len".
    try { await startTask(c.task); } catch (e) { log(`cuu: bat tac vu loi ${e?.message}`); }
    const len = await choHealth();
    const moi = (await findOwners(c.port)).filter(laMayChu).map(o => o.pid);
    log(len ? `cuu: health da len, PID moi ${moi.join(',') || '?'}` : `cuu: health CHUA len sau ${c.choHealthMs / 1000}s (PID dang giu cong: ${moi.join(',') || 'khong'})`);
    nghiDen = now() + c.nghiMs;
    treo = 0;
    return len ? 'da_cuu' : 'cuu_chua_len';
  }

  async function tick() {
    if (now() < nghiDen) return 'nghi';
    if (await checkHealth()) {
      if (treo > 0) log(`on lai sau ${treo} lan khong tra loi`);
      treo = 0;
      return 'on';
    }
    treo++;
    if (treo < c.soLanTreo) { log(`health khong tra loi (${treo}/${c.soLanTreo})`); return 'treo'; }
    const owners = await findOwners(c.port);
    if (!owners.length) { log('health im va khong ai giu cong: de tac vu lap tu bat'); treo = 0; return 'khong_ai_giu'; }
    const pids = [...new Set(owners.map(o => o.pid))];
    if (pids.length !== 1 || !laMayChu(owners[0])) {
      log(`cong ${c.port} do tien trinh khac giu (PID ${pids.join(',')}, ${owners[0].name}): khong dung`);
      treo = 0; nghiDen = now() + c.nghiMs;
      return 'khong_phai_may_chu';
    }
    return cuu(owners[0]);
  }
  return { tick, trangThai: () => ({ treo, nghiDen }) };
}

// ---- Phụ thuộc thật (chỉ chạy khi gọi thẳng tệp này) ----
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(ROOT, '.tmp');
const LOG = join(TMP, 'uc2-giamsat.log');
const PIPE = '\\\\.\\pipe\\uc2-giamsat';
const gio = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

function ghiLog(msg) {
  try { mkdirSync(TMP, { recursive: true }); appendFileSync(LOG, `${gio()} ${msg}\n`); } catch { /* không ghi được log thì vẫn chạy */ }
}
function chay(file, args, timeout = 60e3) {
  return new Promise((ok, fail) => execFile(file, args, { timeout, windowsHide: true, encoding: 'utf8' },
    (e, out) => (e ? fail(e) : ok(out))));
}

async function checkHealthThat(port, ms) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(ms) });
    return r.ok;
  } catch { return false; }
}

// Một lượt powershell: PID nghe cổng + tên + dòng lệnh. Đi tắt: máy thiếu RAM thì powershell mở chậm (tới hàng chục giây) — chấp nhận vì chỉ gọi khi đã treo.
async function findOwnersThat(port) {
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ids = @(Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique); `
    + `@($ids | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$_"; [pscustomobject]@{pid=[int]$_; name=$p.Name; cmd=$p.CommandLine} }) | ConvertTo-Json -Compress`;
  const out = (await chay('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps])).trim();
  if (!out) return [];
  const j = JSON.parse(out);
  return (Array.isArray(j) ? j : [j]).filter(o => o && o.pid > 0);
}

function giuMutex() {
  return new Promise(ok => {
    const s = createServer();
    s.once('error', () => ok(null));
    s.listen(PIPE, () => ok(s));
  });
}

async function main() {
  const m = await giuMutex();
  if (!m) { ghiLog('da co ban giam sat khac chay, ban nay thoat'); process.exit(0); }
  const c = MAC_DINH;
  const gs = createGiamSat({
    checkHealth: () => checkHealthThat(c.port, c.healthTimeoutMs),
    findOwners: findOwnersThat,
    killPid: async pid => { process.kill(pid); },
    startTask: name => chay('schtasks.exe', ['/Run', '/TN', name]),
    now: Date.now,
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    log: ghiLog,
  });
  ghiLog(`bat dau PID ${process.pid}: nhip ${c.nhipMs / 1000}s, ${c.soLanTreo} lan treo thi cuu, nghi ${c.nghiMs / 60e3}p`);
  for (;;) {
    try { await gs.tick(); } catch (e) { ghiLog(`tick loi ${e?.message}`); }
    await new Promise(r => setTimeout(r, c.nhipMs));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
