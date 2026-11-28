// Kho tài khoản trường / iCTSV: dùng LẠI mục Credential Manager của UC cũ ("uc-school-sync", "uc-ictsv"), cùng cách đặt tên
// của Python keyring (TargetName = dịch vụ; mục cũ khác người dùng dời sang "<user>@<dịch vụ>"). Mật khẩu chỉ qua pipe vào bộ nhớ.
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVICES = Object.freeze({ truong: 'uc-school-sync', ictsv: 'uc-ictsv' });
const MARK = { truong: '__email__', ictsv: '__user__' };
const HELPER = join(dirname(fileURLToPath(import.meta.url)), 'cred-helper.ps1');
const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const unb64 = s => Buffer.from(String(s || ''), 'base64').toString('utf8');

/** Gọi trình trợ giúp PowerShell một lần cho cả lô thao tác. Không đưa stderr/stdout vào lời lỗi (có thể chứa bí mật). */
export function runHelper(ops, { helper = HELPER, timeoutMs = 30000 } = {}) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Credential Manager chỉ có trên Windows'));
  return new Promise((ok, fail) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const t = setTimeout(() => { p.kill(); fail(new Error('trình trợ giúp quá hạn')); }, timeoutMs);
    p.stdout.on('data', c => out.push(c));
    p.stderr.resume();
    p.on('error', () => { clearTimeout(t); fail(new Error('không chạy được PowerShell')); });
    p.on('close', code => {
      clearTimeout(t);
      const s = Buffer.concat(out).toString('utf8').trim();
      out.length = 0;
      let r; try { r = JSON.parse(s); } catch { return fail(new Error(`trình trợ giúp lỗi (mã ${code})`)); }
      if (!Array.isArray(r)) r = [r];
      if (r.some(x => !x.ok)) return fail(new Error('Credential Manager từ chối thao tác'));
      ok(r);
    });
    p.stdin.end(b64(JSON.stringify(ops)));
  });
}

export function openCred({ services = SERVICES, helper = runHelper } = {}) {
  const svc = nguon => { const s = services[nguon]; if (!s) throw new Error('nguồn không có'); return s; };
  const read = async targets => (await helper(targets.map(target => ({ op: 'read', target }))))
    .map(r => (r.found ? { user: unb64(r.user64), secret: unb64(r.secret64) } : null));

  // keyring.get_password(service, user)
  async function kGet(service, user) {
    const [plain, compound] = await read([service, `${user}@${service}`]);
    return (plain && plain.user === user ? plain : compound)?.secret ?? null;
  }
  // keyring.set_password: mục đang ở TargetName=service (bất kể người dùng) dời sang tên ghép rồi mới ghi mục mới.
  async function kSet(service, user, secret) {
    const [plain] = await read([service]);
    const ops = [];
    if (plain) ops.push({ op: 'write', target: `${plain.user}@${service}`, user64: b64(plain.user), secret64: b64(plain.secret) });
    ops.push({ op: 'write', target: service, user64: b64(user), secret64: b64(secret) });
    await helper(ops);
  }
  async function kDel(service, user) {
    const [plain, compound] = await read([service, `${user}@${service}`]);
    const ops = [];
    if (compound && compound.user === user) ops.push({ op: 'delete', target: `${user}@${service}` });
    if (plain && plain.user === user) ops.push({ op: 'delete', target: service });
    if (ops.length) await helper(ops);
  }

  /** -> { user, secret } | null. Chỉ vỏ đồng bộ gọi, không đưa ra HTTP / log. */
  async function get(nguon) {
    const s = svc(nguon);
    const user = await kGet(s, MARK[nguon]);
    if (!user) return null;
    const secret = await kGet(s, user);
    return secret ? { user, secret } : null;
  }
  async function set(nguon, user, secret) {
    const s = svc(nguon);
    if (!user || !secret) throw new Error('thiếu tài khoản hoặc mật khẩu');
    if (nguon === 'truong' && !/^[^@\s]+@sis\.hust\.edu\.vn$/i.test(user)) throw new Error('chỉ nhận email @sis.hust.edu.vn');
    const old = await kGet(s, MARK[nguon]);
    if (old && old !== user) await kDel(s, old);
    await kSet(s, MARK[nguon], user);
    await kSet(s, user, secret);
  }
  async function del(nguon) {
    const s = svc(nguon);
    const user = await kGet(s, MARK[nguon]);
    if (user) await kDel(s, user);
    await kDel(s, MARK[nguon]);
  }
  /** Chỉ biết có / chưa có (không đọc bí mật ra khỏi PowerShell). */
  async function has(nguon) {
    const s = svc(nguon);
    const r = await helper([{ op: 'exists', target: s }, { op: 'exists', target: `${MARK[nguon]}@${s}` }]);
    return r.every(x => x.found);
  }
  return { services, get, set, del, has };
}
