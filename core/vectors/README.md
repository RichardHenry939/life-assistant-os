# core/vectors

Bộ ví dụ vào-ra sinh từ mã Python bản cũ (phiếu P1.1, đặc tả A2).

- Mỗi luật một tệp `<luật>.jsonl`; mỗi dòng `{"fn", "in", "state_in", "now", "out", "state_out", "note"}`.
- Script sinh: `tools/gen_vectors.py`.
- Chỗ bản cũ có vẻ sai: ghi vào `KHAC-BIET.md`, không sửa trong lõi.

Test của từng luật (từ P1.3) đọc tệp ở đây, đặt cạnh mã luật: `src/<luật>/*.test.ts`.
