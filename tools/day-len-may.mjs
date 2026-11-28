// Đẩy gương dữ liệu UC lên Worker Cloudflare (cloud-cf/): chụp các bảng, băm, CHỈ đẩy bảng đổi, ký HMAC. Không in khoá.
//   node tools/day-len-may.mjs [--thu]      (--thu: chỉ in số hàng + bảng đổi, không gọi mạng)
// Cấu hình: UC_MAY_URL + UC_MAY_KHOA_DAY, thiếu thì data/settings/may-cf.json { url, khoa_day }.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openStore, DEFAULT_DATA_DIR } from '../shell/store.mjs';
import * as PD from '../shell/phone-data.mjs';
import * as EV from '../shell/events.mjs';

const LIB = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib');
const HOUR = 3600e3, DAY = 24 * HOUR;
export const NGAY_LICH = 14, NGAY_HAN = 60;
const FILE_BAM = 'cloud-cf-bam';

const isoVN = t => new Date(t + 7 * HOUR).toISOString().slice(0, 19) + '+07:00';
const dayVN = t => new Date(t + 7 * HOUR).toISOString().slice(0, 10);

// Lớp chặn trên máy: số kiểu MSSV (8 số bắt đầu 20), SĐT, email trong chữ tự do bị che trước khi lên mây.
export function che(s) {
  if (s == null) return null;
  return String(s).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\b0\d{9,10}\b/g, '[sdt]').replace(/\b20\d{6}\b/g, '[so]').slice(0, 500);
}

// Chỉ giữ link Google Drive / Docs; bỏ mọi tham số trừ `id` (link cũ có thể mang khoá truy cập kiểu k= / resourcekey).
export function linkSach(u) {
  if (typeof u !== 'string') return null;
  let x; try { x = new URL(u); } catch { return null; }
  if (x.protocol !== 'https:' || !/^(drive|docs)\.google\.com$/.test(x.hostname)) return null;
  const id = x.searchParams.get('id');
  return `${x.origin}${x.pathname}${id ? `?id=${encodeURIComponent(id)}` : ''}`;
}

// id của events.mjs có thể trùng (cùng môn, cùng giờ, khác phòng: chưa lọc tuần học) → thêm #2, #3 để không mất hàng.
function idRieng() {
  const gap = new Set();
  return id => { let x = id, i = 1; while (gap.has(x)) x = `${id}#${++i}`; gap.add(x); return x; };
}

function lich(store, now) {
  EV.configure({ store, now: () => now });
  const rieng = idRieng();
  return EV.listEvents({ from: now.getTime(), to: now.getTime() + NGAY_LICH * DAY }).map(e => ({
    id: rieng(String(e.id)), tieu_de: che(e.title) || '(không tên)', bat_dau: e.start, ket_thuc: e.end ?? null,
    dia_diem: che(e.place?.name ?? null), loai: e.kind ?? null, nguon: e.source ?? null, da_huy: !!e.cancelled,
  }));
}

const han = (store, now) => PD.deadlines(store, now.getTime(), NGAY_HAN).map(h => ({ id: h.id, tieu_de: che(h.title), han: h.due, nguon: h.nguon }));

async function lichThi(store, now) {
  const E = await import(pathToFileURL(join(LIB, 'exam', 'index.js')).href);
  const homNay = dayVN(now.getTime()), out = [], rieng = idRieng();
  const them = r => out.push({ ...r, id: rieng(r.id) });
  const tt = ngay => E.manualStatusOf({ date: ngay }, homNay) ?? 'sap_thi';
  const ex = store.readJson('exams');
  for (const e of Array.isArray(ex?.items) ? ex.items : []) {
    const t = PD.parseWhen(e.start), te = PD.parseWhen(e.end);
    const ngay = typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : t == null ? null : dayVN(t);
    them({ id: `thi:${e.code || e.name || ngay || 'x'}:${ngay ?? 'chua_ro'}`, ma_mon: e.code ?? null, ten_mon: che(e.name ?? null), loai: e.kind ?? null, ngay,
      bat_dau: t == null ? null : isoVN(t), ket_thuc: te == null ? null : isoVN(te), kip: e.slot ?? null, phong: e.room ?? null, hinh_thuc: e.format ?? null,
      trang_thai: tt(ngay), nguon: e.source ?? 'uc' });
  }
  for (const f of store.readJson('school-latest')?.fami?.exams ?? []) {
    const t = PD.parseWhen(f.ngay), ngay = t == null ? null : dayVN(t);
    them({ id: `fami:${f.ma_hp ?? 'x'}:${f.loai ?? ''}:${ngay ?? 'chua_ro'}`, ma_mon: f.ma_hp ?? null, ten_mon: che(f.ten_hp ?? null), loai: f.loai ?? null, ngay,
      bat_dau: null, ket_thuc: null, kip: f.kip == null ? null : String(f.kip), phong: f.phong ?? null, hinh_thuc: null, trang_thai: tt(ngay), nguon: 'fami' });
  }
  return out;
}

function ngoaiKhoa(store, now) {
  if (!store.readJson('school-latest')?.ctsv) return null;
  const n = PD.ngoaiKhoa(store, now), out = [], gap = new Set();
  for (const [nhom, ds] of [['cua_toi', n.cua_toi], ['mo', n.mo]]) ds.forEach((a, i) => {
    const id = `${nhom}:${a.id || `stt${i}`}`;
    if (gap.has(id)) return; gap.add(id);
    out.push({ id, nhom, ten: che(a.ten) || '(không tên)', trang_thai: a.trang_thai ?? null, dia_diem: che(a.dia_diem), bat_dau: a.bat_dau, ket_thuc: a.ket_thuc,
      han_dk: a.han_dk, don_vi: che(a.don_vi) });
  });
  return out;
}

function inbox(dbPath) {
  if (!dbPath || !existsSync(dbPath)) return null;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const co = n => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(n);
    if (!co('drive_files')) return null;
    const ma = co('uccu_course_folders') ? 'm.ma_mon' : 'NULL';
    const join_ = co('uccu_course_folders') ? 'LEFT JOIN uccu_course_folders m ON m.thu_muc = d.mon' : '';
    return db.prepare(`SELECT d.path, d.ten, d.mon, d.danh_muc, d.is_course, d.duoi, d.kich_thuoc, d.sua_luc, d.drive_link, ${ma} AS ma_mon
      FROM drive_files d ${join_} WHERE d.da_xoa = 0 ORDER BY d.path`).all().map(r => ({
      duong_dan: r.path, ten: r.ten, thu_muc: r.mon ?? null, mon_ma: r.is_course ? r.ma_mon ?? null : null, la_mon: !!r.is_course,
      danh_muc: r.danh_muc ?? null, duoi: r.duoi ?? null, kich_thuoc: r.kich_thuoc ?? null, sua_luc: r.sua_luc ?? null, drive_link: linkSach(r.drive_link),
    }));
  } finally { db.close(); }
}

function nguon(store) {
  const L = store.readJson('school-latest');
  if (!L?.nguon) return null;
  return Object.entries(L.nguon).map(([ten, v]) => ({ ten, trang_thai: v?.trang_thai ?? null, so_muc: Number.isFinite(Number(v?.so_muc)) ? Number(v.so_muc) : null,
    loi: che(v?.loi ?? null), thu_luc: v?.thu_luc ?? null, ok_luc: v?.ok_luc ?? null }));
}

/** Ảnh chụp các bảng. Bảng có giá trị null = nguồn chưa có trên máy: KHÔNG đẩy (tránh xoá bản trên mây). */
export async function chup({ store, dbPath, now = new Date() }) {
  return { lich: lich(store, now), han: han(store, now), lich_thi: await lichThi(store, now), ngoai_khoa: ngoaiKhoa(store, now), inbox_tep: inbox(dbPath), nguon: nguon(store) };
}

export const bam = hang => createHash('sha256').update(JSON.stringify(hang)).digest('hex');

export function kyDay(khoa, luc, nonce, than) {
  return createHmac('sha256', khoa).update(`${luc}\n${nonce}\n`).update(than).digest('base64url');
}

export function docCauHinh(dataDir = process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, env = process.env) {
  let f = {};
  try { f = JSON.parse(readFileSync(join(dataDir, 'settings', 'may-cf.json'), 'utf8')) || {}; } catch {}
  const url = env.UC_MAY_URL || f.url || null, khoa = env.UC_MAY_KHOA_DAY || f.khoa_day || null;
  return url && khoa ? { url: String(url).replace(/\/+$/, ''), khoa: String(khoa) } : null;
}

/** Một lượt: chụp → so băm lần trước → đẩy bảng đổi (một yêu cầu) → lưu băm khi máy chủ nhận. */
export async function dayLenMay({ store, dbPath, cfg, fetchImpl = fetch, now = new Date(), thu = false, log = () => {} }) {
  const anh = await chup({ store, dbPath, now });
  const cu = store.readJson(FILE_BAM) ?? {}, doi = {}, moi = { ...cu };
  for (const [ten, hang] of Object.entries(anh)) {
    if (hang === null) continue;
    const h = bam(hang);
    if (cu[ten] !== h) { doi[ten] = { bam: h, hang }; moi[ten] = h; }
  }
  const so = Object.fromEntries(Object.entries(anh).map(([k, v]) => [k, v === null ? null : v.length]));
  if (thu || !Object.keys(doi).length) return { day: false, doi: Object.keys(doi), so };
  if (!cfg) throw new Error('chưa cấu hình URL / khoá đẩy');
  const than = Buffer.from(JSON.stringify({ chup_luc: now.toISOString(), bang: doi }));
  const luc = String(Date.now()), nonce = randomBytes(18).toString('base64url');
  const r = await fetchImpl(`${cfg.url}/day`, { method: 'POST', body: than, signal: AbortSignal.timeout(60000),
    headers: { 'Content-Type': 'application/json', 'Content-Length': String(than.length), 'X-UC-Luc': luc, 'X-UC-Nonce': nonce, 'X-UC-Ky': kyDay(cfg.khoa, luc, nonce, than) } });
  if (!r.ok) {
    let loi = ''; try { loi = (await r.json())?.loi ?? ''; } catch {}
    throw new Error(`máy chủ trả ${r.status}${loi ? `: ${String(loi).slice(0, 200)}` : ''}`);
  }
  store.writeJson(FILE_BAM, moi);
  log(`day: ${Object.keys(doi).join(', ')}`);
  return { day: true, doi: Object.keys(doi), so };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const thu = process.argv.includes('--thu');
  const store = openStore(), dbPath = process.env.UC_DB_PATH || join(store.dir, 'uc.sqlite');
  dayLenMay({ store, dbPath, cfg: docCauHinh(store.dir), thu, log: s => console.log(s) })
    .then(r => console.log(JSON.stringify(r)))
    .catch(e => { console.error(`loi: ${e?.message}`); process.exitCode = 1; });
}
