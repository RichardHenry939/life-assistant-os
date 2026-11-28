// Ghế phân loại lịch: 5 loại, mỗi loại một luật nhắc / khoá / huỷ; tách câu thường thành bản nháp sự kiện. Hàm thuần, giờ hiện tại là tham số.
// Luật đúng giờ (nhắc theo thời gian đi + khoá) chỉ áp khi có địa điểm; huỷ bị chặn trong 30 phút cuối, trừ buổi học có lý do.

export const KINDS = Object.freeze(['hoc', 'thi', 'hen', 'tu_to_chuc', 'ca_nhan']);
export const TEN_LOAI = Object.freeze({ hoc: 'Buổi học', thi: 'Thi', hen: 'Hẹn với người khác', tu_to_chuc: 'Tự tổ chức (có địa điểm)', ca_nhan: 'Việc cá nhân' });
export const KHOA_HUY_PHUT = 30;
export const LY_DO_TOI_THIEU = 8;

// huy: 'khong' = không huỷ trong UC; 'ly_do_30p' = trong 30 phút cuối vẫn huỷ được nếu có lý do; 'chan_30p' = chặn trong 30 phút cuối.
// hoi_bao: khi huỷ phải trả lời "đã báo huỷ cho ai chưa". dem_phut: nhắc sớm thêm (hẹn có người chờ mình).
export const RULES = Object.freeze({
  hoc:        Object.freeze({ nhac: true, khoa: true,  huy: 'ly_do_30p', hoi_bao: true,  dem_phut: 0 }),
  thi:        Object.freeze({ nhac: true, khoa: true,  huy: 'khong',     hoi_bao: false, dem_phut: 10 }),
  hen:        Object.freeze({ nhac: true, khoa: true,  huy: 'chan_30p',  hoi_bao: true,  dem_phut: 5 }),
  tu_to_chuc: Object.freeze({ nhac: true, khoa: true,  huy: 'chan_30p',  hoi_bao: false, dem_phut: 0 }),
  ca_nhan:    Object.freeze({ nhac: true, khoa: false, huy: 'chan_30p',  hoi_bao: false, dem_phut: 0 }),
});

const hasPlace = ev => !!(ev?.place && String(ev.place.name ?? '').trim());
export const rulesOf = ev => RULES[ev?.kind] ?? RULES.ca_nhan;
/** Sự kiện có áp luật đúng giờ (nhắc theo thời gian đi + khoá) không. */
export const punctualApplies = ev => !ev?.cancelled && rulesOf(ev).khoa && hasPlace(ev);

/** Kiểm huỷ được không. Trả { ok:true } hoặc { ok:false, code, msg, hoi? }. */
export function canCancel(ev, nowMs, { reason = '', da_bao } = {}) {
  if (!ev) return { ok: false, code: 'khong_co', msg: 'Không có sự kiện này.' };
  if (ev.cancelled) return { ok: false, code: 'da_huy', msg: 'Sự kiện đã huỷ rồi.' };
  const r = rulesOf(ev);
  if (r.huy === 'khong') return { ok: false, code: 'thi', msg: 'Lịch thi do trường xếp, không huỷ trong UC.' };
  const start = Date.parse(ev.start), end = ev.end ? Date.parse(ev.end) : start;
  if (!Number.isFinite(start)) return { ok: false, code: 'gio', msg: 'Sự kiện thiếu giờ bắt đầu.' };
  if (nowMs > Math.max(start, end)) return { ok: false, code: 'da_qua', msg: 'Sự kiện đã qua.' };
  const why = String(reason ?? '').trim();
  if (start - nowMs < KHOA_HUY_PHUT * 60e3) {
    if (r.huy !== 'ly_do_30p') return { ok: false, code: 'khoa_30p', msg: `Không huỷ được trong ${KHOA_HUY_PHUT} phút cuối trước giờ hẹn.` };
    if (why.length < LY_DO_TOI_THIEU) return { ok: false, code: 'can_ly_do', msg: `Còn dưới ${KHOA_HUY_PHUT} phút: huỷ buổi học phải ghi lý do (ít nhất ${LY_DO_TOI_THIEU} ký tự).` };
  } else if (nowMs >= start && r.huy !== 'ly_do_30p') return { ok: false, code: 'da_bat_dau', msg: 'Sự kiện đã bắt đầu.' };
  if (r.hoi_bao && !String(da_bao ?? '').trim()) return { ok: false, code: 'hoi_bao', msg: 'Đã báo huỷ cho ai chưa?', hoi: 'Đã báo huỷ cho ai chưa? (ghi tên người đã báo, hoặc "chưa")' };
  return { ok: true };
}

/** "Chưa báo" → UC nhắc báo sau khi huỷ. */
export const chuaBao = s => /^\s*(chưa|chua|không|khong|ko|no)\b/i.test(String(s ?? ''));

// --- Tách câu thường ---
const HOUR = 3600e3;
const dayOf = ms => new Date(ms + 7 * HOUR).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
const wdOf = day => (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;   // 0 = T2 … 6 = CN
const pad = n => String(n).padStart(2, '0');
const iso = (day, h, m) => `${day}T${pad(h)}:${pad(m)}:00+07:00`;

// Bỏ dấu giữ nguyên độ dài chuỗi → chỉ số khớp trên bản không dấu cắt được bản gốc.
function strip(s) {
  let out = '';
  for (const c of s) {
    const b = c === 'đ' ? 'd' : c === 'Đ' ? 'D' : c.normalize('NFD')[0];
    out += b.length === c.length ? b : c;
  }
  return out.toLowerCase();
}

const THU = { 2: 0, hai: 0, 3: 1, ba: 1, 4: 2, tu: 2, 5: 3, nam: 3, 6: 4, sau: 4, 7: 5, bay: 5 };
const EVENING = /\b(phim|nhau|an toi|karaoke|game|da bong|bar|concert|hoa nhac)\b/;
const ASK = /\b(gi|nao|bao gio|may gio|khi nao|the nao|sao|bao nhieu)\b|\?\s*$/;
const CMD = /^\s*(them lich|dat lich|lich|nhac toi|nhac minh|ghi lich)\s*[:,-]?\s*/;
const STOP = /\s+(?:voi|cung|luc|vao luc|vao|tu|den|hom nay|ngay mai|mai|ngay kia|toi nay|sang nay|chieu nay|thu (?:\d|hai|ba|tu|nam|sau|bay)|chu nhat)\b|\s*[,.;!?(]|\s+\d{1,2}\s*(?:h|g|gio|:)\s*\d{0,2}(?![a-z])/;

/** Câu thường → bản nháp sự kiện. now: Date. Trả { la_lich, title, start, end?, place?, kind, voi?, gio_mo_ho?, thieu[] }. */
export function parseSentence(text, now = new Date()) {
  const orig = String(text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 300);
  const base = strip(orig), lower = orig.toLowerCase();
  const plain = !/[^\x00-\x7f]/.test(orig);   // gõ không dấu: "toi" là "tối", "thi" là "thi"
  const cut = [];   // khoảng [a, b) bỏ khỏi tiêu đề
  const nowMs = now.getTime(), today = dayOf(nowMs);
  const cmd = base.match(CMD);
  if (cmd && cmd[0]) cut.push([0, cmd[0].length]);

  // Ngày
  let day = null, dateWord = false, m;
  const findCut = (re, fn) => { const r = re.exec(base); if (r) { fn(r); cut.push([r.index, r.index + r[0].length]); dateWord = true; } return r; };
  findCut(/\b(hom nay|toi nay|sang nay|chieu nay|trua nay|dem nay)\b/, () => { day = today; });
  if (!day) findCut(/\b(?:ngay mai|mai)\b/, () => { day = addDays(today, 1); });
  if (!day) findCut(/\bngay kia\b/, () => { day = addDays(today, 2); });
  if (!day) findCut(/(?<![a-z])mot(?![a-z])/, r => { if (lower.slice(r.index, r.index + 3) === 'mốt' || plain) day = addDays(today, 2); });
  if (!day) findCut(/\b(?:thu (\d|hai|ba|tu|nam|sau|bay)|(chu nhat|cn))\b/, r => {
    const want = r[2] ? 6 : THU[r[1]];
    if (want == null) return;
    let k = (want - wdOf(today) + 7) % 7;
    day = addDays(today, k);   // hôm nay đúng thứ đó mà giờ đã qua → xử ở dưới (sang tuần sau)
  });
  if (!day) findCut(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, r => {
    const y = r[3] ? (r[3].length === 2 ? 2000 + +r[3] : +r[3]) : +today.slice(0, 4);
    const d = `${y}-${pad(+r[2])}-${pad(+r[1])}`;
    if (!Number.isNaN(Date.parse(d))) day = !r[3] && d < today ? `${y + 1}${d.slice(4)}` : d;
  });
  if (!day) findCut(/\bngay (\d{1,2})\b/, r => {
    const d = `${today.slice(0, 8)}${pad(+r[1])}`;
    if (!Number.isNaN(Date.parse(d))) day = d >= today ? d : (() => { const t = new Date(today + 'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + 1); return t.toISOString().slice(0, 8) + pad(+r[1]); })();
  });
  const wasWeekday = /\b(thu (\d|hai|ba|tu|nam|sau|bay)|chu nhat|cn)\b/.test(base);

  // Buổi
  let buoi = null;
  const rb = /(?<![a-z])(sang|trua|chieu|toi|dem)(?![a-z])/g;
  for (let r; (r = rb.exec(base));) {
    const o = lower.slice(r.index, r.index + r[0].length);
    if (r[1] === 'toi' && !plain && o !== 'tối') continue;   // "tôi" (ngôi thứ nhất) không phải "tối"
    buoi = r[1]; cut.push([r.index, r.index + r[0].length]); break;
  }

  // Giờ: "7h30", "7 giờ rưỡi", "19:30"; hai giờ nối bằng "đến / - / tới" → giờ kết thúc
  const times = [];
  const rt = /(?<![\w/])(\d{1,2})\s*(?:(h|g|gio)(?![a-z])\s*(\d{1,2})?(?:\s*(?:p|phut)(?![a-z]))?(\s*ruoi)?|:(\d{2}))(?![\d/])/g;
  for (let r; (r = rt.exec(base));) {
    const h = +r[1], mi = r[5] != null ? +r[5] : r[4] ? 30 : r[3] != null ? +r[3] : 0;
    if (h > 23 || mi > 59) continue;
    times.push({ h, m: mi, a: r.index, b: r.index + r[0].length });
  }
  const tCut = times.slice(0, 2);
  for (const t of tCut) cut.push([t.a, t.b]);
  const lucRe = /\b(?:vao luc|luc|vao|tu)\s*$/;
  for (const t of tCut) { const pre = base.slice(0, t.a).match(lucRe); if (pre) cut.push([t.a - pre[0].length, t.a]); }
  if (tCut.length === 2) { const mid = base.slice(tCut[0].b, tCut[1].a).match(/^\s*(?:den|toi|-|–)\s*$/); if (mid) cut.push([tCut[0].b, tCut[1].a]); else tCut.length = 1; }

  // Người đi cùng
  let voi = null;
  const rv = /(?<![a-z])(voi|cung)\s+(.+?)(?=\s+(?:luc|vao|tai|o|hom nay|ngay mai|mai|toi nay|sang nay|chieu nay|thu \w+)\b|\s*[,.;!?]|\s+\d{1,2}\s*(?:h|g|gio|:)|$)/.exec(base);
  if (rv && (plain || /^(với|cùng)$/.test(lower.slice(rv.index, rv.index + rv[1].length)))) {
    voi = orig.slice(rv.index + rv[1].length + 1, rv.index + rv[0].length).trim();
    cut.push([rv.index, rv.index + rv[0].length]);
  }

  // Địa điểm: sau "tại / ở"; tên viết hoa đứng ngay trước (CGV tại Times City) ghép vào
  let place = null;
  const rp = /(?<![a-z])(tai|o)\s+/g;
  for (let r; (r = rp.exec(base));) {
    const o = lower.slice(r.index, r.index + r[1].length);
    if (!(o === 'tại' || o === 'ở' || (plain && r[1] === 'tai'))) continue;
    const s = r.index + r[0].length, rest = base.slice(s), st = STOP.exec(rest);
    const e = s + (st ? st.index : rest.length);
    let name = orig.slice(s, e).trim();
    if (!name) continue;
    const brand = orig.slice(0, r.index).match(/(?:^|\s)([A-Z][A-Z0-9&]{1,9})\s*$/);
    if (brand && !name.startsWith(brand[1])) name = brand[1] + ' ' + name;
    place = { name: name.slice(0, 120) };
    cut.push([r.index, e]);
    break;
  }
  if (!place) { const room = orig.match(/\b([A-Z]{1,3}\d{0,2}[A-Z]?-\d{3}[A-Z]?)\b/); if (room) place = { name: room[1] }; }
  // Không có "tại / ở": cụm từ viết hoa liền nhau mở đầu bằng tên hãng (CGV Times City) hoặc chứa từ chỉ nơi chốn là địa điểm.
  // Bẫy: tên người (Nguyễn Văn An) cũng là cụm viết hoa → không nhận nếu không có hãng / từ nơi chốn.
  if (!place) {
    const rc = /(?<=\s)(\p{Lu}[\p{L}\d&'.]*(?:\s+\p{Lu}[\p{L}\d&'.]*)+)/gu;
    const VENUE = /(?<!\p{L})(City|Mall|Plaza|Center|Centre|Park|Tower|Cafe|Coffee|Fitness|Gym|Rạp|Hồ|Công Viên|Sân|Thư Viện|Nhà Văn Hoá|Nhà Văn Hóa|Phố)(?!\p{L})/iu;
    for (let r; (r = rc.exec(orig));) {
      if (cut.some(([a, b]) => r.index < b && a < r.index + r[0].length)) continue;
      const brand = r[0].match(/^[A-Z][A-Z0-9&]{1,9}(?=\s)/);
      if (!brand && !VENUE.test(r[0])) continue;
      place = { name: r[0].slice(0, 120) };
      cut.push([r.index + (brand ? brand[0].length : 0), r.index + r[0].length]);
      break;
    }
  }

  // Loại
  const kw = (dau, khong) => (plain ? khong.test(base) : dau.test(lower));
  let kind;
  if (kw(/(?<!\p{L})(thi|kiểm tra|bảo vệ đồ án|giữa kỳ|cuối kỳ)(?!\p{L})/u, /\b(thi|kiem tra|bao ve)\b/)) kind = 'thi';
  else if (kw(/(?<!\p{L})(học|tiết|thí nghiệm|thực hành|seminar)(?!\p{L})/u, /\b(hoc|tiet|thi nghiem|thuc hanh|seminar)\b/)) kind = 'hoc';
  else if (voi || kw(/(?<!\p{L})(hẹn|gặp|bạn|mời|nhóm|cùng nhau)(?!\p{L})/u, /\b(hen|gap|ban be|ban|moi|nhom)\b/)) kind = 'hen';
  else kind = place ? 'tu_to_chuc' : 'ca_nhan';

  // Giờ AM/PM theo buổi; không có buổi thì đoán, đánh dấu mơ hồ để giao diện cho đổi
  let start = null, end = null, gio_mo_ho = null;
  const thieu = [];
  if (tCut.length) {
    let d = day ?? today;
    const resolve = (t, withAlt) => {
      let h = t.h; let alt = null;
      if (buoi === 'chieu' || buoi === 'toi') { if (h < 12) h += 12; }
      else if (buoi === 'trua') { if (h <= 3) h += 12; }
      else if (buoi === 'dem') { if (h >= 7 && h < 12) h += 12; }
      else if (!buoi && h >= 1 && h <= 11) {
        const am = h, pm = h + 12;
        const fut = x => Date.parse(iso(d, x, t.m)) >= nowMs;
        if (h <= 5) h = pm;
        else if (EVENING.test(base)) h = pm;
        else if (d === today && !fut(am) && fut(pm)) h = pm;
        alt = h === am ? pm : am;
        if (withAlt) gio_mo_ho = { chon: `${pad(h)}:${pad(t.m)}`, khac: `${pad(alt)}:${pad(t.m)}` };
      }
      return h;
    };
    const h0 = resolve(tCut[0], true);
    if (buoi === 'dem' && h0 < 6 && (day == null || day === today)) d = addDays(d, 1);
    if (Date.parse(iso(d, h0, tCut[0].m)) < nowMs && (!dateWord || wasWeekday)) d = addDays(d, wasWeekday ? 7 : 1);
    start = iso(d, h0, tCut[0].m);
    if (gio_mo_ho) { gio_mo_ho.chon_iso = start; gio_mo_ho.khac_iso = iso(d, +gio_mo_ho.khac.slice(0, 2), tCut[0].m); }
    if (tCut[1]) { let h1 = resolve(tCut[1], false); if (h1 < h0 && h1 + 12 <= 23) h1 += 12; const e = iso(d, h1, tCut[1].m); if (e > start) end = e; }
  } else thieu.push('gio');

  // Tiêu đề = câu trừ phần đã tách
  const keep = new Array(orig.length).fill(true);
  for (const [a, b] of cut) for (let i = Math.max(0, a); i < Math.min(orig.length, b); i++) keep[i] = false;
  let title = orig.split('').filter((_, i) => keep[i]).join('').replace(/\s+/g, ' ').replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, '');
  title = title.replace(/^(tôi|toi|mình|minh|em)\s+/i, '').replace(/^(sẽ|se)\s+/i, '').replace(/^(đi|di)\s+/i, '').trim();
  title = title ? title[0].toUpperCase() + title.slice(1) : '';
  if (!title) thieu.push('tieu_de');

  const la_lich = !!title && !ASK.test(base) && (!!cmd?.[0] || tCut.length > 0 || dateWord || /^(di|hen|gap)\s/.test(base.slice(cmd?.[0]?.length ?? 0)));
  const out = { la_lich, title: title.slice(0, 160), start, kind, thieu };
  if (end) out.end = end;
  if (place) out.place = place;
  if (voi) out.voi = voi.slice(0, 80);
  if (gio_mo_ho) out.gio_mo_ho = gio_mo_ho;
  return out;
}
