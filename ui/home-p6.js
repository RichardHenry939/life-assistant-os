// Trang chủ: khối "Đúng giờ · Dậy" (P6) + ô hỏi nhanh AI ngay dưới. Khung dậy: GET /api/phone/wake; hẹn có địa điểm: /api/events (+ giờ đi /api/phone/punctual);
// ô Ngủ sớm do ngu-som.js vẽ vào #home-ngusom. Chỉ đọc; thiếu dữ liệu thì "Đang chờ dữ liệu".
import * as D from './data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (iso) => String(iso ?? '').slice(11, 16);
const dmy = (iso) => String(iso ?? '').slice(8, 10) + '/' + String(iso ?? '').slice(5, 7);
const PHA = { chua_ngu: ['Chưa tới giờ ngủ', ''], ngu: ['Đang giờ ngủ', 'sleep'], mo_som: ['Đã được mở sớm', 'ok'], goi_day: ['Quá giờ dậy: chuông đang gọi', 'bad'], xong: ['Đã dậy', 'ok'] };
const LY_DO = { ca_sang_645: 'có ca sáng 6:45', co_lich_sang: 'có lịch buổi sáng', cuoi_tuan_khong_lich_sang: 'cuối tuần, không lịch sáng', ngay_thuong_khong_hoc_sang: 'ngày thường, không học sáng' };

const sec = document.createElement('section');
sec.className = 'h-sec h-p6'; sec.setAttribute('aria-labelledby', 'hp6-t');
sec.innerHTML = '<h2 id="hp6-t" class="hp6-h">Đúng giờ và dậy</h2><div class="hp6-grid"><article class="hp6-card" id="hp6-wake"></article>' +
  '<article class="hp6-card" id="hp6-hen"></article><article class="hp6-card ngusom" id="home-ngusom" aria-label="Ngủ sớm"></article></div>';
document.querySelector('#p-home .h-body')?.prepend(sec);

const get = async (u) => { try { const r = await fetch(u, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; } };

async function wake() {
  const el = $('hp6-wake'); if (!el) return;
  const w = await get('/api/phone/wake');
  if (!w?.window) { el.innerHTML = '<h3>Discipline Alarm</h3>' + D.waitHTML('Máy chủ chưa trả khung dậy (/api/phone/wake).'); return; }
  const x = w.window, [pha, cls] = PHA[w.phase] ?? [w.phase, ''];
  const sang = x.lich_sang_dau ? `Lịch sáng đầu tiên ${esc(x.lich_sang_dau.start)} · ${esc(x.lich_sang_dau.title)}` : 'Sáng không có lịch';
  el.innerHTML = `<h3>Discipline Alarm · sáng ${esc(dmy(x.date))}</h3><p class="hp6-big">${esc(hm(x.min_wake))}–${esc(hm(x.max_wake))}</p>` +
    `<p class="hp6-sub">Ngủ từ ${esc(hm(x.bedtime))} · dậy sớm nhất ${esc(hm(x.min_wake))}, muộn nhất ${esc(hm(x.max_wake))}${x.bao_thuc ? ' (báo thức đã đặt)' : ` (${esc(LY_DO[x.ly_do] ?? x.ly_do ?? '')})`}. ${sang}.</p>` +
    `<span class="hp6-pha ${cls}">${esc(pha)}</span>` + (w.proof?.done ? ` <small>đã chứng minh dậy lúc ${esc(hm(w.proof.at))}</small>` : '');
}

async function hen() {
  const el = $('hp6-hen'); if (!el) return;
  const now = new Date(), to = new Date(now.getTime() + 48 * 3600e3);
  const iso = (d) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 19) + '+07:00';
  const [ev, pu] = await Promise.all([D.events(iso(now), iso(to)), get('/api/phone/punctual')]);
  if (!ev) { el.innerHTML = '<h3>Hẹn có địa điểm</h3>' + D.waitHTML('Chưa đọc được lịch (/api/events).'); return; }
  const plans = Object.values(pu?.plans ?? {});
  // Buổi chưa xác minh tuần (dựng theo thứ) không phải hẹn chắc chắn: không đưa vào khối đúng giờ.
  const xs = ev.items.filter((e) => e.place?.name && !e.cancelled && e.tuan_xac_minh !== false && Date.parse(e.start) > now.getTime()).slice(0, 4);
  const li = (e) => {
    const p = plans.find((x) => x.id === e.id && x.start === e.start);
    return `<li><time>${esc(hm(e.start))} ${esc(dmy(e.start))}</time><div><b>${esc(e.title)}</b><small>${esc(e.place.name)}` +
      (p ? ` · đi lúc ${esc(hm(p.nhac_luc))} (~${esc(p.di_phut)} phút)` : '') + '</small></div></li>';
  };
  el.innerHTML = '<h3>Hẹn có địa điểm · 48 giờ tới</h3>' + (xs.length ? `<ul class="hp6-list">${xs.map(li).join('')}</ul>` : '<p class="hp6-sub">Không có buổi học hay hẹn có địa điểm trong 48 giờ tới.</p>') +
    `<p class="hp6-sub">${plans.length ? 'Giờ đi tính theo bộ đúng giờ.' : 'Giờ phải đi: đang chờ dữ liệu (bộ đúng giờ chưa tính chuyến nào).'} Thêm hẹn bằng câu thường ở Trợ lý.</p>`;
}

const css = document.createElement('style');
css.textContent = '.h-p6{margin:0 0 22px}.hp6-h{font-size:20px;margin:0 0 12px}.hp6-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}' +
  '.hp6-card{background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:16px 18px;min-width:0}.hp6-card h3,.hp6-card h2{font-size:15px;margin:0 0 8px}' +
  '.hp6-big{font:700 30px/1.1 "Bricolage Grotesque",sans-serif;margin:0 0 6px;color:var(--ink)}.hp6-sub{font-size:13.5px;color:var(--ink-2);margin:6px 0 0}' +
  '.hp6-pha{display:inline-block;margin-top:10px;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:600;background:var(--blue-wash);color:var(--blue)}' +
  '.hp6-pha.ok{background:var(--green-wash);color:var(--green)}.hp6-pha.bad{background:var(--red-wash);color:var(--red)}.hp6-pha.sleep{background:var(--amber-wash);color:var(--amber)}' +
  '.hp6-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}.hp6-list li{display:grid;grid-template-columns:5.5em 1fr;gap:8px;font-size:14px}' +
  '.hp6-list time{color:var(--blue);font-weight:600}.hp6-list small{display:block;color:var(--ink-3)}' +
  '.hp6-card.ngusom .ns-row{flex-direction:column;align-items:flex-start}' +
  '@media (max-width:1000px){.hp6-grid{grid-template-columns:1fr}}';
document.head.appendChild(css);

wake(); hen();
setInterval(() => { wake(); hen(); }, 5 * 60000);

// ---- Trò chuyện nhanh với AI (dưới khối lịch): POST /api/ai/nhanh {text} → ghế AI đầu tiên gọi được; chi tiết thì mở tab Trợ lý ----
const ai = document.createElement('section');
ai.className = 'h-sec h-ai'; ai.setAttribute('aria-labelledby', 'hai-t');
ai.innerHTML = '<div class="hai-top"><h2 id="hai-t" class="hp6-h">Hỏi nhanh AI</h2><button class="btn ghost" type="button" id="hai-open">Mở Trợ lý</button></div>' +
  '<form class="hai-form" id="hai-form"><input id="hai-q" maxlength="500" autocomplete="off" placeholder="Hỏi một câu ngắn, vd: tối nay nên ôn gì trước?" aria-label="Câu hỏi cho AI">' +
  '<button class="primary" type="submit" id="hai-go">Hỏi</button></form><div class="hai-out" id="hai-out" aria-live="polite"></div>';
sec.after(ai);
$('hai-open').onclick = (e) => { e.stopPropagation(); document.getElementById('t-chat')?.click(); };
$('hai-form').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('hai-q').value.trim(), out = $('hai-out'); if (!q) return;
  $('hai-go').disabled = true; out.innerHTML = '<p class="hp6-sub">Đang hỏi…</p>';
  try {
    const r = await fetch('/api/ai/nhanh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: q }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 404) out.innerHTML = D.waitHTML('Máy chủ LifeAOS chưa có đường hỏi nhanh (/api/ai/nhanh). Dùng tab Trợ lý.', 'Đang chờ máy chủ');
    else if (!r.ok || !j.ok) out.innerHTML = D.waitHTML(j.reason || j.error || 'Mã ' + r.status, 'Chưa hỏi được');
    else out.innerHTML = `<div class="hai-ans"><p>${esc(j.text).replace(/\n/g, '<br>')}</p><small>${esc(j.name || j.from || '')}${j.ms ? ' · ' + (j.ms / 1000).toFixed(1).replace('.', ',') + ' giây' : ''}</small></div>`;
  } catch { out.innerHTML = D.waitHTML('Không gọi được máy chủ LifeAOS.', 'Đang chờ máy chủ'); }
  $('hai-go').disabled = false;
};
const aiCss = document.createElement('style');
aiCss.textContent = '.h-ai{margin:0 0 22px;background:var(--sheet);border:1px solid var(--line);border-radius:14px;padding:16px 18px}.hai-top{display:flex;align-items:center;justify-content:space-between;gap:10px}' +
  '.hai-top .hp6-h{margin:0}.hai-form{display:flex;gap:8px;margin-top:12px}.hai-form input{flex:1;min-width:0;font:inherit;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:9px 12px}' +
  '.hai-ans{margin-top:12px;padding:12px 14px;border-left:3px solid var(--blue);background:var(--blue-wash);border-radius:8px}.hai-ans p{margin:0 0 6px;color:var(--ink)}.hai-ans small{color:var(--ink-3)}';
document.head.appendChild(aiCss);
