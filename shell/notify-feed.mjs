// Luồng thông báo gộp mọi nguồn (data/thong-bao.json): bỏ trùng, giữ nguồn + thời gian + link; ntfy-push đọc mục quan trọng mới.
// Lần đầu đọc một nguồn: mục cũ vào kho với cờ `nen` (không đẩy) để khỏi dội hàng trăm tin cùng lúc.
import { createHash } from 'node:crypto';

const DAY = 864e5;
const KEEP = 800, KEEP_DAYS = 90, CROSS_DAYS = 7;
export const IMPORTANT = /\bhạn\b|deadline|hết hạn|nộp bài|nộp minh chứng|đổi lịch|chuyển lịch|dời lịch|lịch thi|thi giữa kỳ|thi cuối kỳ|kiểm tra|nghỉ học|học bù|thay đổi phòng|đổi phòng|khẩn|gấp|quan trọng/i;

const norm = s => String(s ?? '').toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
export const itemId = (nguon, x) => createHash('sha1').update([nguon, norm(x.tieu_de), String(x.luc ?? '').slice(0, 10), x.link ?? ''].join('|')).digest('hex').slice(0, 16);

/** Ngày giờ lỏng kiểu Outlook/Teams ("10:32", "10:32 AM", "Tue 11/24", "11/24/2026", "24/11/2026") → ISO +07:00 hoặc null. */
export function looseDate(s, now = new Date()) {
  const t = String(s ?? '').trim();
  const vn = new Date(now.getTime() + 7 * 3600e3);
  const Y = vn.getUTCFullYear(), pad = n => String(n).padStart(2, '0');
  const iso = (y, m, d, hh = 0, mm = 0) => (m >= 1 && m <= 12 && d >= 1 && d <= 31) ? `${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:00+07:00` : null;
  let m;
  if ((m = t.match(/^(\d{1,2}):(\d{2})(?: ?([AP]M))?$/i))) {
    let h = +m[1]; if (m[3]) h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0);
    return iso(Y, vn.getUTCMonth() + 1, vn.getUTCDate(), h, +m[2]);
  }
  if ((m = t.match(/^(20\d{2})-(\d{2})-(\d{2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return +m[1] > 12 ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);
  if ((m = t.match(/(?:^|\s)(\d{1,2})\/(\d{1,2})$/))) return iso(Y, +m[1], +m[2]);
  return null;
}

/**
 * Gộp mục mới của một nguồn vào kho. items: [{ tieu_de, noi_dung?, luc?, link?, nguoi_gui? }]. -> số mục mới.
 * Trùng = cùng id, hoặc cùng tiêu đề (đã chuẩn hoá) ở nguồn khác trong 7 ngày (ghi thêm nguồn vào `cung_o`).
 */
export function mergeFeed(store, nguon, items, now = new Date()) {
  const f = store.readJson('thong-bao') ?? { v: 1, da_doc: [], items: [] };
  f.da_doc ??= [];
  const first = !f.da_doc.includes(nguon);
  const nowIso = now.toISOString(), nowMs = now.getTime();
  const byId = new Set(f.items.map(i => i.id));
  let added = 0;
  for (const x of items ?? []) {
    const tieu_de = String(x?.tieu_de ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!tieu_de) continue;
    const id = itemId(nguon, { ...x, tieu_de });
    if (byId.has(id)) continue;
    const twin = f.items.find(i => i.nguon !== nguon && norm(i.tieu_de) === norm(tieu_de) && nowMs - Date.parse(i.thay_luc) < CROSS_DAYS * DAY);
    if (twin) { twin.cung_o = [...new Set([...(twin.cung_o ?? []), nguon])]; byId.add(id); continue; }
    const noi_dung = String(x.noi_dung ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
    f.items.push({ id, nguon, tieu_de, noi_dung, luc: x.luc ?? null, link: /^https:\/\//.test(x.link ?? '') ? x.link : null,
      nguoi_gui: x.nguoi_gui ? String(x.nguoi_gui).slice(0, 80) : null, thay_luc: nowIso,
      quan_trong: x.quan_trong ?? IMPORTANT.test(tieu_de + ' ' + noi_dung), nen: first });
    byId.add(id); added++;
  }
  if (first) f.da_doc.push(nguon);
  if (added || first) {
    f.items = f.items.filter(i => nowMs - Date.parse(i.thay_luc) < KEEP_DAYS * DAY)
      .sort((a, b) => b.thay_luc.localeCompare(a.thay_luc)).slice(0, KEEP);
    store.writeJson('thong-bao', f);
  }
  return added;
}

/** Bỏ một nguồn khỏi kho (khi chủ bỏ tên miền): mục của nguồn đó không hiện nữa. */
export function forgetSource(store, nguon) {
  const f = store.readJson('thong-bao');
  if (!f) return;
  f.items = f.items.filter(i => i.nguon !== nguon);
  f.da_doc = (f.da_doc ?? []).filter(x => x !== nguon);
  store.writeJson('thong-bao', f);
}

/** Tin cho ntfy-push: mục quan trọng, không phải lớp nền, thấy trong 2 ngày gần nhất. */
export function feedEvents(store, now = new Date()) {
  const nowMs = now.getTime();
  return (store.readJson('thong-bao')?.items ?? []).filter(i => i.quan_trong && !i.nen && nowMs - Date.parse(i.thay_luc) < 2 * DAY)
    .map(i => ({ key: `tin:${i.id}`, title: `${i.nguon}: ${i.tieu_de}`.slice(0, 120), message: (i.noi_dung || i.tieu_de).slice(0, 300), priority: 4, tags: ['loudspeaker'] }));
}

const DATE_IN = /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b|\b(20\d{2})-(\d{2})-(\d{2})\b/;
/** Bóc chung: từ các thẻ a/h1-h4/li/tr đã thu trong trang, giữ những dòng có ngày → [{ tieu_de, luc, link }]. */
export function pickNews(entries, max = 40) {
  const seenText = new Set(), seenLink = new Set(), out = [];
  for (const e of entries ?? []) {
    const text = String(e?.text ?? '').replace(/\s+/g, ' ').trim();
    const m = text.match(DATE_IN);
    if (!m || text.length < 12) continue;
    const luc = m[3] ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : `${m[4]}-${m[5]}-${m[6]}`;
    if (+luc.slice(5, 7) > 12 || +luc.slice(8, 10) > 31) continue;
    const tieu_de = text.replace(m[0], ' ').replace(/^[\s|•·:–-]+|[\s|•·:–(-]+$/g, '').replace(/\s+/g, ' ').slice(0, 300);
    if (tieu_de.length < 6) continue;
    const link = /^https:\/\//.test(e.href ?? '') ? e.href : null;
    const key = norm(tieu_de);
    if (seenText.has(key) || (link && seenLink.has(link))) continue;
    // Dòng cha (li/tr) chứa trọn dòng con đã lấy → bỏ dòng dài hơn.
    if ([...seenText].some(k => key.includes(k) || k.includes(key))) continue;
    seenText.add(key); if (link) seenLink.add(link);
    out.push({ tieu_de, luc, link });
    if (out.length >= max) break;
  }
  return out;
}
