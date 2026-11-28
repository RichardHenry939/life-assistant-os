// Dữ liệu cho app điện thoại: việc hôm nay + hạn, buổi học / thi tới, tập trung + ví, Fitness. Chỉ đọc kho UC mới.
// Nguồn: data/school-latest.json (school-sync / school-browser) + kho tối thiểu tasks / exams / wallet / fitness (định dạng ở KHO_RONG, rỗng tới khi có nơi ghi).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inNight, dayFrames } from './settings.mjs';
import { napDoc } from './locks-signal.mjs';

const LIB = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib');
export const loadCore = async () => {
  const [T, W, F] = await Promise.all(['time', 'wallet', 'fitness'].map(m => import(pathToFileURL(join(LIB, m, 'index.js')).href)));
  return { T, W, F };
};

export const KHO_RONG = Object.freeze({
  tasks: { v: 1, items: [] },        // { id, title, day?: 'YYYY-MM-DD', due?: ISO, done?: bool }
  exams: { v: 1, items: [] },        // { code, name, start: ISO, end?: ISO, room? }
  wallet: { v: 1, state: { active: null, held: null, ledger: [], sessions: [] } },   // state = WalletState của lõi
  fitness: { v: 1, goal: 10000, days: {} },   // days['YYYY-MM-DD'] = { app?, tay?: số bước, khung_di_bo?: {bat_dau, ket_thuc} ISO, bai_tap?: [{ten, phut, lieu?}] }
});

export function ensureKho(store) {
  for (const [k, v] of Object.entries(KHO_RONG)) if (store.readJson(k) === null) store.writeJson(k, v);
}

const read = (store, name) => { try { return store.readJson(name) ?? KHO_RONG[name]; } catch { return KHO_RONG[name]; } };
const items = x => (Array.isArray(x?.items) ? x.items : []);
const HOUR = 3600e3;

// Hạn từ trang trường không thống nhất dạng: ISO (có / không múi giờ), /Date(ms)/, dd/mm/yyyy (lấy 23:59 GMT+7).
export function parseWhen(s) {
  if (s == null || s === '') return null;
  const str = String(s).trim();
  let m = str.match(/^\/Date\((-?\d+)/);
  if (m) return Number(m[1]);
  m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return Date.parse(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T23:59:00+07:00`);
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(str)) return Date.parse(str + '+07:00');
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return Date.parse(str + 'T23:59:00+07:00');
  const t = Date.parse(str);
  return Number.isNaN(t) ? null : t;
}

const isoVN = t => new Date(t + 7 * HOUR).toISOString().slice(0, 19) + '+07:00';

/** Mọi hạn còn tới trong `days` ngày, gần nhất trước. */
export function deadlines(store, nowMs, days = 14) {
  const out = [];
  const push = (id, title, when, nguon) => {
    const t = parseWhen(when);
    if (t == null || t < nowMs || t > nowMs + days * 24 * HOUR || !title) return;
    out.push({ id: String(id), title: String(title).slice(0, 160), due: isoVN(t), con_gio: Math.round((t - nowMs) / HOUR * 10) / 10, nguon });
  };
  for (const x of items(read(store, 'tasks'))) if (!x.done && x.due) push(`viec:${x.id}`, x.title, x.due, 'viec');
  const L = store.readJson('school-latest');
  for (const s of L?.ctsv?.scholarships ?? []) if (!s.expired) push(`hb:${s.id}`, s.name, s.deadline, 'hoc_bong');
  for (const a of L?.ctsv?.open ?? []) push(`hd:${a.id}`, a.name, a.deadline, 'ctsv');
  for (const [cid, c] of Object.entries(L?.mooc?.courses ?? {})) for (const it of c.items ?? []) push(`mooc:${cid}:${it.url ?? it.name}`, `${it.name} (MOOC)`, it.due, 'mooc');
  if (L?.sis_tuition?.han?.den && L.sis_tuition.con_phai_dong > 0) push(`hp:${L.sis_tuition.hoc_ky}`, 'Đóng học phí', L.sis_tuition.han.den, 'hoc_phi');
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// Đi tắt: cảnh báo chỉ suy từ dữ liệu đang có (hạn < 24 h, thi < 48 h, học phí còn nợ trong 7 ngày tới hạn, dữ liệu trường cũ > 24 h).
// Bộ cảnh báo của UC cũ có thêm nguồn khác; thêm loại khi máy chủ có nguồn tương ứng.
export const CANH_BAO = Object.freeze({ han_gio: 24, thi_gio: 48, hoc_phi_ngay: 7, du_lieu_cu_gio: 24 });
const conGio = (t, nowMs) => Math.round((t - nowMs) / HOUR * 10) / 10;
export function canhBao(store, nowMs, han = deadlines(store, nowMs)) {
  const out = [];
  for (const h of han) {
    if (h.nguon !== 'hoc_phi' && h.con_gio <= CANH_BAO.han_gio) out.push({ loai: 'han_gap', muc: 'do', tieu_de: h.title, luc: h.due, con_gio: h.con_gio, id: h.id });
  }
  for (const e of items(read(store, 'exams'))) {
    const t = parseWhen(e.start);
    if (t == null || t < nowMs || t > nowMs + CANH_BAO.thi_gio * HOUR) continue;
    out.push({ loai: 'thi_gan', muc: 'do', tieu_de: `Thi ${e.name || e.code || ''}`.trim(), luc: isoVN(t), con_gio: conGio(t, nowMs), id: `thi:${e.code ?? t}` });
  }
  const L = store.readJson('school-latest');
  const hp = L?.sis_tuition, hpDen = parseWhen(hp?.han?.den);
  if (hp?.con_phai_dong > 0 && hpDen != null && hpDen >= nowMs && hpDen <= nowMs + CANH_BAO.hoc_phi_ngay * 24 * HOUR)
    out.push({ loai: 'hoc_phi', muc: 'do', tieu_de: 'Còn học phí chưa đóng', luc: isoVN(hpDen), con_gio: conGio(hpDen, nowMs), so_tien: hp.con_phai_dong, id: `hp:${hp.hoc_ky ?? ''}` });
  const at = Date.parse(L?.at ?? '');
  if (L && (!Number.isFinite(at) || nowMs - at > CANH_BAO.du_lieu_cu_gio * HOUR))
    out.push({ loai: 'du_lieu_cu', muc: 'vang', tieu_de: 'Dữ liệu trường chưa cập nhật hơn 24 giờ', luc: Number.isFinite(at) ? isoVN(at) : null, con_gio: null, id: 'du_lieu_cu' });
  return out.sort((a, b) => String(a.luc ?? '9').localeCompare(String(b.luc ?? '9')));
}

export function today(store, now, { T }) {
  const ngay = T.dayOfInstant(now), nowMs = now.getTime();
  const viec = items(read(store, 'tasks')).filter(x => !x.done && (x.day === ngay || (x.due && T.dayOfInstant(new Date(parseWhen(x.due) ?? 0)) === ngay)))
    .map(x => ({ id: String(x.id), title: String(x.title ?? '').slice(0, 160), due: x.due ?? null }));
  const han = deadlines(store, nowMs);
  // on_tap / che_do_ngay: máy chủ chưa có kho (lịch ôn tập, Camp/Rest đang ở trình duyệt máy tính) → rỗng.
  return { at: now.toISOString(), ngay, viec, han, canh_bao: canhBao(store, nowMs, han),
    han_mon: han.filter(h => h.nguon === 'mooc').map(h => ({ title: h.title, due: h.due, mon: null })), on_tap: [], che_do_ngay: {} };
}

// Ô lịch qldt như "Sáng T2, Tuần: 2-9\n06:45 - 09:10\nD3-101" (cột 5), cột 2 "123456 - XX1234 (LT)".
const DOW = { T2: 0, T3: 1, T4: 2, T5: 3, T6: 4, T7: 5, CN: 6 };
export function slots(tkb) {
  const out = [];
  for (const r of tkb?.rows ?? []) {
    const head = String(r[1] ?? '').match(/\d+\s*-\s*([A-Z]{2,4}\d{3,4}[A-Z]?)\s*\(([^)]+)\)/);
    if (!head) continue;
    for (const b of String(r[4] ?? '').split(/\n(?=(?:Sáng|Chiều|Tối)\s+(?:T[2-8]|CN))/)) {
      const lines = b.split('\n').map(x => x.trim()).filter(Boolean);
      const d = lines[0]?.match(/^(?:Sáng|Chiều|Tối)\s+(T[2-8]|CN),\s*Tuần:\s*([\d,\-\s]+)/);
      const tm = b.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
      if (!d || !tm) continue;
      const phong = lines.slice(1).find(x => !/\d{1,2}:\d{2}|^Kỳ\b/.test(x)) ?? '';
      out.push({ mon: head[1], loai: head[2], thu: DOW[d[1]], tuan: d[2].trim(), bat_dau: tm[1].padStart(5, '0'), ket_thuc: tm[2].padStart(5, '0'), phong });
    }
  }
  return out;
}

/** "2-9,11-18" / "3" -> hàm kiểm tuần. Chuỗi không đọc được -> null (không lọc buổi đó). */
export function weekSet(tuan) {
  const rs = String(tuan ?? '').split(',').map(x => x.trim()).filter(Boolean)
    .map(p => p.match(/^(\d+)(?:\s*-\s*(\d+))?$/)).map(m => m && [Number(m[1]), Number(m[2] ?? m[1])]);
  return rs.length && rs.every(Boolean) ? n => rs.some(([a, b]) => n >= a && n <= b) : null;
}

/** Tuần học của `day` tính từ thứ Hai tuần 1 (`start`, YYYY-MM-DD). */
export const weekNo = (day, start) => Math.floor((Date.parse(day + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / (7 * 24 * HOUR)) + 1;

// Tuần học CHỈ theo eHUST (chủ chốt 27/11: "đọc eHUST, nó nói gì làm theo đấy"), không dùng mốc Notion / Cài đặt.
// Nguồn eHUST hiện chưa trả mốc tuần (bộ đọc chung chỉ lấy tin) → chua_doc_duoc_ehust, không lọc.
// `school-latest.ehust.tuan_1` = thứ Hai tuần 1 theo eHUST — khi bộ đọc eHUST ghi được trường này thì tự lọc.
export function weekSource(L) {
  const v = L?.ehust?.tuan_1;
  return /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? { trang_thai: 'ehust', tuan_1: v } : { trang_thai: 'chua_doc_duoc_ehust', tuan_1: null };
}

export function classes(store, now, { T }, days = 7, { settings } = {}) {
  const nowMs = now.getTime(), today0 = T.dayOfInstant(now);
  const L = store.readJson('school-latest');
  const sl = slots(L?.tkb), ws0 = weekSource(L), start = ws0.tuan_1;
  void settings;
  const buoi = [];
  for (let i = 0; i < days; i++) {
    const day = T.addDays(today0, i), wd = T.weekday(day), wn = start ? weekNo(day, start) : null;
    for (const s of sl) {
      if (s.thu !== wd) continue;
      const ws = wn == null ? null : weekSet(s.tuan);
      if (ws && !ws(wn)) continue;
      const end = Date.parse(`${day}T${s.ket_thuc}:00+07:00`);
      if (end < nowMs) continue;
      // tuan_xac_minh=false: dựng theo thứ khi chưa có mốc tuần eHUST → chỉ để xem, không dùng cho nhắc / khoá / gọi dậy.
      buoi.push({ mon: s.mon, loai: s.loai, phong: s.phong, tuan: s.tuan, bat_dau: `${day}T${s.bat_dau}:00+07:00`, ket_thuc: `${day}T${s.ket_thuc}:00+07:00`,
        tuan_xac_minh: !!ws });
    }
  }
  buoi.sort((a, b) => a.bat_dau.localeCompare(b.bat_dau));
  // Giờ thi đưa về chuỗi +07:00: widget đọc giờ thẳng từ chuỗi.
  const thi = items(read(store, 'exams')).filter(e => parseWhen(e.start) != null && (parseWhen(e.end ?? e.start) ?? 0) >= nowMs)
    .map(e => ({ code: e.code ?? '', name: e.name ?? '', start: isoVN(parseWhen(e.start)), end: parseWhen(e.end) == null ? null : isoVN(parseWhen(e.end)), room: e.room ?? '' }))
    .sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return { at: now.toISOString(), buoi, thi, nguon: { tkb_at: L?.at ?? null, hoc_ky: L?.tkb?.sem ?? null }, loc_tuan: !!start,
    tuan_hoc: start ? weekNo(today0, start) : null, tuan_nguon: ws0.trang_thai };
}

const MUC = { default: 0, focus: 1, nap: 2, night: 3 };
const vnHm = now => new Date(now.getTime() + 7 * HOUR).toISOString().slice(11, 16);

/**
 * Mức khoá theo lịch UC tại `now`, mạnh nhất thắng: night > nap > focus > default (tên mức như app cũ).
 * Chỉ suy từ lịch UC (giờ đêm, ngủ trưa, 2 bậc tối trong Cài đặt, phiên tập trung của ví), không hỏi bộ khoá: là mức DỰ KIẾN.
 */
export function lockLevel(store, now, { T }, { settings, nguSom } = {}) {
  const hm = vnHm(now), ngay = T.dayOfInstant(now);
  let ev = { focus: '21:00', nap: '21:30' };
  try { if (settings) ev = dayFrames(settings).evening; } catch {}
  let dem = inNight(now);
  const toi = hm >= '18:00';
  const events = classes(store, now, { T }, 1, { settings }).buoi.filter(b => b.bat_dau.slice(0, 10) === ngay)
    .map(b => ({ kind: 'Class', start: b.bat_dau, end: b.ket_thuc, title: b.mon }));
  let trua = [];
  try { trua = napDoc(now, { events }).nap_spans; } catch {}
  const st = read(store, 'wallet').state ?? KHO_RONG.wallet.state;
  const tapTrung = st.active?.type === 'focus' || st.held?.type === 'focus';
  // Ngủ sớm: tối đang bật thì đêm vào từ giờ ngủ sớm (bedFor trả giờ sớm hơn '24:00' khi bật).
  const som = nguSom?.bedFor(ngay, '24:00');
  if (!dem && som && som < '24:00' && hm >= som) dem = true;
  const bac = dem ? 3 : toi && hm >= ev.nap ? 2 : toi && hm >= ev.focus ? 1 : 0;
  const ung = [['night', som && som < '24:00' && hm >= som && !inNight(now) ? 'ngu_som' : 'dem', dem], ['nap', 'toi_bac_2', bac === 2], ['nap', 'trua', trua.some(([a, b]) => hm >= a && hm < b)],
    ['focus', 'toi_bac_1', bac === 1], ['focus', 'tap_trung', tapTrung]].filter(x => x[2]).sort((a, b) => MUC[b[0]] - MUC[a[0]]);
  const [muc, ly_do] = ung[0] ?? ['default', null];
  return { at: now.toISOString(), muc, ly_do, ly_do_khac: ung.slice(1).map(x => x[1]), nguon: 'lich_uc',
    khoa_toi: { bac, tap_trung_tu: ev.focus, ngu_trua_tu: ev.nap }, ngu_trua: trua };
}

export function focus(store, now, { W, T }, lockCtx = {}) {
  const st = read(store, 'wallet').state ?? KHO_RONG.wallet.state;
  const ctx = { now, newId: () => 'x' };
  const ngay = W.stats(st, ctx).ngay;
  const p = W.progress(st, ctx);
  const a = st.active;
  return { at: now.toISOString(), co_du_lieu: st.sessions.length > 0 || st.ledger.length > 0 || !!a,
    phut_hom_nay: ngay.focus_min + (p ? Math.floor(p.focus_s / 60) : 0), so_phien: ngay.sessions, khoi: ngay.blocks,
    so_du_vi: W.balance(st), kiem_hom_nay: ngay.earned, tieu_hom_nay: ngay.spent,
    dang_chay: a ? { loai: a.type, mon: a.subject ?? '', bat_dau: a.start, tong: a.total ?? a.cap ?? null, tam_dung: !!a.paused_at } : null,
    khoa: T ? (({ muc, ly_do, khoa_toi }) => ({ muc, ly_do, khoa_toi }))(lockLevel(store, now, { T }, lockCtx)) : null };
}

export function fitness(store, now, { T, F }) {
  const k = read(store, 'fitness'), ngay = T.dayOfInstant(now);
  const d = k.days?.[ngay] ?? {};
  const buoc = F.stepsToday([d.app, d.tay]);
  const kd = d.khung_di_bo, kb = parseWhen(kd?.bat_dau), kk = parseWhen(kd?.ket_thuc);
  const bai = Array.isArray(d.bai_tap) ? d.bai_tap.filter(x => x?.ten).slice(0, 30)
    .map(x => ({ ten: String(x.ten).slice(0, 80), phut: Number(x.phut) || null, lieu: x.lieu ? String(x.lieu).slice(0, 60) : null })) : null;
  const ctsv = (store.readJson('school-latest')?.ctsv?.di_bo ?? []).find(x => { const t = parseWhen(x?.ngay); return t != null && T.dayOfInstant(new Date(t)) === ngay; });
  return { at: now.toISOString(), ngay, buoc, muc_tieu: Number(k.goal) || 10000, nguon: { app: d.app ?? null, tay: d.tay ?? null }, co_du_lieu: buoc != null,
    khung_di_bo: kb != null && kk != null ? { bat_dau: isoVN(kb), ket_thuc: isoVN(kk) } : null, bai_tap: bai,
    km_ctsv: ctsv && Number.isFinite(Number(ctsv.km)) ? Number(ctsv.km) : null,
    giai: null, luot: [], bxh: [],
    lich_su: (store.readJson('school-latest')?.ctsv?.di_bo ?? []).slice(-60).map(x => ({ ngay: x?.ngay ? String(x.ngay).slice(0, 10) : null, buoc: null, km: Number.isFinite(Number(x?.km)) ? Number(x.km) : null })) };
}

// UAStatus iCTSV (theo ghi chép UC cũ): 1 chờ xác nhận, 2 đã tham gia, 3 / -1 vắng. Mã khác giữ ở `ua`, trang_thai 'khac'.
const UA = { 1: 'cho_xac_nhan', 2: 'da_tham_gia', 3: 'vang', '-1': 'vang' };
const when = v => { const t = parseWhen(v); return t == null ? null : isoVN(t); };
const hd = a => ({ id: String(a?.id ?? ''), ten: String(a?.name ?? '').slice(0, 200), dia_diem: a?.place ? String(a.place).slice(0, 200) : null,
  bat_dau: when(a?.start), ket_thuc: when(a?.end), han_dk: when(a?.deadline), don_vi: a?.org ? String(a.org).slice(0, 120) : null,
  anh: a?.avatar ? String(a.avatar).slice(0, 400) : null, nguon: 'ctsv', han_minh_chung: null });

export function ngoaiKhoa(store, now) {
  const c = store.readJson('school-latest')?.ctsv, nowMs = now.getTime();
  const mine = Array.isArray(c?.mine) ? c.mine : null;
  const cua_toi = (mine ?? []).map(a => ({ ...hd(a), ua: a?.ua ?? null, trang_thai: UA[a?.ua] ?? 'khac' }))
    .sort((a, b) => String(b.bat_dau ?? '').localeCompare(String(a.bat_dau ?? '')));
  const mo = (Array.isArray(c?.open) ? c.open : []).map(hd).filter(a => (parseWhen(a.han_dk) ?? parseWhen(a.ket_thuc) ?? nowMs) >= nowMs)
    .sort((a, b) => String(a.bat_dau ?? '').localeCompare(String(b.bat_dau ?? '')));
  const d = c?.drl?.trang_thai === 'ok' ? c.drl : null;
  return { at: now.toISOString(), cua_toi, mo, co_du_lieu_cua_toi: mine !== null, loi_cua_toi: c?.mine_error ?? null,
    drl: d ? { diem: d.sv ?? null, diem_gv: d.gv ?? null, toi_da: d.toi_da ?? 100, chi_tiet: (d.muc ?? []).map(m => ({ ten: m.ten, diem: m.diem, toi_da: m.toi_da })), luc: d.luc ?? null } : null };
}

// Máy chủ gọi (store, now, core, { settings }); hàm không cần settings thì bỏ qua đối số cuối.
export const PHONE_DATA = Object.freeze({ '/api/phone/today': today, '/api/phone/classes': (s, n, c, ctx) => classes(s, n, c, 7, ctx),
  '/api/phone/focus': focus, '/api/phone/fitness': fitness, '/api/phone/lock': lockLevel, '/api/phone/ngoai-khoa': ngoaiKhoa });
