// Khối "Tài khoản trường" trong Giới thiệu và cài đặt: trạng thái đồng bộ + nút mở trang nhập một lần (POST chỉ nhận từ 127.0.0.1).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yn = (v) => (v === true ? 'đã cất' : v === false ? 'chưa có' : 'chưa kiểm');

function line(s) {
  const p = [s.enabled ? 'Đồng bộ BẬT' : 'Đồng bộ TẮT (chưa đăng nhập thật)'];
  if (s.creds) p.push(`trường: ${yn(s.creds.truong)}`, `iCTSV: ${yn(s.creds.ictsv)}`);
  if (s.locked?.truong) p.push(`tự đăng nhập đang KHOÁ từ ${s.locked.truong}`);
  if (s.last) p.push(`lượt gần nhất ${new Date(s.last.at).toLocaleString('vi-VN')}: ${s.last.ok ? 'xong' : s.last.error || 'lỗi'}`);
  if (!s.realOpen) p.push('chưa gọi trang trường thật');
  return p.join(' · ');
}

async function load() {
  const el = $('sc-state');
  if (!el) return;
  try {
    const r = await fetch('/api/school-sync/status', { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    el.textContent = line(await r.json());
  } catch { el.textContent = 'Chưa đọc được máy chủ LifeAOS (127.0.0.1:8420).'; }
}

const btn = $('sc-open');
if (btn) btn.onclick = async () => {
  const out = $('sc-link');
  btn.disabled = true;
  try {
    const r = await fetch('/api/school-cred/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json().catch(() => ({}));
    out.innerHTML = r.ok && j.url
      ? `Mở trang này (dùng một lần, tự tắt sau 20 phút): <a href="${esc(j.url)}" target="_blank" rel="noopener noreferrer">${esc(j.url)}</a>`
      : esc(j.reason || j.error || 'Không mở được trang nhập (mã ' + r.status + ').');
  } catch { out.textContent = 'Không gọi được máy chủ LifeAOS.'; }
  btn.disabled = false;
  load();
};

load();
