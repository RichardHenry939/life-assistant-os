// Tiến trình / fetch / RAM giả; luật lấy từ lõi thật ở ui/lib/models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as M from '../ui/lib/models/index.js';
import { findEngine, argsFor, createRunner } from './model-runner.mjs';

test('model-runner: tìm nhân llama-server, bỏ CUDA, chọn bản cao nhất', () => {
  const d = mkdtempSync(join(tmpdir(), 'uc-mr-'));
  try {
    const mk = (name, ver, kind = 'llama-server') => {
      mkdirSync(join(d, name));
      writeFileSync(join(d, name, 'engine-protocol-server-artifacts.json'), JSON.stringify({ runtime_kind: kind, executable_relative_path: 'llama-server.exe' }));
      writeFileSync(join(d, name, 'backend-manifest.json'), JSON.stringify({ version: ver }));
      writeFileSync(join(d, name, 'llama-server.exe'), '');
    };
    mk('llama.cpp-win-vulkan-2.9.0', '2.9.0');
    mk('llama.cpp-win-vulkan-2.47.0', '2.47.0');
    mk('llama.cpp-win-cuda-3.0.0', '3.0.0');
    mk('khac-1.0.0', '9.0.0', 'mlx');
    const e = findEngine(d);
    assert.equal(e.name, 'llama.cpp-win-vulkan-2.47.0');
    assert.equal(e.version, '2.47.0');
    assert.equal(findEngine(join(d, 'khong-co')), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('model-runner: tham số nhân chỉ nghe 127.0.0.1, CPU, có cờ nhận diện', () => {
  const a = argsFor('C:/m.gguf', 8421, 'qwen3-8b');
  assert.equal(a[a.indexOf('--host') + 1], '127.0.0.1');
  assert.equal(a[a.indexOf('--port') + 1], '8421');
  assert.equal(a[a.indexOf('-c') + 1], '8192');
  assert.equal(a[a.indexOf('--alias') + 1], 'uc2:qwen3-8b');
  assert.equal(a[a.indexOf('-ngl') + 1], '0');
});

// Danh mục giả theo mẫu lõi, có tệp.
const CAT = M.SAMPLE_CATALOG.map(m => ({ ...m, file: `D:/gia/${m.id}.gguf` }));
function fakeEnv({ free = 20, memMb = 1500, ready = true } = {}) {
  const spawned = [], killed = [];
  let pid = 100;
  const spawn = (exe, args) => {
    const c = new EventEmitter(); c.pid = ++pid; c.kill = () => { killed.push(c.pid); setImmediate(() => c.emit('exit', 1)); return true; };
    spawned.push({ exe, args, pid: c.pid }); return c;
  };
  const r = createRunner({ engine: { exe: 'gia.exe' }, models: M, catalog: () => CAT, free: async () => free,
    mem: async pids => Object.fromEntries(pids.map(p => [p, { mb: memMb, mb_ws: memMb }])), spawn,
    fetch: async () => { if (!ready) throw new Error('chua'); return { status: 200 }; }, readyTimeoutMs: 50, pollMs: 5 });
  return { r, spawned, killed };
}

test('model-runner: nạp đọc việc + 8b theo luật lõi, gỡ đúng pid', async () => {
  const { r, spawned, killed } = fakeEnv();
  const a = await r.load('liquid/lfm2.5-1.2b', { frame: 'day', readerId: 'liquid/lfm2.5-1.2b' });
  assert.equal(a.ok, true);
  const b = await r.load('qwen3-8b', { frame: 'day', readerId: 'liquid/lfm2.5-1.2b' });
  assert.equal(b.ok, true);
  assert.notEqual(a.port, b.port);
  assert.deepEqual(r.loadedIds(), ['liquid/lfm2.5-1.2b', 'qwen3-8b']);
  // slot thứ 3 lớn: lõi từ chối (vượt trần / quá 2 slot) — vỏ không tự viết luật
  const c = await r.load('qwen3-14b', { frame: 'day', readerId: 'liquid/lfm2.5-1.2b' });
  assert.equal(c.ok, false);
  assert.equal(spawned.length, 2);
  const st = await r.status();
  assert.equal(st.length, 2);
  assert.equal(st[0].ram.mb, 1500);
  assert.deepEqual(await r.unload('qwen3-8b'), { ok: true, pid: b.pid });
  assert.deepEqual(killed, [b.pid]);
  assert.equal((await r.unload('qwen3-8b')).ok, false);
  await r.unloadAll();
  assert.deepEqual(killed, [b.pid, a.pid]);
});

test('model-runner: RAM trống < 3 GB / không nhân / nhân không lên / đo thật vượt trần → không giữ mô hình', async () => {
  assert.match((await fakeEnv({ free: 2.5 }).r.load('qwen3-8b')).reason, /< 3 GB/);
  assert.match((await createRunner({ engine: null, models: M, catalog: () => CAT }).load('qwen3-8b')).reason, /Không có nhân/);
  const n = fakeEnv({ ready: false });
  const x = await n.r.load('qwen3-8b');
  assert.equal(x.ok, false); assert.equal(n.killed.length, 1); assert.deepEqual(n.r.loadedIds(), []);
  const big = fakeEnv({ memMb: 9000 });   // 2 + 8,8 GB > trần 10 GB
  const y = await big.r.load('qwen3-8b');
  assert.match(y.reason, /vượt trần/); assert.equal(big.killed.length, 1);
  assert.match((await fakeEnv().r.load('text-embedding-nomic-embed-text-v1.5')).reason, /nhúng/);
});
