// Truy vấn đọc dùng chung cho API app và MCP. Mọi kết quả kèm cap_nhat_luc (giờ laptop chụp bảng) và may_day_luc (lần đẩy cuối, bảng bất kỳ).
import { BANG } from './bang';
import type { Env } from './env';

export const TRANG_MAC_DINH = 200, TRANG_TOI_DA = 500;

export interface Loc { tu?: string; den?: string; nhom?: string; mon?: string; danh_muc?: string; q?: string; limit?: number; offset?: number }

async function meta(env: Env, bang: string) {
  const r = await env.DB.prepare('SELECT cap_nhat_luc, so_hang FROM bang_meta WHERE bang = ?').bind(bang).first<{ cap_nhat_luc: string; so_hang: number }>();
  const m = await env.DB.prepare('SELECT max(nhan_luc) AS m FROM bang_meta').first<{ m: string | null }>();
  return { cap_nhat_luc: r?.cap_nhat_luc ?? null, may_day_luc: m?.m ?? null, co_du_lieu: !!r };
}

export async function tongQuan(env: Env) {
  const { results } = await env.DB.prepare('SELECT bang, so_hang, cap_nhat_luc, nhan_luc FROM bang_meta ORDER BY bang').all();
  const nguon = (await env.DB.prepare('SELECT * FROM nguon ORDER BY ten').all()).results;
  const may = results.reduce<string | null>((a, r) => (!a || String(r.nhan_luc) > a ? String(r.nhan_luc) : a), null);
  return { may_day_luc: may, cap_nhat_luc: may, bang: results, nguon };
}

/** Đọc một bảng có phân trang (không bao giờ cắt dòng: lặp offset tới total). */
export async function docBang(env: Env, bang: string, loc: Loc = {}) {
  const b = BANG[bang];
  if (!b || bang === 'nguon') throw new Error('bảng lạ');
  const limit = Math.min(TRANG_TOI_DA, Math.max(1, Math.trunc(Number(loc.limit) || TRANG_MAC_DINH)));
  const offset = Math.max(0, Math.trunc(Number(loc.offset) || 0));
  const where: string[] = [], arg: (string | number)[] = [];
  if (bang === 'lich') {
    if (loc.tu) { where.push('coalesce(ket_thuc, bat_dau) >= ?'); arg.push(loc.tu); }
    if (loc.den) { where.push('bat_dau <= ?'); arg.push(loc.den); }
  }
  if (bang === 'ngoai_khoa' && loc.nhom) { where.push('nhom = ?'); arg.push(loc.nhom); }
  if (bang === 'inbox_tep') {
    if (loc.mon) { where.push('(thu_muc = ? OR mon_ma = ?)'); arg.push(loc.mon, loc.mon.toUpperCase()); }
    if (loc.danh_muc) { where.push('danh_muc = ?'); arg.push(loc.danh_muc); }
    if (loc.q) { where.push("lower(replace(ten, '_', ' ')) LIKE ?"); arg.push(`%${loc.q.toLowerCase().replace(/_/g, ' ')}%`); }
  }
  const w = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const total = (await env.DB.prepare(`SELECT count(*) AS n FROM ${bang}${w}`).bind(...arg).first<{ n: number }>())?.n ?? 0;
  const { results } = await env.DB.prepare(`SELECT * FROM ${bang}${w} ORDER BY ${b.sap} LIMIT ? OFFSET ?`).bind(...arg, limit, offset).all();
  return { bang, ...(await meta(env, bang)), total, limit, offset, hang: results };
}

/** Mục lục Inbox: thư mục → danh mục → số tệp (đủ, không phân trang: vài trăm cặp). */
export async function mucLucInbox(env: Env) {
  const { results } = await env.DB.prepare(
    'SELECT thu_muc, mon_ma, la_mon, danh_muc, count(*) AS so_tep FROM inbox_tep GROUP BY thu_muc, mon_ma, la_mon, danh_muc ORDER BY thu_muc, danh_muc').all();
  return { bang: 'inbox_tep', ...(await meta(env, 'inbox_tep')), total: results.length, hang: results };
}
