// Worker gương dữ liệu UC (G1): /day (laptop đẩy, ký HMAC), /api/v1/* (app, mã thiết bị), /mcp (connector, OAuth 1 tài khoản).
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { apiDoc } from './api';
import { authorize, SCOPE } from './dang-nhap';
import { nhanDay } from './day';
import type { Env } from './env';
import { mcpHandler } from './mcp';

const defaultHandler = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === '/day') return nhanDay(req, env);
    if (path.startsWith('/api/v1/')) return apiDoc(req, env, path);
    if (path === '/authorize') return authorize(req, env);
    if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
    return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
  },
};

// resourceMetadata cần URL tuyệt đối của chính Worker: lấy từ origin của yêu cầu (không chép cứng tên miền / tài khoản).
const theoOrigin = new Map<string, OAuthProvider<Env>>();
function provider(origin: string) {
  let p = theoOrigin.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: mcpHandler as never,
      defaultHandler: defaultHandler as never,
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: [SCOPE],
      requiredScopes: [SCOPE],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
      accessTokenTTL: 3600,
    });
    theoOrigin.set(origin, p);
  }
  return p;
}

export default {
  fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return provider(new URL(req.url).origin).fetch(req, env, ctx);
  },
};
