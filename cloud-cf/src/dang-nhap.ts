// Trang /authorize của OAuth một tài khoản: chủ gõ "mã chủ" (Worker chỉ giữ sha256 trong secret OWNER_KEY_HASH).
// Sai quá 5 lần / 15 phút → từ chối mọi lần thử tới khi hết khung (chống dò).
import { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { sha256Hex } from './api';
import { bangNhau } from './day';
import type { Env } from './env';

export const SCOPE = 'uc:doc';
const KHUNG_SAI_MS = 15 * 60_000, SAI_TOI_DA = 5;
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const html = (body: string, headers = new Headers(), status = 200) => {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>UC: đăng nhập connector</title><style>body{font:16px system-ui;max-width:28rem;margin:2rem auto;padding:0 1rem}input,button{font:inherit;padding:.5rem;width:100%;margin:.4rem 0}</style>${body}`,
    { status, headers });
};

async function quaSai(env: Env, now: number) {
  await env.DB.prepare('DELETE FROM dang_nhap_sai WHERE luc < ?').bind(now - KHUNG_SAI_MS).run();
  const n = (await env.DB.prepare('SELECT count(*) AS n FROM dang_nhap_sai').first<{ n: number }>())?.n ?? 0;
  return n >= SAI_TOI_DA;
}

export async function authorize(req: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER, now = Date.now();
  try {
    if (req.method === 'GET') {
      const ar = await oauth.parseAuthRequest(req);
      const d = await oauth.describeConsent(ar);
      const c = await oauth.beginConsent(ar);
      return html(`<h1>Connector UC (chỉ đọc)</h1><p>Cấp quyền đọc gương dữ liệu UC cho <strong>${esc(String(d.redirectHost ?? ''))}</strong>.</p>
<form method="post"><input type="hidden" name="handle" value="${esc(c.handle)}"><label>Mã chủ<input type="password" name="ma" autocomplete="current-password" required></label>
<button name="decision" value="approve">Cho phép</button><button name="decision" value="deny">Từ chối</button></form>`, c.headers);
    }
    if (req.method !== 'POST') return new Response('chỉ GET / POST', { status: 405 });
    const f = await req.formData(), handle = String(f.get('handle') ?? '');
    if (f.get('decision') !== 'approve') {
      const d = await oauth.denyConsent(req, handle);
      return new Response(null, { status: 302, headers: d.headers });
    }
    if (await quaSai(env, now)) return html('<p>Sai quá nhiều lần. Thử lại sau 15 phút.</p>', new Headers(), 429);
    const ma = String(f.get('ma') ?? '');
    const dung = !!env.OWNER_KEY_HASH && ma.length >= 16 && bangNhau((await sha256Hex(ma)), env.OWNER_KEY_HASH.trim().toLowerCase());
    if (!dung) {
      await env.DB.prepare('INSERT INTO dang_nhap_sai (luc) VALUES (?)').bind(now).run();
      return html('<p>Mã chủ sai. Mở lại connector để thử lại.</p>', new Headers(), 403);
    }
    const ok = await oauth.approveConsent(req, handle, { scope: [SCOPE] });
    const { redirectTo } = await oauth.completeAuthorization({ request: ok.request, userId: 'chu', metadata: {}, scope: [SCOPE], props: { userId: 'chu' } });
    ok.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: ok.headers });
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError)
      return html(`<p>${esc(e instanceof AuthorizationError ? e.description ?? 'Yêu cầu không hợp lệ' : 'Không xác minh được ứng dụng.')}</p>`, new Headers(), 400);
    throw e;
  }
}
