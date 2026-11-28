# cloud-cf: gương dữ liệu UC trên Cloudflare (G1)

Worker + D1 giữ bản cuối các bảng UC để app điện thoại và connector đọc khi laptop tắt. Chưa deploy. Các bước chủ tự làm: `HUONG-DAN-CHU.md`.

Laptop chụp dữ liệu và đẩy lên (`tools/day-len-may.mjs`). Mây chỉ lưu rồi trả lại, không đọc nguồn trường.

## Đường dẫn

| Đường | Ai gọi | Xác thực |
|---|---|---|
| `POST /day` | laptop (`tools/day-len-may.mjs`) | `X-UC-Luc` (ms), `X-UC-Nonce` (16–64 ký tự, dùng một lần), `X-UC-Ky` = base64url(HMAC-SHA256(`PUSH_KEY`, `luc\nnonce\nthân`)). Lệch giờ ≤ 5 phút, thân ≤ 2 MB, ≤ 5000 hàng/bảng, có `Content-Length` |
| `GET /api/v1/tong-quan` · `lich?tu=&den=` · `han` · `thi` · `ngoai-khoa?nhom=` · `inbox?mon=&danh_muc=&q=` · `inbox/muc-luc` | app điện thoại | `Authorization: Bearer <mã thiết bị>`; Worker chỉ giữ sha256 (`DEVICE_TOKEN_HASHES`). Sai → 401 |
| `/mcp` | connector claude.ai | OAuth 2.1 (đăng ký client động, PKCE), trang `/authorize` hỏi "mã chủ" (Worker chỉ giữ sha256 `OWNER_KEY_HASH`; sai 5 lần / 15 phút thì khoá 15 phút) |
| `/.well-known/oauth-*`, `/oauth/token`, `/oauth/register` | client OAuth | do thư viện phục vụ |

Mọi phản hồi đọc có `cap_nhat_luc` (giờ laptop chụp bảng đó) và `may_day_luc` (lần đẩy cuối của bảng bất kỳ), cùng `total`, `limit` (≤ 500), `offset`. Muốn lấy hết thì lặp `offset` tới `total`, không có cắt dòng.

Công cụ MCP (chỉ đọc): `uc_tong_quan`, `uc_lich`, `uc_han`, `uc_thi`, `uc_ngoai_khoa`, `uc_inbox_muc_luc`, `uc_inbox`.

## Bảng D1 (`schema.sql`)

`lich`, `han`, `lich_thi` (`trang_thai` = du_kien | sap_thi | da_thi, ngày chưa rõ = NULL), `ngoai_khoa` (nhóm cua_toi | mo), `inbox_tep` (tên tệp + link Drive, không có nội dung; "Hành chính" có `la_mon` = 0, `mon_ma` = NULL), `nguon` (trạng thái + giờ của từng nguồn trường), `bang_meta` (băm, số hàng, giờ chụp, giờ nhận), `nonce_da_dung`, `dang_nhap_sai`. Không có cột định danh (có test quét tên cột). Mỗi lần đẩy, Worker xoá cả bảng rồi ghi lại trong một batch nguyên tử. Cột lạ bị bỏ, khoá trùng thì trả 400.

## Chạy thử cục bộ

```
npm install
npx vitest run                       # test chạy trong workerd (D1 + KV giả lập)
npx tsc --noEmit
npx wrangler d1 execute uc-guong --local --file schema.sql
npx wrangler dev --local             # cần .dev.vars (PUSH_KEY=…, DEVICE_TOKEN_HASHES=…, OWNER_KEY_HASH=…), tệp này có trong .gitignore
```

## Thư viện (ghim bản)

| Gói | Bản | Giấy phép | Dùng cho |
|---|---|---|---|
| @cloudflare/workers-oauth-provider | 1.4.0 | MIT | OAuth 2.1 cho `/mcp` |
| @modelcontextprotocol/sdk | 1.32.2 | MIT | máy chủ MCP (Streamable HTTP, không phiên) |
| zod | 4.6.7 | MIT | lược đồ tham số công cụ MCP |
| wrangler (dev) | 4.168.0 | MIT OR Apache-2.0 | chạy cục bộ / deploy |
| @cloudflare/vitest-plugin (dev) | 1.9.2 | MIT | test trong workerd (`@cloudflare/vitest-pool-workers` đã bị đổi tên thành gói này) |
| vitest (dev) | 4.1.12 | MIT | chạy test |
| @cloudflare/workers-types (dev) | 5.20261127.1 | MIT OR Apache-2.0 | kiểu TypeScript |
| typescript (dev) | 5.9.3 | Apache-2.0 | kiểm kiểu |

Không dùng gói `agents`: nó có rất nhiều peer dependency (ai, react, vite, …) mà một connector chỉ đọc không cần. `createMcpHandler` của gói đó cũng chỉ bọc transport `WebStandardStreamableHTTPServerTransport` của MCP SDK, và ở đây dùng thẳng transport ấy.
