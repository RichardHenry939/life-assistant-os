// Động cơ đúng giờ: sự kiện có địa điểm → mốc nhắc = giờ hẹn − thời gian đi (spam ntfy tới khi bắt đầu đi); khoá cứng laptop từ mốc nhắc − 15 phút.
// Cờ data/settings/punctual.json mặc định {enabled:false}: tắt thì không gọi bản đồ, không gửi tin, không khoá (đang khoá thì gỡ).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_DATA_DIR } from './store.mjs';
import { readTopic } from './ntfy-push.mjs';

const MIN = 60e3;
export const DEFAULTS = Object.freeze({
  enabled: false, lock_lead_min: 15, radius_m: 150, moving_window_min: 2, hold_max_min: 120,
  fallback_travel_min: 30, recompute_min: 30, recompute_window_h: 3, horizon_h: 168, lease_min: 3, mode: 'xe_may',
});
export const ALLOW = Object.freeze(['uc', 'moonlight', 'tailscale']);
const ONLINE_RE = /online|tr[ựu]c tuy[ếe]n|teams|zoom|meet/i;
const LOC_FRESH_MS = 10 * MIN;

export function readConfig(file = join(DEFAULT_DATA_DIR, 'settings', 'punctual.json')) {
  let j = {};
  try { j = JSON.parse(readFileSync(file, 'utf8')) ?? {}; } catch {}
  const c = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    if (k === 'enabled') c.enabled = j.enabled === true;
    else if (k === 'mode') c.mode = typeof j.mode === 'string' && j.mode ? j.mode : DEFAULTS.mode;
    else if (Number.isFinite(j[k]) && j[k] >= 0) c[k] = j[k];
  }
  return c;
}

export function hasPlace(place) {
  if (!place || typeof place !== 'object') return false;
  if (Number.isFinite(place.lat) && Number.isFinite(place.lng)) return true;
  const n = String(place.name ?? '').trim();
  return n.length > 0 && !ONLINE_RE.test(n);
}

const placeKey = p => (Number.isFinite(p?.lat) ? `${p.lat.toFixed(5)},${p.lng.toFixed(5)}` : String(p?.name ?? '').trim().toLowerCase());

/** Gom sự kiện có địa điểm, chưa huỷ, trong [now − giữ tối đa, now + horizon]. Buổi học/thi lấy từ classesFn. */
export function collectEvents({ events = [], classes = null, now, cfg = DEFAULTS }) {
  const nowMs = now.getTime(), lo = nowMs - (cfg.hold_max_min + 24 * 60) * MIN, hi = nowMs + cfg.horizon_h * 3600e3;
  const out = [], seen = new Set();
  const push = e => {
    const s = Date.parse(e.start);
    if (!Number.isFinite(s) || s < lo || s > hi || e.cancelled || e.tuan_xac_minh === false || !hasPlace(e.place)) return;
    const k = `${s}|${placeKey(e.place)}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ id: String(e.id), title: String(e.title ?? ''), start: e.start, end: e.end ?? null, place: e.place, kind: e.kind ?? 'hen' });
  };
  for (const e of events) push(e);
  for (const b of classes?.buoi ?? []) push({ id: `hoc:${b.mon}:${b.bat_dau}`, title: b.mon, start: b.bat_dau, end: b.ket_thuc, place: { name: b.phong ?? '' }, kind: 'hoc', tuan_xac_minh: b.tuan_xac_minh });
  for (const x of classes?.thi ?? []) push({ id: `thi:${x.code}:${x.start}`, title: `Thi ${x.code || x.name}`, start: x.start, end: x.end, place: { name: x.room ?? '' }, kind: 'thi' });
  return out.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

/** Các mốc (ms) của một sự kiện. Không có giờ kết thúc → giữ khoá tối đa hold_max_min sau giờ hẹn. */
export function plan({ start, end, travelS, cfg = DEFAULTS }) {
  const startMs = Date.parse(start);
  const remindAt = startMs - Math.max(0, travelS) * 1000;
  const endMs = Date.parse(end ?? '');
  return { startMs, remindAt, lockAt: remindAt - cfg.lock_lead_min * MIN,
    holdUntil: Number.isFinite(endMs) && endMs > startMs ? endMs : startMs + cfg.hold_max_min * MIN };
}

/**
 * Quyết định một phút cho một sự kiện. `atPlace`: true / false / null (không phán được → coi như không biết).
 * Sau giờ hẹn chỉ giữ khoá khi BIẾT chắc đang lệch chỗ (toạ độ tươi + atPlace === false); không biết thì tha.
 */
export function decide({ p, nowMs, moving, atPlace, locKnown, movedAt }) {
  if (nowMs >= p.holdUntil) return { phase: 'het', lock: false, spam: false };
  if (atPlace === true) return { phase: 'da_toi', lock: false, spam: false };
  if (nowMs < p.lockAt) return { phase: 'cho', lock: false, spam: false };
  const after = nowMs >= p.startMs;
  const deviates = locKnown && atPlace === false;
  if (after && !deviates) return { phase: 'toi_gio', lock: false, spam: false };
  if (moving) return { phase: 'tha_tam', lock: false, spam: false };
  const spam = nowMs >= p.remindAt && !movedAt;
  return { phase: after ? 'giu_khoa' : (nowMs >= p.remindAt ? 'nhac' : 'khoa_truoc'), lock: true, spam };
}

import * as HL from '../locks/hardlock.mjs';
export const HARDLOCK_DIR = join(DEFAULT_DATA_DIR, 'locks');
const isoVN = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 19) + '+07:00';

/** Lệnh cho locks/hardlock (định dạng do M09 giữ: {on, at, until, reason, allow}); until là hạn thuê ngắn, gia hạn mỗi phút. */
export function setHardLock({ until, reason, allow = ALLOW }, { dir = HARDLOCK_DIR, now = Date.now } = {}) {
  const u = typeof until === 'number' ? new Date(until) : new Date(until);
  return HL.setHardLock({ until: u, reason, allow }, { dir, now: new Date(now()) });
}
export function clearHardLock(reason, { dir = HARDLOCK_DIR, now = Date.now } = {}) {
  return HL.clearHardLock(reason, { dir, now: new Date(now()) });
}

const hm = ms => isoVN(ms).slice(11, 16);

/**
 * deps: listEvents(range), classes(now), travelSeconds(args), location {latest, isMoving, isAt}, send(msg), lock {set, clear}.
 * Thiếu phần nào thì chạy bằng phần còn lại (không vị trí → không tha tạm, sau giờ hẹn tự tha).
 */
export function createPunctual({ store, deps = {}, configFile, now = () => new Date(), log = () => {} }) {
  const { listEvents, classes, travelSeconds, location, send, lock } = deps;

  async function travelFor(ev, p0, cfg, st, nowMs, loc) {
    const key = `${ev.id}|${ev.start}|${placeKey(ev.place)}`;
    const c = st.travel[key];
    const lockAt = c ? Date.parse(ev.start) - c.s * 1000 - cfg.lock_lead_min * MIN : Infinity;
    // Đã vào khung khoá thì không tính lại: tránh dời cột mốc giữa chừng.
    // Tính ngay khi thấy lịch; tính lại theo giao thông chỉ khi còn ≤ recompute_window_h tới giờ hẹn (đỡ tốn lượt gọi bản đồ).
    if (c && (nowMs >= lockAt || nowMs < p0 - cfg.recompute_window_h * 3600e3 || nowMs - Date.parse(c.at) < cfg.recompute_min * MIN)) return c;
    let s = cfg.fallback_travel_min * 60, src = 'mac_dinh';
    if (travelSeconds) {
      try {
        const to = Number.isFinite(ev.place.lat) ? { lat: ev.place.lat, lng: ev.place.lng } : { name: ev.place.name };
        const from = loc && Number.isFinite(loc.lat) ? { lat: loc.lat, lng: loc.lng } : null;
        const r = await travelSeconds({ from, to, departAt: new Date(p0 - (c?.s ?? s) * 1000).toISOString(), mode: cfg.mode });
        if (Number.isFinite(r?.seconds) && r.seconds >= 0) { s = Math.round(r.seconds); src = r.src ?? 'khac'; }
      } catch (e) { log(`dung gio: tinh duong ${ev.id} loi ${e?.message}`); }
    }
    return (st.travel[key] = { s, src, at: new Date(nowMs).toISOString() });
  }

  async function send1(msg) {
    if (!send) return false;
    try { await send(msg); return true; } catch (e) { log(`dung gio: gui tin loi ${e?.message}`); return false; }
  }

  async function tick() {
    const cfg = readConfig(configFile);
    const t = now(), nowMs = t.getTime();
    const st = store.readJson('punctual-state') ?? {};
    st.travel ??= {}; st.moved ??= {}; st.sent ??= {}; st.plans = {};
    const save = () => store.writeJson('punctual-state', st);
    if (!cfg.enabled) {
      if (st.locked && lock) { await lock.clear('tat_co'); st.locked = false; save(); store.appendJsonl('punctual-log', { at: t.toISOString(), mo: 'tat_co' }); }
      return { status: 'tat' };
    }
    let evs = [];
    try { evs = listEvents ? await listEvents({ from: new Date(nowMs - 2 * 24 * 3600e3).toISOString(), to: new Date(nowMs + cfg.horizon_h * 3600e3).toISOString() }) : []; }
    catch (e) { log(`dung gio: doc lich loi ${e?.message}`); }
    let cl = null;
    try { cl = classes ? await classes(t) : null; } catch (e) { log(`dung gio: doc tkb loi ${e?.message}`); }
    const list = collectEvents({ events: evs ?? [], classes: cl, now: t, cfg });

    let loc = null, moving = false;
    try { loc = location?.latest ? await location.latest() : null; } catch {}
    const locKnown = !!loc && Number.isFinite(Date.parse(loc.at)) && nowMs - Date.parse(loc.at) <= LOC_FRESH_MS;
    try { moving = locKnown && location?.isMoving ? !!(await location.isMoving(cfg.moving_window_min)) : false; } catch {}

    const ds = [];
    for (const ev of list) {
      const p0 = Date.parse(ev.start);
      const tr = await travelFor(ev, p0, cfg, st, nowMs, loc);
      const p = plan({ start: ev.start, end: ev.end, travelS: tr.s, cfg });
      st.plans[`${ev.id}|${ev.start}`] = { id: ev.id, title: ev.title, kind: ev.kind, place: ev.place.name ?? null, start: ev.start,
        di_phut: Math.round(tr.s / 60), nguon: tr.src, nhac_luc: isoVN(p.remindAt), khoa_luc: isoVN(p.lockAt), at: tr.at };
      if (nowMs < p.lockAt || nowMs >= p.holdUntil) { ds.push({ ev, p, tr, d: { phase: nowMs < p.lockAt ? 'cho' : 'het', lock: false, spam: false } }); continue; }
      let atPlace = null;
      try { atPlace = locKnown && location?.isAt ? await location.isAt(ev.place, cfg.radius_m) : null; } catch {}
      if (typeof atPlace !== 'boolean') atPlace = null;
      const mk = `${ev.id}|${ev.start}`;
      if (moving && !st.moved[mk]) st.moved[mk] = t.toISOString();
      ds.push({ ev, p, tr, d: decide({ p, nowMs, moving, atPlace, locKnown, movedAt: st.moved[mk] ?? null }) });
    }

    let gui = 0;
    for (const { ev, p, tr, d } of ds) {
      const base = `${ev.id}|${ev.start}`;
      if (d.spam) {
        const k = `nhac|${base}|${Math.floor(nowMs / MIN)}`;
        if (!st.sent[k] && await send1({ title: `Đi ngay: ${ev.title}`, priority: 5, tags: ['rotating_light'],
          message: `Hẹn ${hm(p.startMs)} tại ${ev.place.name ?? 'điểm hẹn'} — đường ~${Math.round(tr.s / 60)} phút. Laptop khoá tới khi bạn lên đường.` })) { st.sent[k] = t.toISOString(); gui++; }
      } else if (d.phase === 'khoa_truoc' && !st.sent[`khoa|${base}`]) {
        if (await send1({ title: `Laptop khoá: ${ev.title}`, priority: 4, tags: ['lock'],
          message: `Hẹn ${hm(p.startMs)}, cần đi lúc ${hm(p.remindAt)}. Chuẩn bị đồ.` })) { st.sent[`khoa|${base}`] = t.toISOString(); gui++; }
      }
    }

    const want = ds.filter(x => x.d.lock);
    if (want.length && lock) {
      const lead = want[0], untilEv = Math.max(...want.map(x => x.p.holdUntil));
      // Hạn thuê ngắn: UC chết thì khoá tự hết sau vài phút, không trông vào lượt gỡ.
      await lock.set({ until: Math.min(untilEv, nowMs + cfg.lease_min * MIN), reason: `dung_gio:${lead.ev.id}`, allow: ALLOW });
      st.lock_until_event = isoVN(untilEv);
      if (!st.locked) store.appendJsonl('punctual-log', { at: t.toISOString(), khoa: lead.ev.id, phase: lead.d.phase });
      st.locked = true;
    } else if (st.locked && lock) {
      const why = ds.find(x => ['da_toi', 'toi_gio', 'tha_tam', 'het'].includes(x.d.phase) && nowMs >= x.p.lockAt);
      await lock.clear(why ? `${why.d.phase}:${why.ev.id}` : 'khong_con_lich');
      store.appendJsonl('punctual-log', { at: t.toISOString(), mo: why ? why.d.phase : 'khong_con_lich', id: why?.ev.id ?? null });
      st.locked = false;
      delete st.lock_until_event;
    }

    const keep = nowMs - 3 * 24 * 3600e3;
    for (const m of [st.travel, st.moved, st.sent]) for (const [k, v] of Object.entries(m)) if (Date.parse(v?.at ?? v) < keep) delete m[k];
    save();
    return { status: 'ok', su_kien: list.length, khoa: want.length > 0, gui,
      pha: ds.filter(x => x.d.phase !== 'cho' && x.d.phase !== 'het').map(x => ({ id: x.ev.id, pha: x.d.phase })) };
  }
  return { tick };
}

/** ntfy riêng: tin đúng giờ phải gửi lặp mỗi phút, còn ntfy-push chống trùng theo khoá nên không dùng hàng đợi của nó. */
export function makeNtfySender({ topicFile, fetch = globalThis.fetch }) {
  return async msg => {
    const ch = readTopic(topicFile);
    if (!ch) throw new Error('chua co kenh ntfy');
    const r = await fetch(ch.server, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ topic: ch.topic, ...msg }) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  };
}

async function tryImport(name) {
  try { return await import(new URL(`./${name}`, import.meta.url).href); } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND') return null;
    throw e;
  }
}

/** Server gọi một lần trong batHenGio: thêm việc 'dung_gio' mỗi phút. Mô-đun M06/M07/M10 chưa có thì bỏ phần đó. */
export async function register({ scheduler, store, core, log = () => {} }) {
  const [E, TR, L, PD] = await Promise.all(['events.mjs', 'travel.mjs', 'location.mjs', 'phone-data.mjs'].map(tryImport));
  const c = await core();
  const dir = join(store.dir, 'locks');
  const p = createPunctual({ store, log, configFile: join(store.dir, 'settings', 'punctual.json'), deps: {
    listEvents: E?.listEvents, travelSeconds: TR?.travelSeconds,
    location: L ? { latest: L.latest, isMoving: L.isMoving, isAt: L.isAt } : null,
    classes: PD ? now => PD.classes(store, now, c, 2) : null,
    send: makeNtfySender({ topicFile: join(store.dir, 'phone', 'ntfy.json') }),
    lock: { set: a => setHardLock(a, { dir }), clear: r => clearHardLock(r, { dir }) },
  } });
  scheduler.add('dung_gio', { everyMs: MIN, firstDelayMs: 90 * 1000, run: () => p.tick() });
  log(`hen gio: bat them dung_gio 1p (events ${E ? 'co' : 'chua'}, travel ${TR ? 'co' : 'chua'}, location ${L ? 'co' : 'chua'}; co enabled doc tu settings/punctual.json)`);
  return p;
}
