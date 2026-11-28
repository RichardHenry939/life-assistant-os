# LifeAOS — Life Assistant OS

**Bản 2.0.0.** LifeAOS (Life Assistant OS) là trợ lý đời sống chạy trên laptop Windows và điện thoại Android: lịch, hạn, ví thời gian, khối gọi dậy **Discipline Alarm**, ghi bài giảng, phòng họp AI và gói trường học (tên trường sửa được trong Cài đặt).

LifeAOS là bản viết lại của dòng **UC (University Copilot, bản 1.x)** thành một bộ cài. Tên "UC" từ nay chỉ dùng cho dòng cũ 1.x. Tên thư mục, tên gói Android và một số định danh nội bộ vẫn mang chữ `uc` để không vỡ dữ liệu cũ.

> Công cụ cá nhân, không liên kết hay được bảo trợ bởi trường đại học nào. Chỉ đọc dữ liệu mà chính tài khoản của người dùng được phép xem.

## Thư mục

| Thư mục | Nội dung |
|---|---|
| `core/` | Lõi luật TypeScript: không gọi mạng, không đọc đồng hồ hệ thống, không biết trường nào. `core/vectors/` là bộ ví dụ vào-ra sinh từ mã bản 1.x |
| `shell/` | Máy chủ cục bộ Node (`127.0.0.1:8420`), kho `data/`, bộ hẹn giờ, đọc chữ tệp, bộ nạp mô hình, phòng họp AI, API cho điện thoại |
| `ui/` | Giao diện web do máy chủ phục vụ |
| `android/` | App Android (WebView, widget, gọi dậy) |
| `desktop/` | Vỏ Windows (.NET) mở giao diện |
| `cloud-cf/` | Worker Cloudflare: gương dữ liệu + MCP có đăng nhập OAuth |
| `cloud/` | Cloud Functions (Firebase) dùng chung với bản cũ |
| `locks/` | Bộ khoá theo giờ (tên chung, bản công khai) |
| `tools/` | Công cụ nhập dữ liệu, đối chiếu, giám sát |

Không có trong repo: `data/` (dữ liệu người dùng), khoá ký, tệp cấu hình có id thật, tài sản riêng.

## Chạy

```
cd shell && npm ci && cd ..
node shell/server.mjs          # chỉ nghe 127.0.0.1:8420
```

Kho dữ liệu nằm ở `data/` (đổi bằng `UC_DATA_DIR`). Thư mục tài liệu mặc định `~/Documents/Uni-Documents` (đổi bằng `UC_DOCS_ROOT` hoặc trong Cài đặt). Tắt việc nền khi thử: `UC_NO_JOBS=1`; tắt bộ nạp mô hình: `UC_NO_MODELS=1`.

Khoá API (Gemini, Brave Search...) chỉ nhập trong giao diện, lưu ở `data/keys/`, không bao giờ trong mã.

## Chạy test

```
cd core && npm ci && npm test && cd ..                                  # lõi: kiểm kiểu + node --test
node --test "shell/*.test.mjs" "tools/*.test.mjs" "locks/*.test.mjs"   # vỏ, công cụ
cd locks && python -m pytest -q && cd ..                                # khoá (Python)
cd cloud-cf && npm ci && copy wrangler.example.toml wrangler.toml && npx vitest run
```

`cloud-cf/wrangler.toml` không vào git; bản mẫu `wrangler.example.toml` chỉ có id giả, thay bằng id của bạn khi triển khai. Bí mật đặt bằng `npx wrangler secret put`.

## Cách gọi số phiên bản mới

Từ 27/11/2026 số phiên bản viết dạng `1.A.B` thay cho `1.00.AB`. Quy tắc: bỏ "00", tách hai chữ số cuối thành hai số.

| Cũ | Mới |
|---|---|
| v1.00.00 | v1.0.0 |
| v1.00.09 | v1.0.9 |
| v1.00.43 | v1.4.3 |
| v1.00.68 | v1.6.8 |
| v1.00.69 | v1.6.9 |
| v1.00.70 | v1.7.0 |

Tag cũ `v1.00.xx` vẫn giữ, tag mới `v1.A.B` trỏ cùng commit. Dòng mới LifeAOS bắt đầu từ **2.0.0**, các bản sau là `2.A.B`.

## Lịch sử đổi tên

- **Đổi tên lần 1 (27/11/2026):** University Copilot (HUST) → LifeAOS (Life Assistant OS); repo `university-copilot-HUST` → `life-assistant-os`.

## Nhật ký phiên bản

| Bản | Ngày | Nội dung |
|---|---|---|
| **2.0.0** | 28/11/2026 | **LifeAOS**: viết lại thành một bộ cài — lõi luật TypeScript tách khỏi vỏ, máy chủ Node thay web app Python + n8n, giao diện mới, app Android mới, khối gọi dậy Discipline Alarm, phòng họp AI thay AgentChattr, đọc chữ tệp thay Tika, gương dữ liệu Cloudflare có OAuth |
| 1.7.0 | — | Đã chuẩn bị nhưng chưa phát hành |
| 1.6.9 | 08/11/2026 | Giải trí chỉ tạm giữ phiên tập trung; Ngày tập trung; connector liệt kê hạn quá hạn |
| 1.6.8 | 07/11/2026 | Ví cộng ngay từng khối, giới hạn giải trí; luật tập trung chạy riêng; Fitness lượt điện thoại |
| 1.6.5 – 1.6.7 | 06/11/2026 | Tự bật tập trung trước thi, ngủ trưa linh hoạt; khoá điện thoại sống chung app ngân hàng |
| 1.6.0 – 1.6.4 | 04–05/11/2026 | App Android + widget, bản đồ khuôn viên, chặn web trên điện thoại, nút "Tôi đã dậy", chống muộn |
| 1.5.0 – 1.5.9 | 02–04/11/2026 | Khoá giờ ngủ vào repo, Drive ngăn nắp, chép lời Teams, Fitness, hai kiểu tạm dừng, chỉ một bản chạy |
| 1.4.2 – 1.4.9 | 01–02/11/2026 | Giao diện mới, Ví thời gian, ngoại khoá kiểu CTSV, 10000 bước, đổi giấy phép (1.4.7), một font cho cả hệ thống, thông báo từng việc |
| 1.4.0 – 1.4.1 | 31/10/2026 | Nguồn dữ liệu sát thực tế: MOOC qua API, lịch thi từ PDF, lịch đè từ Teams |
| 1.3.0 – 1.3.9 | 15–26/10/2026 | Nghe cáp âm thanh thường trực, hạn gọn hơn, lịch thi, connector MCP, file Zalo vào kho, lưới giờ lịch tuần |
| 1.2.0 – 1.2.9 | 12–14/10/2026 | Học phí theo trang trường, network-guard, bộ test + CI, kế hoạch tự học, phòng họp 4 ghế AI, lịch theo thông báo đính chính |
| 1.1.0 – 1.1.9 | 06–12/10/2026 | Xuất ghi chú bài giảng, học phí, dịch PDF, chat tìm web, nút Làm bài, ưu tiên tiếng ghi bài giảng, add-on máy yếu |
| 1.0.0 – 1.0.9 | 04–06/10/2026 | Bản công khai đầu tiên: đồng bộ 6 hệ thống của trường, nhắc đúng mốc lên điện thoại, đồng bộ tài liệu |

Chi tiết từng bản 1.x xem ở README của các tag `v1.A.B`.

## Giấy phép

Mã nguồn dùng **[PolyForm Noncommercial 1.0.0](LICENSE)**: dùng cá nhân, học tập, nghiên cứu, tổ chức phi lợi nhuận thì tự do; dùng thương mại phải xin phép tác giả. Mọi bản sao giữ dòng `Required Notice` trong `LICENSE`. Các bản đến 1.4.6 đã phát hành theo MIT vẫn giữ MIT.

Tên *LifeAOS*, *Life Assistant OS*, *University Copilot*, *UC* và logo thuộc về tác giả; giấy phép không cấp quyền dùng chúng.

Thư viện bên thứ ba: `fflate` (MIT), `pdfjs-dist` (Apache-2.0); font Bricolage Grotesque và Be Vietnam Pro (SIL OFL 1.1, tệp giấy phép kèm theo font).

## Quyền riêng tư

Repo không chứa dữ liệu cá nhân: thư, điểm, lịch, MSSV, id Notion, khoá API, mật khẩu hay đường dẫn máy cá nhân. Mật khẩu chỉ người dùng nhập trên trang đăng nhập thật; giá trị riêng nằm trong `data/` (đã trong `.gitignore`), biến môi trường hoặc Credential Manager.
