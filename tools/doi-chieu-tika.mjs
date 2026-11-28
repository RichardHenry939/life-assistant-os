// Đối chiếu shell/extract.mjs với Tika (PUT 127.0.0.1:9998/tika); thư mục tài liệu chỉ đọc. Khớp = Jaccard tập từ ≥ 0.9 sau chuẩn hoá.
// Báo cáo chỉ ghi hash ngắn đường dẫn, đuôi, cỡ, độ giống — không tên tệp, đường dẫn, nội dung.
// Đi tắt: Jaccard bỏ qua thứ tự → sai thứ tự đoạn vẫn "khớp"; cần đo thứ tự (bảng, cột) thì thêm LCS.
import { readdir, readFile, stat } from 'node:fs/promises';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { extractBuffer, loaiCua, MAX_BYTES } from '../shell/extract.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(ROOT, '.tmp');
export const MAC_DINH = {
  root: join(homedir(), 'Documents', 'Uni-Documents'),
  tika: 'http://127.0.0.1:9998',
  exts: ['.pdf', '.docx', '.pptx', '.xlsx', '.txt'],
  maxFiles: 300,
  maxBytes: MAX_BYTES,       // 30 MB/tệp
  timeoutMs: 60000,          // mỗi tệp, mỗi bên
  nguong: 0.9,
  out: join(TMP, 'doi-chieu-tika.md'),
  tomTat: join(TMP, 'doi-chieu-tika-tomtat.md'),
};

export function chuanHoa(s) {
  return String(s ?? '').normalize('NFC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200D\uFEFF\u00AD]/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
export function tapTu(s) { return new Set(chuanHoa(s).match(/[\p{L}\p{N}]+/gu) ?? []); }
export function doGiong(a, b) {
  const A = tapTu(a), B = tapTu(b);
  if (!A.size && !B.size) return 1;
  let chung = 0;
  for (const t of A) if (B.has(t)) chung++;
  return chung / (A.size + B.size - chung);
}
// Phủ = tỉ lệ từ bên mới có trong Tika (1 = bên mới là tập con: thiếu chữ chứ không đọc sai). Bên mới rỗng → null.
export function doPhu(moi, tika) {
  const A = tapTu(moi), B = tapTu(tika);
  if (!A.size) return null;
  let c = 0;
  for (const t of A) if (B.has(t)) c++;
  return c / A.size;
}
export const maDinhDanh = rel => createHash('sha256').update(rel.split(sep).join('/')).digest('hex').slice(0, 10);

export async function duyet(root, { exts = MAC_DINH.exts, maxFiles = MAC_DINH.maxFiles } = {}) {
  const out = [];
  async function walk(dir) {
    let ents;
    try { ents = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const abs = join(dir, e.name);
      if (e.isSymbolicLink()) continue;          // không theo liên kết ra ngoài thư mục gốc
      if (e.isDirectory()) await walk(abs);
      else if (e.isFile() && exts.includes(extname(e.name).toLowerCase())) out.push(abs);
    }
  }
  await walk(root);
  const tong = out.length;
  // Lấy mẫu rải đều mọi thư mục: xếp theo hash đường dẫn (ổn định giữa các lần chạy), cắt maxFiles.
  const chon = out.map(abs => { const rel = relative(root, abs); return { abs, rel, id: maDinhDanh(rel), ext: extname(abs).toLowerCase() }; })
    .sort((a, b) => a.id.localeCompare(b.id)).slice(0, maxFiles);
  return { tong, chon };
}

const coHan = (p, ms, ma) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error(ma), { ma })), ms).unref?.())]);

export async function tikaVersion(tika) {
  try { const r = await fetch(`${tika}/version`, { signal: AbortSignal.timeout(5000) }); return r.ok ? (await r.text()).trim() : null; }
  catch { return null; }
}

export async function goiTika(buf, ext, { tika = MAC_DINH.tika, timeoutMs = MAC_DINH.timeoutMs } = {}) {
  const r = await fetch(`${tika}/tika`, {
    method: 'PUT', body: buf, signal: AbortSignal.timeout(timeoutMs),
    // Tên giả chỉ để gợi ý loại tệp; không gửi tên thật.
    headers: { Accept: 'text/plain', 'Content-Disposition': `attachment; filename=tep${ext}` },
  });
  if (!r.ok) { await r.arrayBuffer().catch(() => {}); throw Object.assign(new Error(`tika ${r.status}`), { ma: `tika_http_${r.status}` }); }
  return await r.text();
}

export async function soMotTep(f, opt) {
  const o = { ...MAC_DINH, ...opt };
  const kq = { id: f.id, ext: f.ext, kb: 0, moi: { ms: 0, loi: null, tu: 0 }, tika: o.coTika ? { ms: 0, loi: null, tu: 0 } : null, giong: null, phu: null, ket: null };
  let buf;
  try {
    const st = await stat(f.abs); kq.kb = Math.round(st.size / 102.4) / 10;
    if (st.size > o.maxBytes) { kq.ket = 'bo_qua_qua_lon'; return kq; }
    buf = await readFile(f.abs);
  } catch { kq.ket = 'khong_doc_duoc'; return kq; }

  let tMoi = '', tTika = '';
  let t0 = performance.now();
  try {
    const r = await coHan(extractBuffer(buf, loaiCua(f.abs)), o.timeoutMs, 'qua_gio');
    if (r.loi) kq.moi.loi = r.loi; else tMoi = r.text;
  } catch (e) { kq.moi.loi = e?.ma ?? 'loi_khac'; }
  kq.moi.ms = Math.round(performance.now() - t0);
  kq.moi.tu = tapTu(tMoi).size;

  if (o.coTika) {
    t0 = performance.now();
    try { tTika = await goiTika(buf, f.ext, o); }
    catch (e) { kq.tika.loi = e?.ma ?? (e?.name === 'TimeoutError' ? 'qua_gio' : 'tika_loi_mang'); }
    kq.tika.ms = Math.round(performance.now() - t0);
    kq.tika.tu = tapTu(tTika).size;
  }

  if (!o.coTika) kq.ket = kq.moi.loi ? 'loi_moi' : 'chi_ben_moi';
  else if (kq.moi.loi && kq.tika.loi) kq.ket = 'loi_ca_hai';
  else if (kq.moi.loi) kq.ket = 'loi_moi';
  else if (kq.tika.loi) kq.ket = 'loi_tika';
  else { kq.giong = Math.round(doGiong(tMoi, tTika) * 1000) / 1000; const p = doPhu(tMoi, tTika); kq.phu = p === null ? null : Math.round(p * 1000) / 1000;
    kq.ket = kq.giong >= o.nguong ? 'khop' : 'lech'; }
  return kq;
}

const pct = (a, n) => (n ? `${Math.round(a / n * 1000) / 10}%` : '—');
const tb = xs => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : '—');

export function thongKe(rows) {
  const by = {};
  for (const r of rows) for (const k of [r.ext, 'TỔNG']) {
    const x = (by[k] ??= { n: 0, khop: 0, lech: 0, loi_moi: 0, loi_tika: 0, loi_ca_hai: 0, khac: 0, rong_ca_hai: 0, msMoi: [], msTika: [] });
    x.n++;
    if (r.ket in x) x[r.ket]++; else x.khac++;
    if (r.ket === 'khop' && r.moi.tu === 0 && r.tika?.tu === 0) x.rong_ca_hai++;
    if (!r.moi.loi && r.ket !== 'bo_qua_qua_lon' && r.ket !== 'khong_doc_duoc') x.msMoi.push(r.moi.ms);
    if (r.tika && !r.tika.loi && r.ket !== 'bo_qua_qua_lon' && r.ket !== 'khong_doc_duoc') x.msTika.push(r.tika.ms);
  }
  return by;
}

export function vietBaoCao({ gio, rows, tongTep, coTika, tikaVer, root, gioiHan, giay }) {
  const by = thongKe(rows);
  const keys = [...MAC_DINH.exts.filter(e => by[e]), 'TỔNG'].filter(k => by[k]);
  const L = [];
  L.push('# Đối chiếu đọc chữ: UC mới (JS thuần) ↔ Tika', '');
  L.push(`Chạy lúc ${gio} (GMT+7), ${giay} giây. Tự sinh bởi \`tools/doi-chieu-tika.mjs\`. Thư mục nguồn: Uni-Documents (chỉ đọc).`, '');
  L.push(`Tika: ${coTika ? `có (${tikaVer})` : '**KHÔNG chạy** (GET :9998/version lỗi) — báo cáo chỉ có bên mới'}. ` +
    `Tệp hợp đuôi trong thư mục: ${tongTep}; đã đối chiếu: ${rows.length} (trần ${gioiHan.maxFiles}, lấy rải theo hash; ≤ ${gioiHan.maxBytes / 1048576} MB/tệp; quá giờ ${gioiHan.timeoutMs / 1000} s/bên).`, '');
  L.push(`Khớp = Jaccard tập từ ≥ ${MAC_DINH.nguong} sau chuẩn hoá (NFC, bỏ ký tự điều khiển, gộp khoảng trắng, chữ thường).`, '');
  L.push('## Theo loại tệp', '', '| Loại | Số tệp | Khớp | Lệch | Lỗi bên mới | Lỗi Tika | Lỗi cả hai | Khác (bỏ qua) | Rỗng cả hai (tính khớp) | TB ms mới | TB ms Tika |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const k of keys) {
    const x = by[k];
    L.push(`| ${k === 'TỔNG' ? '**TỔNG**' : k} | ${x.n} | ${x.khop} (${pct(x.khop, x.n)}) | ${x.lech} (${pct(x.lech, x.n)}) | ${x.loi_moi} (${pct(x.loi_moi, x.n)}) | ${x.loi_tika} (${pct(x.loi_tika, x.n)}) | ${x.loi_ca_hai} | ${x.khac} | ${x.rong_ca_hai} | ${tb(x.msMoi)} | ${tb(x.msTika)} |`);
  }
  L.push('');
  const xau = rows.filter(r => r.ket !== 'khop' && r.ket !== 'chi_ben_moi').sort((a, b) => (a.giong ?? -1) - (b.giong ?? -1));
  L.push(`## Lệch / lỗi (${xau.length}) — chỉ mã định danh`, '', 'Mã = 10 ký tự đầu sha256 của đường dẫn tương đối (chạy `maDinhDanh` trên máy để tra ngược). "Từ" = số từ khác nhau mỗi bên. "Phủ" = tỉ lệ từ bên mới có trong Tika (gần 1 = bên mới thiếu chữ mà Tika có, vd chữ OCR từ ảnh, không phải đọc sai).', '');
  L.push('| Mã | Loại | KB | Kết quả | Độ giống | Phủ | Từ mới | Từ Tika | Lỗi mới | Lỗi Tika | ms mới | ms Tika |', '|---|---|---:|---|---:|---:|---:|---:|---|---|---:|---:|');
  for (const r of xau) L.push(`| ${r.id} | ${r.ext} | ${r.kb} | ${r.ket} | ${r.giong ?? '—'} | ${r.phu ?? '—'} | ${r.moi.tu} | ${r.tika?.tu ?? '—'} | ${r.moi.loi ?? ''} | ${r.tika?.loi ?? ''} | ${r.moi.ms} | ${r.tika?.ms ?? '—'} |`);
  L.push('');
  const t = by['TỔNG'] ?? { n: 0, khop: 0, lech: 0, loi_moi: 0, loi_tika: 0, loi_ca_hai: 0, khac: 0 };
  const tom = ['## P3.2 đọc chữ (đối chiếu Tika)', '',
    `Lần chạy ${gio}: ${t.n} tệp; khớp ${pct(t.khop, t.n)}, lệch ${pct(t.lech, t.n)}, lỗi bên mới ${pct(t.loi_moi, t.n)}, lỗi Tika ${pct(t.loi_tika, t.n)}, lỗi cả hai ${pct(t.loi_ca_hai, t.n)}` +
    `${coTika ? '' : ' (Tika không chạy — chỉ bên mới)'}. Theo loại: ` +
    keys.filter(k => k !== 'TỔNG').map(k => `${k} ${by[k].khop}/${by[k].n} khớp`).join(', ') + '. Chi tiết: `.tmp/doi-chieu-tika.md`.', ''];
  return { md: L.join('\n'), tomTat: tom.join('\n') };
}

export async function chay(opt = {}) {
  const o = { ...MAC_DINH, ...opt };
  const bd = Date.now();
  const tikaVer = await tikaVersion(o.tika);
  const coTika = !!tikaVer;
  const { tong, chon } = await duyet(o.root, o);
  const rows = [];
  for (const f of chon) rows.push(await soMotTep(f, { ...o, coTika })); // tuần tự: không làm máy nặng, không dồn Tika
  const gio = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const { md, tomTat } = vietBaoCao({ gio, rows, tongTep: tong, coTika, tikaVer, root: o.root, gioiHan: o, giay: Math.round((Date.now() - bd) / 1000) });
  mkdirSync(dirname(o.out), { recursive: true });
  writeFileSync(o.out, md, 'utf8');
  writeFileSync(o.tomTat, tomTat, 'utf8');
  return { coTika, tikaVer, tong, rows, thongKe: thongKe(rows) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const val = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const opt = {};
  if (val('--root')) opt.root = val('--root');
  if (val('--max')) opt.maxFiles = Number(val('--max'));
  chay(opt).then(r => {
    const t = r.thongKe['TỔNG'] ?? {};
    console.log(JSON.stringify({ tika: r.tikaVer, tong_tep: r.tong, doi_chieu: r.rows.length, khop: t.khop, lech: t.lech, loi_moi: t.loi_moi, loi_tika: t.loi_tika, loi_ca_hai: t.loi_ca_hai, khac: t.khac }));
  }).catch(e => { console.error(e); process.exit(1); });
}
