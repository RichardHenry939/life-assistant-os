// Tín hiệu khoá UC mới -> bộ khoá (locks/ket_noi.py), đúng data/locks/DINH-DANG.md. Thư mục đích luôn là tham số:
// chưa nối vào máy chủ, chưa ghi thật vào data/locks (chỉ sau đổi ca).
import { mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DEFAULT_QUIET, spans as quietSpans } from '../core/src/time/quiet.ts';
import { napSpans } from '../core/src/nap/nap.ts';
import { dayOfInstant } from '../core/src/time/clock.ts';

const pad = (n) => String(n).padStart(2, '0');

export function isoLocal(at) {
  const t = new Date(at.getTime() + 7 * 3600e3);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}+07:00`;
}

export function nightDoc(now, quiet = DEFAULT_QUIET) {
  const date = dayOfInstant(now);
  return { date, at: isoLocal(now), spans: quietSpans(date, quiet).map((s) => [...s]) };
}

// Bên đọc chỉ nhận phần trong 08:00–18:00; cắt sẵn ở đây để tệp nói đúng điều được áp.
export function clipNap(spans) {
  return spans.map(([a, b]) => [a < '08:00' ? '08:00' : a, b > '18:00' ? '18:00' : b]).filter(([a, b]) => a < b);
}

export function napDoc(now, { events = [], camp = false, choice = null, wake = null, meals } = {}) {
  const today = dayOfInstant(now);
  const [free, why] = napSpans({ today, events, camp, choice, wake, meals });
  return { date: today, at: isoLocal(now), nap_spans: clipNap(free), why: why.join('; ') };
}

export function focusDoc(until) {
  return until ? { focus: true, until: isoLocal(until) } : { focus: false, until: null };
}

// Tạm ngừng khoá điện thoại thật: tệp riêng của bộ khoá (dien-thoai/pause.json), null = gỡ tệp.
export function pauseDoc(until) {
  return until ? { until: isoLocal(until) } : null;
}

function writeAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value), { encoding: 'utf8', flag: 'wx' });
    renameSync(tmp, file);
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch {}
    throw e;
  }
}

export function writeLockSignals(dir, { night, nap, focus, pause } = {}) {
  if (typeof dir !== 'string' || !dir) throw new Error('thiếu thư mục đích');
  mkdirSync(dir, { recursive: true });
  const out = [];
  for (const [name, doc] of [['night.json', night], ['nap.json', nap], ['focus.json', focus]]) {
    if (doc === undefined) continue;
    writeAtomic(join(dir, name), doc); out.push(name);
  }
  if (pause !== undefined) {
    const f = join(dir, 'dien-thoai', 'pause.json');
    if (pause === null) rmSync(f, { force: true });
    else { mkdirSync(join(dir, 'dien-thoai'), { recursive: true }); writeAtomic(f, pause); }
    out.push('dien-thoai/pause.json');
  }
  return out;
}
