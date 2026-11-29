(function (g) {
  const WAKE_MIN = 5 * 60, WAKE_MAX = 8 * 60, SNAP = 5;
  const toMin = s => +s.slice(0, 2) * 60 + +s.slice(3, 5);
  const toHM = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  function clampWake(min, lo, hi) { const s = Math.round(min / SNAP) * SNAP; return Math.max(lo ?? WAKE_MIN, Math.min(hi ?? WAKE_MAX, s)); }
  function angleToWake(deg, lo, hi) { return clampWake(Math.round(((deg % 360) + 360) % 360 / 360 * 1440), lo, hi); }
  function sleepMin(bed, wake) { return ((toMin(wake) - toMin(bed)) % 1440 + 1440) % 1440; }
  function sleepTxt(bed, wake, en) { const m = sleepMin(bed, wake), h = Math.floor(m / 60), r = m % 60; return en ? 'Sleep time: ' + h + 'h ' + r + 'm' : 'Thời gian ngủ: ' + h + ' giờ ' + r + ' phút'; }
  g.BT = { WAKE_MIN, WAKE_MAX, SNAP, toMin, toHM, clampWake, angleToWake, sleepMin, sleepTxt };
})(typeof window !== 'undefined' ? window : globalThis);
