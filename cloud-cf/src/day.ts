// Lối ghi duy nhất: laptop đẩy bảng đã đổi. Ký HMAC-SHA256(PUSH_KEY, luc \n nonce \n thân), lệch giờ ≤ 5 phút, nonce dùng một lần.
import { BANG, MAX_HANG, chuanHang } from './bang';
import type { Env } from './env';

export const LECH_MS = 5 * 60_000;
export const MAX_THAN = 2_000_000;
const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;
const enc = new TextEncoder();

const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function kyHmac(khoa: string, chuoi: Uint8Array): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(khoa), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, chuoi));
}

export function bangNhau(a: string, b: string): boolean {
  const A = enc.encode(a), B = enc.encode(b);
  if (A.length !== B.length || A.length === 0) return false;
  let d = 0;
  for (let i = 0; i < A.length; i++) d |= A[i] ^ B[i];
  return d === 0;
}

const json = (code: number, o: unknown) => Response.json(o, { status: code, headers: { 'Cache-Control': 'no-store' } });

export async function nhanDay(req: Request, env: Env, nowMs = Date.now()): Promise<Response> {
  if (req.method !== 'POST') return json(405, { loi: 'chỉ POST' });
  if (!env.PUSH_KEY || env.PUSH_KEY.length < 32) return json(503, { loi: 'chưa đặt PUSH_KEY' });
  const len = Number(req.headers.get('Content-Length'));
  if (!Number.isFinite(len) || len <= 0) return json(411, { loi: 'thiếu Content-Length' });
  if (len > MAX_THAN) return json(413, { loi: 'thân quá lớn' });
  const luc = req.headers.get('X-UC-Luc') ?? '', nonce = req.headers.get('X-UC-Nonce') ?? '', ky = req.headers.get('X-UC-Ky') ?? '';
  const lucMs = Number(luc);
  if (!/^\d{10,16}$/.test(luc) || !NONCE_RE.test(nonce) || !ky) return json(401, { loi: 'thiếu chữ ký' });
  if (Math.abs(nowMs - lucMs) > LECH_MS) return json(401, { loi: 'giờ ký lệch quá 5 phút' });
  const than = new Uint8Array(await req.arrayBuffer());
  if (than.length > MAX_THAN) return json(413, { loi: 'thân quá lớn' });
  const dau = enc.encode(`${luc}\n${nonce}\n`), chuoi = new Uint8Array(dau.length + than.length);
  chuoi.set(dau); chuoi.set(than, dau.length);
  if (!bangNhau(await kyHmac(env.PUSH_KEY, chuoi), ky)) return json(401, { loi: 'sai chữ ký' });

  try { await env.DB.prepare('INSERT INTO nonce_da_dung (nonce, luc) VALUES (?, ?)').bind(nonce, nowMs).run(); }
  catch { return json(409, { loi: 'nonce đã dùng' }); }
  await env.DB.prepare('DELETE FROM nonce_da_dung WHERE luc < ?').bind(nowMs - 3 * LECH_MS).run();

  let p: { chup_luc?: unknown; bang?: unknown };
  try { p = JSON.parse(new TextDecoder().decode(than)); } catch { return json(400, { loi: 'JSON hỏng' }); }
  const chup = typeof p?.chup_luc === 'string' && Number.isFinite(Date.parse(p.chup_luc)) ? new Date(Date.parse(p.chup_luc)).toISOString() : null;
  if (!chup || !p.bang || typeof p.bang !== 'object') return json(400, { loi: 'thiếu chup_luc / bang' });

  const nhan = new Date(nowMs).toISOString(), lenh: D1PreparedStatement[] = [], ket: Record<string, number> = {};
  for (const [ten, goi] of Object.entries(p.bang as Record<string, unknown>)) {
    const b = BANG[ten];
    if (!b) return json(400, { loi: `bảng lạ: ${ten.slice(0, 40)}` });
    const g = goi as { bam?: unknown; hang?: unknown };
    if (typeof g?.bam !== 'string' || !/^[0-9a-f]{64}$/.test(g.bam) || !Array.isArray(g.hang)) return json(400, { loi: `${ten}: cần bam + hang` });
    if (g.hang.length > MAX_HANG) return json(413, { loi: `${ten}: quá ${MAX_HANG} hàng` });
    const cot = Object.keys(b.cot), sql = `INSERT OR REPLACE INTO ${ten} (${cot.join(', ')}) VALUES (${cot.map(() => '?').join(', ')})`;
    lenh.push(env.DB.prepare(`DELETE FROM ${ten}`));
    const khoa = new Set<unknown>();
    for (const [i, h] of g.hang.entries()) {
      const r = chuanHang(b, h);
      if (!r) return json(400, { loi: `${ten}: hàng ${i} sai kiểu hoặc thiếu cột bắt buộc` });
      if (khoa.has(r[b.khoa])) return json(400, { loi: `${ten}: hàng ${i} trùng khoá` });
      khoa.add(r[b.khoa]);
      lenh.push(env.DB.prepare(sql).bind(...cot.map(c => r[c])));
    }
    lenh.push(env.DB.prepare('INSERT OR REPLACE INTO bang_meta (bang, bam, so_hang, cap_nhat_luc, nhan_luc) VALUES (?, ?, ?, ?, ?)')
      .bind(ten, g.bam, g.hang.length, chup, nhan));
    ket[ten] = g.hang.length;
  }
  if (lenh.length) await env.DB.batch(lenh);
  return json(200, { ok: true, bang: ket, nhan_luc: nhan });
}
