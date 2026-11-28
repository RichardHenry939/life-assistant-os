// Đọc kho mô hình LM Studio (chỉ siêu dữ liệu): "lms ls --json", tìm .gguf qua đường dẫn kho hoặc hub manifest; dự phòng liệt kê thư mục. Không mạng, không ghi.
// Đi tắt: chọn tệp trong repo theo tên lượng tử (không có thì tệp lớn nhất, bỏ mmproj*) — repo nhiều biến thể cùng lượng tử có thể chọn nhầm.
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, basename, relative, sep } from 'node:path';

// Bit trung bình theo lượng tử (để ước số tham số khi kho ghi kiểu chuyên gia "64x994M" hoặc không ghi).
const BITS = { Q8_0: 8.5, Q6_K: 6.6, Q5_K_M: 5.7, Q4_K_M: 4.85, Q4_0: 4.5, IQ3_XXS: 3.1, F16: 16, BF16: 16 };

/** Số tham số (tỉ) từ chuỗi kho; không đọc được (vd "64x994M", rỗng) thì ước từ dung lượng tệp + lượng tử. ƯỚC. */
export function paramsBOf(paramsString, sizeBytes, quant) {
  const s = String(paramsString ?? '');
  const m = /^(\d+(?:\.\d+)?)([BM])(?:$|-)/i.exec(s);
  if (m) return Number(m[1]) / (m[2].toUpperCase() === 'M' ? 1000 : 1);
  const bits = BITS[String(quant ?? '').toUpperCase()] ?? 4.85;
  return Math.round((Number(sizeBytes) || 0) * 8 / bits / 1e8) / 10;
}

/** Một dòng `lms ls --json` → Model của lõi (core/src/models). */
export function toModel(e) {
  const quant = e?.quantization?.name ?? e?.quantization ?? '—';
  return {
    id: String(e.modelKey ?? e.path),
    quant: String(quant),
    format: String(e.format ?? 'gguf').toUpperCase(),
    params: e.paramsString ?? '—',
    paramsB: paramsBOf(e.paramsString, e.sizeBytes, quant),
    arch: String(e.architecture ?? '—'),
    sizeBytes: Number(e.sizeBytes) || 0,
    kind: e.type === 'embedding' ? 'embedding' : 'llm',
  };
}

const ggufIn = (dir, fs) => {
  try { return fs.readdirSync(dir).filter(f => /\.gguf$/i.test(f) && !/^mmproj/i.test(f)); } catch { return []; }
};

/** Tìm tệp .gguf của một dòng kho. Trả đường dẫn tuyệt đối hoặc null. */
export function resolveFile(e, { modelsDir, hubDir, fs = { readFileSync, readdirSync, statSync, existsSync } }) {
  if (!modelsDir) return null;
  const p = String(e.path ?? '');
  if (/\.gguf$/i.test(p)) { const f = join(modelsDir, ...p.split('/')); return fs.existsSync(f) ? f : null; }
  const dirs = [];
  if (hubDir) {
    try {
      const man = JSON.parse(fs.readFileSync(join(hubDir, 'models', ...p.split('/'), 'manifest.json'), 'utf8'));
      for (const d of man.dependencies ?? []) for (const s of d.sources ?? [])
        if (s.type === 'huggingface' && s.user && s.repo) dirs.push(join(modelsDir, s.user, s.repo));
    } catch { /* không có manifest hub */ }
  }
  dirs.push(join(modelsDir, ...p.split('/')));
  const q = String(e?.quantization?.name ?? '').toLowerCase();
  for (const d of dirs) {
    const files = ggufIn(d, fs);
    if (!files.length) continue;
    const hit = files.find(f => q && f.toLowerCase().includes(q));
    if (hit) return join(d, hit);
    const big = files.map(f => [f, fs.statSync(join(d, f)).size]).sort((a, b) => b[1] - a[1])[0][0];
    return join(d, big);
  }
  return null;
}

/** Dự phòng: liệt kê thư mục mô hình (chỉ tên tệp + dung lượng). */
export function scanDir(modelsDir, fs = { readdirSync, statSync }) {
  const out = [];
  const walk = (d, depth) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const x of ents) {
      const f = join(d, x.name);
      if (x.isDirectory()) { if (depth < 3) walk(f, depth + 1); continue; }
      if (!/\.gguf$/i.test(x.name) || /^mmproj/i.test(x.name)) continue;
      const size = fs.statSync(f).size;
      const quant = (/(IQ\d_[A-Z]+|Q\d_K_[SM]|Q\d_\d|Q\d_K|BF16|F16)/i.exec(x.name)?.[1] ?? '—').toUpperCase();
      const ps = /(\d+(?:\.\d+)?)B/i.exec(x.name)?.[0];
      out.push({ ...toModel({ modelKey: relative(modelsDir, f).split(sep).join('/'), path: '', sizeBytes: size,
        quantization: { name: quant }, paramsString: ps, type: /embed/i.test(x.name) ? 'embedding' : 'llm', architecture: '—' }), file: f });
    }
  };
  walk(modelsDir, 0);
  return out;
}

/** Đường dẫn LM Studio trên máy: lms.exe → thư mục nhà (cha của bin) → settings.json (downloadsFolder). */
export function lmstudioPaths({ env = process.env, lmsBin = null } = {}) {
  const bin = env.UC_LMS_BIN || lmsBin;
  if (!bin) return null;
  const home = dirname(dirname(bin));
  let modelsDir = env.UC_LMS_MODELS || null;
  if (!modelsDir) { try { modelsDir = JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')).downloadsFolder ?? null; } catch {} }
  return { bin, home, modelsDir, hubDir: join(home, 'hub'), backendsDir: join(home, 'extensions', 'backends') };
}

const run = (file, args) => new Promise((ok, fail) =>
  execFile(file, args, { windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => err ? fail(err) : ok(String(out))));

/** Tìm lms.exe trên PATH (where), không có thì null. */
export async function findLms() {
  try { return (await run('where.exe', ['lms'])).split(/\r?\n/).map(s => s.trim()).find(s => /lms(\.exe)?$/i.test(s)) ?? null; }
  catch { return null; }
}

const parseJson = s => JSON.parse(String(s).replace(/^﻿/, ''));

/**
 * Đọc danh mục. `exec(bin, args)` tiêm được để test.
 * Trả { source: 'lms' | 'thu_muc' | 'khong_co', paths, models: [Model & { file: string|null }], error? }.
 */
export async function readCatalog({ paths, exec = run } = {}) {
  if (!paths) return { source: 'khong_co', paths: null, models: [], error: 'không thấy lms.exe' };
  try {
    const list = parseJson(await exec(paths.bin, ['ls', '--json']));
    const models = list.map(e => ({ ...toModel(e), file: resolveFile(e, paths) }));
    return { source: 'lms', paths, models };
  } catch (e) {
    const models = paths.modelsDir ? scanDir(paths.modelsDir) : [];
    return { source: models.length ? 'thu_muc' : 'khong_co', paths, models, error: `lms ls lỗi: ${String(e?.message || e).slice(0, 120)}` };
  }
}

/** `lms ps --json` — mô hình LM Studio đang nạp (CHỈ ĐỌC; UC cũ dùng LM Studio). */
export async function lmstudioLoaded({ paths, exec = run } = {}) {
  if (!paths) return null;
  try { return parseJson(await exec(paths.bin, ['ps', '--json'])).map(x => x.modelKey ?? x.identifier ?? x.path); }
  catch { return null; }
}

export const fileName = f => (f ? basename(f) : null);
