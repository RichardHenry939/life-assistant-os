// Bộ nạp mô hình: llama-server.exe (backends của LM Studio) chạy thành tiến trình riêng, chỉ 127.0.0.1:8421–8429; luật nạp ở lõi canLoad. Không đụng LM Studio.
// Đi tắt: chạy CPU + --load-mode none để Private Bytes = RAM thật (không lẫn bộ nhớ iGPU); muốn GPU thì đo lại cách tính RAM.
// Tiến trình con không chết theo khi máy chủ bị Stop-Process — mồ côi nhận bằng cờ --alias uc2:<khoá>; làm lại bằng Job Object hoặc dọn lúc khởi động.
import { spawn as nodeSpawn } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';

export const HOST = '127.0.0.1';
export const PORTS = [8421, 8422, 8423, 8424, 8425, 8426, 8427, 8428, 8429];
export const MIN_FREE_GB = 3;
export const CTX = 8192;
export const ALIAS = id => `uc2:${id}`;

const verKey = v => String(v ?? '0').split('.').map(n => String(Number(n) || 0).padStart(5, '0')).join('.');

/**
 * Tìm nhân llama-server trong thư mục backends của LM Studio (đọc engine-protocol-server-artifacts.json + backend-manifest.json).
 * Bỏ bản CUDA (máy không có GPU NVIDIA rời — đi tắt: không dò phần cứng). Chọn phiên bản cao nhất.
 */
export function findEngine(backendsDir, fs = { readdirSync, readFileSync, existsSync }) {
  let dirs; try { dirs = fs.readdirSync(backendsDir); } catch { return null; }
  const found = [];
  for (const d of dirs) {
    if (/cuda/i.test(d)) continue;
    try {
      const art = JSON.parse(fs.readFileSync(join(backendsDir, d, 'engine-protocol-server-artifacts.json'), 'utf8'));
      if (art.runtime_kind !== 'llama-server') continue;
      const exe = join(backendsDir, d, art.executable_relative_path);
      if (!fs.existsSync(exe)) continue;
      let version = null;
      try { version = JSON.parse(fs.readFileSync(join(backendsDir, d, 'backend-manifest.json'), 'utf8')).version ?? null; } catch {}
      found.push({ kind: 'llama-server', name: d, exe, version });
    } catch { /* không phải nhân llama-server */ }
  }
  found.sort((a, b) => verKey(b.version).localeCompare(verKey(a.version)));
  return found[0] ?? null;
}

export function argsFor(file, port, id, ctx = CTX) {
  return ['-m', file, '--host', HOST, '--port', String(port), '-c', String(ctx), '-np', '1',
    '--device', 'none', '-ngl', '0', '--load-mode', 'none', '--alias', ALIAS(id)];
}

/** RAM trống máy (GB) — một lệnh CIM. */
export function freeGB() {
  return new Promise(ok => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory'], { windowsHide: true, timeout: 30000 },
    (err, out) => ok(err ? null : Math.round(Number(String(out).trim()) / 1048576 * 100) / 100)));
}

/** RAM của các pid (MB): Private Bytes + Working Set. */
export function memOf(pids) {
  if (!pids.length) return Promise.resolve({});
  const cmd = `Get-Process -Id ${pids.map(Number).join(',')} -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{i=$_.Id;v=$_.PrivateMemorySize64;w=$_.WorkingSet64} } | ConvertTo-Json -Compress`;
  return new Promise(ok => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 30000 },
    (err, out) => {
      if (err || !String(out).trim()) return ok({});
      let a; try { a = JSON.parse(out); } catch { return ok({}); }
      const mb = b => Math.round(Number(b) / 1048576 * 10) / 10;
      ok(Object.fromEntries([].concat(a).map(x => [x.i, { mb: mb(x.v), mb_ws: mb(x.w) }])));
    }));
}

/**
 * Bộ nạp. Mọi phụ thuộc tiêm được (test dùng tiến trình / fetch giả).
 * models: { canLoad, find } của lõi; catalog(): danh mục lõi (+file); free(): GB trống; mem(pids); spawn; fetch.
 */
export function createRunner({ engine, models, catalog, free = freeGB, mem = memOf, spawn = nodeSpawn, fetch: f = fetch,
  log = () => {}, readyTimeoutMs = 240000, pollMs = 1000, minFreeGB = MIN_FREE_GB } = {}) {
  const live = new Map(); // id -> { id, pid, port, child, file, startedAt, exited }

  const loadedIds = () => [...live.keys()];
  const freePort = () => PORTS.find(p => ![...live.values()].some(x => x.port === p)) ?? null;

  async function waitReady(x) {
    const until = Date.now() + readyTimeoutMs;
    while (Date.now() < until) {
      if (x.exited) return `nhân thoát sớm (mã ${x.exitCode})`;
      try { const r = await f(`http://${HOST}:${x.port}/health`, { signal: AbortSignal.timeout(3000) }); if (r.status === 200) return null; }
      catch { /* chưa nghe */ }
      await new Promise(r => setTimeout(r, pollMs));
    }
    return 'quá thời gian chờ nhân sẵn sàng';
  }

  async function unload(id) {
    const x = live.get(id);
    if (!x) return { ok: false, reason: `"${id}" không do UC nạp.` };
    live.delete(id);
    if (!x.exited) {
      const gone = new Promise(r => { if (x.exited) r(); else x.child.once('exit', r); });
      try { x.child.kill(); } catch {}
      await Promise.race([gone, new Promise(r => setTimeout(r, 10000))]);
    }
    log(`go mo hinh ${id} pid=${x.pid}`);
    return { ok: true, pid: x.pid };
  }

  async function load(id, { frame = 'day', readerId = null, ceilingCheck = true } = {}) {
    if (!engine) return { ok: false, reason: 'Không có nhân llama.cpp độc lập trên máy — không nạp (LM Studio chỉ được đọc).' };
    if (live.has(id)) return { ok: true, already: true, pid: live.get(id).pid, port: live.get(id).port };
    const cat = catalog();
    const v = models.canLoad(cat, frame, loadedIds(), id, readerId);
    if (!v.ok) return { ok: false, reason: v.reason };
    const m = models.find(cat, id);
    if (!m?.file) return { ok: false, reason: `Không tìm thấy tệp .gguf của "${id}" trong kho.` };
    const g = await free();
    if (g === null) return { ok: false, reason: 'Không đọc được RAM trống của máy — không nạp.' };
    const mf = typeof minFreeGB === 'function' ? minFreeGB() : minFreeGB;
    if (g < mf) return { ok: false, reason: `RAM trống của máy ${g} GB < ${mf} GB — không nạp.` };
    const port = freePort();
    if (!port) return { ok: false, reason: 'Hết cổng 8421–8429.' };
    const child = spawn(engine.exe, argsFor(m.file, port, id), { windowsHide: true, stdio: 'ignore' });
    const x = { id, pid: child.pid, port, child, file: m.file, startedAt: new Date().toISOString(), exited: false, exitCode: null };
    child.once('exit', c => { x.exited = true; x.exitCode = c; if (live.get(id) === x) { live.delete(id); log(`nhan ${id} pid=${x.pid} tu thoat ma ${c}`); } });
    child.once('error', e => { x.exited = true; x.exitCode = String(e?.code || e); });
    live.set(id, x);
    log(`nap mo hinh ${id} pid=${x.pid} cong=${port} (uoc tong ${v.totalGB} GB / tran ${v.ceilingGB} GB, trong ${g} GB)`);
    const err = await waitReady(x);
    if (err) { await unload(id); return { ok: false, reason: err }; }
    // Đo thật sau khi nạp: vượt trần (tổng UC ước nền + RAM thật các mô hình) thì gỡ.
    if (ceilingCheck) {
      const r = await mem([...live.values()].map(y => y.pid));
      const gbReal = Object.values(r).reduce((s, y) => s + y.mb, 0) / 1024;
      const total = Math.round((models.BASE_GB + gbReal) * 100) / 100;
      if (total > v.ceilingGB) { await unload(id); return { ok: false, reason: `Đo thật ${total} GB vượt trần ${v.ceilingGB} GB — đã gỡ.` }; }
    }
    return { ok: true, pid: x.pid, port, estTotalGB: v.totalGB, ceilingGB: v.ceilingGB };
  }

  async function status() {
    const xs = [...live.values()];
    const r = await mem(xs.map(x => x.pid));
    return xs.map(x => ({ model: x.id, pid: x.pid, port: x.port, startedAt: x.startedAt, ram: r[x.pid] ?? null }));
  }

  async function unloadAll() { for (const id of loadedIds()) await unload(id); }
  /** Thoát đồng bộ (process 'exit'): kill đúng pid đã mở. */
  function killAllSync() { for (const x of live.values()) { try { x.child.kill(); } catch {} } live.clear(); }

  return { load, unload, status, unloadAll, killAllSync, loadedIds };
}
