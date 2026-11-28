// Đối chiếu Inbox UC cũ (chỉ GET 127.0.0.1:8320/api/inbox, 50 mục/trang) với data/docs-index.json theo đường dẫn tương đối (NFC, "/", không phân biệt hoa thường).
// Báo cáo .tmp/doi-chieu-inbox.md + -tomtat.md: chỉ số đếm và đường dẫn tương đối, không nội dung.
// "Chỉ bên mới" lớn là bình thường (Uni-Documents có tệp tự chép, không qua Inbox); đáng xem là "chỉ bên cũ".
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../shell/store.mjs';
import { chuan, khoa, loaiCap1 } from '../shell/scan-docs.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(ROOT, '.tmp');
export const MD = join(TMP, 'doi-chieu-inbox.md');
export const TOMTAT = join(TMP, 'doi-chieu-inbox-tomtat.md');
const MAX_LIST = 150; // trần số dòng liệt kê mỗi bên trong báo cáo (số đếm vẫn đủ)

async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { signal: AbortSignal.timeout(30000) });
  if (r.status !== 200) throw new Error(`GET ${new URL(url).pathname} → ${r.status}`);
  return r.json();
}

// Lấy TOÀN BỘ mục Inbox của UC cũ: nav (mọi nhóm, gồm "__pending") rồi phân trang từng nhóm.
export async function layInboxCu({ base = 'http://127.0.0.1:8320', fetchFn = fetch, maxPages = 200 } = {}) {
  const dau = await getJson(fetchFn, `${base}/api/inbox?mon=__new&trang=1`);
  if (!Array.isArray(dau?.nav)) throw new Error('UC cũ không trả nav (API Inbox đổi?)');
  const items = new Map();
  let calls = 1;
  for (const g of dau.nav) {
    for (let trang = 1; trang <= maxPages; trang++) {
      const r = await getJson(fetchFn, `${base}/api/inbox?mon=${encodeURIComponent(g.key)}&trang=${trang}`); calls++;
      for (const it of r.items ?? []) items.set(it.id ?? `${g.key}#${items.size}`, it);
      if (!r.items?.length || trang * (r.per || 50) >= (r.matched ?? 0)) break;
    }
  }
  return { total: dau.total, nav: dau.nav, items: [...items.values()], calls };
}

// oldItems: mục UC cũ; files: chỉ mục UC mới. Trả bảng theo thư mục cấp 1 + theo (mã môn, danh mục) của UC cũ.
export function soSanh(oldItems, files) {
  const moi = new Map(files.map(f => [khoa(f.p), f]));
  const cu = new Map();
  let khongDuongDan = 0;
  const trangThai = {};
  for (const it of oldItems) {
    trangThai[it.status || '(trống)'] = (trangThai[it.status || '(trống)'] ?? 0) + 1;
    if (!it.relPath) { khongDuongDan++; continue; }
    const k = khoa(it.relPath);
    if (!cu.has(k)) cu.set(k, it);
  }
  const top = p => chuan(p).split('/').length > 1 ? chuan(p).split('/')[0] : '(gốc)';
  const theoTop = {};
  const row = t => (theoTop[t] ??= { loai: t === '(gốc)' ? 'goc' : loaiCap1(t), cu: 0, moi: 0, ca_hai: 0, chi_cu: 0, chi_moi: 0 });
  const chiCu = [], chiMoi = [];
  for (const [k, it] of cu) {
    const r = row(top(it.relPath)); r.cu++;
    if (moi.has(k)) r.ca_hai++; else { r.chi_cu++; chiCu.push(chuan(it.relPath)); }
  }
  for (const [k, f] of moi) {
    const r = row(top(f.p)); r.moi++;
    if (!cu.has(k)) { r.chi_moi++; chiMoi.push(f.p); }
  }
  // Theo mã môn + danh mục của UC cũ: bao nhiêu mục, bao nhiêu tệp thấy trên đĩa (UC mới).
  const theoMon = {};
  for (const it of oldItems) {
    const key = `${it.courseCode || '(chưa xếp)'} | ${it.category || '(Khác)'}`;
    const x = (theoMon[key] ??= { cu: 0, thay_tren_dia: 0 });
    x.cu++;
    if (it.relPath && moi.has(khoa(it.relPath))) x.thay_tren_dia++;
  }
  return { so_cu: oldItems.length, so_cu_co_duong_dan: cu.size, khong_duong_dan: khongDuongDan, so_moi: moi.size,
    ca_hai: Object.values(theoTop).reduce((a, r) => a + r.ca_hai, 0), chi_cu: chiCu.sort(), chi_moi: chiMoi.sort(),
    theoTop, theoMon, trangThai };
}

export function vietBaoCao(kq, { gio, scannedAt, calls, total } = {}) {
  const L = [];
  L.push('# Đối chiếu Inbox — UC cũ ↔ UC mới (P3.3)', '');
  L.push(`Lúc: ${gio} (GMT+7). UC cũ: GET \`/api/inbox?mon=&trang=\` (${calls ?? '?'} lần gọi, sổ báo tổng ${total ?? '?'} mục). UC mới: \`data/docs-index.json\` (quét lúc ${scannedAt ?? '?'}).`, '');
  L.push('Đọc số: Inbox UC cũ chỉ gồm tệp đi qua Inbox; Uni-Documents có cả tệp chủ tự chép → "chỉ bên mới" lớn là bình thường. "Chỉ bên cũ" = sổ UC cũ trỏ tới đường dẫn không thấy trên đĩa (tệp bị đổi tên / chuyển / xoá sau khi xếp).', '');
  L.push('## Tổng', '', '| | Số |', '|---|---:|');
  L.push(`| Mục Inbox UC cũ | ${kq.so_cu} |`, `| — số đường dẫn khác nhau (relPath; mục trùng / đã chuyển có thể chung đường dẫn) | ${kq.so_cu_co_duong_dan} |`, `| — chưa có đường dẫn (đang chờ / lỗi / chưa xếp) | ${kq.khong_duong_dan} |`);
  L.push(`| Tệp trong chỉ mục UC mới | ${kq.so_moi} |`, `| Có cả hai bên | ${kq.ca_hai} |`, `| Chỉ bên cũ | ${kq.chi_cu.length} |`, `| Chỉ bên mới | ${kq.chi_moi.length} |`, '');
  L.push('Trạng thái mục UC cũ: ' + Object.entries(kq.trangThai).sort().map(([k, v]) => `${k} ${v}`).join(', '), '');
  L.push('## Theo thư mục cấp 1 (môn / danh mục)', '', '| Thư mục | Loại | UC cũ | UC mới | Cả hai | Chỉ cũ | Chỉ mới |', '|---|---|---:|---:|---:|---:|---:|');
  for (const [t, r] of Object.entries(kq.theoTop).sort((a, b) => a[0].localeCompare(b[0], 'vi'))) {
    L.push(`| ${t} | ${r.loai} | ${r.cu} | ${r.moi} | ${r.ca_hai} | ${r.chi_cu} | ${r.chi_moi} |`);
  }
  L.push('', '## Theo mã môn + danh mục của UC cũ', '', '| Mã môn \\| danh mục | Mục UC cũ | Thấy trên đĩa (UC mới) |', '|---|---:|---:|');
  for (const [k, x] of Object.entries(kq.theoMon).sort()) L.push(`| ${k.replace('|', '\\|')} | ${x.cu} | ${x.thay_tren_dia} |`);
  const list = (title, xs) => {
    L.push('', `## ${title} (${xs.length}${xs.length > MAX_LIST ? `, liệt kê ${MAX_LIST} đầu` : ''})`, '');
    for (const p of xs.slice(0, MAX_LIST)) L.push(`- ${p}`);
    if (!xs.length) L.push('(không có)');
  };
  list('Chỉ bên cũ', kq.chi_cu);
  list('Chỉ bên mới', kq.chi_moi);
  L.push('');
  return L.join('\n');
}

export function vietTomTat(kq, { gio } = {}) {
  const lech = Object.entries(kq.theoTop).filter(([, r]) => r.chi_cu).map(([t, r]) => `${t} (${r.chi_cu})`);
  return ['## Đối chiếu Inbox (P3.3)', '',
    `Lúc ${gio}: UC cũ ${kq.so_cu} mục (${kq.so_cu_co_duong_dan} đường dẫn khác nhau) ↔ UC mới ${kq.so_moi} tệp. Cả hai: ${kq.ca_hai}; chỉ cũ: ${kq.chi_cu.length}; chỉ mới: ${kq.chi_moi.length}. Chi tiết: \`.tmp/doi-chieu-inbox.md\`.`,
    '', lech.length ? `Thư mục có tệp chỉ bên cũ: ${lech.join(', ')}.` : 'Không có tệp chỉ bên cũ.', ''].join('\n');
}

export const gioVN = (d = new Date()) => d.toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

export async function doiChieu({ store = openStore(), base, fetchFn, mdFile = MD, tomtatFile = TOMTAT } = {}) {
  const idx = store.readJson('docs-index');
  if (!idx?.files) throw new Error('chưa có data/docs-index.json (chạy quét tài liệu trước)');
  const gio = gioVN();
  const cu = await layInboxCu({ base, fetchFn });
  const kq = soSanh(cu.items, idx.files);
  mkdirSync(dirname(mdFile), { recursive: true });
  writeFileSync(mdFile, vietBaoCao(kq, { gio, scannedAt: idx.scannedAt, calls: cu.calls, total: cu.total }), 'utf8');
  writeFileSync(tomtatFile, vietTomTat(kq, { gio }), 'utf8');
  return { so_cu: kq.so_cu, so_moi: kq.so_moi, ca_hai: kq.ca_hai, chi_cu: kq.chi_cu.length, chi_moi: kq.chi_moi.length, calls: cu.calls };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  doiChieu().then(r => console.log(JSON.stringify(r))).catch(e => { console.error(String(e?.message || e)); process.exit(1); });
}
