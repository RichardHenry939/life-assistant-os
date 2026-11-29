import * as D from './data.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VN = 7 * 36e5;
const vnDay = (ms) => new Date(ms + VN).toISOString().slice(0, 10);
const vnHM = (s) => new Date(Date.parse(s) + VN).toISOString().slice(11, 16);
const bare = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Đ/g, 'D').replace(/\s+/g, '');

export function roomOf(place) {
  const s = bare(place);
  if (!s || /ONLINE|TEAMS/.test(s)) return null;
  if (/^S[VU]D/.test(s)) return { key: 'SVD', room: 'SVĐ' };
  const san = s.match(/^SAN([A-Z]{1,2}\d{1,2}[A-Z]?)$/);
  if (san) return { key: san[1], room: san[1] + ' (sân)' };
  const m = s.match(/^([A-Z]{1,2}\d{1,2}[A-Z]?)(?:-|$)/);
  return m ? { key: m[1], room: String(place).trim() } : null;
}

export function pickDay(real, now) {
  const today = vnDay(now), dOf = (e) => vnDay(Date.parse(e.start));
  const todays = real.filter((e) => dOf(e) === today);
  if (todays.some((e) => Date.parse(e.end || e.start) >= now)) return { pick: todays, label: 'Hôm nay' };
  const nx = real.filter((e) => dOf(e) > today).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  if (!nx) return { pick: [], label: 'Hôm nay' };
  const nd = dOf(nx), d = new Date(Date.parse(nx.start) + VN), p2 = (n) => String(n).padStart(2, '0');
  const DOW = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return { pick: real.filter((e) => dOf(e) === nd), label: nd === vnDay(now + 864e5) ? 'Ngày mai' : `${DOW[d.getUTCDay()]}, ${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}` };
}

let PLAN = null;
function find(key) {
  if (key === 'SVD') { const s = PLAN.san.find((x) => /Sân vận động/i.test(x.n)); if (s) return { p: s.p, c: s.p.reduce((a, q) => [a[0] + q[0] / s.p.length, a[1] + q[1] / s.p.length], [0, 0]) }; }
  const hub = PLAN.hub, m = PLAN.toa.filter((t) => t.k.toUpperCase() === key);
  return m.sort((a, b) => (b.h || 0) - (a.h || 0) || Math.hypot(a.c[0] - hub[0], a.c[1] - hub[1]) - Math.hypot(b.c[0] - hub[0], b.c[1] - hub[1]))[0] || null;
}

function svg(hits) {
  const P = PLAN, path = (p) => 'M' + p.map((q) => q[0] + ' ' + q[1]).join('L');
  const area = (p) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) / 2);
  const RW = { primary: 9, secondary: 8, tertiary: 7, residential: 5, unclassified: 5, living_street: 4, service: 3, pedestrian: 3, footway: 1.6 };
  const hit = new Set(hits.map((h) => h.t));
  const bp = (P.bien || []).flat();
  let vb = `0 0 ${P.w} ${P.h}`;
  if (bp.length > 2) { const xs = bp.map((c) => c[0]), ys = bp.map((c) => c[1]), x0 = Math.min(...xs) - 18, y0 = Math.min(...ys) - 18;
    vb = `${x0} ${y0} ${Math.max(...xs) + 18 - x0} ${Math.max(...ys) + 18 - y0}`; }
  const zone = (t) => (/^C/.test(t.k) ? 'zc' : /^D/.test(t.k) ? 'zd' : /^[AB]\d/.test(t.k) ? 'zb' : /^TC$|Tạ Quang Bửu/.test(t.k + ' ' + t.n) ? 'zt' : 'zo');
  const own = P.toa.filter((t) => t.h), other = P.toa.filter((t) => !t.h);
  let s = `<svg class="cm-svg" viewBox="${vb}" role="img" aria-label="Bản đồ khuôn viên trường">`;
  s += P.xanh.map((g) => `<path class="cm-g" d="${path(g.p)}Z"/>`).join('') + P.nuoc.map((g) => `<path class="cm-w" d="${path(g.p)}Z"/>`).join('');
  s += P.san.map((g) => `<path class="cm-s${g.h ? '' : ' cm-x'}" d="${path(g.p)}Z"/>`).join('');
  s += P.duong.map((r) => `<path class="cm-rc" stroke-width="${(RW[r.l] || 3) + 2}" d="${path(r.p)}"/><path class="cm-r" stroke-width="${RW[r.l] || 3}" d="${path(r.p)}"/>`).join('');
  s += other.map((t) => `<path class="cm-o" d="${path(t.p)}Z"/>`).join('');
  s += (P.bien || []).map((r) => `<path class="cm-bien" d="${path(r)}"/>`).join('');
  s += own.map((t) => `<path class="cm-bs ${zone(t)}" transform="translate(0 4)" d="${path(t.p)}Z"/>`).join('');
  s += own.map((t) => `<path class="cm-b ${zone(t)}${hit.has(t) ? ' hit' : ''}" d="${path(t.p)}Z"/>`).join('');
  s += own.filter((t) => /^[A-ZĐ]{1,2}\d{0,2}[a-z]?(bis)?$/.test(t.k) && area(t.p) > 120 && !hit.has(t))
    .map((t) => `<text class="cm-l" x="${t.c[0]}" y="${t.c[1] + 3}">${esc(t.k)}</text>`).join('');
  const tq = P.toa.find((t) => /Tạ Quang Bửu/.test(t.n)); if (tq) s += `<text class="cm-l" x="${tq.c[0]}" y="${tq.c[1] + 3}">Thư viện</text>`;
  hits.forEach((h, i) => {
    const [x, y] = h.t.c, w = h.txt.length * 7.2 + 16, dy = -26 - (i % 2) * 22;
    s += `<g class="pin${h.exam ? ' exam' : ''}${h.past ? ' past' : ''}"><line x1="${x}" y1="${y}" x2="${x}" y2="${y + dy + 10}"/>` +
      `<circle cx="${x}" cy="${y}" r="5"/><rect x="${x - w / 2}" y="${y + dy - 10}" width="${w}" height="22" rx="11"/><text x="${x}" y="${y + dy + 5}">${esc(h.txt)}</text></g>`;
  });
  return s + '</svg>';
}

const boxes = () => [document.getElementById('hm-box'), document.querySelector('#p-cal [data-campus]')].filter(Boolean);
async function draw() {
  const bs = boxes(); if (!bs.length) return;
  const put = (h) => bs.forEach((b) => { b.innerHTML = h; });
  const now = Date.now(), from = vnDay(now);
  const [plan, ev] = await Promise.all([PLAN ? PLAN : fetch('assets/hust-plan.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    D.events(`${from}T00:00:00+07:00`, `${vnDay(now + 7 * 864e5)}T23:59:00+07:00`)]);
  if (!plan) { put('<h3>Hôm nay học ở đâu</h3>' + D.waitHTML('Chưa đọc được dữ liệu bản đồ (assets/hust-plan.json).')); return; }
  if (!PLAN) { PLAN = plan; const d3 = PLAN.toa.find((t) => t.k === 'D3'); PLAN.hub = d3 ? d3.c : [PLAN.w / 2, PLAN.h / 2]; }
  const items = (ev?.items ?? []).filter((e) => e.start && String(e.start).includes('T') && !e.cancelled);
  const seen = new Set(), withRoom = items.map((e) => ({ e, r: roomOf(e.place?.name) })).filter(({ e, r }) => {
    if (!r || !find(r.key)) return false; const k = e.start + '|' + r.room; return seen.has(k) ? false : seen.add(k); });
  const real = withRoom.filter(({ e }) => e.tuan_xac_minh !== false).map(({ e, r }) => ({ ...e, _r: r }));
  const { pick, label } = pickDay(real, now);
  pick.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const unv = withRoom.filter(({ e }) => e.tuan_xac_minh === false && vnDay(Date.parse(e.start)) === from).length;
  const hits = pick.map((e) => ({ t: find(e._r.key), txt: vnHM(e.start) + ' ' + e._r.room, exam: e.kind === 'thi', past: Date.parse(e.end || e.start) < now }));
  const note = (pick.length ? pick.map((e) => `${vnHM(e.start)} ${esc(e.title)} · ${esc(e._r.room)}`).join(' &nbsp;·&nbsp; ') : 'Không có buổi đã xác minh tuần để ghim.') +
    (unv ? ` ${unv} buổi hôm nay chưa xác minh tuần nên không ghim.` : '');
  put(`<h3>${esc(label)} học ở đâu</h3><div class="cm-map">${svg(hits)}</div><p class="cm-note">${note} <span>· Dữ liệu bản đồ © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span></p>`);
}

if (typeof document !== 'undefined') { draw(); setInterval(draw, 10 * 60000); }
