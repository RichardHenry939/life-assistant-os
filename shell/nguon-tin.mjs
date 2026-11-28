// Danh sách nguồn tin (tên miền | chủ đề) do người dùng tự sửa ở Trợ lý › Nguồn tin; lưu data/settings/nguon-tin.json, đọc mỗi lượt (không cần khởi động lại).
// Miền có bộ đọc riêng (SOURCES) dùng bộ đọc riêng; miền khác dùng bộ đọc chung. Chỉ nhận https + tên miền công khai (chặn localhost / IP / miền nội bộ).
import { join } from 'node:path';
import { openStore } from './store.mjs';
import { SOURCES } from './school-browser.mjs';

const FILE = 'nguon-tin';
// Điền sẵn từ kiểm kê nguồn UC cũ (.tmp/kiem-ke-nguon-uc-cu.md).
export const MAC_DINH = Object.freeze([
  ['qldt.hust.edu.vn', 'Thời khoá biểu, lớp học phần'],
  ['ctt-sis.hust.edu.vn', 'Học phí, công nợ'],
  ['ctsv.hust.edu.vn', 'Ngoại khoá, học bổng, thông báo riêng, giấy tờ, đi bộ'],
  ['teams.cloud.microsoft', 'Lớp Teams, bài đăng nhắc tới bạn'],
  ['outlook.cloud.microsoft', 'Thư trường (Focused + Other)'],
  ['soict.daotao.ai', 'MOOC: hạn và điểm bài'],
  ['hustack.soict.ai', 'Bài lập trình HUSTack'],
  ['fami.hust.edu.vn', 'FAMI: thi theo chương, lịch thi, điểm danh môn MI'],
  ['e.hust.edu.vn', 'eHUST web: thời khoá biểu, đăng ký học phần'],
  ['ctt.hust.edu.vn', 'Cổng thông tin: kế hoạch, thông báo chung'],
]);

const BAD_TLD = /\.(localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|example|onion)$/;
const HOST_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;

/** -> [true, { host, home }] | [false, lý do] */
export function parseSource(input) {
  let s = String(input ?? '').trim();
  if (!s) return [false, 'chưa nhập tên miền'];
  if (s.length > 300) return [false, 'quá dài'];
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return [false, 'không phải địa chỉ hợp lệ'] ; }
  if (u.protocol !== 'https:') return [false, 'chỉ nhận https'];
  if (u.username || u.password) return [false, 'không nhận địa chỉ có tài khoản'];
  if (u.port && u.port !== '443') return [false, 'không nhận cổng riêng'];
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') || /^[0-9.]+$/.test(host) || /^[0-9a-f:]+$/.test(host)) return [false, 'không nhận địa chỉ IP'];
  if (host === 'localhost' || BAD_TLD.test(host)) return [false, 'không nhận miền nội bộ'];
  if (!HOST_RE.test(host)) return [false, 'tên miền không hợp lệ'];
  return [true, { host, home: u.origin + (u.pathname.length > 1 ? u.pathname : '/') }];
}

const BUILTIN_BY_HOST = Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [v.host, k]));
export const builtinKey = host => BUILTIN_BY_HOST[host] ?? null;

export function openSettings(dataDir) { return openStore(join(dataDir, 'settings')); }

export function readList(settings) {
  const j = settings.readJson(FILE);
  if (j && Array.isArray(j.nguon)) return j.nguon;
  const nguon = MAC_DINH.map(([host, chu_de]) => ({ host, home: SOURCES[builtinKey(host)]?.home ?? `https://${host}/`, chu_de, mac_dinh: true }));
  settings.writeJson(FILE, { v: 1, nguon });
  return nguon;
}

export const CHU_KY = Object.freeze({ min: 5, max: 1440 });

/** Nguồn đang bật cho bộ đọc: { khoá: { host, home, everyMin, own, generic } }. Khoá = tên bộ đọc riêng, hoặc tên miền với bộ đọc chung.
 *  `bat:false` → bỏ; `chu_ky_phut` / `home` người dùng sửa đè lên mặc định của bộ đọc. */
export function activeSources(list) {
  const out = {};
  for (const n of list) {
    if (n.bat === false) continue;
    const k = builtinKey(n.host), every = Number.isInteger(n.chu_ky_phut) ? n.chu_ky_phut : null;
    if (k) out[k] = every || n.home_sua ? Object.freeze({ ...SOURCES[k], ...(every ? { everyMin: every } : {}), ...(n.home_sua ? { home: n.home } : {}) }) : SOURCES[k];
    else out[n.host] = Object.freeze({ host: n.host, home: n.home || `https://${n.host}/`, everyMin: every ?? 30, own: true, generic: true });
  }
  return out;
}

export function createNguonTinApi({ settings, status = () => ({}), relogin = null, log = () => {}, now = () => new Date() }) {
  const list = () => readList(settings);
  // Mỗi lần ghi lưu bản trước vào nhật ký để hoàn tác từng bước.
  const LOG = `${FILE}-log`, LOG_MAX = 50;
  const logRows = () => { try { const v = settings.readJson(LOG); return Array.isArray(v?.buoc) ? v.buoc : []; } catch { return []; } };
  const save = (nguon, op = 'sua') => {
    try { settings.writeJson(LOG, { v: 1, buoc: [...logRows(), { at: now().toISOString(), op, truoc: list() }].slice(-LOG_MAX) }); } catch {}
    settings.writeJson(FILE, { v: 1, nguon });
  };
  return {
    get() {
      const st = status();
      return [200, { nguon: list().map(n => {
        const k = builtinKey(n.host) ?? n.host;
        return { ...n, khoa: k, bo_doc: builtinKey(n.host) ? 'rieng' : 'chung', ...(st[k] ?? {}) };
      }) }];
    },
    add(body) {
      const [ok, v] = parseSource(body?.url ?? body?.host);
      if (!ok) return [400, { error: v }];
      const chu_de = String(body?.chu_de ?? '').trim().slice(0, 120);
      if (!chu_de) return [400, { error: 'chưa nhập chủ đề' }];
      const cur = list();
      if (cur.some(n => n.host === v.host)) return [409, { error: 'tên miền đã có' }];
      if (cur.length >= 60) return [400, { error: 'tối đa 60 nguồn' }];
      cur.push({ host: v.host, home: v.home, chu_de, mac_dinh: false, bat: true, them_luc: now().toISOString() });
      save(cur, 'them');
      log(`nguon tin: them ${v.host}`);
      return [201, { ok: true, host: v.host }];
    },
    remove(body) {
      const host = String(body?.host ?? '').toLowerCase();
      const cur = list(), next = cur.filter(n => n.host !== host);
      if (next.length === cur.length) return [404, { error: 'không có tên miền này' }];
      if (cur.find(n => n.host === host)?.mac_dinh) return [409, { error: 'nguồn gốc không xoá được, chỉ tắt (bat: false)' }];
      save(next, 'bo');
      log(`nguon tin: bo ${host}`);
      return [200, { ok: true }];
    },
    /** Sửa một nguồn: {host, bat?: bool, chu_ky_phut?: số nguyên 5–1440 | null (về mặc định), home?: https cùng tên miền}. */
    update(body) {
      const host = String(body?.host ?? '').toLowerCase();
      const cur = list(), i = cur.findIndex(n => n.host === host);
      if (i < 0) return [404, { error: 'không có tên miền này' }];
      const n = { ...cur[i] }, keys = Object.keys(body ?? {}).filter(k => k !== 'host');
      if (!keys.length) return [400, { error: 'không có gì để sửa' }];
      for (const k of keys) {
        const v = body[k];
        if (k === 'bat') { if (typeof v !== 'boolean') return [400, { error: 'bat phải là true / false' }]; n.bat = v; }
        else if (k === 'chu_ky_phut') {
          if (v === null) delete n.chu_ky_phut;
          else if (!Number.isInteger(v) || v < CHU_KY.min || v > CHU_KY.max) return [400, { error: `chu kỳ phải là số phút nguyên ${CHU_KY.min}–${CHU_KY.max}` }];
          else n.chu_ky_phut = v;
        } else if (k === 'home') {
          const [ok, u] = parseSource(v);
          if (!ok) return [400, { error: u }];
          if (u.host !== host) return [400, { error: 'địa chỉ phải cùng tên miền; muốn miền khác thì thêm nguồn mới và tắt nguồn này' }];
          n.home = u.home; n.home_sua = true;
        } else return [400, { error: `không sửa được trường ${k}` }];
      }
      cur[i] = n;
      save(cur, 'sua');
      log(`nguon tin: sua ${host} ${keys.join(',')}`);
      return [200, { ok: true, nguon: n }];
    },
    undo() {
      const rows = logRows(), last = rows.at(-1);
      if (!Array.isArray(last?.truoc)) return [404, { error: 'không còn bước để hoàn tác' }];
      settings.writeJson(FILE, { v: 1, nguon: last.truoc });
      settings.writeJson(LOG, { v: 1, buoc: rows.slice(0, -1) });
      log('nguon tin: hoan tac');
      return [200, { ok: true, nguon: last.truoc }];
    },
    async relogin(body) {
      const host = String(body?.host ?? '').toLowerCase();
      if (!list().some(n => n.host === host)) return [404, { error: 'không có tên miền này' }];
      if (!relogin) return [503, { error: 'bộ đăng nhập chưa bật (UC_SCHOOL_REAL)' }];
      const r = await relogin(builtinKey(host) ?? host);
      if (r?.ket_qua === 'dang_chay') return [409, { error: 'đang có một lượt đăng nhập lại chạy, chờ xong rồi bấm lại', ...r }];
      return r?.ket_qua === 'loi' ? [503, { error: r.loi, ...r }] : [200, r];
    },
  };
}

/**
 * Nối vào máy chủ: trạng thái mỗi miền = lượt đọc gần nhất (school-last) + bộ dò phiên (school-login);
 * "Đăng nhập lại" = mở đúng trang trong Chrome hồ sơ UC, đi đường 365; trang đòi bạn thì để cửa sổ mở cho bạn làm.
 */
export function createNguonTinRuntime({ store, log = () => {}, connect = null, ssoLogin = null }) {
  const settings = openSettings(store.dir);
  const sources = () => activeSources(readList(settings));
  const status = () => {
    const last = store.readJson('school-last')?.nguon ?? {}, login = store.readJson('school-login')?.nguon ?? {};
    const out = {};
    for (const k of new Set([...Object.keys(last), ...Object.keys(login)])) {
      const r = last[k] ?? {}, l = login[k] ?? {};
      const phien = r.trang_thai === 'can_dang_nhap_lai' || l.trang_thai === 'bi_dang_xuat' ? (l.bao ? 'can_ban' : 'bi_dang_xuat')
        : r.trang_thai === 'ok' || l.trang_thai === 'dang_nhap' ? 'ok' : 'chua_ro';
      out[k] = { phien, doc: r.trang_thai ?? null, so_muc: r.so_muc ?? null, loi: r.loi ?? null, thu_luc: r.thu_luc ?? null, bao: l.bao?.ly_do ?? null };
    }
    return out;
  };
  let busy = false;
  const relogin = connect && ssoLogin ? async key => {
    if (busy) return { ket_qua: 'dang_chay' };
    busy = true;
    let cdp = null;
    try {
      try { cdp = await connect(); } catch (e) { return fail(key, 'khong_noi_chrome', e); }
      const r = await ssoLogin(cdp, key, { sources: sources(), keepOpen: true }).catch(e => ({ ket_qua: 'loi', e }));
      if (r.ket_qua === 'loi') return fail(key, 'trang_khong_tra_loi', r.e);
      log(`nguon tin: dang nhap lai ${key} -> ${r.ket_qua}`);
      return { ket_qua: r.ket_qua, de_mo: !!r.tab };
    } finally { cdp?.close(); busy = false; }
  } : null;
  const fail = (key, buoc, e) => {
    const m = String(e?.message ?? e).slice(0, 160);
    // AbortSignal.timeout ra "operation was aborted due to timeout": thường do máy treo / thiếu RAM làm Chrome DevTools không kịp trả lời.
    const qg = /timeout|quá giờ/i.test(m) || e?.name === 'TimeoutError';
    const loi = buoc === 'khong_noi_chrome'
      ? (qg ? 'Chrome hồ sơ trường (DevTools 127.0.0.1:9333) không trả lời kịp — máy đang bận / thiếu RAM, thử lại sau ít phút' : `không nối được Chrome hồ sơ trường (127.0.0.1:9333): ${m}`)
      : (qg ? 'trang đăng nhập không trả lời kịp (quá giờ) — thử lại sau ít phút' : `lỗi khi đi đường đăng nhập: ${m}`);
    log(`nguon tin: dang nhap lai ${key} loi ${buoc}: ${m}`);
    return { ket_qua: 'loi', buoc, loi };
  };
  return { settings, sources, status, api: createNguonTinApi({ settings, status, relogin, log }) };
}
