// API đọc cho app điện thoại: Authorization: Bearer <mã thiết bị>. Worker chỉ giữ sha256 của mã (secret DEVICE_TOKEN_HASHES).
import { bangNhau } from './day';
import { docBang, mucLucInbox, tongQuan } from './doc';
import type { Env } from './env';

const DUONG: Record<string, string> = { lich: 'lich', han: 'han', thi: 'lich_thi', 'ngoai-khoa': 'ngoai_khoa', inbox: 'inbox_tep' };

export async function sha256Hex(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function maThietBiDung(req: Request, env: Env): Promise<boolean> {
  const m = (req.headers.get('Authorization') ?? '').match(/^Bearer ([\x21-\x7e]{24,256})$/);
  if (!m) return false;
  const h = await sha256Hex(m[1]);
  let ok = false;
  for (const x of (env.DEVICE_TOKEN_HASHES ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)) ok = bangNhau(x, h) || ok;
  return ok;
}

const json = (code: number, o: unknown) => Response.json(o, { status: code, headers: { 'Cache-Control': 'no-store' } });

export async function apiDoc(req: Request, env: Env, path: string): Promise<Response> {
  if (req.method !== 'GET') return json(405, { loi: 'chỉ GET' });
  if (!(await maThietBiDung(req, env))) return json(401, { loi: 'mã thiết bị sai' });
  const u = new URL(req.url), q = Object.fromEntries(u.searchParams);
  const ten = path.slice('/api/v1/'.length);
  if (ten === 'tong-quan') return json(200, await tongQuan(env));
  if (ten === 'inbox/muc-luc') return json(200, await mucLucInbox(env));
  const bang = DUONG[ten];
  if (!bang) return json(404, { loi: 'không có' });
  return json(200, await docBang(env, bang, { ...q, limit: Number(q.limit), offset: Number(q.offset) }));
}
