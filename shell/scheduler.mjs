// Bộ hẹn giờ trong tiến trình máy chủ: hẹn lần kế SAU KHI lần trước xong (không dồn lượt); đang chạy mà tới lượt → bỏ, đếm skipped. Đồng hồ / hẹn giờ tiêm được.
// Đi tắt: không khoá liên tiến trình (chỉ server 8420 chạy, chống trùng nhờ cổng); không chạy bù lượt lỡ khi máy ngủ — thức dậy chạy một lần rồi theo chu kỳ.
export function createScheduler({ now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, store = null,
  stateName = 'scheduler', log = () => {} } = {}) {
  const jobs = new Map();
  let stopped = false;
  const iso = x => (Number.isFinite(x) ? new Date(x).toISOString() : null);

  function snapshot() {
    return {
      at: iso(now()),
      jobs: Object.fromEntries([...jobs].map(([name, j]) => [name, {
        everyMin: Math.round(j.everyMs / 6000) / 10, running: j.running, runs: j.runs, fails: j.fails, skipped: j.skipped,
        lastStart: iso(j.lastStart), lastEnd: iso(j.lastEnd), lastMs: j.lastMs, lastOk: j.lastOk,
        lastError: j.lastError, lastResult: j.lastResult, nextAt: iso(j.nextAt),
      }])),
    };
  }
  function save() {
    if (!store) return;
    try { store.writeJson(stateName, snapshot()); } catch (e) { log(`hen gio: ghi trang thai loi ${e?.message}`); }
  }
  function schedule(j, delay) {
    if (stopped) return;
    clearTimer(j.timer);
    j.nextAt = now() + delay;
    j.timer = setTimer(() => { tick(j).catch(() => {}); }, delay);
    j.timer?.unref?.();
  }
  async function tick(j) {
    await runJob(j);
    schedule(j, j.everyMs);
    save();
  }
  async function runJob(j) {
    if (j.running) { j.skipped++; save(); return { skipped: true }; }
    j.running = true;
    j.lastStart = now();
    try {
      const r = await j.run({ now });
      j.runs++; j.lastOk = true; j.lastError = null;
      // Chỉ giữ tóm tắt nhỏ (vd số tệp) — việc tự quyết trả gì; không để đối tượng lớn trong trạng thái.
      j.lastResult = r && typeof r === 'object' ? JSON.parse(JSON.stringify(r)) : (r ?? null);
      return { ok: true, result: r };
    } catch (e) {
      j.runs++; j.fails++; j.lastOk = false; j.lastError = String(e?.message || e).slice(0, 300);
      log(`hen gio: viec ${j.name} loi ${j.lastError}`);
      return { ok: false, error: j.lastError };
    } finally {
      j.running = false;
      j.lastEnd = now();
      j.lastMs = j.lastEnd - j.lastStart;
      save();
    }
  }

  return {
    add(name, { everyMs, firstDelayMs = everyMs, run }) {
      if (jobs.has(name)) throw new Error(`việc trùng tên: ${name}`);
      if (!(everyMs > 0) || typeof run !== 'function') throw new Error(`việc ${name}: thiếu everyMs/run`);
      const j = { name, everyMs, run, running: false, runs: 0, fails: 0, skipped: 0, lastStart: null, lastEnd: null,
        lastMs: null, lastOk: null, lastError: null, lastResult: null, nextAt: null, timer: null };
      jobs.set(name, j);
      schedule(j, firstDelayMs);
      save();
      return this;
    },
    // Chạy ngay (không đổi lịch kế). Đang chạy → { skipped: true }.
    // Đổi chu kỳ khi đang chạy (cài đặt): hẹn lại lần kế tính từ lần chạy xong gần nhất.
    setEvery(name, everyMs) {
      const j = jobs.get(name);
      if (!j || !(everyMs > 0) || everyMs === j.everyMs) return false;
      j.everyMs = everyMs;
      if (!j.running && j.runs > 0) schedule(j, Math.max(0, (j.lastEnd ?? now()) + everyMs - now()));
      save();
      return true;
    },
    has: name => jobs.has(name),
    running: () => [...jobs.values()].filter(j => j.running).map(j => j.name),
    runNow(name) {
      const j = jobs.get(name);
      if (!j) throw new Error(`không có việc ${name}`);
      return runJob(j);
    },
    snapshot,
    stop() { stopped = true; for (const j of jobs.values()) clearTimer(j.timer); },
  };
}
