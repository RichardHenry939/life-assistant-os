// Chuyển tab + mở/đóng thả xuống: show(name) bật panel, đặt aria-selected, tô .grp.on của nhóm. Tab mới thì thêm vào TABS / GROUP_OF.
const TABS = { cal: ['t-cal', 'p-cal'], wallet: ['t-wallet', 'p-wallet'],
  sem: ['t-sem', 'p-sem'], lang: ['t-lang', 'p-lang'], grad: ['t-grad', 'p-grad'],
  extra: ['t-extra', 'p-extra'], schol: ['t-schol', 'p-schol'], admin: ['t-admin', 'p-admin'] };
const GROUP_OF = { wallet: 'wallet', sem: 'study', lang: 'study', grad: 'study', extra: 'extra', schol: 'schol', admin: 'schol' };
const $ = (id) => document.getElementById(id);
const GRP = [...document.querySelectorAll('.grp')];

function ddClose() {
  for (const g of GRP) {
    const b = g.querySelector('.gbtn'), d = g.querySelector('.dd');
    if (d) d.hidden = true;
    if (b) b.setAttribute('aria-expanded', 'false');
  }
}

export function show(name) {
  for (const [k, [t, p]] of Object.entries(TABS)) {
    $(t)?.setAttribute('aria-selected', String(k === name));
    $(p)?.classList.toggle('on', k === name);
  }
  GRP.forEach((g) => g.classList.toggle('on', g.dataset.g === GROUP_OF[name]));
  // Bản cũ: .app.on-cal chỉ khi ở tab lịch (tab khác có cột phải .rail). Chưa có .rail
  // nên giữ một cột cho mọi tab; dựng .rail rồi thì đổi thành `name === 'cal'`.
  document.querySelector('.app')?.classList.toggle('on-cal', name === 'cal' || !document.querySelector('.app > .rail'));
  ddClose();
  document.dispatchEvent(new CustomEvent('uc-show', { detail: name }));
}

for (const g of GRP) {
  const b = g.querySelector('.gbtn'), d = g.querySelector('.dd');
  if (!b || !d) continue;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = d.hidden;
    ddClose();
    d.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
  });
}
document.addEventListener('click', ddClose);
for (const k of Object.keys(TABS)) $(TABS[k][0])?.addEventListener('click', (e) => { e.stopPropagation(); show(k); });
// agent:chat:start
// Tab Chatbot hỗ trợ + Giới thiệu (nhóm 'help'). Gắn nút riêng ở đây vì vòng lặp gắn nút phía trên đã chạy trước khối này.
for (const [k, t, p] of [['chat', 't-chat', 'p-chat'], ['about', 't-about', 'p-about']]) {
  TABS[k] = [t, p]; GROUP_OF[k] = 'help';
  $(t)?.addEventListener('click', (e) => { e.stopPropagation(); show(k); });
}
// agent:chat:end
// agent:docs:start
// Tab Inbox tài liệu (nhóm 'docs'); gắn nút riêng như khối chat.
TABS.ib = ['t-ib', 'p-ib']; GROUP_OF.ib = 'docs';
$('t-ib')?.addEventListener('click', (e) => { e.stopPropagation(); show('ib'); });
// agent:docs:end
// agent:models:start
// Mục con "Mô hình AI" (nhóm 'help'). Nút #t-models do models.js chèn và tự gắn click (nav.js chạy trước models.js nên nút chưa tồn tại).
TABS.models = ['t-models', 'p-models']; GROUP_OF.models = 'help';
// agent:models:end
// agent:home:start
// Tab ẩn Trang chủ (không thuộc nhóm nào, mở bằng logo — home.js). .app.on-home: một cột, đầu trang + thanh tab đè lên ảnh nền.
TABS.home = ['t-home', 'p-home'];
document.addEventListener('uc-show', (e) => document.querySelector('.app')?.classList.toggle('on-home', e.detail === 'home'));
// agent:home:end
// agent:meeting:start
// Phòng họp AI = chế độ thuộc nhóm Trợ lý ('help'). Nút #t-meet do meeting.js chèn vào #dd-help và tự gắn click.
TABS.meet = ['t-meet', 'p-meet']; GROUP_OF.meet = 'help';
// agent:meeting:end
// agent:nguon-tin:start
// Trợ lý › Nguồn tin (nhóm 'help'). Nút #t-nguon + panel #p-nguon do nguon-tin.js dựng.
TABS.nguon = ['t-nguon', 'p-nguon']; GROUP_OF.nguon = 'help';
// agent:nguon-tin:end
// agent:settings:start
// Trợ lý › Cài đặt (nhóm 'help'). Nút #t-set + panel #p-set do settings.js dựng.
TABS.settings = ['t-set', 'p-set']; GROUP_OF.settings = 'help';
// agent:settings:end
