// Dậy (Discipline Alarm): khung ngủ theo ngày, nhiệm vụ ngẫu nhiên + nhảy 1 phút, "đã chứng minh dậy".
// Khoá đêm GIỮ tới khi chứng minh: tín hiệu chỉ ghi vào data/locks-pending/ (không bao giờ data/locks/ trước đổi ca).
import { mkdirSync, writeFileSync, renameSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt } from 'node:crypto';
import { DEFAULT_DATA_DIR } from './store.mjs';
import { inNight } from './settings.mjs';

export const PATHS = Object.freeze({ state: '/api/phone/wake', task: '/api/phone/wake/task', verify: '/api/phone/wake/verify', jump: '/api/phone/wake/jump',
  alarms: '/api/phone/wake/alarms', alarmsMay: '/api/wake/alarms' });
// Báo thức (Discipline Alarm, kiểu Samsung Clock): mỗi cái = giờ dậy tối đa của ngày nó áp. Không snooze. Bản publish: ≥ SAFE_MIN_H giờ ngủ.
// lap.thu theo ISO: 1 = T2 … 7 = CN (khuôn v2 cũ `thu` 0 = CN … 6 = T7 được chuyển tự động).
export const ALARM_MAX = 10, SAFE_MIN_H = 4;
export const HEN_SOM_TRUOC = '07:00', HEN_SOM_TOI_DA = '06:30';
// hen_som = "Khi có lịch hẹn trước 7h sáng" (SPEC gọi hen_truoc_7h; nhận cả tên đó khi gửi lên).
export const LAP = Object.freeze(['thu', 'mot_lan', 'hang_ngay', 'hen_som']);
export const AM_NGUON = Object.freeze(['may', 'tep', 'tat']);
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/, ID_RE = /^[A-Za-z0-9_-]{1,40}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Máy chủ không nhận / không lưu URI tệp âm: URI chỉ nằm ở điện thoại.
const AM_MAC_DINH = Object.freeze({ ten: 'Homecoming', nguon: 'may', bat: true });
export const MAC_DINH_BAO_THUC = Object.freeze([
  { id: 'mac-dinh-cuoi-tuan', gio: '08:00', ten: 'Cuối tuần', bat: true, am: AM_MAC_DINH, lap: { kieu: 'thu', thu: [6, 7] } },
  { id: 'mac-dinh-ngay-thuong', gio: '07:00', ten: 'Ngày thường', bat: true, am: AM_MAC_DINH, lap: { kieu: 'thu', thu: [1, 2, 3, 4, 5] } },
  { id: 'mac-dinh-hen-som', gio: '06:00', ten: 'Có lịch trước 7h', bat: true, am: AM_MAC_DINH, lap: { kieu: 'hen_som' } },
]);
const isoWd = day => { const d = at(day, '12:00').getUTCDay(); return d === 0 ? 7 : d; };

/** Một mục báo thức (khuôn mới hoặc v2) → khuôn mới, hoặc { loi }. */
export function normAlarm(a, i = 0) {
  if (!a || typeof a !== 'object') return { loi: `mốc ${i + 1}: sai khuôn` };
  if (!HM_RE.test(a.gio ?? '') || a.gio >= MORNING_END) return { loi: `mốc ${i + 1}: giờ HH:MM trước ${MORNING_END}` };
  if (typeof a.bat !== 'boolean') return { loi: `mốc ${i + 1}: bat phải là true / false` };
  let lap;
  if (a.lap === undefined && Array.isArray(a.thu)) {
    // Khuôn v2: thu 0 = CN … 6 = T7.
    if (!a.thu.length || !a.thu.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return { loi: `mốc ${i + 1}: thu (khuôn cũ) là 0 (CN) – 6 (T7)` };
    lap = { kieu: 'thu', thu: [...new Set(a.thu.map(d => (d === 0 ? 7 : d)))].sort() };
  } else {
    const k = a.lap?.kieu === 'hen_truoc_7h' ? 'hen_som' : a.lap?.kieu;
    if (!LAP.includes(k)) return { loi: `mốc ${i + 1}: lap.kieu phải là ${LAP.join(' | ')}` };
    if (k === 'thu') {
      const t = a.lap.thu;
      if (!Array.isArray(t) || !t.length || !t.every(d => Number.isInteger(d) && d >= 1 && d <= 7)) return { loi: `mốc ${i + 1}: lap.thu là các số 1 (T2) – 7 (CN)` };
      lap = { kieu: 'thu', thu: [...new Set(t)].sort() };
    } else if (k === 'mot_lan') {
      if (!DATE_RE.test(a.lap.ngay ?? '')) return { loi: `mốc ${i + 1}: lap.ngay YYYY-MM-DD` };
      lap = { kieu: 'mot_lan', ngay: a.lap.ngay };
    } else lap = { kieu: k };
    if (k === 'hen_som' && a.gio > HEN_SOM_TOI_DA) return { loi: `mốc ${i + 1}: báo thức "khi có lịch trước 7h" không muộn hơn ${HEN_SOM_TOI_DA}`, ma: 'hen_som_qua_0630' };
  }
  const id = a.id === undefined ? `bt-${i + 1}` : String(a.id);
  if (!ID_RE.test(id)) return { loi: `mốc ${i + 1}: id 1–40 ký tự chữ / số / - _` };
  const am = a.am && typeof a.am === 'object' ? a.am : {};
  if (am.nguon !== undefined && !AM_NGUON.includes(am.nguon)) return { loi: `mốc ${i + 1}: am.nguon phải là ${AM_NGUON.join(' | ')}` };
  if (am.bat !== undefined && typeof am.bat !== 'boolean') return { loi: `mốc ${i + 1}: am.bat true / false` };
  const nguon = am.nguon ?? AM_MAC_DINH.nguon;
  return { id, gio: a.gio, ten: String(a.ten ?? '').trim().slice(0, 60), bat: a.bat, lap,
    am: { ten: String(am.ten ?? AM_MAC_DINH.ten).trim().slice(0, 80) || AM_MAC_DINH.ten, nguon, bat: nguon === 'tat' ? false : am.bat ?? true } };
}
const normList = list => (Array.isArray(list) ? list.map((a, i) => normAlarm(a, i)).filter(x => !x.loi) : []);

/** Báo thức áp cho sáng `date`: cái đang bật, nhiều cái lấy giờ sớm nhất. henSom = ngày có lịch ĐÃ XÁC MINH bắt đầu trước 07:00. */
export function pickAlarm(date, alarms = [], { henSom = false } = {}) {
  const ok = a => a.bat && (a.lap.kieu === 'hang_ngay' || (a.lap.kieu === 'thu' && a.lap.thu.includes(isoWd(date)))
    || (a.lap.kieu === 'mot_lan' && a.lap.ngay === date) || (a.lap.kieu === 'hen_som' && henSom));
  return normList(alarms).filter(ok).sort((a, b) => a.gio.localeCompare(b.gio))[0] ?? null;
}
const henSomOf = morning => (morning ?? []).some(e => e?.xac_minh !== false && /^\d\d:\d\d$/.test(e?.start ?? '') && e.start < HEN_SOM_TRUOC);
export const MIN_SLEEP_H = 5;
export const EARLY_SHIFT = '06:45';
export const MORNING_END = '12:00';
export const NIGHT_END = '06:00'; // khung đêm của chủ: giờ ngủ → 06:00; trong khung chỉ đổi báo thức SỚM hơn
const TASK_TTL_MS = 10 * 60e3, MAX_TRIES = 3, PROOF_PAIR_MS = 30 * 60e3;
export const JUMP_MIN_S = 55, JUMP_MAX_GAP_S = 3;
const OBJ_MIN_CONF = 0.6;

// Đáp án câu "trường thành viên". Chỉ mục `ok: true` vào bộ ngẫu nhiên; MI là khoa nhưng chủ giữ câu hỏi; tên MIL do chủ xác nhận.
export const UNITS = Object.freeze({
  IT: { ok: true, name: 'Trường Công nghệ Thông tin và Truyền thông', src: 'giaoduc.net.vn/truong-dai-hoc-bach-khoa-ha-noi-thanh-lap-3-truong-thanh-vien-post221730.gd' },
  EE: { ok: true, name: 'Trường Điện - Điện tử', src: 'giaoduc.net.vn/truong-dai-hoc-bach-khoa-ha-noi-thanh-lap-3-truong-thanh-vien-post221730.gd' },
  // MI không thuộc "trường" nào: là khoa trực thuộc ĐHBK (ts.hust.edu.vn: ngành MI1 "Đơn vị quản lý Khoa Toán - Tin").
  MI: { ok: true, name: 'Khoa Toán - Tin', src: 'ts.hust.edu.vn/training-cate/nganh-dao-tao-dai-hoc' },
  PE: { ok: true, name: 'Khoa Giáo dục Thể chất', src: 'vjol.info.vn/tckhthethao (bài của giảng viên ĐHBK: "khoa Giáo dục thể chất" ĐHBKHN)' },
  MIL: { ok: true, name: 'Khoa Giáo dục Quốc phòng và An ninh', src: 'chủ xác nhận 27/11/2026 (đang học tại đơn vị)' },
});

// Nhãn PHẢI có trong 446 nhãn của mô hình ML Kit đóng gói sẵn (image-labeling 17.0.9, tệp 0-labels-en.txt trong mô hình):
// "Bottle", "Toothbrush", "Book", "Door", "Keyboard", "Backpack" KHÔNG có nên không dùng được. Vật nhỏ, ngoài giường, phòng KTX/nhà nào cũng có.
export const OBJECTS = Object.freeze([
  { labels: ['Cup'], vi: 'cái cốc / ly' }, { labels: ['Shoe', 'Sneakers'], vi: 'đôi giày' }, { labels: ['Sink'], vi: 'bồn rửa (lavabo)' },
  { labels: ['Helmet'], vi: 'mũ bảo hiểm' }, { labels: ['Bag', 'Handbag'], vi: 'cái balo / túi' }, { labels: ['Jacket', 'Outerwear'], vi: 'áo khoác' },
  { labels: ['Umbrella'], vi: 'cái ô' }, { labels: ['Chair'], vi: 'cái ghế' },
]);

const pad = n => String(n).padStart(2, '0');
const hm2m = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const m2hm = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const at = (day, hm) => new Date(`${day}T${hm}:00+07:00`);
export function isoVN(d) {
  const t = new Date(d.getTime() + 7 * 3600e3);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}+07:00`;
}
export const dayVN = d => isoVN(d).slice(0, 10);
const addDay = (day, n) => dayVN(new Date(at(day, '12:00').getTime() + n * 86400e3));
const weekdayVN = day => at(day, '12:00').getUTCDay(); // 0 = CN

// Giờ đi ngủ của tối `eve` = sớm nhất giữa cài đặt và giờ khoá đêm thật (khung tạm 21:30 lấy từ settings.inNight, không chép hằng số).
export function bedtimeOf(eve, settingHm = '22:00') {
  for (let m = 18 * 60; m < 24 * 60; m += 5) {
    if (inNight(at(eve, m2hm(m)))) return m < hm2m(settingHm) ? m2hm(m) : settingHm;
  }
  return settingHm;
}

/** Khung ngủ cho sáng ngày `date` (YYYY-MM-DD, GMT+7). `morning` = buổi/lịch sáng đó [{start:'HH:MM', kind, title}]. */
export function wakeWindow(date, { bedHm = '22:00', morning = [], alarm = null } = {}) {
  const eve = addDay(date, -1), bed = bedtimeOf(eve, bedHm);
  const am = morning.filter(e => /^\d\d:\d\d$/.test(e?.start ?? '') && e.start < MORNING_END).sort((a, b) => a.start.localeCompare(b.start));
  const first = am[0] ?? null, wd = weekdayVN(date), weekend = wd === 0 || wd === 6;
  // Đi tắt: lịch sáng KHÔNG phải ca 6:45 (vd 8:25) tính như ngày thường 7 giờ, kể cả T7/CN — đặc tả chưa nói (QUESTIONS.md).
  const [maxH, why] = first && first.start <= EARLY_SHIFT ? [6, 'ca_sang_645'] : first ? [weekend ? 8 : 7, 'co_lich_sang']
    : weekend ? [8, 'cuoi_tuan_khong_lich_sang'] : [7, 'ngay_thuong_khong_hoc_sang'];
  const bedAt = at(eve, bed);
  // Chủ chốt 28/11 ~06:45: "tối đa 6/7/8 giờ" và "tối thiểu 5 giờ" là MỐC GIỜ TRÊN ĐỒNG HỒ (06:00/07:00/08:00, sớm nhất 05:00),
  // KHÔNG phải số tiếng tính từ giờ ngủ. Sửa khẩn: chỉ đổi cách quy ra mốc; tên trường max_hours/min_hours giữ để app không vỡ.
  let minAt = at(date, `${pad(MIN_SLEEP_H)}:00`), maxAt = at(date, `${pad(maxH)}:00`);
  // Lịch sáng không phải ca 6:45: dậy chậm nhất = trước buổi đầu 1 tiếng, không muộn hơn mốc của ngày (chủ 28/11 ~07:40).
  if (why === 'co_lich_sang') { const truoc = new Date(at(date, first.start).getTime() - 3600e3); if (truoc < maxAt) maxAt = truoc; }
  // Báo thức người dùng đặt = giờ dậy tối đa (khung 6/7/8 giờ chỉ là gợi ý khi chưa đặt). Rào "không nới trong đêm" nằm ở openWake.
  let bt = null;
  if (alarm && HM_RE.test(alarm)) {
    const a = at(date, alarm);
    if (a.getTime() > bedAt.getTime()) {
      bt = { gio: alarm, kep: false };
      maxAt = a;
      if (a < minAt) minAt = a;
    }
  }
  return { date, bedtime: isoVN(bedAt), min_wake: isoVN(minAt), max_wake: isoVN(maxAt), max_hours: maxH, min_hours: MIN_SLEEP_H,
    ly_do: why, lich_sang_dau: first ? { start: first.start, kind: first.kind ?? null, title: String(first.title ?? '').slice(0, 120) } : null, bao_thuc: bt };
}

/** Giờ báo thức áp cho `date` (không xét loại hen_truoc_7h); giữ cho bên gọi cũ. */
export function alarmFor(date, alarms = [], opt = {}) { return pickAlarm(date, alarms, opt)?.gio ?? null; }

/**
 * Kiểm danh sách báo thức (khuôn + mức ngủ an toàn bản publish). win(date) = khung gợi ý của sáng `date`.
 * Bản publish: sớm hơn giờ ngủ + SAFE_MIN_H → som_hon_khung_an_toan. Rào khung đêm (chỉ cho sớm hơn) ở openWake.setAlarms.
 */
export async function checkAlarms(list, { win, today, priv }) {
  if (!Array.isArray(list) || list.length > ALARM_MAX) return [400, { error: `bao_thuc phải là danh sách tối đa ${ALARM_MAX} mốc` }];
  const out = [], ids = new Set();
  for (const [i, a] of list.entries()) {
    const x = normAlarm(a, i);
    if (x.loi) return [400, { error: x.ma ?? 'sai_khuon', ly_do: x.loi }];
    if (ids.has(x.id)) return [400, { error: 'trung_id', ly_do: `id ${x.id} trùng` }];
    ids.add(x.id);
    // Bản publish: ngày gần nhất mốc này áp (loại "lịch trước 7h" xét ngày mai) phải còn ≥ SAFE_MIN_H giờ ngủ.
    if (x.bat && !priv) {
      const days = x.lap.kieu === 'mot_lan' ? [x.lap.ngay] : x.lap.kieu === 'thu'
        ? x.lap.thu.map(d => { let date = today; for (let k = 0; k < 7 && isoWd(date) !== d; k++) date = addDay(date, 1); return date; })
        : [addDay(today, 1)];
      for (const date of days) {
        const w = await win(date);
        if (at(date, x.gio).getTime() < Date.parse(w.bedtime) + SAFE_MIN_H * 3600e3) return [409, { error: 'som_hon_khung_an_toan', moc: i + 1, gio: x.gio, toi_thieu_ngu_gio: SAFE_MIN_H }];
      }
    }
    out.push({ ...x, kep: false });
  }
  return [200, out];
}

/** Giai đoạn tại `now`: 'chua_ngu' (trước giờ đi ngủ) | 'ngu' (chưa tới tối thiểu) | 'mo_som' (được mở sớm) | 'goi_day' (quá tối đa: chuông to) | 'xong'. */
export function phase(win, now, done) {
  if (done) return 'xong';
  const t = now.getTime();
  // Sau 12:00 khung đã là của sáng mai; trước giờ đi ngủ mà trả 'ngu' thì ban ngày báo "Đang ngủ".
  if (t < Date.parse(win.bedtime)) return 'chua_ngu';
  if (t < Date.parse(win.min_wake)) return 'ngu';
  // Đúng mốc tối đa vẫn im lặng; chỉ QUÁ mốc mới leo thang (chủ 28/11: 06:00 = max T7 không được kêu).
  return t <= Date.parse(win.max_wake) ? 'mo_som' : 'goi_day';
}

/** Luật chuông duy nhất: gọi dậy và giữ khoá IM LẶNG; chuông to chỉ khi đã quá max_wake mà chưa chứng minh dậy,
 *  một lần leo thang mỗi ngày (chuong_id để app không lặp). Khoá / thông báo không tự phát âm thanh. */
export function bell(win, now, done) {
  const p = phase(win, now, done);
  return p === 'goi_day' ? { chuong: 'to', chuong_id: `${win.date}|qua_max` } : { chuong: 'im_lang', chuong_id: null };
}

const norm = s => String(s ?? '').normalize('NFC').toLowerCase().replace(/[\u2010-\u2015\-]/g, '-').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim();
export const sameName = (a, b) => norm(a) !== '' && norm(a) === norm(b);

export function makeTask(kind, rnd = randomInt) {
  switch (kind) {
    case 'toan': {
      const a = rnd(12, 50), b = rnd(3, 10), c = rnd(10, 100);
      return { kind, prompt: `${a} × ${b} + ${c} = ?`, expect: String(a * b + c) };
    }
    case 'vat': { const o = OBJECTS[rnd(0, OBJECTS.length)]; return { kind, prompt: `Chụp ${o.vi} bằng camera`, expect: o.labels }; }
    case 'truong': {
      const codes = Object.keys(UNITS).filter(k => UNITS[k].ok), k = codes[rnd(0, codes.length)];
      return { kind, prompt: `Học phần mã ${k} thuộc trường / khoa nào của ĐHBK Hà Nội? (tên đầy đủ)`, expect: UNITS[k].name, code: k };
    }
    case 'mssv': return { kind, prompt: 'Nhập MSSV của bạn', expect: null };
    default: throw new Error('loai nhiem vu');
  }
}

function checkAnswer(task, answer, mssvCheck) {
  switch (task.kind) {
    case 'toan': return Promise.resolve(String(answer ?? '').trim() === task.expect);
    case 'truong': return Promise.resolve(sameName(answer, task.expect));
    case 'vat': {
      // expect là mảng nhãn chấp nhận (nhiệm vụ cũ trong state.json có thể còn chuỗi).
      const labels = Array.isArray(answer?.labels) ? answer.labels : [], ok = [].concat(task.expect).map(x => String(x).toLowerCase());
      return Promise.resolve(labels.some(l => ok.includes(String(l?.label ?? '').toLowerCase()) && Number(l?.conf) >= OBJ_MIN_CONF));
    }
    case 'mssv': {
      const s = String(answer ?? '').trim();
      return /^\d{6,12}$/.test(s) ? mssvCheck(s).then(Boolean, () => false) : Promise.resolve(false);
    }
  }
  return Promise.resolve(false);
}

// Mặc định: so MSSV với mục Credential Manager "uc-mssv" (DPAPI của Windows). Giá trị chỉ nằm trong bộ nhớ lúc so, không log.
export function credMssv({ target = 'uc-mssv' } = {}) {
  let helper = null;
  const h = async () => (helper ??= (await import('./school-cred.mjs')).runHelper);
  return {
    async available() { try { const [r] = await (await h())([{ op: 'exists', target }]); return !!r?.found; } catch { return false; } },
    async check(s) {
      const [r] = await (await h())([{ op: 'read', target }]);
      if (!r?.found) return false;
      const v = Buffer.from(r.secret64 || '', 'base64').toString('utf8').trim();
      return v.length > 0 && v === s;
    },
  };
}

export function guardPendingDir(dir, dataDir) {
  const d = resolve(dir), real = resolve(dataDir, 'locks');
  if (d === real || d.startsWith(real + sep)) throw new Error('khong ghi data/locks truoc doi ca');
  return d;
}

function writeAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try { writeFileSync(tmp, JSON.stringify(value), { encoding: 'utf8', flag: 'wx' }); renameSync(tmp, file); }
  catch (e) { try { rmSync(tmp, { force: true }); } catch {} throw e; }
}

export function wakeSignal(win, proof, now) {
  return { date: win.date, at: isoVN(now), min_wake: win.min_wake.slice(11, 16), max_wake: win.max_wake.slice(11, 16),
    hold_until_proof: true, proof: !!proof.done, proof_at: proof.at ?? null };
}

/**
 * deps: dataDir, pendingDir, now(), bedHm(), morningEvents(day) -> [{start,kind,title}], mssv {available(), check(s)}, rnd.
 * Trả { wakeWindow, newTask, verify, jump, proofDone, state, writeSignal }.
 */
// Cờ bản riêng tạm = có ui/assets-private/ (thư mục .gitignore loại khỏi bản publish). Thay bằng cờ thật khi SPEC định nghĩa cờ bản riêng.
export const PRIVATE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'assets-private');
export const isPrivateBuild = (dir = PRIVATE_DIR) => existsSync(dir);

export function openWake({ dataDir = process.env.UC_DATA_DIR || DEFAULT_DATA_DIR, pendingDir, now = () => new Date(),
  bedHm = () => '22:00', morningEvents = () => [], mssv = credMssv(), rnd = randomInt, banRieng = () => isPrivateBuild() } = {}) {
  const dir = join(dataDir, 'wake'), file = join(dir, 'state.json'), alarmFile = join(dir, 'alarms.json');
  // Chưa có tệp → 3 báo thức mặc định. Tệp v2 (thu 0 = CN) được đọc qua normAlarm, không mất mốc.
  const readAlarms = () => {
    if (!existsSync(alarmFile)) return MAC_DINH_BAO_THUC.map(a => structuredClone(a));
    try { const j = JSON.parse(readFileSync(alarmFile, 'utf8')); return normList(j?.bao_thuc); } catch { return MAC_DINH_BAO_THUC.map(a => structuredClone(a)); }
  };
  const pdir = guardPendingDir(pendingDir ?? join(dataDir, 'locks-pending'), dataDir);
  let st = null;
  const load = () => {
    if (st) return st;
    try { st = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null; } catch { st = null; }
    st = st && typeof st === 'object' ? st : {};
    st.tasks ??= {}; st.days ??= {};
    return st;
  };
  const save = () => {
    const s = load(), cut = now().getTime() - 3 * 86400e3;
    for (const [id, t] of Object.entries(s.tasks)) if (Date.parse(t.created) < cut) delete s.tasks[id];
    for (const d of Object.keys(s.days)) if (Date.parse(d + 'T00:00:00+07:00') < cut) delete s.days[d];
    mkdirSync(dir, { recursive: true }); writeAtomic(file, s);
  };
  const day = d => (load().days[d] ??= { task: null, jump: null });

  // Ngày "sáng" đang xét: trước 12:00 là sáng hôm nay; sau đó là sáng mai (đang chuẩn bị ngủ).
  const targetDay = (n = now()) => (isoVN(n).slice(11, 16) < MORNING_END ? dayVN(n) : addDay(dayVN(n), 1));

  const baseWindow = async date => wakeWindow(date, { bedHm: bedHm(addDay(date, -1)), morning: await morningEvents(date) });
  const readAlarmDoc = () => { try { return JSON.parse(readFileSync(alarmFile, 'utf8')) ?? {}; } catch { return {}; } };
  const winWith = async (date, list) => {
    const morning = await morningEvents(date), a = pickAlarm(date, list, { henSom: henSomOf(morning) });
    const w = wakeWindow(date, { bedHm: bedHm(addDay(date, -1)), morning, alarm: a?.gio ?? null });
    if (w.bao_thuc && a) Object.assign(w.bao_thuc, { id: a.id, ten: a.ten, am: a.am, lap: a.lap.kieu });
    return w;
  };
  // Đổi MUỘN hơn chỉ áp cho đêm bắt đầu SAU lúc đổi; đêm đã bắt đầu thì giữ mốc sớm hơn (cũ) → không đổi giữa chừng để nới khoá.
  async function windowOf(date) {
    const doc = readAlarmDoc(), w = await winWith(date, readAlarms());
    if (!Array.isArray(doc.truoc) || !doc.luc || Date.parse(w.bedtime) > Date.parse(doc.luc)) return w;
    const old = await winWith(date, doc.truoc);
    return Date.parse(old.max_wake) < Date.parse(w.max_wake) ? old : w;
  }
  // Khung đêm: từ giờ ngủ tối nay (22:00, sớm hơn nếu Ngủ sớm) tới NIGHT_END sáng.
  const inNightNow = (n = now()) => { const hm = isoVN(n).slice(11, 16), d = dayVN(n); return hm < NIGHT_END || hm >= bedHm(d); };

  // Trả kèm `thu` khuôn cũ (0 = CN … 6 = T7) cho bên đọc cũ; mot_lan đã qua giờ thì hiện bat:false (không ghi tệp).
  const outAlarm = a => {
    const thu = a.lap.kieu === 'thu' ? a.lap.thu.map(d => d % 7) : a.lap.kieu === 'hang_ngay' ? [0, 1, 2, 3, 4, 5, 6]
      : a.lap.kieu === 'mot_lan' ? [weekdayVN(a.lap.ngay)] : [];
    const qua = a.lap.kieu === 'mot_lan' && now().getTime() > at(a.lap.ngay, a.gio).getTime();
    return { ...a, bat: qua ? false : a.bat, thu };
  };
  async function alarms() {
    return [200, { v: 3, bao_thuc: readAlarms().map(outAlarm), mac_dinh: !existsSync(alarmFile), ban_rieng: !!banRieng(), toi_da_moc: ALARM_MAX,
      an_toan_ngu_gio: banRieng() ? null : SAFE_MIN_H, hen_som_toi_da: HEN_SOM_TOI_DA, quy_uoc_thu: 'lap.thu: 1 = T2 … 7 = CN; thu (cũ): 0 = CN … 6 = T7' }];
  }
  async function setAlarms(body) {
    const [c, r] = await checkAlarms(body?.bao_thuc, { win: baseWindow, today: dayVN(now()), priv: !!banRieng() });
    if (c !== 200) return [c, r];
    const moi = r.map(({ kep, ...x }) => x), cu = readAlarms();
    if (inNightNow()) {
      const d0 = targetDay();
      for (let k = 0; k < 7; k++) {
        const d = addDay(d0, k), a = await windowOf(d), b = await winWith(d, moi);
        if (Date.parse(b.max_wake) > Date.parse(a.max_wake))
          return [409, { error: 'trong_khung_dem_chi_som_hon', ngay: d, hien_tai: a.max_wake.slice(11, 16), muon: b.max_wake.slice(11, 16),
            ly_do: `Trong khung đêm (tới ${NIGHT_END}) chỉ được đặt sớm hơn; đặt muộn hơn sau ${NIGHT_END}, áp từ đêm sau.` }];
      }
    }
    // Muộn hơn (ngoài khung đêm): chỉ áp từ đêm bắt đầu sau lúc đổi → báo `ap_dung_tu` = giờ ngủ tối nay.
    let muon = false;
    for (let k = 0; k < 7 && !muon; k++) {
      const d = addDay(targetDay(), k);
      if (Date.parse((await winWith(d, moi)).max_wake) > Date.parse((await windowOf(d)).max_wake)) muon = true;
    }
    mkdirSync(dir, { recursive: true });
    writeAtomic(alarmFile, { v: 3, bao_thuc: moi, truoc: cu, luc: isoVN(now()) });
    writeSignal().catch(() => {});
    const toi = dayVN(now());
    return [200, { ok: true, bao_thuc: moi.map(outAlarm), ban_rieng: !!banRieng(), ...(muon ? { ap_dung_tu: isoVN(at(toi, bedHm(toi))) } : {}) }];
  }

  function proofDone(date) {
    const d = load().days[date];
    if (!d?.task || !d?.jump) return { done: false, at: null, task: !!d?.task, jump: !!d?.jump };
    const a = Date.parse(d.task.at), b = Date.parse(d.jump.at);
    if (Math.abs(a - b) > PROOF_PAIR_MS) return { done: false, at: null, task: true, jump: true, ly_do: 'cach_nhau_qua_30_phut' };
    return { done: true, at: isoVN(new Date(Math.max(a, b))), task: true, jump: true };
  }

  async function guard(date) {
    const win = await windowOf(date), n = now();
    if (n.getTime() < Date.parse(win.min_wake)) return [409, { error: 'chua_toi_gio_toi_thieu', min_wake: win.min_wake }];
    if (date !== dayVN(n)) return [409, { error: 'khong_phai_buoi_sang' }];
    return null;
  }

  async function newTask() {
    const n = now(), date = targetDay(n), g = await guard(date);
    if (g) return g;
    if (proofDone(date).done) return [409, { error: 'da_chung_minh' }];
    const kinds = ['toan', 'vat'];
    if (banRieng()) kinds.push('truong');
    if (await mssv.available()) kinds.push('mssv');
    const t = makeTask(kinds[rnd(0, kinds.length)], rnd);
    const id = randomBytes(9).toString('base64url');
    load().tasks[id] = { ...t, id, date, created: isoVN(n), expires: isoVN(new Date(n.getTime() + TASK_TTL_MS)), tries: 0, passed: null };
    save();
    return [200, { id, kind: t.kind, prompt: t.prompt, expires: load().tasks[id].expires, tries_left: MAX_TRIES }];
  }

  async function verify(taskId, answer) {
    const t = load().tasks[String(taskId ?? '')], n = now();
    if (!t) return [404, { ok: false, error: 'khong_co_nhiem_vu' }];
    if (t.passed) return [200, { ok: true, da_qua: true, proof: proofDone(t.date) }];
    if (n.getTime() > Date.parse(t.expires)) return [410, { ok: false, error: 'het_han' }];
    if (t.tries >= MAX_TRIES) return [429, { ok: false, error: 'het_luot' }];
    t.tries++;
    const ok = await checkAnswer(t, answer, s => mssv.check(s));
    if (ok) { t.passed = isoVN(n); day(t.date).task = { id: t.id, kind: t.kind, at: t.passed }; }
    save();
    if (ok) writeSignal(t.date).catch(() => {});
    return [200, { ok, tries_left: MAX_TRIES - t.tries, proof: proofDone(t.date) }];
  }

  // App đo chuyển động camera; máy chủ chỉ kiểm con số (không nhận ảnh).
  async function jump(body) {
    const n = now(), date = targetDay(n), g = await guard(date);
    if (g) return g;
    const s = Number(body?.seconds), gap = Number(body?.maxGapSec);
    if (!Number.isFinite(s) || !Number.isFinite(gap) || s < 0 || gap < 0 || s > 3600) return [400, { ok: false, error: 'khuon' }];
    if (s < JUMP_MIN_S || gap > JUMP_MAX_GAP_S) return [200, { ok: false, error: 'chua_du', can: { seconds: JUMP_MIN_S, maxGapSec: JUMP_MAX_GAP_S } }];
    day(date).jump = { at: isoVN(n), seconds: Math.round(s) };
    save();
    await writeSignal(date).catch(() => {});
    return [200, { ok: true, proof: proofDone(date) }];
  }

  async function state() {
    const n = now(), date = targetDay(n), win = await windowOf(date), proof = proofDone(date);
    const open = Object.values(load().tasks).find(t => t.date === date && !t.passed && Date.parse(t.expires) > n.getTime() && t.tries < MAX_TRIES);
    const bt = win.bao_thuc?.id ? { id: win.bao_thuc.id, ten: win.bao_thuc.ten, am: win.bao_thuc.am, gio: win.bao_thuc.gio } : null;
    return { at: isoVN(n), window: win, phase: phase(win, n, proof.done), ...bell(win, n, proof.done), bao_thuc_hom_nay: bt, proof,
      task: open ? { id: open.id, kind: open.kind, prompt: open.prompt, expires: open.expires, tries_left: MAX_TRIES - open.tries } : null };
  }

  async function writeSignal(date = targetDay()) {
    const win = await windowOf(date);
    mkdirSync(pdir, { recursive: true });
    writeAtomic(join(pdir, 'wake.json'), wakeSignal(win, proofDone(date), now()));
    return join(pdir, 'wake.json');
  }

  return { wakeWindow: windowOf, newTask, verify, jump, proofDone, state, writeSignal, targetDay, pendingDir: pdir, alarms, setAlarms };
}

// Lịch sáng: buổi qldt chỉ tính khi biết chắc tuần học (mốc eHUST) và tuần đó có buổi; chưa biết thì KHÔNG tính
// (bẫy 28/11: buổi MIL thứ Bảy đã hết đợt vẫn bị tính → chuông to 04:00). Thà dậy theo khung không lịch còn hơn đánh thức oan.
export function defaultMorning(store, { listEvents = null } = {}) {
  return async date => {
    const out = [];
    try {
      const { slots, weekSource, weekSet, weekNo } = await import('./phone-data.mjs');
      const L = store.readJson('school-latest');
      const ws = weekSource(L);
      const wd = (weekdayVN(date) + 6) % 7;
      if (ws.tuan_1) {
        const n = weekNo(date, ws.tuan_1);
        for (const s of slots(L?.tkb)) if (s.thu === wd && weekSet(s.tuan)?.(n)) out.push({ start: s.bat_dau, kind: 'hoc', title: s.mon, xac_minh: true });
      }
    } catch {}
    try {
      const le = listEvents ?? (await import('./events.mjs')).listEvents;
      const list = await le({ from: `${date}T00:00:00+07:00`, to: `${date}T${MORNING_END}:00+07:00` });
      for (const e of list ?? []) {
        if (e?.cancelled || typeof e?.start !== 'string') continue;
        if (e.source === 'truong' && e.kind === 'hoc') continue; // buổi TKB dựng theo thứ, chưa lọc tuần: đã xét ở trên
        const d = new Date(e.start);
        // Xác minh (cho báo thức "lịch trước 7h"): lịch thi có ngày thật, hoặc lịch có địa điểm; buổi chưa biết tuần thì không.
        const xm = e.tuan_xac_minh !== false && (e.kind === 'thi' || !!e.place?.name);
        if (!Number.isNaN(d.getTime()) && dayVN(d) === date) out.push({ start: isoVN(d).slice(11, 16), kind: e.kind ?? null, title: e.title ?? '', xac_minh: xm });
      }
    } catch {}
    return out;
  };
}

/** Đăng ký với server: trả route(req,res,ctx) -> true nếu đã xử lý. GET cả hai lối; POST lối máy cần allowWrite. */
export function register({ store, settings, dataDir, pendingDir, now, mssv, nguSom = null, signalEveryMs = 60e3 } = {}) {
  const w = openWake({ dataDir: dataDir ?? store?.dir, pendingDir, now, mssv,
    bedHm: eve => {
      let base = '22:00';
      try { base = settings?.get('gio-ngu')?.dem_ngu ?? '22:00'; } catch {}
      return nguSom ? nguSom.bedFor(eve, base) : base;
    },
    morningEvents: store ? defaultMorning(store) : () => [] });
  // Ghi ngay lúc khởi động: state có thể đã đổi khi máy chủ tắt (vd sửa tay), đừng để tín hiệu cũ tới nhịp đầu.
  if (signalEveryMs > 0) { w.writeSignal().catch(() => {}); setInterval(() => w.writeSignal().catch(() => {}), signalEveryMs).unref?.(); }
  const route = async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (!Object.values(PATHS).includes(p)) return false;
    if (p === PATHS.state) {
      if (req.method !== 'GET') { send(res, 405, { error: 'chi GET' }); return true; }
      send(res, 200, await w.state()); return true;
    }
    if (p === PATHS.alarmsMay && remote) { send(res, 404, { error: 'khong co api' }); return true; }
    if ((p === PATHS.alarms || p === PATHS.alarmsMay) && req.method === 'GET') { const [c, r] = await w.alarms(); send(res, c, r); return true; }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi POST' }); return true; }
    if (!remote) { const why = allowWrite(req); if (why) { send(res, 403, { error: why }); return true; } }
    let body = {};
    try { const raw = await readBody(req, 16384); body = raw ? JSON.parse(raw) : {}; }
    catch (e) { send(res, /qua lon/.test(e?.message) ? 413 : 400, { error: 'than JSON' }); return true; }
    const [c, r] = p === PATHS.task ? await w.newTask() : p === PATHS.verify ? await w.verify(body?.taskId, body?.answer)
      : p === PATHS.alarms || p === PATHS.alarmsMay ? await w.setAlarms(body) : await w.jump(body);
    send(res, c, r); return true;
  };
  route.wake = w;
  return route;
}
