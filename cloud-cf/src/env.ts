import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';

export interface Env {
  DB: D1Database;
  OAUTH_KV: KVNamespace;
  /** Khoá HMAC của lối đẩy (≥ 32 ký tự), chỉ laptop biết. */
  PUSH_KEY: string;
  /** sha256 hex của mã thiết bị app, ngăn bằng dấu phẩy. */
  DEVICE_TOKEN_HASHES: string;
  /** sha256 hex của mã chủ dùng ở trang đăng nhập OAuth. */
  OWNER_KEY_HASH: string;
  OAUTH_PROVIDER: OAuthHelpers;
}
