const CM = { plan: null };
function cmKey(loc) {
  const s = String(loc || '').toUpperCase().replace(/\s+/g, ''), n = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!s || /ONLINE|TEAMS/.test(s)) return null;
  if (/^S[VU][D]/.test(n.replace(/Đ/g, 'D'))) return 'SVD';
  const san = n.match(/^SAN([A-Z]{1,2}\d{1,2}[A-Z]?)$/);
  if (san) return san[1];
  return s.split('-')[0];
}
function cmToa(loc) {
  const s = String(loc || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Đ/g, 'D');
  const b = s.match(/(?:TOA\s*NHA|NHA|TOA)\s*([A-Z]{1,2}\d{1,2}[A-Z]?)\b/) || s.match(/\b([A-D]\d{1,2}[A-Z]?)-?\d{3}\b/);
  return b ? b[1] : null;
}
function cmFind(key) {
  const P = CM.plan; if (!key || !P) return null;
  if (key === 'SVD') { const s = P.san.find(x => /Sân vận động/i.test(x.n)); if (s) return { p: s.p, c: s.p.reduce((a, q) => [a[0] + q[0] / s.p.length, a[1] + q[1] / s.p.length], [0, 0]) }; }
  const hub = P.hub, m = P.toa.filter(t => t.k.toUpperCase() === key);
  return m.sort((a, b) => (b.h || 0) - (a.h || 0) || Math.hypot(a.c[0] - hub[0], a.c[1] - hub[1]) - Math.hypot(b.c[0] - hub[0], b.c[1] - hub[1]))[0] || null;
}
function cmSvg(hits) {
  const P = CM.plan, path = p => 'M' + p.map(q => q[0] + ' ' + q[1]).join('L');
  const area = p => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) / 2);
  const RW = { primary: 9, secondary: 8, tertiary: 7, residential: 5, unclassified: 5, living_street: 4, service: 3, pedestrian: 3, footway: 1.6 };
  const hitSet = new Set(hits.map(h => h.t)), bp = (P.bien || []).flat();
  let vb = '0 0 ' + P.w + ' ' + P.h;
  if (bp.length > 2) { const xs = bp.map(c => c[0]), ys = bp.map(c => c[1]), x0 = Math.min(...xs) - 18, y0 = Math.min(...ys) - 18;
    vb = x0 + ' ' + y0 + ' ' + (Math.max(...xs) + 18 - x0) + ' ' + (Math.max(...ys) + 18 - y0); }
  const zone = t => /^C/.test(t.k) ? 'zc' : /^D/.test(t.k) ? 'zd' : /^[AB]\d/.test(t.k) ? 'zb' : /^TC$|Tạ Quang Bửu/.test(t.k + ' ' + t.n) ? 'zt' : 'zo';
  const own = P.toa.filter(t => t.h), other = P.toa.filter(t => !t.h);
  let s = '<svg class="cm-svg" viewBox="' + vb + '" role="img" aria-label="Bản đồ khuôn viên Đại học Bách khoa Hà Nội">';
  s += P.xanh.map(g => '<path class="cm-g" d="' + path(g.p) + 'Z"/>').join('') + P.nuoc.map(g => '<path class="cm-w" d="' + path(g.p) + 'Z"/>').join('');
  s += P.san.map(g => '<path class="cm-s' + (g.h ? '' : ' cm-x') + '" d="' + path(g.p) + 'Z"/>').join('');
  s += P.duong.map(r => '<path class="cm-rc" stroke-width="' + ((RW[r.l] || 3) + 2) + '" d="' + path(r.p) + '"/><path class="cm-r" stroke-width="' + (RW[r.l] || 3) + '" d="' + path(r.p) + '"/>').join('');
  s += other.map(t => '<path class="cm-o" d="' + path(t.p) + 'Z"/>').join('');
  s += (P.bien || []).map(r => '<path class="cm-bien" d="' + path(r) + '"/>').join('');
  s += own.map(t => '<path class="cm-bs ' + zone(t) + '" transform="translate(0 4)" d="' + path(t.p) + 'Z"/>').join('');
  s += own.map(t => '<path class="cm-b ' + zone(t) + (hitSet.has(t) ? ' hit' : '') + '" d="' + path(t.p) + 'Z"/>').join('');
  s += own.filter(t => /^[A-ZĐ]{1,2}\d{0,2}[a-z]?(bis)?$/.test(t.k) && area(t.p) > 120 && !hitSet.has(t))
    .map(t => '<text class="cm-l" x="' + t.c[0] + '" y="' + (t.c[1] + 3) + '">' + esc(t.k) + '</text>').join('');
  const tq = P.toa.find(t => /Tạ Quang Bửu/.test(t.n)); if (tq) s += '<text class="cm-l" x="' + tq.c[0] + '" y="' + (tq.c[1] + 3) + '">Thư viện</text>';
  hits.forEach((h, i) => {
    const [x, y] = h.t.c, lab = h.txt, wpx = lab.length * 7.2 + 16, dy = -26 - (i % 2) * 22;
    s += '<g class="pin' + (h.exam ? ' exam' : '') + (h.past ? ' past' : '') + '"><line x1="' + x + '" y1="' + y + '" x2="' + x + '" y2="' + (y + dy + 10) + '"/>' +
      '<circle cx="' + x + '" cy="' + y + '" r="5"/><rect x="' + (x - wpx / 2) + '" y="' + (y + dy - 10) + '" width="' + wpx + '" height="22" rx="11"/>' +
      '<text x="' + x + '" y="' + (y + dy + 5) + '">' + esc(lab) + '</text></g>';
  });
  return s + '</svg>';
}
function cmPickDay(real, now) {
  const day = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10), today = day(now), dOf = e => day(Date.parse(e.start));
  const todays = real.filter(e => dOf(e) === today);
  if (todays.some(e => Date.parse(e.end || e.start) >= now)) return { pick: todays, label: 'Hôm nay' };
  const nx = real.filter(e => dOf(e) > today).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  if (!nx) return { pick: [], label: 'Hôm nay' };
  const nd = dOf(nx), dd = new Date(Date.parse(nx.start) + 7 * 3600e3);
  const DOW = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'], p2 = n => String(n).padStart(2, '0');
  const label = nd === day(now + 864e5) ? 'Ngày mai' : DOW[dd.getUTCDay()] + ', ' + p2(dd.getUTCDate()) + '/' + p2(dd.getUTCMonth() + 1);
  return { pick: real.filter(e => dOf(e) === nd), label };
}
function campusMaps(evs) {
  const boxes = [...document.querySelectorAll('[data-campus]')].filter(b => b.offsetParent !== null);
  if (!boxes.length || !window.HUST_PLAN) return;
  if (!CM.plan) { CM.plan = window.HUST_PLAN; const d3 = CM.plan.toa.find(t => t.k === 'D3'); CM.plan.hub = d3 ? d3.c : [CM.plan.w / 2, CM.plan.h / 2]; }
  const now = Date.now(), key = e => { const k = cmKey(e.location); return k && cmFind(k) ? k : cmToa(e.location); };
  const real = evs.filter(e => (e.kind === 'Class' || e.kind === 'Exam' || e.kind === 'Event') && !e.unv && !e.online && e.start && String(e.start).includes('T') && !/NGHỈ/.test(e.title || ''))
    .map(e => ({ e, k: key(e) })).filter(x => x.k && cmFind(x.k)).map(x => Object.assign({}, x.e, { _k: x.k }));
  const { pick, label } = cmPickDay(real, now);
  pick.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const hm = iso => new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(11, 16);
  const room = e => e.kind === 'Event' ? e._k : String(e.location || e._k).replace(/\s+/g, '');
  const hits = pick.map(e => ({ t: cmFind(e._k), txt: hm(e.start) + ' ' + room(e), exam: e.kind === 'Exam', past: Date.parse(e.end || e.start) < now }));
  const html = '<h3>' + label + ' học ở đâu</h3><div class="cm-map">' + cmSvg(hits) + '</div><p class="cm-note">' +
    (pick.length ? pick.map(e => hm(e.start) + ' ' + esc(e.title || '') + ' · ' + esc(e.location || e._k)).join(' &nbsp;·&nbsp; ') : 'Không có buổi học ở trường sắp tới.') +
    ' <span>· Dữ liệu bản đồ © OpenStreetMap</span></p>';
  for (const box of boxes) if (box.innerHTML !== html) box.innerHTML = html;
}
