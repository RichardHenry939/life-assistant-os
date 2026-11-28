// Kho / bộ nạp giả; luật từ lõi thật ui/lib/models.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../ui/lib/models/index.js';
import { allowWrite, createModelsApi } from './models-api.mjs';

const CAT = M.SAMPLE_CATALOG.map(m => ({ ...m, file: `D:\\gia\\${m.id.replace(/\//g, '_')}.gguf` }));

function api({ hour = 10, stored = null } = {}) {
  const calls = [];
  const runner = {
    status: async () => [],
    load: async (id, o) => { calls.push(['load', id, o]); return { ok: true, pid: 1, port: 8421 }; },
    unload: async id => { calls.push(['unload', id]); return { ok: false, reason: 'khong' }; },
  };
  let reads = 0;
  const a = createModelsApi({ models: M, readCatalog: async () => { reads++; return { source: 'lms', models: CAT }; },
    lmsLoaded: async () => [], runner, engine: { name: 'llama.cpp-gia', version: '2.47.0' },
    store: { readJson: () => stored }, free: async () => 9.5, now: () => new Date(2026, 10, 25, hour, 0) });
  return { a, calls, reads: () => reads };
}

test('models-api: GET trả danh mục thật + kế hoạch lõi, không lộ đường dẫn tệp', async () => {
  const { a, reads } = api();
  const r = await a.get();
  assert.equal(r.count, 13);
  assert.equal(r.engine.kind, 'llama-server');
  assert.equal(r.frame, 'day');
  assert.deepEqual(r.plans.day.slots.map(s => s.model), ['liquid/lfm2.5-1.2b', 'qwen3-8b']);   // đọc việc + 8b dùng chung chat/dịch
  assert.deepEqual(r.plans.night.slots.map(s => s.model), ['qwen3-14b']);
  assert.ok(!JSON.stringify(r).includes('D:\\\\gia'));
  assert.equal(r.catalog[0].hasFile, true);
  await a.get();
  assert.equal(reads(), 1);   // bộ nhớ đệm 5 phút
  await a.get({ refresh: true });
  assert.equal(reads(), 2);
});

test('models-api: gắn đã lưu đè mặc định; đêm thì không truyền đọc việc', async () => {
  const { a, calls } = api({ hour: 23, stored: { chat: 'ministral-3-8b-instruct-2512', bogus: 'x' } });
  const r = await a.get();
  assert.equal(r.assignment.chat, 'ministral-3-8b-instruct-2512');
  assert.equal(r.frame, 'night');
  const [code] = await a.post('load', { model: 'qwen3-14b' });
  assert.equal(code, 200);
  assert.deepEqual(calls[0], ['load', 'qwen3-14b', { frame: 'night', readerId: null }]);
  assert.equal((await a.post('load', {}))[0], 400);
  assert.equal((await a.post('unload', { model: 'x' }))[0], 404);
});

test('models-api: chỉ nhận ghi từ 127.0.0.1, Origin cùng máy, thân JSON', () => {
  const req = (addr, origin, ct = 'application/json') => ({ socket: { remoteAddress: addr }, headers: { origin, 'content-type': ct } });
  assert.equal(allowWrite(req('127.0.0.1')), null);
  assert.equal(allowWrite(req('::ffff:127.0.0.1', 'http://127.0.0.1:8420')), null);
  assert.equal(allowWrite(req('192.168.1.5')), 'chi 127.0.0.1');
  assert.equal(allowWrite(req('127.0.0.1', 'http://evil.example')), 'origin');
  assert.equal(allowWrite(req('127.0.0.1', undefined, 'text/plain')), 'can JSON');
});
