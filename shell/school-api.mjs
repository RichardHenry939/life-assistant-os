// API vỏ nguồn trường: GET /api/school-sync/status (không lộ tài khoản / mật khẩu);
// POST /api/school-cred/open mở trang nhập một lần (tools/nhap-tai-khoan.mjs, tiến trình con) và trả link — server kiểm 127.0.0.1 trước.
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'nhap-tai-khoan.mjs');

/** Mở trang nhập ở tiến trình con; -> Promise<{ url, onEnd(cb) }>. Chỉ đọc các dòng JSON {url}/{ket_qua}/{xong} của con. */
export function spawnNhap({ tool = TOOL, log = () => {}, args = [] } = {}) {
  return new Promise((ok, fail) => {
    const p = spawn(process.execPath, [tool, '--json', ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '', got = false; const ends = [];
    p.stdout.on('data', c => {
      buf += c; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        let j; try { j = JSON.parse(line); } catch { continue; }
        if (j.url && !got) { got = true; ok({ url: j.url, onEnd: cb => ends.push(cb), pid: p.pid }); }
        if (j.ket_qua) log(`nhap tai khoan: ${j.ket_qua}`);
      }
    });
    p.on('error', () => { if (!got) fail(new Error('không mở được trang nhập')); });
    p.on('close', () => { if (!got) fail(new Error('trang nhập thoát sớm')); ends.forEach(f => f()); });
  });
}

export function createSchoolApi({ sync, open = spawnNhap, log = () => {} }) {
  let cur = null;
  async function get(path) {
    if (path !== '/api/school-sync/status') return null;
    return [200, { ...(await sync.status()), nhap: { dang_mo: !!cur } }];
  }
  async function post(path) {
    if (path !== '/api/school-cred/open') return null;
    if (cur) return [200, { ok: true, url: cur.url, da_mo_san: true }];
    try {
      const h = await open({ log });
      cur = h;
      h.onEnd(() => { if (cur === h) cur = null; sync.forgetCreds?.(); });
      log('nhap tai khoan: mo trang');
      return [200, { ok: true, url: h.url }];
    } catch (e) { return [500, { ok: false, reason: String(e?.message || 'lỗi') }]; }
  }
  return { get, post };
}
