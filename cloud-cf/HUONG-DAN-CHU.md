# Hướng dẫn chủ: đưa gương dữ liệu UC lên Cloudflare

Agent không làm các bước này. Tạo tài khoản, đăng nhập, nhập mã, deploy đều do chủ tự làm. Khi chạy lệnh có in khoá thì đừng dán kết quả vào chat.
Mọi lệnh dưới đây chạy trong `D:\Tools\uc\cloud-cf`.

## 0. Hạn mức gói Free (tra ngày 27/11/2026)

| Dịch vụ | Hạn mức Free | Hết hạn mức thì sao | Nguồn |
|---|---|---|---|
| Workers | 100.000 yêu cầu/ngày; 10 ms CPU/lượt; 50 subrequest/lượt; 128 MB bộ nhớ; 5 cron/tài khoản | trả lỗi 1027, tự đặt lại lúc 00:00 UTC (07:00 GMT+7). Không tính tiền | [pricing](https://developers.cloudflare.com/workers/platform/pricing/), [limits](https://developers.cloudflare.com/workers/platform/limits/) |
| D1 | 5 triệu hàng đọc/ngày; 100.000 hàng ghi/ngày; 5 GB tổng; 500 MB/CSDL; 10 CSDL; 100 tham số/truy vấn; 50 truy vấn/lượt (một `batch` tính 1) | truy vấn dừng, báo lỗi tới 00:00 UTC; đầy dung lượng thì không ghi được nữa | [pricing](https://developers.cloudflare.com/d1/platform/pricing/), [limits](https://developers.cloudflare.com/d1/platform/limits/) |
| Workers KV (OAuth dùng) | 100.000 lượt đọc/ngày; 1.000 lượt ghi/ngày; 1.000 lượt xoá/ngày; 1.000 lượt liệt kê/ngày; 1 GB | thao tác loại đó báo lỗi tới 00:00 UTC | [pricing](https://developers.cloudflare.com/workers/platform/pricing/) |

Gói Free không có thẻ thanh toán nên không phát sinh tiền. Khi chạm hạn mức thì dịch vụ chỉ dừng.

Ước lượng cho UC (dữ liệu thật ngày 27/11: lịch 91, hạn 7, thi 2, ngoại khoá 22, Inbox 762, nguồn 10 hàng):
- Dung lượng: dưới 1 MB, tức chưa tới 0,2% của 500 MB.
- Ghi D1: bảng `nguon` đổi sau mỗi lần đọc trường. Nếu đẩy 5 phút/lần thì được khoảng 288 lượt × khoảng 21 hàng, tức khoảng 6.000 hàng/ngày. Inbox đổi khoảng 3 lần/ngày × (762 xoá + 762 ghi, cộng chỉ mục) ≈ 9.000 hàng. Lịch khoảng 1.000 hàng. Tổng khoảng **16.000–20.000/100.000 hàng/ngày**. Đây là ước lượng chưa đo; D1 có thể tính cả hàng chỉ mục.
- Đọc D1: mỗi trang Inbox đếm `count(*)` và đọc tới 500 hàng. App + connector vài trăm lượt/ngày ước ra dưới 500.000 hàng, tức **dưới 10%** hạn mức.
- Yêu cầu Workers: khoảng 300 lượt đẩy + vài trăm lượt đọc, tức **dưới 1%**.
- KV: chỉ ghi khi đăng nhập / làm mới token OAuth, khoảng vài chục lượt/ngày (trần 1.000).
- CPU 10 ms/lượt: lượt đẩy Inbox (khoảng 200 KB JSON, khoảng 1.500 câu SQL trong một batch) là lượt nặng nhất. **Chưa đo trên mây thật.** Lỗi CPU thì tách Inbox thành nhiều lượt đẩy (xem "Việc còn lại").

## 1. Tài khoản + đăng nhập wrangler

1. Tự tạo tài khoản ở https://dash.cloudflare.com/sign-up (gói Free) hoặc đăng nhập tài khoản đã có. Không cần thêm thẻ.
2. `npx wrangler login`: trình duyệt mở trang cấp quyền, chủ tự bấm đồng ý.
3. `npx wrangler whoami` để kiểm đúng tài khoản.

## 2. Tạo D1 + KV, điền id

```
npx wrangler d1 create uc-guong
npx wrangler kv namespace create OAUTH_KV
```
Chép `database_id` và `id` mà hai lệnh in ra vào `wrangler.toml` (thay hai dãy số 0). Id này không phải khoá bí mật, nhưng đừng đưa lên repo công khai. Nên giữ bản `wrangler.toml` có id ở ngoài git, hoặc thêm vào `.gitignore` của bản publish.

Tạo bảng trên mây:
```
npx wrangler d1 execute uc-guong --remote --file schema.sql
```

## 3. Ba bí mật

Sinh giá trị ngẫu nhiên trên máy bằng lệnh dưới. Lệnh in giá trị ra màn hình của chủ, không gửi đi đâu:
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```
Băm sha256 một giá trị:
```
node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" <GIÁ_TRỊ>
```

| Secret | Đặt gì | Giữ bản rõ ở đâu |
|---|---|---|
| `PUSH_KEY` | giá trị ngẫu nhiên (bản rõ, ≥ 32 ký tự) | `D:\Tools\uc\data\settings\may-cf.json` → `{ "url": "https://uc-guong.<tên>.workers.dev", "khoa_day": "<PUSH_KEY>" }` (data/ không lên git), hoặc biến môi trường `UC_MAY_URL` + `UC_MAY_KHOA_DAY` |
| `DEVICE_TOKEN_HASHES` | sha256 của mã thiết bị (nhiều máy thì ngăn bằng dấu phẩy) | mã thiết bị bản rõ nhập vào app điện thoại; muốn thu hồi thì xoá băm đó khỏi secret |
| `OWNER_KEY_HASH` | sha256 của "mã chủ" (≥ 16 ký tự) | mã chủ bản rõ cất trong trình quản lý mật khẩu; gõ ở trang đăng nhập connector |

```
npx wrangler secret put PUSH_KEY
npx wrangler secret put DEVICE_TOKEN_HASHES
npx wrangler secret put OWNER_KEY_HASH
```
Mỗi lệnh hỏi giá trị: chủ tự dán vào.

## 4. Deploy

```
npx vitest run
npx wrangler deploy
```
Lệnh deploy in ra URL `https://uc-guong.<tên-tài-khoản>.workers.dev`. Ghi URL này vào `may-cf.json`.

## 5. Đẩy lần đầu từ laptop

```
cd D:\Tools\uc
node tools/day-len-may.mjs --thu     # chỉ đếm, không gọi mạng
node tools/day-len-may.mjs           # đẩy thật; chạy lại ngay thì phải báo "day":false
```
Kiểm bằng mã thiết bị: `curl -H "Authorization: Bearer <mã thiết bị>" https://…workers.dev/api/v1/tong-quan`.

Muốn tự đẩy định kỳ thì cần gắn vào bộ hẹn giờ. Việc này chưa làm vì nhiệm vụ không cho sửa `server.mjs`. Đề xuất cách gắn: trong `shell/server.mjs` thêm một việc cho `scheduler.mjs`, ví dụ `day_len_may` mỗi 5 phút, chạy sau `dong_bo_truong` / `nhap_drive`. Việc gọi `dayLenMay({ store, dbPath, cfg: docCauHinh(store.dir) })` và bỏ lượt khi `cfg` = null. Lỗi mạng thì để lượt sau thử lại (băm chỉ được lưu khi máy chủ nhận).

## 6. App điện thoại

App gọi `GET <URL>/api/v1/...` với header `Authorization: Bearer <mã thiết bị>`. Đọc `cap_nhat_luc` để hiện "dữ liệu tới HH:MM". App UC hiện **chưa có** ô nhập URL + mã thiết bị và chưa gọi các đường này. Đó là việc của phiếu app.

## 7. Connector claude.ai

1. claude.ai → Settings → Connectors → Add custom connector, URL `https://uc-guong.<tên>.workers.dev/mcp`.
2. claude.ai tự đăng ký client rồi mở trang "Connector UC (chỉ đọc)". Gõ mã chủ, bấm "Cho phép".
3. Thu hồi: đổi `OWNER_KEY_HASH` rồi xoá các khoá OAuth trong KV (Dashboard → Workers KV → OAUTH_KV). Hoặc đơn giản hơn: tạo lại namespace KV.

## Rủi ro / giới hạn

- Dữ liệu trên mây ở dạng đọc được (chủ chốt câu 2): lịch, hạn, tên tệp Inbox. Không có MSSV, mật khẩu hay nội dung tệp. Laptop che số kiểu MSSV / SĐT / email trong chữ tự do trước khi đẩy.
- Ai có mã thiết bị hoặc token OAuth thì đọc được toàn bộ gương. Lộ thì đổi secret ngay.
- `lich` là 14 ngày tính từ lúc chụp. Laptop tắt lâu thì lịch cũ dần và hết dần, nên app phải hiện `cap_nhat_luc`.
- Buổi học chưa lọc theo "Tuần học", vì `events.mjs` gọi `classes` không kèm cài đặt. Cùng môn, cùng giờ nhưng khác phòng thì có nhiều hàng (id thêm `#2`).
