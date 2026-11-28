// API vỏ hai tầng dùng khoá: GET /api/free-api/status, /api/web-search/status, /api/tang; POST /api/keys/<tầng> { key } | { xoa: true }.
// Server kiểm 127.0.0.1 + Origin + JSON trước; phản hồi CHỈ có hasKey / savedAt. Tách riêng để test không cần mở cổng.
import { checkTang } from './keys.mjs';

export function createTangApi({ keys, freeApi, webSearch, log = () => {} }) {
  const all = () => ({ 'free-api': freeApi.status(), 'web-search': webSearch.status() });

  /** Trả [mã, thân] hoặc null nếu không phải đường của mô-đun này. */
  function get(path) {
    if (path === '/api/free-api/status') return [200, freeApi.status()];
    if (path === '/api/web-search/status') return [200, webSearch.status()];
    if (path === '/api/tang') return [200, all()];
    return null;
  }

  function post(tang, body) {
    try { checkTang(tang); } catch { return [404, { ok: false, reason: 'tầng không có' }]; }
    if (body && body.xoa === true) {
      const i = keys.del(tang);
      log(`khoa ${tang}: da xoa`);
      return [200, { ok: true, tang, ...i }];
    }
    try {
      const i = keys.set(tang, body?.key);
      log(`khoa ${tang}: da luu`);   // không ghi khoá
      return [200, { ok: true, tang, ...i }];
    } catch (e) {
      // Lời lỗi của checkKey không chứa khoá.
      return [400, { ok: false, reason: String(e?.message || 'khoá không hợp lệ') }];
    }
  }

  return { get, post, all };
}
