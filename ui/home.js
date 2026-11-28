// Trang chủ + đầu trang kiểu UC cũ: logo về trang chủ, nút ☰ (641–899px), chuông + bảng thông báo, đổi ảnh nền, đầu trang nền đặc khi cuộn qua ảnh.
// Ảnh/logo trường ở assets-private/ (chỉ ở máy, .gitignore); bản publish không có thì HTML tự gỡ ảnh, còn nền trung tính.
import { show } from './nav.js';
import * as D from './data.js';

const $ = (id) => document.getElementById(id);
const topnav = $('topnav'), home = $('p-home');

// ---- Trang chủ: logo + các nút trong thẻ Chào mừng ----
$('go-home')?.addEventListener('click', (e) => { e.stopPropagation(); show('home'); });
document.querySelectorAll('[data-home-go]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); show(b.dataset.homeGo); }));

// ---- ☰ (cửa sổ 641–899px; ≤640px thanh tab xuống chân app, CSS ẩn nút này) ----
const burger = $('gburger');
function navOpen(on) { topnav?.classList.toggle('open', on); burger?.setAttribute('aria-expanded', String(on)); }
burger?.addEventListener('click', (e) => { e.stopPropagation(); navOpen(!topnav.classList.contains('open')); });
document.addEventListener('uc-show', () => navOpen(false));
document.addEventListener('click', (e) => { if (topnav?.classList.contains('open') && !topnav.contains(/** @type {Node} */ (e.target))) navOpen(false); });

// ---- Đầu trang đè lên ảnh: cuộn qua ảnh thì thành nền đặc (.topnav.solid, CSS sẵn có) ----
function solid() {
  const hero = $('home-hero');
  const on = document.querySelector('.app')?.classList.contains('on-home') && hero && home.scrollTop > hero.offsetHeight - (topnav?.offsetHeight || 0);
  topnav?.classList.toggle('solid', !!on);
}
home?.addEventListener('scroll', solid, { passive: true });
document.addEventListener('uc-show', solid);

// ---- Chuông ----
// Đi tắt: số = việc quá hạn + hạn trong 7 ngày, đọc từ ô đếm của Ví (wallet.js điền từ /api/phone/today). Có luật thông báo
// trong lõi (alerts của UC cũ) thì đổi sang danh sách thông báo thật; ô đếm đổi id thì chuông về 0, không hỏng trang.
const bell = $('bell'), bellN = $('bell-n'), notif = $('notif'), nbody = $('notif-body');
const num = (id) => { const n = Number($(id)?.textContent); return Number.isFinite(n) ? n : 0; };
function bellPaint() {
  const late = num('w-n-late'), due = num('w-n-due'), n = late + due;
  if (bellN) { bellN.hidden = n === 0; bellN.textContent = n > 99 ? '99+' : String(n); }
  bell?.classList.toggle('has-red', late > 0);
  bell?.setAttribute('aria-label', n ? `Thông báo: ${n} mục` : 'Thông báo');
  if (!nbody) return;
  nbody.replaceChildren();
  if (!n) { const p = document.createElement('p'); p.className = 'notif-empty'; p.textContent = 'Chưa có thông báo.'; nbody.append(p); return; }
  const ul = document.createElement('ul'); ul.className = 'notif-list';
  for (const [k, txt, cls] of [[late, 'việc đã quá hạn', 'late'], [due, 'hạn trong 7 ngày tới', '']]) {
    if (!k) continue;
    const li = document.createElement('li'); if (cls) li.className = cls;
    const b = document.createElement('b'); b.textContent = String(k);
    li.append(b, ' ' + txt); ul.append(li);
  }
  const go = document.createElement('button'); go.type = 'button'; go.className = 'primary'; go.textContent = 'Mở Ví thời gian';
  go.addEventListener('click', (e) => { e.stopPropagation(); notifToggle(false); show('wallet'); });
  nbody.append(ul, go);
}
function notifToggle(on) { if (!notif) return; notif.hidden = !on; bell?.setAttribute('aria-expanded', String(on)); }
bell?.addEventListener('click', (e) => { e.stopPropagation(); notifToggle(notif.hidden); });
$('notif-x')?.addEventListener('click', () => notifToggle(false));
document.addEventListener('click', (e) => { if (notif && !notif.hidden && !notif.contains(/** @type {Node} */ (e.target))) notifToggle(false); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (notif && !notif.hidden) { notifToggle(false); bell?.focus(); }
  if (topnav?.classList.contains('open')) { navOpen(false); burger?.focus(); }
});
for (const id of ['w-n-late', 'w-n-due']) { const el = $(id); if (el) new MutationObserver(bellPaint).observe(el, { childList: true, characterData: true, subtree: true }); }
bellPaint();

// ---- Ảnh (logo, dòng tên trường, ảnh nền) + tên trường: đọc từ máy chủ (data/anh, Cài đặt › Trường); chưa có thì giữ ảnh mặc định ở assets-private/. ----
const heroImg = /** @type {HTMLImageElement|null} */ ($('hero-img')), msg = $('hero-msg');
async function applyBrand() {
  const [list, tr] = await Promise.all([D.anhList(), D.truong()]);
  const ten = tr?.values?.ten_truong;
  if (ten) {
    const h = document.querySelector('.tn-hust'); if (h) h.alt = ten;
    document.querySelectorAll('.tn-hust-txt').forEach((x) => { x.textContent = ten; });
  }
  if (!list) return;
  const logo = document.querySelector('.tn-logo'), name = document.querySelector('.tn-hust');
  if (list.logo?.co && logo) logo.src = D.anhUrl('logo', list.logo.luc);
  if (list['ten-truong']?.co && name) name.src = D.anhUrl('ten-truong', list['ten-truong'].luc);
  const src = heroImg?.closest('picture')?.querySelector('source');
  if (list['nen-doc']?.co && src) src.srcset = D.anhUrl('nen-doc', list['nen-doc'].luc);
  else if (list.nen?.co) src?.remove();   // chỉ có ảnh ngang bạn chọn → dùng cho mọi khổ
  if (list.nen?.co && heroImg) { heroImg.hidden = false; heroImg.src = D.anhUrl('nen', list.nen.luc); }
}
applyBrand().catch(() => {});
$('hero-file')?.addEventListener('change', async (e) => {
  const inp = /** @type {HTMLInputElement} */ (e.target), f = inp.files?.[0];
  if (!f || !msg) return;
  msg.textContent = 'Đang lưu ảnh nền…';
  const [ok, why] = await D.anhPut('nen', f);
  msg.textContent = ok ? 'Đã đổi ảnh nền (lưu trong dữ liệu LifeAOS; về mặc định ở Cài đặt › Ảnh).' : why;
  if (ok && heroImg) { heroImg.closest('picture')?.querySelector('source')?.remove(); heroImg.hidden = false; heroImg.src = D.anhUrl('nen', Date.now()); }
  if (ok) setTimeout(() => { msg.textContent = ''; }, 4000);
  inp.value = '';
});

// ---- Dòng tên trường rộng đúng gấp đôi "UNIVERSITY COPILOT" (như bản cũ; CSS em lệch ~1–2% do làm tròn cỡ chữ) ----
(() => {
  const b = document.querySelector('.tn-name b'), img = /** @type {HTMLImageElement|null} */ (document.querySelector('.tn-hust'));
  if (!b || !img) return;
  const fit = () => { if (!img.isConnected) return; const r = document.createRange(); r.selectNodeContents(b); const w = r.getBoundingClientRect().width;
    if (w) { img.style.height = 'auto'; img.style.width = (2 * w).toFixed(1) + 'px'; } };
  addEventListener('resize', fit); img.addEventListener('load', fit); document.fonts?.ready.then(fit); fit();
})();

// ---- Vào app là trang chủ (bản cũ mở .app.on-home) ----
show('home');
