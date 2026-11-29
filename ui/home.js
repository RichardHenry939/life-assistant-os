import { show } from './nav.js';
import * as D from './data.js';

const $ = (id) => document.getElementById(id);
const topnav = $('topnav'), home = $('p-home');

$('go-home')?.addEventListener('click', (e) => { e.stopPropagation(); show('home'); });
document.querySelectorAll('[data-home-go]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); show(b.dataset.homeGo); }));

const burger = $('gburger');
function navOpen(on) { topnav?.classList.toggle('open', on); burger?.setAttribute('aria-expanded', String(on)); }
burger?.addEventListener('click', (e) => { e.stopPropagation(); navOpen(!topnav.classList.contains('open')); });
document.addEventListener('uc-show', () => navOpen(false));
document.addEventListener('click', (e) => { if (topnav?.classList.contains('open') && !topnav.contains( (e.target))) navOpen(false); });

function solid() {
  const hero = $('home-hero');
  const on = document.querySelector('.app')?.classList.contains('on-home') && hero && home.scrollTop > hero.offsetHeight - (topnav?.offsetHeight || 0);
  topnav?.classList.toggle('solid', !!on);
}
home?.addEventListener('scroll', solid, { passive: true });
document.addEventListener('uc-show', solid);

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
document.addEventListener('click', (e) => { if (notif && !notif.hidden && !notif.contains( (e.target))) notifToggle(false); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (notif && !notif.hidden) { notifToggle(false); bell?.focus(); }
  if (topnav?.classList.contains('open')) { navOpen(false); burger?.focus(); }
});
for (const id of ['w-n-late', 'w-n-due']) { const el = $(id); if (el) new MutationObserver(bellPaint).observe(el, { childList: true, characterData: true, subtree: true }); }
bellPaint();

const heroImg =  ($('hero-img')), msg = $('hero-msg');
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
  else if (list.nen?.co) src?.remove();
  if (list.nen?.co && heroImg) { heroImg.hidden = false; heroImg.src = D.anhUrl('nen', list.nen.luc); }
}
applyBrand().catch(() => {});
$('hero-file')?.addEventListener('change', async (e) => {
  const inp =  (e.target), f = inp.files?.[0];
  if (!f || !msg) return;
  msg.textContent = 'Đang lưu ảnh nền…';
  const [ok, why] = await D.anhPut('nen', f);
  msg.textContent = ok ? 'Đã đổi ảnh nền (lưu trong dữ liệu LifeAOS; về mặc định ở Cài đặt › Ảnh).' : why;
  if (ok && heroImg) { heroImg.closest('picture')?.querySelector('source')?.remove(); heroImg.hidden = false; heroImg.src = D.anhUrl('nen', Date.now()); }
  if (ok) setTimeout(() => { msg.textContent = ''; }, 4000);
  inp.value = '';
});

(() => {
  const b = document.querySelector('.tn-name b'), img =  (document.querySelector('.tn-hust'));
  if (!b || !img) return;
  const cv = document.createElement('canvas').getContext('2d');
  const fit = () => { if (!img.isConnected || !cv) return; const cs = getComputedStyle(b); cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const w = cv.measureText('UNIVERSITY COPILOT').width + 17 * (parseFloat(cs.letterSpacing) || 0);
    if (w) { img.style.height = 'auto'; img.style.width = (2 * w).toFixed(1) + 'px'; } };
  addEventListener('resize', fit); img.addEventListener('load', fit); document.fonts?.ready.then(fit); fit();
})();

show('home');
