// Kho dữ liệu: JSON ghi nguyên tử + JSONL nối dòng trong một thư mục (mặc định D:/Tools/uc/data). Không SQLite (native).
// Đi tắt: không khoá liên tiến trình — chỉ server 8420 ghi; thêm tiến trình ghi cùng tệp thì phải thêm khoá tệp hoặc dồn qua server.
import { mkdirSync, writeFileSync, renameSync, readFileSync, appendFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';

export const DEFAULT_DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');

// Tên tệp hợp lệ: chữ thường/số/gạch, không dấu chấm, không đường dẫn → không đi ngược thư mục được.
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export function safeName(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new Error(`tên kho không hợp lệ: ${JSON.stringify(name)}`);
  return name;
}

export function openStore(dir = process.env.UC_DATA_DIR || DEFAULT_DATA_DIR) {
  mkdirSync(dir, { recursive: true });
  const p = (name, ext) => join(dir, safeName(name) + ext);

  function writeJson(name, value) {
    const file = p(name, '.json');
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`; // cùng thư mục → rename nguyên tử trên cùng ổ
    try {
      writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      renameSync(tmp, file);
    } catch (e) {
      try { rmSync(tmp, { force: true }); } catch {}
      throw e;
    }
  }

  function readJson(name, fallback = null) {
    const file = p(name, '.json');
    if (!existsSync(file)) return fallback;
    return JSON.parse(readFileSync(file, 'utf8'));
  }

  // Bản bất đồng bộ cho tệp lớn (vd school-latest ~1,5 MB) trong việc nền: bản đồng bộ chặn vòng sự kiện khi đĩa bận.
  async function writeJsonAsync(name, value) {
    const file = p(name, '.json');
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      await rename(tmp, file);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  }

  async function readJsonAsync(name, fallback = null) {
    let text;
    try { text = await readFile(p(name, '.json'), 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return fallback; throw e; }
    return JSON.parse(text);
  }

  // Mỗi bản ghi một dòng; một lần appendFileSync là một lần write → dòng không bị xen giữa trong cùng tiến trình.
  function appendJsonl(name, record) {
    const line = JSON.stringify(record);
    if (line.includes('\n')) throw new Error('bản ghi JSONL không được chứa xuống dòng');
    appendFileSync(p(name, '.jsonl'), line + '\n', 'utf8');
  }

  // Dòng cuối dở dang (máy tắt giữa lúc ghi) bị bỏ qua, không làm hỏng cả tệp.
  function readJsonl(name) {
    const file = p(name, '.jsonl');
    if (!existsSync(file)) return [];
    const out = [];
    for (const l of readFileSync(file, 'utf8').split('\n')) {
      if (!l.trim()) continue;
      try { out.push(JSON.parse(l)); } catch { /* dòng hỏng */ }
    }
    return out;
  }

  // Đọc thô theo tên: .json trước, rồi .jsonl. Dùng cho API /api/data/<tên>.
  function read(name) {
    safeName(name);
    if (existsSync(p(name, '.json'))) return { kind: 'json', value: readJson(name) };
    if (existsSync(p(name, '.jsonl'))) return { kind: 'jsonl', value: readJsonl(name) };
    return null;
  }

  return { dir, writeJson, readJson, writeJsonAsync, readJsonAsync, appendJsonl, readJsonl, read };
}
