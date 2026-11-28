// Kho khoá API theo tầng 'free-api' | 'web-search'. Có `vault` (Credential Manager = DPAPI của Windows): khoá chỉ nằm trong vault + bộ nhớ,
// tệp chữ thường cũ ở data/keys/ được chuyển vào vault rồi xoá. Không có vault (test / máy khác): lưu tệp như trước. API chỉ trả hasKey.
import { mkdirSync, writeFileSync, renameSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DEFAULT_DATA_DIR } from './store.mjs';

export const TANG = Object.freeze({
  'free-api': { label: 'API miễn phí (Gemini)', seat: 'api_mien_phi' },
  'web-search': { label: 'Tra web (Brave Search API)', seat: null },
});

/** Kiểm khoá trước khi lưu. Trả chuỗi đã cắt khoảng trắng hai đầu, hoặc ném lỗi (không chứa khoá trong lời lỗi). */
export function checkKey(k) {
  if (typeof k !== 'string') throw new Error('khoá phải là chuỗi');
  const s = k.trim();
  if (s.length < 16 || s.length > 256) throw new Error('khoá phải dài 16–256 ký tự');
  if (!/^[\x21-\x7e]+$/.test(s)) throw new Error('khoá chỉ gồm ký tự ASCII in được, không khoảng trắng');
  return s;
}

export function checkTang(t) {
  if (!Object.hasOwn(TANG, t)) throw new Error('tầng không có');
  return t;
}

export const VAULT_TARGET = t => `lifeaos-key-${checkTang(t)}`;

/** vault: { read(target) → Promise<string|null>, write(target, secret), del(target) }. */
export function openKeys(dir = join(process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, 'keys'), { vault = null } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = t => join(dir, checkTang(t) + '.json');
  const mem = new Map();   // tầng → { key, savedAt }

  function read(t) {
    if (vault) return mem.get(checkTang(t)) ?? null;
    const f = file(t);
    if (!existsSync(f)) return null;
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'));
      return typeof j?.key === 'string' && j.key ? j : null;
    } catch { return null; }
  }

  /** Chỉ cho mô-đun vỏ gọi API ngoài. KHÔNG đưa ra phản hồi HTTP / log. */
  const get = t => read(t)?.key ?? null;
  const has = t => !!read(t);
  const info = t => { const j = read(t); return { hasKey: !!j, savedAt: j?.savedAt ?? null }; };

  function set(t, key, now = new Date()) {
    const k = checkKey(key);
    if (vault) {
      const tt = checkTang(t), j = { key: k, savedAt: now.toISOString() };
      mem.set(tt, j);
      // done: Promise<bool> (không bao giờ reject → không có lỗi lơ lửng khi bên gọi không chờ).
      const done = vault.write(VAULT_TARGET(tt), JSON.stringify(j)).then(() => true, () => false);
      return { ...info(tt), done };
    }
    const f = file(t);
    const tmp = `${f}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ key: k, savedAt: now.toISOString() }) + '\n', { encoding: 'utf8', flag: 'wx' });
      renameSync(tmp, f);
    } catch (e) { try { rmSync(tmp, { force: true }); } catch {} throw e; }
    return info(t);
  }

  function del(t) {
    rmSync(file(t), { force: true });
    if (vault) { mem.delete(checkTang(t)); return { ...info(t), done: vault.del(VAULT_TARGET(t)).then(() => true, () => false) }; }
    return info(t);
  }

  /** Nạp từ vault; tệp chữ thường cũ → ghi vào vault, đọc lại khớp mới xoá tệp. Lỗi vault thì giữ tệp, dùng tệp. */
  async function load() {
    if (!vault) return;
    for (const t of Object.keys(TANG)) {
      let j = null;
      try { const raw = await vault.read(VAULT_TARGET(t)); j = raw ? JSON.parse(raw) : null; } catch { j = null; }
      if (typeof j?.key === 'string' && j.key) { mem.set(t, j); continue; }
      const f = file(t);
      if (!existsSync(f)) continue;
      try {
        const old = JSON.parse(readFileSync(f, 'utf8'));
        if (typeof old?.key !== 'string' || !old.key) continue;
        mem.set(t, old);
        await vault.write(VAULT_TARGET(t), JSON.stringify(old));
        const back = JSON.parse((await vault.read(VAULT_TARGET(t))) ?? 'null');
        if (back?.key === old.key) rmSync(f, { force: true });
      } catch {}
    }
  }

  return { dir, get, has, info, set, del, load };
}
