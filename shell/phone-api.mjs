// Đường điện thoại thêm (mục (b) kiem-ke-khoi.md): GET chỉ đọc kho UC mới; POST chỉ gọi đúng hàm máy tính đang dùng.
// Không có nguồn thì trả rỗng + co_du_lieu:false (GET) hoặc 501 (POST), không bịa. Ghi lên trang trường: không có đường ở đây.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as PD from './phone-data.mjs';
import { dayFrames } from './settings.mjs';
import { readOrDefault, LOAI } from './anh.mjs';
import { isPrivateBuild } from './wake.mjs';
import { readCover } from './anh-bia.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SS = await import(pathToFileURL(join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib', 'selfstudy', 'index.js')).href);

const HOUR = 3600e3;
const isoVN = t => new Date(t + 7 * HOUR).toISOString().slice(0, 19) + '+07:00';
const when = v => { const t = PD.parseWhen(v); return t == null ? null : isoVN(t); };
const arr = x => (Array.isArray(x) ? x : []);
const s = (v, n = 200) => (v == null || v === '' ? null : String(v).slice(0, n));
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MA_MON = /^[A-Z]{2,4}\d{3,4}[A-Z]?$/;
export const MAX_RANGE_DAYS = 62;
export const INBOX_PAGE = 50;

const school = store => { try { return store.readJson('school-latest') ?? null; } catch { return null; } };
const query = url => new URL(url || '/', 'http://x').searchParams;

export function settingsView(settings, anh, priv = false) {
  const g = settings.get('truong') ?? {}, f = dayFrames(settings);
  let gd = {};
  try { gd = settings.get('giao-dien') ?? {}; } catch {}
  // Bản riêng: thêm liên kết Notion (Cài đặt › Liên kết) + bản đồ khuôn viên (chưa có nguồn dữ liệu → null). Bản publish không có hai trường này.
  const rieng = () => {
    let l = {};
    try { l = settings.get('lien-ket') ?? {}; } catch {}
    return { lien_ket: { notion_home: l.notion_home || null, notion_ban_tin: l.notion_ban_tin || null }, ban_do: null, ban_do_trang_thai: 'chua_co_du_lieu' };
  };
  const m = f.meals, list = anh?.list?.() ?? {};
  const url = k => (k === 'logo' && g.logo_bat === false ? null : list[k]?.co ? `/api/phone/anh/${k}` : null);
  return { ten_truong: g.ten_truong ?? null, ten_app: 'LifeAOS', ten_day_du: 'Life Assistant OS',
    anh: { logo: url('logo'), hero: url('nen-doc') ?? url('nen'), ten_truong: url('ten-truong') },
    gio_ngu: { ngu: f.quiet.sleep, day: f.quiet.wake, toi_tap_trung: f.evening.focus, toi_ngu_trua: f.evening.nap },
    bua_an: [['an_sang', m.breakfast], ['an_sang_cuoi_tuan', m.breakfastWeekend], ['an_trua', m.lunch], ['an_toi', m.dinner], ['an_toi_camp', m.dinnerCamp]]
      .map(([ten, w]) => ({ ten, bat_dau: w.start, ket_thuc: w.end })),
    ngu_trua: [f.nap], logo_bat: g.logo_bat !== false, giao_dien: gd, ...(priv ? rieng() : {}) };
}

export function calendar(store, now, core, { settings, url }) {
  const q = query(url), T = core.T, today = T.dayOfInstant(now);
  const tu = DAY_RE.test(q.get('tu') ?? '') ? q.get('tu') : today;
  let den = DAY_RE.test(q.get('den') ?? '') ? q.get('den') : T.addDays(tu, 6);
  if (den < tu) return [400, { error: 'den truoc tu' }];
  if (Date.parse(den) - Date.parse(tu) > (MAX_RANGE_DAYS - 1) * 24 * HOUR) den = T.addDays(tu, MAX_RANGE_DAYS - 1);
  const days = Math.round((Date.parse(den) - Date.parse(tu)) / (24 * HOUR)) + 1;
  // classes() bắt đầu từ ngày của `now` và bỏ buổi đã xong: lấy từ 00:00 ngày `tu`.
  const c = PD.classes(store, new Date(`${tu}T00:00:00+07:00`), core, days, { settings });
  const buoi = c.buoi.map(b => ({ mon: b.mon, ten_mon: null, loai: b.loai, phong: b.phong || null, toa: s(String(b.phong ?? '').split('-')[0], 20),
    online: /online/i.test(b.phong ?? ''), bat_dau: b.bat_dau, ket_thuc: b.ket_thuc, tuan: b.tuan }));
  const t0 = Date.parse(`${tu}T00:00:00+07:00`), t1 = Date.parse(`${den}T23:59:59+07:00`);
  const han = PD.deadlines(store, t0, days).filter(h => Date.parse(h.due) <= t1).map(h => ({ title: h.title, due: h.due, nguon: h.nguon, mon: null }));
  const L = school(store);
  const mineIds = new Set(arr(L?.ctsv?.mine).map(a => String(a.id)));
  const inRange = a => { const t = PD.parseWhen(a.start); return t != null && t >= t0 && t <= t1; };
  const nk = [...arr(L?.ctsv?.mine), ...arr(L?.ctsv?.open).filter(a => !mineIds.has(String(a.id)))].filter(inRange)
    .map(a => ({ ten: s(a.name), bat_dau: when(a.start), ket_thuc: when(a.end), da_dk: mineIds.has(String(a.id)), dia_diem: s(a.place) }));
  const ws = PD.weekSource(L);
  return [200, { at: now.toISOString(), tu, den, buoi, han, ngoai_khoa: nk, nghi: [], loc_tuan: c.loc_tuan, tuan_nguon: ws.trang_thai, tuan_hoc_tu_ngay: ws.tuan_1 }];
}

export function wallet(store, now, { W }) {
  const st = (() => { try { return store.readJson('wallet')?.state ?? null; } catch { return null; } })() ?? PD.KHO_RONG.wallet.state;
  const ctx = { now, newId: () => 'x' };
  const t = W.stats(st, ctx);
  const so = arr(st.ledger).slice(-50).reverse().map(r => ({ luc: r.at, phut: r.min, ly_do: r.kind, ghi_chu: s(r.note, 120) }));
  return { at: now.toISOString(), co_du_lieu: arr(st.ledger).length > 0 || arr(st.sessions).length > 0 || !!st.active,
    so_du: W.balance(st), so, ngay_tap_trung: null, thong_ke: { ngay: t.ngay, tuan: t.tuan, thang: t.thang } };
}

export function study(du, now) {
  let rows = [];
  try { rows = du?.monHoc() ?? []; } catch { rows = []; }
  const ky = new Map();
  for (const r of rows) {
    const k = String(r.semester ?? 'khac');
    if (!ky.has(k)) ky.set(k, { ma: k, ten: k, trang_thai: null, mon: [] });
    ky.get(k).mon.push({ ma: s(r.code, 20), ten: s(r.name), tin: Number.isFinite(Number(r.credits)) ? Number(r.credits) : null,
      diem: s(r.result, 20), trang_thai: s(r.status, 40), chuyen_can: null });
  }
  const tin = rows.filter(r => /đạt|qua|pass/i.test(String(r.result ?? ''))).reduce((a, r) => a + (Number(r.credits) || 0), 0);
  return { at: now.toISOString(), co_du_lieu: rows.length > 0, cpa: null, gpa: null, tin_tich_luy: rows.length ? tin : null, khung: null,
    ky: [...ky.values()], gdtc: null, he: [], hoc_lai: rows.filter(r => r.retake).map(r => ({ ma: s(r.code, 20), ten: s(r.name) })) };
}

export function certs(du, now) {
  let h = [];
  try { h = du?.hang('chung_chi_cua_toi', { limit: 100 })?.hang ?? []; } catch { h = []; }
  const cc = h.filter(x => x.chung_chi).map(x => ({ ten: s(x.chung_chi), ngon_ngu: null, diem: s(x.band, 40), bac: null,
    het_han: s(x.date_ngay_het_han_start, 30), nhom: s(x.muc, 40), dat_chuan: x.dat_chuan_dau_ra ?? null }));
  const mien = h.filter(x => x.mien_hoc_phan).map(x => ({ chung_chi: s(x.chung_chi), mien: s(x.mien_hoc_phan) }));
  return { at: now.toISOString(), co_du_lieu: h.length > 0, chung_chi: cc, mien };
}

export function scholarships(store, now) {
  const L = school(store), nowMs = now.getTime();
  const all = arr(L?.ctsv?.scholarships).map(x => ({ id: String(x.id ?? ''), ten: s(x.name), han: when(x.deadline), url: null, don_vi: null,
    het: !!x.expired || (PD.parseWhen(x.deadline) ?? Infinity) < nowMs }));
  return { at: now.toISOString(), co_du_lieu: !!L?.ctsv, mo: all.filter(x => !x.het), het_han: all.filter(x => x.het) };
}

export function admin(store, now) {
  const L = school(store), hp = L?.sis_tuition, c = L?.ctsv;
  const ve = arr(c?.ve?.su_kien);
  return { at: now.toISOString(), co_du_lieu: !!L,
    hoc_phi: hp ? { tong: hp.tong ?? null, con_phai_dong: hp.con_phai_dong ?? null, han: hp.han ?? null, hoc_ky: hp.hoc_ky ?? null } : null,
    ve: ve.filter(e => e.ve_cua_toi), ve_mo: ve.filter(e => e.dang_mo && !e.ve_cua_toi), ve_trang_thai: c?.ve?.trang_thai ?? null,
    giay_to: arr(c?.giay_to), thu_tuc: [],
    thong_bao: arr(c?.thong_bao).slice(0, 60).map(x => ({ tieu_de: s(x.tieu_de ?? x.title), luc: when(x.luc) ?? s(x.luc, 40), url: s(x.link ?? x.url, 400) })),
    thu_hanh_chinh: [], thu_chung: [] };
}

export function inbox(store, now, { url }) {
  const q = query(url), ix = (() => { try { return store.readJson('docs-index'); } catch { return null; } })();
  const files = arr(ix?.files), groups = ix?.groups ?? {};
  const mon = Object.entries(groups).filter(([, g]) => g.loai === 'mon').map(([ten, g]) => ({ ma: ten, ten, so: g.so_tep }));
  const muc = Object.entries(groups).filter(([, g]) => g.loai !== 'mon' && g.loai !== 'goc').map(([ten, g]) => ({ ma: ten, ten, loai: g.loai, so: g.so_tep }));
  const fm = q.get('mon') || q.get('muc'), tim = String(q.get('q') ?? '').toLowerCase().slice(0, 100);
  const tu = Math.max(0, Math.floor(Number(q.get('tu')) || 0));
  const hit = files.filter(f => (!fm || f.top === fm) && (!tim || f.p.toLowerCase().includes(tim)))
    .sort((a, b) => b.mtime - a.mtime);
  const tep = hit.slice(tu, tu + INBOX_PAGE).map(f => ({ ten: f.p.split('/').pop(), duong_dan: f.p, mon: groups[f.top]?.loai === 'mon' ? f.top : null,
    muc: groups[f.top]?.loai !== 'mon' ? f.top || null : null, luc: isoVN(f.mtime), bytes: f.size, drive_url: null }));
  return { at: now.toISOString(), co_du_lieu: !!ix, quet_luc: ix?.scannedAt ?? null, mon, muc, tep, tong: hit.length, con: tu + INBOX_PAGE < hit.length };
}

export function lectureList(dir, now) {
  let ids = [];
  try { ids = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : []; } catch { ids = []; }
  const phien = ids.sort().reverse().slice(0, 60).map(id => {
    let m = {};
    try { m = JSON.parse(readFileSync(join(dir, id, 'meta.json'), 'utf8')); } catch {}
    return { id, bat_dau: m.batDau ?? null, dung_luc: m.dungLuc ?? null, mon: s(m.buoi?.title), trang_thai: m.dungLuc ? 'xong' : 'dang_ghi', ghi_chu_url: null };
  });
  return { at: now.toISOString(), phien, pipeline: [] };
}

// Kế hoạch tự học (lõi selfstudy): môn có khối lượng "x(a-b-c-d)" → d giờ tự học / tuần; bận = buổi học tuần tới. Xếp từ thứ Hai tuần sau.
export const PLAN_WEEKS = 4;
export function studyPlan(store, now, core, pct) {
  const L = school(store), T = core.T;
  const hp = L?.hoc_phan && typeof L.hoc_phan === 'object' ? L.hoc_phan : {};
  const courses = Object.entries(hp).filter(([, v]) => v?.tin_chi > 0 && /-(\d+)\)\s*$/.test(v.khoi_luong ?? ''))
    .map(([code, v]) => ({ code, name: String(v.ten ?? code), info: v.khoi_luong, hoursPerWeek: Number(v.khoi_luong.match(/-(\d+)\)\s*$/)[1]) }));
  if (!courses.length) return [200, { at: now.toISOString(), co_du_lieu: false, summary: [], blocks: [], missing: [], ghi_chu: ['Chưa có danh sách học phần và khối lượng (kho trường).'] }];
  const busy = PD.classes(store, now, core, 7).buoi.map(b => ({ weekday: T.weekday(b.bat_dau.slice(0, 10)), start: b.bat_dau.slice(11, 16), end: b.ket_thuc.slice(11, 16) }));
  const today = T.dayOfInstant(now), from = T.addDays(T.addDays(today, -T.weekday(today)), 7);
  let p;
  try { p = SS.planStudy(courses, busy, from, pct); } catch (e) { return [400, { error: String(e?.message ?? e).slice(0, 200) }]; }
  return [200, { at: now.toISOString(), co_du_lieu: true, tu_ngay: from, so_tuan: PLAN_WEEKS, pct, summary: p.summary, blocks: p.blocks, missing: p.missing,
    ghi_chu: [`Lặp hằng tuần từ ${from}, ${PLAN_WEEKS} tuần (chưa biết ngày kết thúc học kỳ).`, 'Tránh giờ học trên lớp và giờ ăn; chưa tránh ngày Rest và hoạt động đã đăng ký.'] }];
}

// Ghi từ điện thoại chưa có hàm tương đương phía máy chủ (máy tính đang lưu trong trình duyệt hoặc chưa nối): 501, không tự viết logic thứ hai.
export const CHUA_CO = Object.freeze({
  '/api/phone/drl/cham-lai': 'Chấm lại ĐRL trên máy tính chưa nối (ghi lên trang trường cần đường do người dùng bấm + xác nhận trên máy tính trước).',
  '/api/phone/translate': 'Máy tính chưa có dịch PDF ở máy chủ LifeAOS.',
  '/api/phone/nlm/add': 'Máy tính chưa có đường gửi tài liệu sang NotebookLM ở máy chủ LifeAOS.',
  '/api/phone/suggest/run': 'Máy tính chưa có bộ Gợi ý ở máy chủ LifeAOS.',
});

/** deps: store, settings, core(), anh (openAnh), du (moDuLieu), lectureDir, meeting(), lecture(), now(). */
export function createPhoneApi({ store, settings, core, anh = null, du = null, lectureDir, meeting, lecture, now = () => new Date(),
  readAnh = readOrDefault, anhLoai = Object.keys(LOAI), priv = () => isPrivateBuild() }) {
  const pctOf = url => { const v = query(url).get('pct'); return v == null || v === '' ? 100 : Number(v); };
  const GET = {
    '/api/phone/settings': () => [200, { at: now().toISOString(), ...settingsView(settings, anh, priv()) }],
    '/api/phone/study-plan': async url => studyPlan(store, now(), await core(), pctOf(url)),
    '/api/phone/calendar': async url => calendar(store, now(), await core(), { settings, url }),
    '/api/phone/wallet': async () => [200, wallet(store, now(), await core())],
    '/api/phone/suggest': () => [200, { at: now().toISOString(), co_du_lieu: false, nhom: [] }],
    '/api/phone/study': () => [200, study(du, now())],
    '/api/phone/certs': () => [200, certs(du, now())],
    '/api/phone/scholarships': () => [200, scholarships(store, now())],
    '/api/phone/admin': () => [200, admin(store, now())],
    '/api/phone/inbox': url => [200, inbox(store, now(), { url })],
    '/api/phone/lecture/list': () => [200, lectureList(lectureDir, now())],
    '/api/phone/attend': () => [200, { at: now().toISOString(), co_du_lieu: false, buoi: [] }],
  };
  async function get(path, url, remote = true) {
    if (path === '/api/study-plan') return remote ? null : GET['/api/phone/study-plan'](url);
    if (Object.hasOwn(GET, path)) return GET[path](url);
    const nb = path.match(/^\/api\/phone\/ngoai-khoa\/anh\/([^/]{1,20})$/);
    if (nb) return readCover(store, nb[1]);
    const m = path.match(/^\/api\/phone\/anh\/([a-z-]{1,20})$/);
    if (m) {
      if (!anhLoai.includes(m[1])) return [404, { error: 'khong_co_loai', loai: anhLoai }];
      if (m[1] === 'logo' && (() => { try { return settings.get('truong')?.logo_bat === false; } catch { return false; } })()) return [404, { error: 'tat' }];
      const r = anh ? readAnh(anh, m[1]) : null;
      return r ? [200, r.buf, r.type] : [404, { error: 'chua_dat', loai: m[1] }];
    }
    return null;
  }
  async function post(path, body) {
    if (Object.hasOwn(CHUA_CO, path)) return [501, { ok: false, error: 'chua_co_duong_ghi', ly_do: CHUA_CO[path] }];
    if (path === '/api/phone/settings') {
      const gd = body?.giao_dien;
      if (!gd || typeof gd !== 'object' || Array.isArray(gd)) return [400, { ok: false, error: 'can {giao_dien:{...}}' }];
      const r = settings.put('giao-dien', gd);
      return [r.code, r.ok ? { ok: true, giao_dien: r.values, savedAt: r.savedAt } : { ok: false, errors: r.errors }];
    }
    if (path === '/api/phone/ai/nhanh') {
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 4000) return [400, { ok: false, error: 'can text 1-4000 ky tu' }];
      return (await meeting()).quick({ text });
    }
    if (path === '/api/phone/chat') {
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 4000) return [400, { ok: false, error: 'can text 1-4000 ky tu' }];
      return (await meeting()).post({ text });
    }
    const pl = path.match(/^\/api\/phone\/lecture\/(start|stop)$/);
    if (pl) {
      if (body?.confirm !== true) return [400, { ok: false, error: 'can confirm: true' }];
      const maMon = body?.maMon;
      if (maMon !== undefined && (typeof maMon !== 'string' || !MA_MON.test(maMon))) return [400, { ok: false, error: 'maMon sai' }];
      return (await lecture()).post(pl[1], pl[1] === 'start' && maMon ? { maMon } : {});
    }
    return null;
  }
  return { get, post, paths: { get: [...Object.keys(GET), '/api/phone/anh/<loai>', '/api/phone/ngoai-khoa/anh/<id>', '/api/study-plan'], post: ['/api/phone/chat', '/api/phone/ai/nhanh', '/api/phone/settings', '/api/phone/lecture/start', '/api/phone/lecture/stop', ...Object.keys(CHUA_CO)] } };
}
