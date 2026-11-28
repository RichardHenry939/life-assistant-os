// So sánh UC cũ ↔ UC mới: lấy mẫu RAM + kiểm hai bên còn sống (chỉ GET 127.0.0.1). Server 8420 gọi layMauVaGhi() mỗi 10 phút.
// Ghi .tmp/ram-m2a.csv (nối dòng) + .tmp/so-sanh-m2a.md (viết lại mỗi lần).
// Riêng tư: dòng lệnh / đường dẫn tiến trình chỉ dùng trong bộ nhớ để phân nhóm, không ghi ra tệp.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(ROOT, '.tmp');
export const CSV = join(TMP, 'ram-m2a.csv');
export const MD = join(TMP, 'so-sanh-m2a.md');
export const TIKA_TOMTAT = join(TMP, 'doi-chieu-tika-tomtat.md'); // tools/doi-chieu-tika.mjs ghi; chèn nguyên văn vì MD bị viết lại mỗi 10 phút
export const INBOX_TOMTAT = join(TMP, 'doi-chieu-inbox-tomtat.md'); // tools/doi-chieu-inbox.mjs ghi
export const MOHINH_TOMTAT = join(TMP, 'mo-hinh-p34-tomtat.md'); // tools/do-ram-mo-hinh.mjs ghi
export const PHONGHOP_TOMTAT = join(TMP, 'phong-hop-p35-tomtat.md'); // phòng họp vs AgentChattr, ghi tay sau lượt thử thật
const CSV_HEAD = 'gio,nhom,ten,pid,mb,mb_ws\n'; // mb = Private Bytes (PrivatePageCount); mb_ws = Working Set

const low = s => String(s ?? '').toLowerCase();
const has = (p, ...keys) => keys.some(k => low(p.c).includes(k) || low(p.e).includes(k));

// Thứ tự = ưu tiên; mỗi gốc kéo theo cả cây con. Đi tắt: nhận theo tên script trong dòng lệnh — dịch vụ UC cũ đổi tên thì sửa bảng.
// Shell không làm GỐC: dòng lệnh của nó có thể chỉ nhắc tên dịch vụ (lệnh grep của agent từng bị tính vào agentchattr); shell là CON thì vẫn tính.
const SHELL = /^(bash|sh|cmd|powershell|pwsh|conhost)\.exe$/;
const svc = f => p => !SHELL.test(low(p.n)) && f(p);
export const RULES = [
  // llama-server do UC mới mở, nhận bằng cờ `--alias uc2:`; đứng trước server vì là con của node server. LM Studio không dùng cờ này.
  ['uc_moi/mo_hinh', svc(p => /^llama-server\.exe$/.test(low(p.n)) && has(p, '--alias uc2:'))],
  ['uc_moi/server', p => low(p.n) === 'node.exe' && has(p, '\\tools\\uc\\shell\\server.mjs', '/tools/uc/shell/server.mjs')],
  ['uc_cu/copilot', p => /^pythonw?\.exe$/.test(low(p.n)) && has(p, '\\university-copilot\\', '/university-copilot/')],
  ['uc_cu/wsl_docker', p => /^vmmem(wsl)?$/.test(low(p.n))],
  // gemini_gate trước speech_gate: dòng lệnh gemini_gate có thể chứa thư mục speech-gate.
  ['uc_cu/gemini_gate', svc(p => has(p, 'gemini_gate.py', 'gemini-gate.py'))],
  ['uc_cu/speech_gate', svc(p => has(p, 'speech_gate.py', 'speech-gate.py'))],
  ['uc_cu/agentchattr', svc(p => has(p, '\\agentchattr\\', '/agentchattr/'))],
  ['uc_cu/recorder', svc(p => /recorder/.test(low(p.n)) || has(p, 'recorder.py', 'lecture_recorder', 'lecture-recorder'))],
];

// procs: [{ i: pid, p: ppid, n: tên, c: dòng lệnh, e: đường dẫn, w: WorkingSetSize byte, v: PrivatePageCount byte }]
// excludePids: tiến trình của chính bộ lấy mẫu (powershell) — loại cả cây.
// Trả [{ nhom, ten, pid, mb, mb_ws }] — KHÔNG có dòng lệnh.
export function phanNhom(procs, excludePids = []) {
  const byPid = new Map(procs.map(p => [p.i, p]));
  const kids = new Map();
  for (const p of procs) { if (!kids.has(p.p)) kids.set(p.p, []); kids.get(p.p).push(p); }
  const skip = new Set();
  const walkSkip = pid => { if (skip.has(pid)) return; skip.add(pid); for (const k of kids.get(pid) ?? []) walkSkip(k.i); };
  for (const x of excludePids) walkSkip(x);

  const label = new Map();
  const give = (pid, nhom) => {
    if (skip.has(pid) || label.has(pid)) return;
    label.set(pid, nhom);
    for (const k of kids.get(pid) ?? []) if (k.i !== pid) give(k.i, nhom);
  };
  for (const [nhom, match] of RULES) for (const p of procs) if (!skip.has(p.i) && !label.has(p.i) && match(p)) give(p.i, nhom);
  // conhost --headless là cha trực tiếp của node server → tính vào UC mới.
  for (const [pid, nhom] of [...label]) {
    if (nhom !== 'uc_moi/server') continue;
    const par = byPid.get(byPid.get(pid)?.p);
    if (par && low(par.n) === 'conhost.exe' && !label.has(par.i)) label.set(par.i, nhom);
  }
  const mb = b => Math.round((Number(b) || 0) / 1048576 * 10) / 10;
  return [...label].map(([pid, nhom]) => { const p = byPid.get(pid); return { nhom, ten: p.n, pid, mb: mb(p.v), mb_ws: mb(p.w) }; })
    .sort((a, b) => a.nhom.localeCompare(b.nhom) || b.mb - a.mb);
}

// Tổng theo nhóm cho một mẫu: { 'uc_cu/copilot': { n, mb, mb_ws } ... , 'uc_cu': ..., 'uc_moi': ... }
export function tong(rows) {
  const t = {};
  const add = (k, r) => { const x = (t[k] ??= { n: 0, mb: 0, mb_ws: 0 }); x.n++; x.mb += r.mb; x.mb_ws += r.mb_ws; };
  for (const r of rows) { add(r.nhom, r); add(r.nhom.split('/')[0], r); }
  for (const x of Object.values(t)) { x.mb = Math.round(x.mb * 10) / 10; x.mb_ws = Math.round(x.mb_ws * 10) / 10; }
  return t;
}

export const gioVN = (d = new Date()) => d.toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

// MỘT truy vấn CIM cho toàn bộ tiến trình (không đọc đường dẫn từng tiến trình riêng lẻ).
const PS = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{i=[int]$_.ProcessId;p=[int]$_.ParentProcessId;n=$_.Name;c=$_.CommandLine;e=$_.ExecutablePath;w=[int64]$_.WorkingSetSize;v=[int64]$_.PrivatePageCount} } | ConvertTo-Json -Compress';
export function docTienTrinh() {
  return new Promise((ok, fail) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS],
      { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 120000 }, (err, out) => {
        if (err) return fail(err);
        try { ok({ procs: JSON.parse(out), selfPid: child.pid }); } catch (e) { fail(e); }
      });
  });
}

async function trangThai(url) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); await r.arrayBuffer(); return r.status; }
  catch (e) { return 'loi: ' + (e?.cause?.code || e?.name || 'khong ro'); }
}

function docCsv() { return existsSync(CSV) ? csvRows(readFileSync(CSV, 'utf8')) : []; }
export function csvRows(text) {
  return String(text ?? '').split(/\r?\n/).slice(1).filter(Boolean).map(l => {
    const [gio, nhom, ten, pid, mb, mb_ws] = l.split(',');
    return { gio, nhom, ten, pid: +pid, mb: +mb, mb_ws: +mb_ws };
  });
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const r1 = x => Math.round(x * 10) / 10;

// csv / phuLuc: bản đã đọc sẵn (bất đồng bộ) từ ghiMau; thiếu thì đọc đồng bộ (chỉ cho test / chạy tay).
export function vietBaoCao({ gio, rows, ucCu, ucMoi, csv = null, phuLuc = null }) {
  const t = tong(rows);
  const nhoms = [...new Set(rows.map(r => r.nhom))].sort();
  const L = [];
  L.push('# So sánh M2a — UC cũ ↔ UC mới (P3.1: RAM + trạng thái)', '');
  L.push(`Mẫu mới nhất: ${gio} (GMT+7). Tệp tự sinh bởi \`tools/so-sanh-m2a.mjs\`, viết lại mỗi lần lấy mẫu (10 phút/lần qua server 8420).`, '');
  L.push('MB = Private Bytes (PrivatePageCount); WS = Working Set. vmmemWSL (WSL/Docker: n8n, Tika, SearXNG) xem cột WS cho sát hơn.', '');
  L.push('## Trạng thái HTTP (chỉ GET 127.0.0.1)', '', '| Bên | URL | Trạng thái |', '|---|---|---|');
  L.push(`| UC cũ | 127.0.0.1:8320/ | ${ucCu} |`, `| UC mới | 127.0.0.1:8420/api/health | ${ucMoi} |`, '');
  L.push('## Mẫu mới nhất — tổng MB theo nhóm', '', '| Nhóm | Số tiến trình | MB (private) | MB (WS) |', '|---|---:|---:|---:|');
  for (const k of ['uc_cu', 'uc_moi']) { const x = t[k] ?? { n: 0, mb: 0, mb_ws: 0 }; L.push(`| **${k}** | ${x.n} | **${x.mb}** | **${x.mb_ws}** |`); }
  for (const k of nhoms) { const x = t[k]; L.push(`| ${k} | ${x.n} | ${x.mb} | ${x.mb_ws} |`); }
  if (!t['uc_moi/mo_hinh']) L.push('| uc_moi/mo_hinh (không nạp lúc lấy mẫu) | 0 | 0 | 0 |');
  L.push('');
  // Theo thời gian: tổng private mỗi mẫu cho uc_cu / uc_moi (đọc lại toàn bộ CSV).
  const per = {};
  for (const r of csv ?? docCsv()) { const top = r.nhom.split('/')[0]; const m = (per[top] ??= {}); m[r.gio] = (m[r.gio] ?? 0) + r.mb; }
  L.push('## Theo thời gian (tổng MB private mỗi mẫu)', '', '| Nhóm | Số mẫu | Trung vị | Đỉnh | Lúc đỉnh |', '|---|---:|---:|---:|---|');
  for (const k of ['uc_cu', 'uc_moi']) {
    const ent = Object.entries(per[k] ?? {});
    const peak = ent.reduce((a, b) => (b[1] > a[1] ? b : a), ['—', 0]);
    L.push(`| ${k} | ${ent.length} | ${r1(median(ent.map(e => e[1])))} | ${r1(peak[1])} | ${peak[0]} |`);
  }
  L.push('', 'Ghi chú: nhóm nhận diện theo tên script trong dòng lệnh (bảng RULES trong mã); dòng lệnh không được ghi ra tệp. Cây con của một dịch vụ tính vào dịch vụ đó. Đối chiếu dữ liệu (Inbox, Tika…) thuộc P3.2/P3.3.', '');
  for (const t of phuLuc ?? PHU_LUC.filter(f => existsSync(f)).map(f => readFileSync(f, 'utf8'))) L.push(t);
  return L.join('\n');
}

const PHU_LUC = [TIKA_TOMTAT, INBOX_TOMTAT, MOHINH_TOMTAT, PHONGHOP_TOMTAT];
const docNeuCo = f => readFile(f, 'utf8').catch(e => (e?.code === 'ENOENT' ? null : Promise.reject(e)));

export async function layMauVaGhi() {
  const gio = gioVN();
  const { procs, selfPid } = await docTienTrinh();
  const rows = phanNhom(procs, [selfPid]);
  const [ucCu, ucMoi] = await Promise.all([trangThai('http://127.0.0.1:8320/'), trangThai('http://127.0.0.1:8420/api/health')]);
  await ghiMau({ gio, rows, ucCu, ucMoi });
  return { gio, tong: tong(rows), ucCu, ucMoi };
}

// Đọc / ghi bất đồng bộ: CSV ~700 KB và lớn dần; bản đồng bộ chặn vòng sự kiện của server 8420 khi đĩa bận.
export async function ghiMau({ gio, rows, ucCu, ucMoi, csvFile = CSV, mdFile = MD, phuLucFiles = PHU_LUC }) {
  mkdirSync(dirname(csvFile), { recursive: true });
  const moi = rows.map(r => [gio, r.nhom, r.ten.replace(/,/g, ' '), r.pid, r.mb, r.mb_ws].join(',')).join('\n');
  await appendFile(csvFile, (existsSync(csvFile) ? '' : CSV_HEAD) + (rows.length ? moi + '\n' : ''), 'utf8');
  const csv = csvRows(await readFile(csvFile, 'utf8'));
  const phuLuc = (await Promise.all(phuLucFiles.map(docNeuCo))).filter(t => t !== null);
  await writeFile(mdFile, vietBaoCao({ gio, rows, ucCu, ucMoi, csv, phuLuc }), 'utf8');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  layMauVaGhi().then(r => console.log(JSON.stringify(r, null, 1))).catch(e => { console.error(e); process.exit(1); });
}
