// Quét thư mục tài liệu CHỈ ĐỌC (readdir + stat) → data/docs-index.json; thư mục cấp 1: "Hành chính" = danh mục, "00 · Inbox" = hộp chờ, còn lại = môn.
// Vẫn stat mọi tệp mỗi lần: mtime thư mục không đổi khi sửa tệp con. Chỉ ghi lại khi có thay đổi.
// Đi tắt: quét định kỳ (không fs.watch); bỏ symlink/junction (tránh vòng lặp); trần MAX_FILES/MAX_DEPTH, vượt thì ghi cut: true.
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const DEFAULT_DOCS_ROOT = process.env.UC_DOCS_ROOT || join(homedir(), 'Documents', 'Uni-Documents');
export const DANH_MUC = new Set(['Hành chính']);
export const INBOX_DIR = '00 · Inbox';
const MAX_FILES = 50000, MAX_DEPTH = 10;
const BO_QUA = /^(desktop\.ini|thumbs\.db|~\$.*|.*\.tmp|.*\.crdownload|.*\.partial)$/i;

export const chuan = s => String(s ?? '').normalize('NFC').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
// Khoá so sánh: Windows không phân biệt hoa thường.
export const khoa = s => chuan(s).toLowerCase();

export function loaiCap1(top, { inbox = INBOX_DIR, danhMuc = DANH_MUC } = {}) {
  if (top === inbox) return 'inbox';
  if (danhMuc.has(top)) return 'danh_muc';
  return 'mon';
}

// Trả { files: [{ p, size, mtime, top }], cut, errors }.
export async function walk(root, { maxFiles = MAX_FILES, maxDepth = MAX_DEPTH } = {}) {
  const files = []; let cut = false, errors = 0;
  async function go(dir, rel, depth) {
    if (cut) return;
    let ents;
    try { ents = await readdir(dir, { withFileTypes: true }); } catch { errors++; return; }
    ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      if (cut) return;
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue; // .claude, .git… và liên kết
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (depth < maxDepth) await go(join(dir, e.name), r, depth + 1); else cut = true; continue; }
      if (!e.isFile() || BO_QUA.test(e.name)) continue;
      // Tệp nằm thẳng ở gốc (không trong thư mục cấp 1) → top '' .
      if (files.length >= maxFiles) { cut = true; return; }
      try {
        const st = await stat(join(dir, e.name));
        files.push({ p: chuan(r), size: st.size, mtime: Math.round(st.mtimeMs), top: rel ? chuan(r).split('/')[0] : '' });
      } catch { errors++; }
    }
  }
  await go(root, '', 0);
  return { files, cut, errors };
}

export function nhom(files, opt) {
  const g = {};
  for (const f of files) {
    const x = (g[f.top || '(gốc)'] ??= { loai: f.top ? loaiCap1(f.top, opt) : 'goc', so_tep: 0, bytes: 0 });
    x.so_tep++; x.bytes += f.size;
  }
  return g;
}

export function diff(prevFiles = [], files = []) {
  const old = new Map(prevFiles.map(f => [khoa(f.p), f]));
  let them = 0, sua = 0;
  for (const f of files) {
    const o = old.get(khoa(f.p));
    if (!o) them++; else { if (o.mtime !== f.mtime || o.size !== f.size) sua++; old.delete(khoa(f.p)); }
  }
  return { them, sua, xoa: old.size };
}

// Một lượt quét. store: kho của shell/store.mjs (đọc chỉ mục cũ, ghi chỉ mục mới). Trả tóm tắt nhỏ cho bộ hẹn giờ.
export async function scanDocs({ root = DEFAULT_DOCS_ROOT, store, now = Date.now, name = 'docs-index', inbox, danhMuc } = {}) {
  const t0 = now();
  const prev = store?.readJson(name) ?? null;
  const { files, cut, errors } = await walk(root);
  if (errors && !files.length) throw new Error(`không đọc được thư mục tài liệu (${errors} lỗi)`);
  const d = diff(prev?.files, files);
  const changed = !prev || d.them || d.sua || d.xoa || prev.cut !== cut;
  const groups = nhom(files, { inbox, danhMuc: danhMuc ? new Set(danhMuc) : undefined });
  const tom = { so_tep: files.length, so_mon: Object.values(groups).filter(x => x.loai === 'mon').length,
    them: d.them, sua: d.sua, xoa: d.xoa, cut, errors, ghi: !!changed, ms: now() - t0 };
  const at = new Date(now()).toISOString();
  if (store) {
    if (changed) store.writeJson(name, { version: 1, root, scannedAt: at, changedAt: at, ...tom, groups, files });
    // Giờ quét gần nhất luôn ghi vào tệp nhỏ riêng (không viết lại chỉ mục lớn khi không đổi gì).
    store.writeJson(`${name}-last`, { scannedAt: at, ...tom });
  }
  return tom;
}
