// Đồ nghề cho test (không phải test; tên không khớp *.test.ts nên node --test bỏ qua).
// Giờ đêm lúc sinh bộ ví dụ = cấu hình bản cũ (có đợt quân sự 21:30–05:00). Dữ liệu đối chiếu, KHÔNG phải mặc định
// của lõi. quiet.test.ts và wallet.test.ts (P1.3, P1.4 đã xong) vẫn giữ bản chép riêng; P1.5 trở đi dùng tệp này.
import {} from "./quiet.js";
export const OLD_CFG = {
    sleep: '22:00',
    wake: '06:00',
    periods: [
        {
            evening: { from: '2026-11-09', to: '2026-11-26' },
            morning: { from: '2026-11-10', to: '2026-11-27' },
            sleep: '21:30',
            wake: '05:00',
            noGray: { from: '2026-11-08', to: '2026-11-27' },
        },
    ],
};
