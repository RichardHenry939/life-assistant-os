// Đẩy tin lên kênh ntfy riêng của UC mới (data/phone/ntfy.json): hạn sắp tới, buổi học sắp bắt đầu, việc nền lỗi.
// Chưa có kênh → không gọi mạng. Mỗi tin một khoá, nhớ ở data/ntfy-sent.json để không gửi lặp.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deadlines, classes } from './phone-data.mjs';
import { loginEvents } from './school-login.mjs';
import { feedEvents } from './notify-feed.mjs';

export const DEFAULT_SERVER = 'https://ntfy.sh';
const MIN = 60e3, HOUR = 3600e3;
export const TOPIC_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_PER_TICK = 5;
const KEEP_MS = 3 * 24 * HOUR;

export function readTopic(file) {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'));
    return TOPIC_RE.test(j?.topic ?? '') ? { topic: j.topic, server: /^https:\/\//.test(j.server ?? '') ? j.server.replace(/\/+$/, '') : DEFAULT_SERVER } : null;
  } catch { return null; }
}

const hm = iso => String(iso).slice(11, 16);

/** Tin cần gửi lúc `now` (chưa lọc trùng). */
export function events(store, now, core, selfJob = 'thong_bao') {
  const nowMs = now.getTime(), out = [];
  for (const d of deadlines(store, nowMs, 2)) {
    const left = Date.parse(d.due) - nowMs;
    if (left <= HOUR) out.push({ key: `han1h:${d.id}:${d.due}`, title: 'Hạn trong 1 giờ', message: `${d.title} — hạn ${hm(d.due)}`, priority: 5, tags: ['alarm_clock'] });
    else if (left <= 24 * HOUR) out.push({ key: `han24h:${d.id}:${d.due}`, title: 'Hạn trong 24 giờ', message: `${d.title} — hạn ${d.due.slice(8, 10)}/${d.due.slice(5, 7)} ${hm(d.due)}`, priority: 4, tags: ['date'] });
  }
  for (const b of classes(store, now, core, 1).buoi) {
    const left = Date.parse(b.bat_dau) - nowMs;
    if (b.tuan_xac_minh !== false && left > 0 && left <= 15 * MIN) out.push({ key: `buoi:${b.mon}:${b.bat_dau}`, title: `Sắp vào học ${b.mon}`, message: `${hm(b.bat_dau)}–${hm(b.ket_thuc)}${b.phong ? ' · ' + b.phong : ''}`, priority: 4, tags: ['school'] });
  }
  for (const [name, j] of Object.entries(store.readJson('scheduler')?.jobs ?? {})) {
    if (name === selfJob || j.lastOk !== false) continue;
    // Một tin cho mỗi chuỗi lỗi liên tiếp; khoá được xoá khi việc chạy lại ổn (xem tick).
    out.push({ key: `loi:${name}`, title: 'Việc nền LifeAOS lỗi', message: `${name.replace(/_/g, ' ')}: ${String(j.lastError ?? '').slice(0, 200)}`, priority: 3, tags: ['warning'] });
  }
  out.push(...loginEvents(store));
  out.push(...feedEvents(store, now));
  return out;
}

export function createNtfyPush({ store, core, topicFile = join(store.dir, 'phone', 'ntfy.json'), fetch = globalThis.fetch, now = () => new Date(), log = () => {} }) {
  async function tick() {
    const ch = readTopic(topicFile);
    if (!ch) return { status: 'chua_co_kenh' };
    const t = now(), tMs = t.getTime();
    const sent = store.readJson('ntfy-sent')?.sent ?? {};
    const before = JSON.stringify(sent);
    for (const [k, at] of Object.entries(sent)) if (tMs - Date.parse(at) > KEEP_MS) delete sent[k];
    for (const [name, j] of Object.entries(store.readJson('scheduler')?.jobs ?? {})) if (j.lastOk === true) delete sent[`loi:${name}`];
    const todo = events(store, t, core).filter(e => !sent[e.key]).slice(0, MAX_PER_TICK);
    let ok = 0, fail = 0;
    for (const e of todo) {
      try {
        const r = await fetch(ch.server, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ topic: ch.topic, title: e.title, message: e.message, priority: e.priority, tags: e.tags }) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        sent[e.key] = t.toISOString(); ok++;
      } catch (err) { fail++; log(`ntfy gui loi ${err?.message}`); }
    }
    if (JSON.stringify(sent) !== before) store.writeJson('ntfy-sent', { v: 1, sent });
    if (fail && !ok) throw new Error(`gửi ntfy lỗi ${fail} tin`);
    return { status: 'ok', gui: ok, loi: fail };
  }
  return { tick };
}
