// Kho lịch cá nhân data/events.json + buổi học / thi từ nguồn trường (chỉ đọc, gộp vào cùng danh sách). API /api/events chỉ cho 127.0.0.1.
// Huỷ buổi trường = ghi bản sao có `cancelled` vào events.json (cùng id), không ghi gì lên trang trường.
import { randomBytes } from 'node:crypto';
import { openStore } from './store.mjs';
import * as PD from './phone-data.mjs';
import * as C from './events-classify.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FILE = 'events', LOGF = 'events-log', OVF = 'lich-overrides', DAY = 86400e3;
let CORE = null, O = null;
try { CORE = await PD.loadCore(); } catch { /* chưa build ui/lib → bỏ phần nguồn trường */ }
try { O = await import(pathToFileURL(join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'ui', 'lib', 'overrides', 'index.js')).href); } catch {}
const cfg = { store: null, now: () => new Date() };

/** Đổi kho / đồng hồ (test, hoặc server dùng chung kho). */
export function configure({ store, now } = {}) {
  if (store) cfg.store = store;
  if (now) cfg.now = now;
}
const st = () => (cfg.store ??= openStore());
const toMs = x => (x == null ? null : typeof x === 'number' ? x : x instanceof Date ? x.getTime() : Date.parse(x));
const isoVN = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 19) + '+07:00';

function readAll() {
  try { const v = st().readJson(FILE); return Array.isArray(v) ? v : []; } catch { return []; }
}
const writeAll = a => st().writeJson(FILE, a);
const audit = r => { try { st().appendJsonl(LOGF, { at: cfg.now().toISOString(), ...r }); } catch {} };

function schoolEvents(now, toMsV) {
  if (!CORE) return [];
  const days = Math.min(120, Math.max(1, Math.ceil((toMsV - now.getTime()) / DAY) + 1));
  let c; try { c = PD.classes(st(), now, CORE, days); } catch { return []; }
  const out = [];
  const ov = readOverrides();
  for (const b of c.buoi) {
    const ev = { id: `truong:hoc:${b.mon}:${b.bat_dau}`, title: `${b.mon} (${b.loai})`, start: b.bat_dau, end: b.ket_thuc,
      ...(b.phong ? { place: { name: b.phong } } : {}), kind: 'hoc', source: 'truong', tuan_xac_minh: b.tuan_xac_minh !== false };
    out.push(ov.length && O ? withOverride(ev, b, ov) : ev);
  }
  for (const e of c.thi) out.push({ id: `truong:thi:${e.code || e.name}:${e.start}`, title: `Thi ${e.name || e.code}`.trim(), start: e.start,
    ...(e.end ? { end: e.end } : {}), ...(e.room ? { place: { name: e.room } } : {}), kind: 'thi', source: 'truong' });
  return out;
}

// Ghi đè NGHỈ / DỜI buổi trường: lớp phủ data/lich-overrides.json qua lõi overrides; dữ liệu gốc từ trường không đổi.
function readOverrides() {
  try { const v = st().readJson(OVF); return Array.isArray(v?.items) ? v.items : []; } catch { return []; }
}
const writeOverrides = items => st().writeJson(OVF, { v: 1, items });

function withOverride(ev, b, items) {
  const [x] = O.applyOverrides([{ kind: 'Class', title: b.mon, start: b.bat_dau, end: b.ket_thuc, location: b.phong || null }], items);
  if (!x.overrideId) return ev;
  const out = { ...ev, override: x.overrideId };
  if (x.cancelled) out.cancelled = { at: null, reason: x.cancelled.reason, source: x.cancelled.source, override: x.overrideId };
  if (x.moved) {
    Object.assign(out, { start: x.start, end: x.end, moved: { from: x.moved.from, fromLocation: x.moved.fromLocation, reason: x.moved.reason, source: x.moved.source } });
    if (x.location) out.place = { name: x.location };
  }
  return out;
}

const parseSchoolId = id => { const m = String(id ?? '').match(/^truong:hoc:([A-Z]{2,4}\d{3,4}[A-Z]?):(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):00\+07:00$/); return m ? { code: m[1], date: m[2], hm: m[3] } : null; };

/** DỜI một buổi trường: {id, newStart, newEnd?, newLocation?, reason, source}. Trả { ok, event } | { ok:false, code, msg }. */
export function moveEvent(body = {}) {
  const k = parseSchoolId(body.id);
  if (!k) return { ok: false, code: 'chi_buoi_truong', msg: 'Chỉ dời được buổi học từ nguồn trường.' };
  if (!O) return { ok: false, code: 'chua_san_sang', msg: 'Chưa nạp lõi ghi đè.' };
  const reason = String(body.reason ?? '').trim().slice(0, 300), source = String(body.source ?? '').trim().slice(0, 120);
  if (reason.length < 3) return { ok: false, code: 'can_ly_do', msg: 'Cần lý do dời.' };
  if (!source) return { ok: false, code: 'can_nguon', msg: 'Cần nguồn (vd "Teams 24/11", "lời thầy").' };
  const s1 = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
  const item = { id: 'ov_' + randomBytes(6).toString('hex'), date: k.date, code: k.code, hm: k.hm, action: 'doi',
    newStart: s1(body.newStart, 40), newEnd: s1(body.newEnd, 40), newLocation: s1(body.newLocation, 120), reason, source, at: cfg.now().toISOString(), by: 'user' };
  const cur = readOverrides().filter(x => !(x.date === k.date && x.code === k.code && x.hm === k.hm));
  let next;
  try { next = O.addOverride(cur, item); } catch (e) { return { ok: false, code: 'sai_gio', msg: String(e?.message ?? e).slice(0, 200) }; }
  writeOverrides(next);
  audit({ op: 'doi', id: body.id, override: item.id });
  const ev = listEvents({ from: Date.parse(`${k.date}T00:00:00+07:00`) - DAY, to: Date.parse(`${k.date}T23:59:00+07:00`) + 62 * DAY }).find(e => e.id === body.id) ?? null;
  return { ok: true, override: item, event: ev };
}

/** Gỡ NGHỈ / DỜI: buổi trường gỡ mọi ghi đè + bản sao đã huỷ; lịch cá nhân bỏ `cancelled`. */
export function uncancelEvent(id) {
  id = String(id ?? '');
  const all = readAll(), i = all.findIndex(x => x.id === id), k = parseSchoolId(id);
  let changed = false;
  if (k) {
    const [keep, gone] = O ? O.removeOverrides(readOverrides(), { ids: readOverrides().filter(x => x.date === k.date && x.code === k.code && (!x.hm || x.hm === k.hm)).map(x => x.id) }) : [readOverrides(), []];
    if (gone.length) { writeOverrides(keep); changed = true; }
    if (i >= 0) { all.splice(i, 1); writeAll(all); changed = true; }
  } else if (i >= 0 && all[i].cancelled) {
    const { cancelled, ...rest } = all[i]; void cancelled;
    all[i] = rest; writeAll(all); changed = true;
  }
  if (!changed) return { ok: false, code: 'khong_co', msg: 'Không có NGHỈ / DỜI nào để gỡ.' };
  audit({ op: 'go', id });
  return { ok: true, id };
}

const decorate = e => ({ ...e, dung_gio: C.punctualApplies(e), luat: C.rulesOf(e) });

/** Sự kiện chạm khoảng [from, to] (mặc định 6 giờ trước → 14 ngày tới), gần nhất trước; gồm cả bản đã huỷ (`cancelled`). */
export function listEvents(range = {}) {
  const now = cfg.now(), nowMs = now.getTime();
  const from = toMs(range.from) ?? nowMs - 6 * 3600e3, to = toMs(range.to) ?? nowMs + 14 * DAY;
  const mine = readAll();
  const byId = new Map(mine.map(e => [e.id, e]));
  const all = [...mine];
  for (const s of schoolEvents(now, to)) if (!byId.has(s.id)) all.push(s);
  return all.filter(e => {
    const s = Date.parse(e.start), en = e.end ? Date.parse(e.end) : s;
    return Number.isFinite(s) && en >= from && s <= to;
  }).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).map(decorate);
}

function cleanPlace(p) {
  if (p == null || p === '') return null;
  const o = typeof p === 'string' ? { name: p } : p;
  const name = String(o?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!name) return null;
  const out = { name };
  const lat = Number(o.lat), lng = Number(o.lng);
  if (o.lat != null && o.lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) Object.assign(out, { lat, lng });
  return out;
}

/** Thêm lịch cá nhân. Trả { ok:true, event, trung? } hoặc { ok:false, code, msg }. Không thêm được lịch đã qua hay loại "thi" (thi do trường xếp). */
export function addEvent(obj = {}) {
  const now = cfg.now(), nowMs = now.getTime();
  // Chỉ có câu thường (connector, gọi thẳng) → tách bằng cùng bộ của Trợ lý; câu thiếu / giờ mơ hồ trả lại để hỏi, không đoán.
  if (!obj.title && (obj.text || obj.cau)) {
    const d = C.parseSentence(String(obj.text || obj.cau), now);
    if (!d.la_lich || d.thieu.length || d.gio_mo_ho) return { ok: false, code: 'can_hoi', msg: 'Câu chưa đủ để thêm lịch: hỏi lại người dùng.', nhap: d };
    obj = { ...obj, title: d.title, start: d.start, end: d.end, place: d.place, kind: d.kind, voi: d.voi };
  }
  const title = String(obj.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!title) return { ok: false, code: 'tieu_de', msg: 'Thiếu tên sự kiện.' };
  const s = toMs(obj.start);
  if (!Number.isFinite(s)) return { ok: false, code: 'gio', msg: 'Thiếu hoặc sai giờ bắt đầu.' };
  if (s < nowMs - 5 * 60e3) return { ok: false, code: 'da_qua', msg: 'Giờ bắt đầu đã qua.' };
  const e = obj.end != null && obj.end !== '' ? toMs(obj.end) : null;
  if (e != null && !(Number.isFinite(e) && e > s)) return { ok: false, code: 'gio_ket_thuc', msg: 'Giờ kết thúc phải sau giờ bắt đầu.' };
  const place = cleanPlace(obj.place);
  let kind = C.KINDS.includes(obj.kind) ? obj.kind : null;
  if (kind === 'thi') return { ok: false, code: 'thi', msg: 'Lịch thi lấy từ nguồn trường, không thêm tay.' };
  kind ??= obj.voi ? 'hen' : place ? 'tu_to_chuc' : 'ca_nhan';
  if (kind === 'tu_to_chuc' && !place) kind = 'ca_nhan';
  const all = readAll();
  const start = isoVN(s);
  const dup = all.find(x => !x.cancelled && x.title === title && x.start === start);
  if (dup) return { ok: true, event: decorate(dup), trung: true };
  const ev = { id: 'ev_' + randomBytes(6).toString('hex'), title, start, ...(e != null ? { end: isoVN(e) } : {}),
    ...(place ? { place } : {}), kind, source: String(obj.source ?? 'tro_ly').slice(0, 32), ...(obj.voi ? { voi: String(obj.voi).slice(0, 80) } : {}),
    created: now.toISOString() };
  all.push(ev);
  writeAll(all);
  audit({ op: 'them', id: ev.id, kind, source: ev.source });
  return { ok: true, event: decorate(ev) };
}

/** Huỷ theo luật của loại. opts.da_bao: đã báo ai (bắt buộc với học / hẹn). Trả { ok, event, nhac? } hoặc { ok:false, code, msg, hoi? }. */
export function cancelEvent(id, reason = '', opts = {}) {
  const now = cfg.now(), nowMs = now.getTime();
  const all = readAll();
  let i = all.findIndex(x => x.id === id), ev = i >= 0 ? all[i] : null;
  if (!ev && String(id).startsWith('truong:')) ev = schoolEvents(now, nowMs + 120 * DAY).find(x => x.id === id) ?? null;
  const v = C.canCancel(ev, nowMs, { reason, da_bao: opts.da_bao });
  if (!v.ok) return v;
  const chua = C.rulesOf(ev).hoi_bao && C.chuaBao(opts.da_bao);
  const cancelled = { at: now.toISOString(), reason: String(reason ?? '').trim().slice(0, 300),
    ...(opts.da_bao != null ? { da_bao: String(opts.da_bao).trim().slice(0, 120) } : {}), ...(chua ? { chua_bao: true } : {}) };
  const next = { ...ev, cancelled };
  if (i >= 0) all[i] = next; else all.push(next);
  writeAll(all);
  audit({ op: 'huy', id, kind: ev.kind, chua_bao: chua });
  return { ok: true, event: decorate(next), ...(chua ? { nhac: 'Bạn chưa báo huỷ: nhớ báo cho người liên quan ngay.' } : {}) };
}

// Mô hình AI chỉ bổ sung chỗ quy tắc thiếu / mơ hồ; mọi trường AI trả đều kiểm lại, lỗi hay hết giờ chờ → giữ bản quy tắc.
export async function refineWithAi(text, draft, freeApi, now = cfg.now(), timeoutMs = 12000) {
  if (!freeApi?.hasKey?.() || (!draft.thieu.length && !draft.gio_mo_ho)) return { draft, src: 'quy_tac' };
  const sys = 'Tách câu tiếng Việt thành sự kiện lịch. Chỉ trả MỘT đối tượng JSON: {"title":string,"start":"YYYY-MM-DDTHH:MM:00+07:00"|null,"end":...|null,"place":string|null,"kind":"hoc"|"hen"|"tu_to_chuc"|"ca_nhan"}. Không bịa giờ: câu không nói giờ thì start = null.';
  const user = `Bây giờ: ${isoVN(now.getTime())}.\nCâu: ${text}`;
  let r;
  try {
    r = await Promise.race([freeApi.generate({ messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], caller: 'chat', maxTokens: 300 }),
      new Promise(ok => setTimeout(() => ok({ ok: false }), timeoutMs).unref?.())]);
  } catch { r = { ok: false }; }
  if (!r?.ok) return { draft, src: 'quy_tac' };
  let j; try { j = JSON.parse(String(r.text).replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return { draft, src: 'quy_tac' }; }
  const d = { ...draft, thieu: [...draft.thieu] };
  const s = toMs(j?.start);
  if (d.gio_mo_ho && Number.isFinite(s)) {
    const k = Date.parse(d.gio_mo_ho.khac_iso);
    if (s === k) { const g = d.gio_mo_ho; d.start = g.khac_iso; d.gio_mo_ho = { chon: g.khac, khac: g.chon, chon_iso: g.khac_iso, khac_iso: g.chon_iso }; }
  } else if (!d.start && Number.isFinite(s) && s > now.getTime()) { d.start = isoVN(s); d.thieu = d.thieu.filter(x => x !== 'gio'); }
  if (!d.title && typeof j?.title === 'string' && j.title.trim()) { d.title = j.title.trim().slice(0, 160); d.thieu = d.thieu.filter(x => x !== 'tieu_de'); }
  if (!d.place && typeof j?.place === 'string' && j.place.trim()) d.place = { name: j.place.trim().slice(0, 120) };
  if (d.start && d.title) d.la_lich = true;
  return { draft: d, src: 'ai' };
}

/** Đăng ký đường /api/events cho server. Trả route(req, res, rawPath, remote) → true nếu đã trả lời. */
export function register({ store, port, send, readBody, allowWrite, freeApi = async () => null, log = () => {} }) {
  configure({ store });
  return async (req, res, rawPath, remote) => {
    if (rawPath !== '/api/events' && !rawPath.startsWith('/api/events/')) return false;
    await route(req, res, rawPath, remote);
    return true;
  };
  async function route(req, res, rawPath, remote) {
    if (remote) return send(res, 404, { error: 'khong co api' });
    if (req.method === 'GET' && rawPath === '/api/events') {
      const q = new URL(req.url, 'http://x').searchParams;
      return send(res, 200, { at: cfg.now().toISOString(), items: listEvents({ from: q.get('from') ?? undefined, to: q.get('to') ?? undefined }),
        loai: C.TEN_LOAI, khoa_huy_phut: C.KHOA_HUY_PHUT, tuan: (() => { try { return PD.weekSource(st().readJson('school-latest')); } catch { return PD.weekSource(null); } })() });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'chi GET / POST' });
    const why = allowWrite(req, port);
    if (why) return send(res, 403, { error: why });
    let body; try { body = JSON.parse(await readBody(req, 8192)); } catch { return send(res, 400, { error: 'than JSON' }); }
    if (rawPath === '/api/events/parse') {
      const text = String(body?.text ?? '').slice(0, 300);
      const draft = C.parseSentence(text, cfg.now());
      if (!body?.ai) return send(res, 200, { draft, src: 'quy_tac' });
      try { return send(res, 200, await refineWithAi(text, draft, await freeApi())); }
      catch (e) { log(`lich: ai loi ${e?.message}`); return send(res, 200, { draft, src: 'quy_tac' }); }
    }
    if (rawPath === '/api/events') { const r = addEvent({ ...body, source: 'tro_ly' }); return send(res, r.ok ? 200 : 400, r); }
    if (rawPath === '/api/events/move') { const r = moveEvent(body); return send(res, r.ok ? 200 : 400, r); }
    if (rawPath === '/api/events/uncancel') { const r = uncancelEvent(body?.id); return send(res, r.ok ? 200 : r.code === 'khong_co' ? 404 : 400, r); }
    if (rawPath === '/api/events/cancel') {
      const r = cancelEvent(String(body?.id ?? ''), body?.reason, { da_bao: body?.da_bao });
      return send(res, r.ok ? 200 : r.code === 'hoi_bao' || r.code === 'can_ly_do' ? 409 : 400, r);
    }
    return send(res, 404, { error: 'khong co api' });
  }
}
