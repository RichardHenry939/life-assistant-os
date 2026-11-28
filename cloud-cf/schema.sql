-- Gương dữ liệu UC trên D1 (G1). Chỉ bảng cho app điện thoại + connector đọc. Không cột định danh (MSSV, email, SĐT, toạ độ): test quét tên cột.
-- Chạy lại được nhiều lần (IF NOT EXISTS). Laptop đẩy cả bảng khi bảng đổi; Worker xoá rồi ghi lại trong một batch.

CREATE TABLE IF NOT EXISTS bang_meta (
  bang TEXT PRIMARY KEY,
  bam TEXT NOT NULL,
  so_hang INTEGER NOT NULL,
  cap_nhat_luc TEXT NOT NULL,   -- giờ laptop chụp dữ liệu
  nhan_luc TEXT NOT NULL        -- giờ Worker nhận
);

CREATE TABLE IF NOT EXISTS lich (
  id TEXT PRIMARY KEY,
  tieu_de TEXT NOT NULL,
  bat_dau TEXT NOT NULL,
  ket_thuc TEXT,
  dia_diem TEXT,
  loai TEXT,
  nguon TEXT,
  da_huy INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS lich_bat_dau ON lich (bat_dau);

CREATE TABLE IF NOT EXISTS han (
  id TEXT PRIMARY KEY,
  tieu_de TEXT NOT NULL,
  han TEXT NOT NULL,
  nguon TEXT
);
CREATE INDEX IF NOT EXISTS han_han ON han (han);

CREATE TABLE IF NOT EXISTS lich_thi (
  id TEXT PRIMARY KEY,
  ma_mon TEXT,
  ten_mon TEXT,
  loai TEXT,
  ngay TEXT,                    -- NULL = chưa rõ ngày, không bịa
  bat_dau TEXT,
  ket_thuc TEXT,
  kip TEXT,
  phong TEXT,
  hinh_thuc TEXT,
  trang_thai TEXT NOT NULL CHECK (trang_thai IN ('du_kien', 'da_thi', 'sap_thi')),
  nguon TEXT
);

CREATE TABLE IF NOT EXISTS ngoai_khoa (
  id TEXT PRIMARY KEY,          -- '<nhom>:<id nguồn>' (cùng hoạt động có thể ở cả hai nhóm)
  nhom TEXT NOT NULL CHECK (nhom IN ('cua_toi', 'mo')),
  ten TEXT NOT NULL,
  trang_thai TEXT,
  dia_diem TEXT,
  bat_dau TEXT,
  ket_thuc TEXT,
  han_dk TEXT,
  don_vi TEXT
);

CREATE TABLE IF NOT EXISTS inbox_tep (
  duong_dan TEXT PRIMARY KEY,   -- tương đối trong Uni-Documents
  ten TEXT NOT NULL,
  thu_muc TEXT,                 -- thư mục cấp 1 (môn, "Hành chính", Inbox...)
  mon_ma TEXT,                  -- NULL khi không phải môn
  la_mon INTEGER NOT NULL DEFAULT 0,
  danh_muc TEXT,
  duoi TEXT,
  kich_thuoc INTEGER,
  sua_luc TEXT,
  drive_link TEXT
);
CREATE INDEX IF NOT EXISTS inbox_thu_muc ON inbox_tep (thu_muc, danh_muc, ten);

CREATE TABLE IF NOT EXISTS nguon (
  ten TEXT PRIMARY KEY,
  trang_thai TEXT,
  so_muc INTEGER,
  loi TEXT,
  thu_luc TEXT,
  ok_luc TEXT
);

CREATE TABLE IF NOT EXISTS nonce_da_dung (
  nonce TEXT PRIMARY KEY,
  luc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dang_nhap_sai (
  luc INTEGER NOT NULL
);
