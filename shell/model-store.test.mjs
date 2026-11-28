// Dữ liệu giả, không cần LM Studio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { paramsBOf, toModel, resolveFile, scanDir, readCatalog, lmstudioLoaded } from './model-store.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'uc-ms-'));

test('model-store: số tham số từ chuỗi kho, kiểu chuyên gia thì ước từ dung lượng', () => {
  assert.equal(paramsBOf('8B'), 8);
  assert.equal(paramsBOf('9.4B'), 9.4);
  assert.equal(paramsBOf('35B-A3B'), 35);
  assert.equal(paramsBOf('994M'), 0.994);
  // 4,23 GB Q4_K_M ≈ 7 tỉ tham số
  assert.equal(paramsBOf('64x994M', 4_230_976_352, 'Q4_K_M'), 7);
});

test('model-store: dòng lms ls → Model của lõi', () => {
  const m = toModel({ type: 'llm', modelKey: 'gia/mo-hinh-8b', format: 'gguf', path: 'gia/x.gguf', sizeBytes: 5e9,
    paramsString: '8B', architecture: 'qwen3', quantization: { name: 'Q4_K_M', bits: 4 } });
  assert.deepEqual(m, { id: 'gia/mo-hinh-8b', quant: 'Q4_K_M', format: 'GGUF', params: '8B', paramsB: 8, arch: 'qwen3', sizeBytes: 5e9, kind: 'llm' });
  assert.equal(toModel({ type: 'embedding', modelKey: 'e', sizeBytes: 1 }).kind, 'embedding');
});

test('model-store: tìm tệp gguf — đường dẫn thẳng, kiểu hub qua manifest, bỏ mmproj', () => {
  const d = tmp();
  try {
    const models = join(d, 'models'), hub = join(d, 'hub');
    mkdirSync(join(models, 'A', 'B-GGUF'), { recursive: true });
    writeFileSync(join(models, 'A', 'B-GGUF', 'B-Q4_K_M.gguf'), 'x');
    mkdirSync(join(models, 'cong-dong', 'Nho-GGUF'), { recursive: true });
    writeFileSync(join(models, 'cong-dong', 'Nho-GGUF', 'mmproj-Nho-F16.gguf'), 'xxxxxxxx');
    writeFileSync(join(models, 'cong-dong', 'Nho-GGUF', 'Nho-Q8_0.gguf'), 'xx');
    mkdirSync(join(hub, 'models', 'hang', 'nho'), { recursive: true });
    writeFileSync(join(hub, 'models', 'hang', 'nho', 'manifest.json'), JSON.stringify({ dependencies: [{ sources: [{ type: 'huggingface', user: 'cong-dong', repo: 'Nho-GGUF' }] }] }));
    const p = { modelsDir: models, hubDir: hub };
    assert.equal(resolveFile({ path: 'A/B-GGUF/B-Q4_K_M.gguf' }, p), join(models, 'A', 'B-GGUF', 'B-Q4_K_M.gguf'));
    assert.equal(resolveFile({ path: 'hang/nho', quantization: { name: 'Q8_0' } }, p), join(models, 'cong-dong', 'Nho-GGUF', 'Nho-Q8_0.gguf'));
    assert.equal(resolveFile({ path: 'khong/co' }, p), null);
    const s = scanDir(models);
    assert.deepEqual(s.map(x => [x.id, x.quant]).sort(), [['A/B-GGUF/B-Q4_K_M.gguf', 'Q4_K_M'], ['cong-dong/Nho-GGUF/Nho-Q8_0.gguf', 'Q8_0']]);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('model-store: readCatalog dùng lms ls; lms lỗi thì rơi về quét thư mục; lms ps chỉ đọc', async () => {
  const d = tmp();
  try {
    mkdirSync(join(d, 'm', 'X'), { recursive: true });
    writeFileSync(join(d, 'm', 'X', 'X-8B-Q4_K_M.gguf'), 'x');
    const paths = { bin: 'lms-gia', modelsDir: join(d, 'm'), hubDir: join(d, 'hub') };
    const calls = [];
    const ok = async (bin, args) => { calls.push(args.join(' ')); return '﻿' + JSON.stringify(args[0] === 'ps' ? [{ modelKey: 'dang-nap' }] :
      [{ type: 'llm', modelKey: 'x8', path: 'X/X-8B-Q4_K_M.gguf', sizeBytes: 1, paramsString: '8B', quantization: { name: 'Q4_K_M' } }]); };
    const a = await readCatalog({ paths, exec: ok });
    assert.equal(a.source, 'lms');
    assert.equal(a.models.length, 1);
    assert.equal(a.models[0].file, join(d, 'm', 'X', 'X-8B-Q4_K_M.gguf'));
    assert.deepEqual(await lmstudioLoaded({ paths, exec: ok }), ['dang-nap']);
    assert.deepEqual(calls, ['ls --json', 'ps --json']);   // không bao giờ load / unload
    const b = await readCatalog({ paths, exec: async () => { throw new Error('khong chay'); } });
    assert.equal(b.source, 'thu_muc');
    assert.equal(b.models[0].paramsB, 8);
    assert.equal((await readCatalog({})).source, 'khong_co');
  } finally { rmSync(d, { recursive: true, force: true }); }
});
