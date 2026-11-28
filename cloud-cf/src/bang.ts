// Danh sách bảng gương: cột được ghi / đọc. Cột ngoài danh sách bị bỏ khi laptop đẩy lên (lớp chặn thứ hai cho dữ liệu cá nhân).
export type Kieu = 'chu' | 'so' | 'co';
export interface Bang { cot: Record<string, Kieu>; khoa: string; sap: string; batBuoc: string[] }

export const BANG: Record<string, Bang> = {
  lich: { khoa: 'id', sap: 'bat_dau, id', batBuoc: ['id', 'tieu_de', 'bat_dau'],
    cot: { id: 'chu', tieu_de: 'chu', bat_dau: 'chu', ket_thuc: 'chu', dia_diem: 'chu', loai: 'chu', nguon: 'chu', da_huy: 'co' } },
  han: { khoa: 'id', sap: 'han, id', batBuoc: ['id', 'tieu_de', 'han'],
    cot: { id: 'chu', tieu_de: 'chu', han: 'chu', nguon: 'chu' } },
  lich_thi: { khoa: 'id', sap: "ngay IS NULL, ngay, bat_dau, id", batBuoc: ['id', 'trang_thai'],
    cot: { id: 'chu', ma_mon: 'chu', ten_mon: 'chu', loai: 'chu', ngay: 'chu', bat_dau: 'chu', ket_thuc: 'chu', kip: 'chu', phong: 'chu',
      hinh_thuc: 'chu', trang_thai: 'chu', nguon: 'chu' } },
  ngoai_khoa: { khoa: 'id', sap: 'nhom, bat_dau, id', batBuoc: ['id', 'nhom', 'ten'],
    cot: { id: 'chu', nhom: 'chu', ten: 'chu', trang_thai: 'chu', dia_diem: 'chu', bat_dau: 'chu', ket_thuc: 'chu', han_dk: 'chu', don_vi: 'chu' } },
  inbox_tep: { khoa: 'duong_dan', sap: 'thu_muc, danh_muc, ten, duong_dan', batBuoc: ['duong_dan', 'ten'],
    cot: { duong_dan: 'chu', ten: 'chu', thu_muc: 'chu', mon_ma: 'chu', la_mon: 'co', danh_muc: 'chu', duoi: 'chu', kich_thuoc: 'so',
      sua_luc: 'chu', drive_link: 'chu' } },
  nguon: { khoa: 'ten', sap: 'ten', batBuoc: ['ten'],
    cot: { ten: 'chu', trang_thai: 'chu', so_muc: 'so', loi: 'chu', thu_luc: 'chu', ok_luc: 'chu' } },
};

export const MAX_HANG = 5000;
export const MAX_CHU = 1000;

/** Chuẩn hoá một hàng theo bảng; sai kiểu / thiếu cột bắt buộc → null. */
export function chuanHang(b: Bang, h: unknown): Record<string, string | number | null> | null {
  if (!h || typeof h !== 'object' || Array.isArray(h)) return null;
  const o = h as Record<string, unknown>, out: Record<string, string | number | null> = {};
  for (const [c, k] of Object.entries(b.cot)) {
    const v = o[c];
    if (v === undefined || v === null || v === '') { out[c] = null; continue; }
    if (k === 'chu') { if (typeof v !== 'string' && typeof v !== 'number') return null; out[c] = String(v).slice(0, MAX_CHU); }
    else if (k === 'so') { const n = Number(v); if (!Number.isFinite(n)) return null; out[c] = n; }
    else if (v === true || v === 1) out[c] = 1;
    else if (v === false || v === 0) out[c] = 0;
    else return null;
  }
  for (const c of b.batBuoc) if (out[c] == null) return null;
  return out;
}
