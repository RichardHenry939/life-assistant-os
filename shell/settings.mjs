// Cài đặt người dùng theo dịch vụ: data/settings/<dịch-vụ>.json. Đọc luôn có mặc định, kiểm kiểu, ghi nguyên tử, báo thay đổi.
// Chốt an toàn (mật khẩu, MSSV, chỉ đọc trường, tự đăng nhập) KHÔNG có trong SCHEMA; giờ ngủ chỉ được chỉnh sớm hơn.
import { mkdirSync, writeFileSync, renameSync, readFileSync, statSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';

export const DEFAULT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'settings');

// trang_thai: 'ngay' = dịch vụ đọc lại khi chạy; 'cho' = đã lưu, dịch vụ UC mới chưa có / chưa đọc. Ô lẻ có thể ghi đè bằng `cho`.
const job = (label, def, min = 1, max = 1440) => ({ type: 'int', def, min, max, unit: 'phút', label });
const NOTION_URL = /^https:\/\/([a-z0-9-]+\.)?(notion\.so|notion\.site)\/[^\s<>"']{1,280}$/;
const NOTION_MSG = 'phải là https://…notion.so/… hoặc …notion.site/…';
export const SCHEMA = {
  'truong': { title: 'Trường và giao diện', trang_thai: 'ngay', note: 'Tên hiện ở đầu trang và các dòng nhắc tới trường. Ảnh logo, dòng tên, ảnh nền đổi ở mục Ảnh.', fields: {
    ten_truong: { type: 'text', def: 'Đại học Bách khoa Hà Nội', max: 120, label: 'Tên trường (đầy đủ)' },
    ten_ngan: { type: 'text', def: 'HUST', max: 30, label: 'Tên viết tắt' },
    // Bật thì phải có ảnh logo (đã đặt hoặc mặc định) — máy chủ kiểm khi lưu (verify); tắt thì logo ẩn hẳn.
    logo_bat: { type: 'bool', def: true, label: 'Hiện logo trường' },
  } },
  'giao-dien': { title: 'Giao diện', trang_thai: 'ngay', note: 'Điện thoại và máy tính dùng chung. Khối đại học = ngoại khoá, điều kiện tốt nghiệp, chương trình học.', fields: {
    ngon_ngu: { type: 'choice', def: 'vi', options: ['vi', 'en'], label: 'Ngôn ngữ' },
    // Đi tắt: máy chủ vẫn tính giờ theo GMT+7 ở các mô-đun cũ; ô này lưu + kiểm, chưa áp hết (QUESTIONS SRV-6).
    mui_gio: { type: 'tz', def: 'Asia/Ho_Chi_Minh', cho: true, label: 'Múi giờ' },
    khoi_dai_hoc: { type: 'bool', def: true, label: 'Bật khối đại học' },
    thu_tu_trang_chu: { type: 'list', def: [], item: /^[a-z][a-z0-9_-]{1,30}$/, label: 'Thứ tự khối trang chủ (id khối)' },
    an_khoi: { type: 'list', def: [], item: /^[a-z][a-z0-9_-]{1,30}$/, label: 'Khối ẩn ở trang chủ (id khối)' },
  } },
  // Chỉ bản riêng gửi các liên kết này cho điện thoại (/api/phone/settings).
  'lien-ket': { title: 'Liên kết Notion', trang_thai: 'ngay', note: 'Trống = không hiện. Chỉ nhận https của notion.so / notion.site.', fields: {
    notion_home: { type: 'text', def: '', max: 300, pattern: NOTION_URL, patternMsg: NOTION_MSG, label: 'Notion: Home Dashboard' },
    notion_ban_tin: { type: 'text', def: '', max: 300, pattern: NOTION_URL, patternMsg: NOTION_MSG, label: 'Notion: Bản tin' },
  } },
  'viec-nen': { title: 'Việc nền (nhịp đồng bộ)', trang_thai: 'ngay',
    note: 'Đổi nhịp có hiệu lực ngay cho lượt kế; tắt thì việc bỏ qua lượt (không xoá dữ liệu).', fields: {
      quet_tai_lieu_phut: job('Quét thư mục tài liệu, mỗi', 15, 5),
      quet_tai_lieu_bat: { type: 'bool', def: true, label: 'Bật quét thư mục tài liệu' },
      doi_chieu_inbox_phut: job('Đối chiếu Inbox, mỗi', 60, 5),
      doi_chieu_inbox_bat: { type: 'bool', def: true, label: 'Bật đối chiếu Inbox' },
      dong_bo_cloud_phut: job('Đọc trạng thái cloud, mỗi', 5),
      thong_bao_phut: job('Gửi thông báo điện thoại, mỗi', 1, 1, 60),
      thong_bao_bat: { type: 'bool', def: true, label: 'Bật gửi thông báo điện thoại' },
      dong_bo_truong_phut: job('Đồng bộ trang trường, mỗi', 5, 3),
      do_dang_xuat_phut: job('Dò hết phiên đăng nhập, mỗi', 3, 1, 120),
      thu_lai_nguon_phut: job('Nguồn mất phiên / lỗi: đọc thử lại, mỗi', 10, 3, 240),
      thu_lai_dang_nhap_phut: job('Bị đăng xuất: tự đi lại đường Office 365, mỗi', 15, 5, 720),
    } },
  'tai-lieu': { title: 'Tài liệu và Inbox', trang_thai: 'ngay', fields: {
    thu_muc_goc: { type: 'path', def: join(homedir(), 'Documents', 'Uni-Documents'), label: 'Thư mục tài liệu (Uni-Documents)' },
    thu_muc_inbox: { type: 'text', def: '00 · Inbox', max: 80, label: 'Tên thư mục Inbox (cấp 1)' },
    danh_muc: { type: 'list', def: ['Hành chính'], item: /^[^\\/:*?"<>|]{1,80}$/, label: 'Thư mục cấp 1 là danh mục, không phải môn' },
    anh_xa_mon: { type: 'list', def: [], item: /^[A-Z]{2,5}\d{3,5}=[^\\/:*?"<>|]{1,80}$/, cho: true,
      label: 'Môn → thư mục (dạng MÃ=Tên thư mục, vd IT1108=Nhập môn lập trình)' },
    drive_dich: { type: 'text', def: '', max: 200, cho: true, label: 'Thư mục Drive đích (sao lưu tài liệu)' },
  } },
  notebooklm: { title: 'NotebookLM', trang_thai: 'cho', fields: {
    so_do: { type: 'list', def: [], item: /^[A-Z]{2,5}\d{3,5}=.{1,120}$/, label: 'Notebook theo môn (dạng MÃ=tên notebook)' },
  } },
  'api-mien-phi': { title: 'API miễn phí (Gemini)', trang_thai: 'ngay',
    note: 'Khoá API nhập ở mục Mô hình AI. Trần là ƯỚC cho gói miễn phí.', fields: {
      mo_hinh: { type: 'choice', def: 'gemini-3.5-flash', options: ['gemini-3.5-flash', 'gemini-3.5-flash-lite'], label: 'Mô hình chính' },
      tran_ngay_flash: { type: 'int', def: 250, min: 1, max: 5000, unit: 'lượt/ngày', label: 'Trần ngày Flash' },
      tran_ngay_lite: { type: 'int', def: 1000, min: 1, max: 5000, unit: 'lượt/ngày', label: 'Trần ngày Flash-Lite' },
      nguong_hoan: { type: 'int', def: 80, min: 50, max: 100, unit: '%', label: 'Hoãn việc ưu tiên thấp từ' },
    } },
  'mo-hinh': { title: 'Mô hình AI trên máy', trang_thai: 'ngay',
    note: 'Gắn mô hình cho từng nhiệm vụ: ở mục Mô hình AI.', fields: {
      ram_trong_gb: { type: 'number', def: 3, min: 1, max: 24, unit: 'GB', label: 'Không nạp nếu RAM trống dưới' },
      dem_bat_dau: { type: 'time', def: '22:00', label: 'Khung đêm của mô hình bắt đầu' },
      dem_ket_thuc: { type: 'time', def: '06:00', label: 'Khung đêm của mô hình kết thúc' },
    } },
  'bai-giang': { title: 'Ghi bài giảng', trang_thai: 'ngay', fields: {
    mo_hinh_claude: { type: 'choice', def: 'haiku', options: ['haiku', 'sonnet', 'opus'], label: 'Mô hình Claude tóm bản chép lời' },
    nguon_am_thanh: { type: 'text', def: 'CABLE Input', max: 120, cho: true, label: 'Nguồn âm thanh khi thu' },
    uu_tien_ghi: { type: 'bool', def: true, cho: true, label: 'Đang ghi thì hạ ưu tiên AI / homelab' },
  } },
  'phong-hop': { title: 'Phòng họp AI', trang_thai: 'ngay', fields: {
    max_luot: { type: 'int', def: 6, min: 1, max: 20, unit: 'lượt', label: 'Tối đa lượt AI mỗi câu hỏi' },
    max_moi_ghe: { type: 'int', def: 2, min: 1, max: 6, unit: 'lượt', label: 'Tối đa lượt mỗi ghế' },
    // Trống = không tự nạp (chỉ dùng mô hình LM Studio đang nạp). Chỉ nạp khi máy chưa nạp mô hình nào khác.
    lms_tu_nap: { type: 'text', def: '', max: 120, pattern: /^[\w.\/-]{1,120}$/, patternMsg: 'tên mô hình LM Studio (vd qwen3-8b)', label: 'LM Studio: mô hình được nạp khi phòng họp gọi' },
  } },
  'gio-ngu': { title: 'Giờ ngủ', trang_thai: 'ngay',
    note: 'Chỉ chỉnh được SỚM hơn (ngủ sớm hơn, dậy sớm hơn). Muộn hơn = tắt khoá, không làm được ở đây. Đồng hồ 24 giờ đọc mọi ô ngay; bộ khoá điện thoại đọc 2 ô khoá tối mỗi lượt; khoá đêm và khoá trưa vẫn theo lịch riêng của bộ khoá.', fields: {
      dem_ngu: { type: 'time', def: '22:00', min: '18:00', max: '22:00', guard: 'earlier', cho: true, label: 'Đi ngủ đêm' },
      dem_day: { type: 'time', def: '06:00', min: '03:00', max: '06:00', guard: 'earlier', cho: true, label: 'Dậy' },
      trua_bat_dau: { type: 'time', def: '13:00', min: '11:00', max: '13:00', guard: 'earlier', cho: true, label: 'Ngủ trưa bắt đầu' },
      trua_ket_thuc: { type: 'time', def: '15:00', min: '13:30', max: '15:00', guard: 'earlier', cho: true, label: 'Ngủ trưa kết thúc' },
      // Bộ khoá đọc qua locks/ket_noi.py gio_toi(): tự chặn lại giờ muộn hơn lịch cứng locks/quiet_hours.py.
      toi_tap_trung: { type: 'time', def: '21:00', min: '18:00', max: '21:00', guard: 'earlier', label: 'Tối: khoá mức tập trung từ' },
      toi_ngu_trua: { type: 'time', def: '21:30', min: '18:00', max: '21:30', guard: 'earlier', label: 'Tối: khoá mức ngủ trưa từ' },
    } },
  'bua-an': { title: 'Khung ăn', trang_thai: 'ngay',
    note: 'Đồng hồ 24 giờ tô theo các khung này. Ăn trưa linh động trong khung nhưng phải xong trước giờ ngủ trưa 30 phút: phần sau mốc đó bị cắt.', fields: {
    an_sang: { type: 'span', def: ['06:00', '06:30'], label: 'Ăn sáng (T2–T6)' },
    an_sang_cuoi_tuan: { type: 'span', def: ['06:00', '07:00'], label: 'Ăn sáng (T7, CN)' },
    an_trua: { type: 'span', def: ['11:00', '12:30'], label: 'Ăn trưa (linh động, xong trước ngủ trưa 30 phút)' },
    an_toi: { type: 'span', def: ['18:00', '18:30'], label: 'Ăn tối' },
    an_toi_camp: { type: 'span', def: ['17:30', '18:30'], label: 'Ăn tối ngày Camp' },
  } },
  vi: { title: 'Ví thời gian', trang_thai: 'cho', fields: {
    phut_tap_trung: { type: 'int', def: 25, min: 10, max: 90, unit: 'phút', label: 'Một khối tập trung' },
    phut_nghi: { type: 'int', def: 5, min: 1, max: 30, unit: 'phút', label: 'Nghỉ giữa khối' },
    thuong_khoi: { type: 'int', def: 5, min: 0, max: 30, unit: 'phút', label: 'Cộng ví mỗi khối trọn' },
    thuong_han: { type: 'int', def: 15, min: 0, max: 60, unit: 'phút', label: 'Cộng ví mỗi hạn hoàn tất' },
    giai_tri_toi_da: { type: 'int', def: 20, min: 5, max: 60, unit: 'phút', label: 'Mỗi lần giải trí tối đa' },
  } },
  fitness: { title: 'Fitness (đi bộ)', trang_thai: 'cho', fields: {
    buoc_bat_dau: { type: 'int', def: 2200, min: 500, max: 30000, unit: 'bước', label: 'Mục tiêu bước tuần đầu' },
    tang_tuan: { type: 'int', def: 10, min: 0, max: 50, unit: '%', label: 'Tăng mỗi tuần' },
    buoc_cuoi: { type: 'int', def: 10000, min: 1000, max: 50000, unit: 'bước', label: 'Mục tiêu cuối' },
  } },
  'hoc-ky': { title: 'Học kỳ', trang_thai: 'cho', note: 'Ngày đầu kỳ dùng để tính "Tuần học".', fields: {
    ngay_dau_ky: { type: 'date', def: '', label: 'Ngày đầu học kỳ (thứ Hai tuần 1)' },
    so_tuan: { type: 'int', def: 15, min: 8, max: 20, unit: 'tuần', label: 'Số tuần học' },
  } },
  'thong-bao': { title: 'Thông báo', trang_thai: 'cho', note: 'Bộ gửi tin điện thoại chưa đọc mục này (đang dùng mốc cố định).', fields: {
    han_moc_gio: { type: 'list', def: ['72', '48', '36', '24', '1'], item: /^\d{1,3}$/, label: 'Nhắc hạn trước (giờ)' },
    buoi_hoc_phut: { type: 'list', def: ['30', '15'], item: /^\d{1,3}$/, label: 'Nhắc buổi học trước (phút)' },
    nhac_tu: { type: 'time', def: '08:00', label: 'Thúc học từ' },
    nhac_den: { type: 'time', def: '21:30', label: 'Thúc học đến' },
    viec_nen_loi: { type: 'bool', def: true, label: 'Báo khi việc nền lỗi' },
  } },
  'khoa-dien-thoai': { title: 'Khoá điện thoại', trang_thai: 'cho', note: 'Chỉ thêm được, không bớt (mọi giờ).', fields: {
    app_mxh: { type: 'list', def: ['com.facebook.katana', 'com.facebook.lite', 'com.instagram.android', 'com.instagram.barcelona',
      'com.zhiliaoapp.musically', 'com.ss.android.ugc.trill'], item: /^[a-zA-Z][\w]*(\.[\w]+)+$/, guard: 'add-only', label: 'App mạng xã hội bị khoá' },
    app_game: { type: 'list', def: [], item: /^[a-zA-Z][\w]*(\.[\w]+)+$/, guard: 'add-only', label: 'App game bị khoá' },
  } },
  'chan-tap-trung': { title: 'Chặn khi tập trung', trang_thai: 'cho', note: 'Chỉ thêm được, không bớt (mọi giờ).', fields: {
    ten_mien: { type: 'list', def: ['facebook.com', 'instagram.com', 'threads.net', 'tiktok.com', 'x.com', 'reddit.com', 'discord.com'],
      item: /^(?=.{3,120}$)([a-z0-9-]+\.)+[a-z]{2,}$/, guard: 'add-only', label: 'Tên miền bị chặn' },
  } },
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Khung đêm theo luật chung (khung tạm 21:30–05:00 rồi 22:00–06:00), giờ Việt Nam.
export function inNight(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 3600e3), m = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  const temp = now.getTime() < Date.parse('2026-11-27T05:00:00+07:00');
  const [s, e] = temp ? [21 * 60 + 30, 5 * 60] : [22 * 60, 6 * 60];
  return m >= s || m < e;
}

/** Kiểm một giá trị. Trả [giá trị chuẩn hoá] hoặc { error }. `cur` = giá trị đang có (cho các chốt chỉ siết). */
export function checkField(f, v, cur, now = new Date()) {
  const bad = error => ({ error });
  switch (f.type) {
    case 'int': case 'number': {
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) return bad('phải là số');
      if (f.type === 'int' && !Number.isInteger(n)) return bad('phải là số nguyên');
      if (n < f.min || n > f.max) return bad(`phải từ ${f.min} đến ${f.max}`);
      return [n];
    }
    case 'bool': return typeof v === 'boolean' ? [v] : bad('phải là bật / tắt');
    case 'tz': {
      if (typeof v !== 'string' || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(v.trim())) return bad('múi giờ IANA, vd Asia/Ho_Chi_Minh');
      try { new Intl.DateTimeFormat('en', { timeZone: v.trim() }); return [v.trim()]; } catch { return bad('múi giờ không có'); }
    }
    case 'choice': return f.options.includes(v) ? [v] : bad(`chỉ nhận: ${f.options.join(', ')}`);
    case 'text': {
      if (typeof v !== 'string') return bad('phải là chữ');
      const s = v.trim();
      if (s.length > (f.max ?? 200)) return bad(`tối đa ${f.max ?? 200} ký tự`);
      if (/[\u0000-\u001f]/.test(s)) return bad('có ký tự điều khiển');
      if (f.pattern && s && !f.pattern.test(s)) return bad(f.patternMsg ?? 'sai dạng');
      return [s];
    }
    case 'path': {
      if (typeof v !== 'string' || !/^[A-Za-z]:\\[^<>"|?*\u0000-\u001f]*$/.test(v.trim())) return bad('phải là đường dẫn đầy đủ, vd D:\\Thu muc');
      const s = v.trim().replace(/\\+$/, '');
      if (s.split('\\').includes('..')) return bad('không được có ..');
      return [s];
    }
    case 'date': {
      if (v === '') return [''];
      if (typeof v !== 'string' || !DATE.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))
        || new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) !== v) return bad('phải là ngày YYYY-MM-DD');
      return [v];
    }
    case 'time': {
      if (typeof v !== 'string' || !TIME.test(v)) return bad('phải là giờ HH:MM');
      if ((f.min && v < f.min) || (f.max && v > f.max)) return bad(`phải từ ${f.min} đến ${f.max}`);
      if (f.guard === 'earlier' && cur && v > cur) return bad(`chỉ chỉnh sớm hơn ${cur} (muộn hơn = tắt khoá)`);
      return [v];
    }
    case 'span': {
      if (!Array.isArray(v) || v.length !== 2 || !v.every(x => typeof x === 'string' && TIME.test(x))) return bad('phải là hai giờ HH:MM');
      if (v[0] >= v[1]) return bad('giờ bắt đầu phải trước giờ kết thúc');
      return [[v[0], v[1]]];
    }
    case 'list': {
      if (!Array.isArray(v) || v.length > 200) return bad('phải là danh sách (tối đa 200 mục)');
      const out = [];
      for (const x of v) {
        const s = typeof x === 'string' ? x.trim() : x;
        if (typeof s !== 'string' || !f.item.test(s)) return bad(`mục không hợp lệ: ${JSON.stringify(String(x)).slice(0, 60)}`);
        if (!out.includes(s)) out.push(s);
      }
      // Danh sách của bộ khoá: không nới qua giao diện, kể cả ban ngày.
      if (f.guard === 'add-only' && cur) {
        const gone = cur.filter(x => !out.includes(x));
        if (gone.length) return bad(`chỉ thêm được, không bớt: ${gone.slice(0, 3).join(', ')}`);
      }
      return [out];
    }
    default: return bad('kiểu lạ');
  }
}

export const defaults = svc => Object.fromEntries(Object.entries(SCHEMA[svc].fields).map(([k, f]) => [k, structuredClone(f.def)]));

/** Lược đồ gửi giao diện (bỏ RegExp / hàm). */
export function publicSchema() {
  return Object.fromEntries(Object.entries(SCHEMA).map(([svc, s]) => [svc, { title: s.title, trang_thai: s.trang_thai, note: s.note ?? null,
    fields: Object.fromEntries(Object.entries(s.fields).map(([k, f]) => [k, { type: f.type, def: f.def, label: f.label, unit: f.unit ?? null,
      min: f.min ?? null, max: f.max ?? null, options: f.options ?? null, guard: f.guard ?? null, cho: !!f.cho || s.trang_thai === 'cho' }])) }]));
}

// verify(svc, next) → null | { code, error, field }: luật cần dữ liệu ngoài cài đặt (vd logo bật thì phải có ảnh), máy chủ truyền vào.
export function openSettings({ dir = process.env.UC_SETTINGS_DIR || DEFAULT_DIR, now = () => new Date(), log = () => {}, verify = () => null } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = svc => join(dir, svc + '.json');
  const cache = new Map();   // svc -> { mtime, saved, savedAt }
  const listeners = [];
  const known = svc => Object.hasOwn(SCHEMA, svc);
  const mtimeOf = svc => { try { return statSync(file(svc)).mtimeMs; } catch { return null; } };

  function load(svc) {
    const mt = mtimeOf(svc), c = cache.get(svc);
    if (c && c.mtime === mt) return c;
    let saved = {}, savedAt = null;
    if (mt !== null) {
      try { const j = JSON.parse(readFileSync(file(svc), 'utf8')); saved = j?.values ?? {}; savedAt = j?.savedAt ?? null; }
      catch (e) { log(`cai dat ${svc}: tep hong, dung mac dinh (${e?.message})`); }
    }
    const n = { mtime: mt, saved, savedAt };
    cache.set(svc, n);
    return n;
  }

  // Giá trị lưu sai kiểu (sửa tay tệp) → dùng mặc định cho ô đó, không làm hỏng cả dịch vụ.
  function get(svc) {
    if (!known(svc)) throw new Error(`không có dịch vụ cài đặt: ${svc}`);
    const { saved } = load(svc), out = defaults(svc);
    for (const [k, f] of Object.entries(SCHEMA[svc].fields)) {
      if (!Object.hasOwn(saved, k)) continue;
      const r = checkField({ ...f, guard: null }, saved[k]);
      if (Array.isArray(r)) out[k] = r[0];
    }
    if (SCHEMA[svc].fields.dem_ngu) clampEarlier(svc, out);
    // Tệp sửa tay không bớt được mục mặc định của danh sách chỉ-thêm.
    for (const [k, f] of Object.entries(SCHEMA[svc].fields)) if (f.guard === 'add-only') out[k] = [...new Set([...f.def, ...out[k]])];
    return out;
  }
  // Tệp sửa tay không được nới giờ ngủ quá mặc định.
  function clampEarlier(svc, out) {
    for (const [k, f] of Object.entries(SCHEMA[svc].fields)) if (f.guard === 'earlier' && out[k] > f.def) out[k] = f.def;
  }

  function put(svc, patch) {
    if (!known(svc)) return { ok: false, code: 404, errors: { _: 'không có dịch vụ này' } };
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, code: 400, errors: { _: 'thiếu values' } };
    const fields = SCHEMA[svc].fields, cur = get(svc), errors = {}, next = { ...load(svc).saved };
    for (const [k, v] of Object.entries(patch)) {
      if (!Object.hasOwn(fields, k)) { errors[k] = 'ô không có trong cài đặt'; continue; }
      const r = checkField(fields[k], v, cur[k], now());
      if (Array.isArray(r)) next[k] = r[0]; else errors[k] = r.error;
    }
    if (Object.keys(errors).length) return { ok: false, code: 400, errors };
    const vx = verify(svc, { ...defaults(svc), ...next }, patch);
    if (vx) return { ok: false, code: vx.code ?? 409, errors: { [vx.field ?? '_']: vx.error }, error: vx.error };
    const savedAt = now().toISOString();
    writeAtomic(file(svc), { v: 1, savedAt, values: next });
    cache.delete(svc);
    const values = get(svc);
    seen.set(svc, mtimeOf(svc));
    for (const fn of listeners) { try { fn(svc, values); } catch (e) { log(`cai dat: ham nghe loi ${e?.message}`); } }
    return { ok: true, code: 200, values, savedAt };
  }

  // Theo dõi sửa ngoài (tệp đổi mtime) bằng thăm dò — fs.watch trên Windows hay bắn trùng / sót.
  const seen = new Map(Object.keys(SCHEMA).map(s => [s, mtimeOf(s)]));
  function poll() {
    for (const svc of Object.keys(SCHEMA)) {
      const mt = mtimeOf(svc);
      if (mt === seen.get(svc)) continue;
      seen.set(svc, mt);
      const values = get(svc);
      for (const fn of listeners) { try { fn(svc, values); } catch (e) { log(`cai dat: ham nghe loi ${e?.message}`); } }
    }
  }

  return { dir, get, put, poll, onChange: fn => listeners.push(fn),
    all: () => Object.fromEntries(Object.keys(SCHEMA).map(s => [s, { values: get(s), savedAt: load(s).savedAt }])) };
}

export function writeAtomic(path, value) {
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    renameSync(tmp, path);
  } catch (e) { try { rmSync(tmp, { force: true }); } catch {} throw e; }
}

const hm2m = hm => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const m2hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const LUNCH_BEFORE_NAP_MIN = 30;

export const MUI_GIO_MAC_DINH = 'Asia/Ho_Chi_Minh';
/** Múi giờ hệ thống: MỘT nơi đọc (Cài đặt › Giao diện). Đi tắt: phần lớn mô-đun vẫn tính +07:00 (QUESTIONS SRV-6), chỉ chỗ mới gọi hàm này. */
export function muiGio(settings) { try { return settings?.get('giao-dien')?.mui_gio || MUI_GIO_MAC_DINH; } catch { return MUI_GIO_MAC_DINH; } }

/** Khung một ngày cho đồng hồ / lõi: quiet (QuietConfig), meals (MealConfig), nap [bắt đầu, kết thúc], evening {focus, nap}. */
export function dayFrames(settings) {
  const g = settings.get('gio-ngu'), b = settings.get('bua-an');
  const w = ([start, end]) => ({ start, end });
  const cut = hm2m(g.trua_bat_dau) - LUNCH_BEFORE_NAP_MIN;
  let [ls, le] = b.an_trua.map(hm2m);
  if (le > cut) le = cut;
  if (ls >= le) ls = le - LUNCH_BEFORE_NAP_MIN;   // khung trưa nằm trọn sau mốc cắt: giữ 30 phút sát mốc thay vì mất bữa
  return {
    quiet: { sleep: g.dem_ngu, wake: g.dem_day, periods: [] },
    meals: { breakfast: w(b.an_sang), breakfastWeekend: w(b.an_sang_cuoi_tuan), lunch: { start: m2hm(ls), end: m2hm(le) },
      dinner: w(b.an_toi), dinnerCamp: w(b.an_toi_camp) },
    nap: [g.trua_bat_dau, g.trua_ket_thuc],
    evening: { focus: g.toi_tap_trung < g.toi_ngu_trua ? g.toi_tap_trung : g.toi_ngu_trua, nap: g.toi_ngu_trua },
  };
}

/** API: GET /api/settings, GET|PUT /api/settings/<svc>. Chỉ gọi từ lối 127.0.0.1 (server chặn lối Tailscale). */
export function createSettingsApi({ settings }) {
  return {
    get(path) {
      if (path === '/api/settings') return [200, { schema: publicSchema(), services: settings.all() }];
      if (path === '/api/settings/khung-ngay') return [200, dayFrames(settings)];
      const m = path.match(/^\/api\/settings\/([a-z-]{1,40})$/);
      if (!m) return null;
      if (!Object.hasOwn(SCHEMA, m[1])) return [404, { error: 'khong co dich vu' }];
      return [200, { values: settings.get(m[1]) }];
    },
    put(path, body) {
      const m = path.match(/^\/api\/settings\/([a-z-]{1,40})$/);
      if (!m) return [404, { error: 'khong co' }];
      const r = settings.put(m[1], body?.values);
      return [r.code, r.ok ? { ok: true, values: r.values, savedAt: r.savedAt } : { ok: false, errors: r.errors, ...(r.error ? { error: r.error } : {}) }];
    },
  };
}
