// Công tắc "Ngủ sớm": trạng thái ở data/ngu-som.json; bật thì giờ ngủ tối hôm đó = 21:00. Chỉ siết, không bao giờ nới lịch thường.
// Giờ hiện tại luôn là tham số; mọi giờ GMT+7.
import { join } from 'node:path';
import { nightDoc, writeLockSignals } from './locks-signal.mjs';
import { guardPendingDir } from './wake.mjs';
import { dayFrames } from './settings.mjs';

export const EARLY_HM = '21:00';
// Sau giờ ngủ thường thì tắt không mở được (khoá đêm thường đã tới giờ).
export const NORMAL_LOCK_HM = '22:00';
const MORNING_END = '12:00';
const FILE = 'ngu-som';

const pad = n => String(n).padStart(2, '0');
const vn = d => { const t = new Date(d.getTime() + 7 * 3600e3); return { day: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`, hm: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}` }; };
const addDay = (day, n) => vn(new Date(Date.parse(`${day}T12:00:00+07:00`) + n * 86400e3)).day;
const minHm = (a, b) => (a < b ? a : b);

/** Tối đang xét tại `now`: trước 12:00 là đêm của tối hôm qua (đang ngủ / vừa dậy), sau đó là tối nay. */
export const eveOf = now => { const { day, hm } = vn(now); return hm < MORNING_END ? addDay(day, -1) : day; };

/** Bật và chưa hết: cho tối đang xét hoặc tối nay (bật từ sáng). Tự hết 12:00 sáng hôm sau. */
// Tệp hỏng / sai kiểu → coi như tắt (lịch thường, không nới).
const valid = st => st?.bat === true && typeof st.ngay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(st.ngay);
export function isOn(st, now) { return valid(st) && st.ngay >= eveOf(now); }

// Đang trong đêm của tối đã bật (đã qua giờ ngủ thường hoặc đã sang sáng) → tắt không có tác dụng.
const tooLate = (st, now, baseHm) => { const { day, hm } = vn(now), eve = eveOf(now); return st.ngay === eve && (eve !== day || hm >= minHm(NORMAL_LOCK_HM, baseHm)); };

/** Giờ ngủ của tối `eve` sau khi xét công tắc; `baseHm` = giờ ngủ thường. Không bao giờ muộn hơn baseHm. */
export function bedFor(st, eve, baseHm) { return valid(st) && st.ngay === eve ? minHm(EARLY_HM, baseHm) : baseHm; }

/** Đổi công tắc lúc `now`. Trả [mã, trạng thái mới | lỗi]. `baseHm` = giờ ngủ thường của tối nay. */
export function toggle(st, on, now, baseHm = NORMAL_LOCK_HM) {
  const { day } = vn(now);
  // Bật trước 12:00 là cho tối nay (đêm đang ngủ dở không đổi).
  if (on) return [200, { bat: true, ngay: isOn(st, now) && tooLate(st, now, baseHm) ? st.ngay : day, luc: now.toISOString() }];
  if (!isOn(st, now)) return [200, { bat: false, ngay: st?.ngay ?? null, luc: now.toISOString() }];
  if (tooLate(st, now, baseHm)) return [409, { error: 'qua_gio_ngu_thuong', ghi_chu: 'Đã qua giờ ngủ thường: tắt không mở khoá.' }];
  return [200, { bat: false, ngay: st.ngay, luc: now.toISOString() }];
}

/** Quiet config (lõi time/quiet) có thêm đợt ngủ sớm cho tối đang bật. Đợt đầu khớp thắng nên đặt lên đầu. */
export function quietWithEarly(quiet, st) {
  if (!valid(st)) return quiet;
  const base = quiet.periods?.find(p => p.sleep !== undefined && p.evening && p.evening.from <= st.ngay && st.ngay <= p.evening.to)?.sleep ?? quiet.sleep;
  if (EARLY_HM >= base) return quiet;
  return { ...quiet, periods: [{ evening: { from: st.ngay, to: st.ngay }, sleep: EARLY_HM }, ...(quiet.periods ?? [])] };
}

/** Tín hiệu đêm của UC lúc `now`: lịch thường (quiet) + ngủ sớm nếu đang bật. Trạng thái hỏng / thiếu → lịch thường. */
export function nightSignal(now, quiet, st) {
  return nightDoc(now, isOn(st, now) ? quietWithEarly(quiet, st) : quiet);
}

/** Trạng thái để trả API. */
export function view(st, now, baseHm = NORMAL_LOCK_HM) {
  const on = isOn(st, now), toi = on ? st.ngay : vn(now).day;
  return { at: now.toISOString(), bat: on, toi, gio_ngu: on ? minHm(EARLY_HM, baseHm) : baseHm, gio_ngu_thuong: baseHm,
    tat_duoc: on ? !tooLate(st, now, baseHm) : null, het_luc: on ? `${addDay(st.ngay, 1)}T${MORNING_END}:00+07:00` : null };
}

export function openNguSom({ store, now = () => new Date(), baseHm = () => NORMAL_LOCK_HM } = {}) {
  const read = () => { try { return store?.readJson(FILE) ?? null; } catch { return null; } };
  return {
    state: read,
    view: () => view(read(), now(), baseHm()),
    bedFor: (eve, base) => bedFor(read(), eve, base),
    isOn: (t = now()) => isOn(read(), t),
    set(on) {
      const [c, r] = toggle(read(), on, now(), baseHm());
      if (c !== 200) return [c, { ...r, ...view(read(), now(), baseHm()) }];
      store.writeJson(FILE, r);
      return [200, { ok: true, ...view(r, now(), baseHm()) }];
    },
  };
}

export const PATHS = Object.freeze({ may: '/api/ngu-som', phone: '/api/phone/ngu-som' });

/** route(req,res,ctx) → true nếu đã xử lý. Lối máy: POST cần allowWrite; lối điện thoại: phone-gate đã kiểm mã. */
// Đi tắt: tín hiệu ghi vào data/locks-pending (như wake.json), chưa vào thư mục bộ khoá đang đọc — chờ chủ cho đổi ca.
export function register({ store, settings, now, pendingDir, signalEveryMs = 0 } = {}) {
  const base = () => { try { return settings?.get('gio-ngu')?.dem_ngu ?? NORMAL_LOCK_HM; } catch { return NORMAL_LOCK_HM; } };
  const N = openNguSom({ store, now, baseHm: base });
  const pdir = store?.dir ? guardPendingDir(pendingDir ?? join(store.dir, 'locks-pending'), store.dir) : null;
  const quiet = () => { try { return settings ? dayFrames(settings).quiet : { sleep: NORMAL_LOCK_HM, wake: '06:00', periods: [] }; } catch { return { sleep: NORMAL_LOCK_HM, wake: '06:00', periods: [] }; } };
  const writeSignal = () => { if (!pdir) return null; writeLockSignals(pdir, { night: nightSignal((now ?? (() => new Date()))(), quiet(), N.state()) }); return join(pdir, 'night.json'); };
  if (signalEveryMs > 0) setInterval(() => { try { writeSignal(); } catch {} }, signalEveryMs).unref?.();
  const route = async function route(req, res, { remote, send, readBody, allowWrite }) {
    const p = (req.url || '/').split('?')[0];
    if (p !== PATHS.may && p !== PATHS.phone) return false;
    if (remote && p === PATHS.may) { send(res, 404, { error: 'khong co api' }); return true; }
    if (req.method === 'GET' || req.method === 'HEAD') { send(res, 200, N.view()); return true; }
    if (req.method !== 'POST') { send(res, 405, { error: 'chi GET / POST' }); return true; }
    if (!remote) { const why = allowWrite(req); if (why) { send(res, 403, { error: why }); return true; } }
    let body;
    try { body = JSON.parse((await readBody(req, 1024)) || '{}'); } catch { send(res, 400, { error: 'than JSON' }); return true; }
    if (typeof body?.bat !== 'boolean') { send(res, 400, { error: 'can {bat: true|false}' }); return true; }
    const [c, r] = N.set(body.bat);
    if (c === 200) { try { writeSignal(); } catch {} }
    send(res, c, r); return true;
  };
  route.nguSom = N;
  route.writeSignal = writeSignal;
  return route;
}
