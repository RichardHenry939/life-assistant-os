// Đo trễ vòng sự kiện: trễ > ngưỡng thì ghi log kèm việc nền đang chạy và CPU của tiến trình trong khoảng đo.
// Trễ cao + CPU thấp = kẹt ở lời gọi đồng bộ hệ thống / tiến trình bị treo (paging); trễ cao + CPU cao = JS tính nặng.
import { monitorEventLoopDelay } from 'node:perf_hooks';

// Sổ việc đang chạy ngoài bộ hẹn giờ (vd lấy mẫu RAM). begin() trả hàm kết thúc; cùng tên chạy chồng thì đếm.
export function createBusy() {
  const m = new Map();
  return {
    begin(name) {
      m.set(name, (m.get(name) ?? 0) + 1);
      let done = false;
      return () => { if (done) return; done = true; const n = (m.get(name) ?? 1) - 1; n > 0 ? m.set(name, n) : m.delete(name); };
    },
    async wrap(name, fn) { const end = this.begin(name); try { return await fn(); } finally { end(); } },
    list: () => [...m.keys()],
  };
}

// CPU dùng < 30% thời gian tường trong khoảng đo → coi là chờ hệ thống, không phải JS tính.
export function phanLoai({ maxMs, cpuMs, wallMs }) {
  if (!(wallMs > 0)) return 'khong_ro';
  return cpuMs / wallMs >= 0.3 ? 'js_tinh_nang' : 'cho_he_thong';
}

export function dongLog({ maxMs, meanMs, p99Ms, cpuMs, wallMs, busy = [] }) {
  const r = x => Math.round(x);
  return `tre vong su kien max=${r(maxMs)}ms p99=${r(p99Ms)}ms tb=${r(meanMs)}ms cpu=${r(cpuMs)}ms/${r(wallMs)}ms`
    + ` loai=${phanLoai({ maxMs, cpuMs, wallMs })} viec=${busy.length ? busy.join('+') : '-'}`;
}

// busyAtStart: việc đang chạy lúc đầu khoảng đo — việc gây kẹt có thể đã xong khi bộ đo kịp chạy lại.
export function startLoopLag({ log, busy = () => [], thresholdMs = 1000, intervalMs = 5000, resolution = 20,
  monitor = monitorEventLoopDelay, cpu = () => process.cpuUsage(), clock = () => performance.now() } = {}) {
  const h = monitor({ resolution });
  h.enable();
  let c0 = cpu(), t0 = clock(), b0 = busy();
  const tick = () => {
    const maxMs = h.max / 1e6;
    if (maxMs > thresholdMs) {
      const c = cpu(), t = clock();
      const cpuMs = (c.user - c0.user + c.system - c0.system) / 1000;
      log(dongLog({ maxMs, meanMs: h.mean / 1e6, p99Ms: h.percentile(99) / 1e6, cpuMs, wallMs: t - t0,
        busy: [...new Set([...b0, ...busy()])] }));
    }
    h.reset(); c0 = cpu(); t0 = clock(); b0 = busy();
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return { tick, stop() { clearInterval(timer); h.disable(); } };
}
