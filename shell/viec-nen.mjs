// Việc nền nhỏ của bộ hẹn giờ: thời tiết, trạng thái đồng bộ cloud uc2. Không gọi mạng ra ngoài máy.
import { openSync, readSync, fstatSync, closeSync, existsSync } from 'node:fs';

// Thời tiết: mặc định TẮT (chưa duyệt nguồn mạng ngoài); bật bằng cách tiêm fetchWeather (async → { nhiet_do, mo_ta, ... }).
export function makeWeatherJob({ store, fetchWeather = null, now = Date.now } = {}) {
  return async () => {
    const at = new Date(now()).toISOString();
    if (!fetchWeather) {
      store?.writeJson('weather', { status: 'tat', at, ly_do: 'chưa có nguồn thời tiết được duyệt (QUESTIONS câu 82)' });
      return { status: 'tat' };
    }
    const v = await fetchWeather();
    store?.writeJson('weather', { status: 'ok', at, value: v });
    return { status: 'ok' };
  };
}

// Đồng bộ cloud uc2: gửi tín hiệu sống do cloud/agent.mjs làm (không thay, không đọc .agent.env); ở đây chỉ đọc đuôi .tmp/uc2-agent.log (dòng "push <mã>").
// Đi tắt: dựa vào định dạng log hiện tại của agent.mjs; đổi định dạng thì sửa docLog.

export function docDuoiLog(file, bytes = 16384) {
  if (!existsSync(file)) return '';
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const len = Math.min(bytes, size);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally { closeSync(fd); }
}

// Trả { lastAt, lastStatus, lastOkAt } từ chữ log (chỉ dòng "push").
export function docLog(text) {
  let lastAt = null, lastStatus = null, lastOkAt = null;
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(/^(\S+) pid=\d+ push (\d{3}|loi\b)/);
    if (!m) continue;
    lastAt = m[1]; lastStatus = m[2];
    if (/^2\d\d$/.test(m[2])) lastOkAt = m[1];
  }
  return { lastAt, lastStatus, lastOkAt };
}

export function makeCloudStatusJob({ store, logFile, now = Date.now, staleMs = 3 * 60000 } = {}) {
  return async () => {
    const r = docLog(docDuoiLog(logFile));
    const age = r.lastOkAt ? now() - Date.parse(r.lastOkAt) : null;
    const v = { at: new Date(now()).toISOString(), nguon: 'cloud/agent.mjs (đuôi nhật ký)', ...r,
      tuoi_giay: age === null ? null : Math.round(age / 1000), ok: age !== null && age <= staleMs };
    store?.writeJson('cloud-sync', v);
    return { ok: v.ok, tuoi_giay: v.tuoi_giay, lastStatus: v.lastStatus };
  };
}
