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
for (const [k, t, p] of [['chat', 't-chat', 'p-chat'], ['about', 't-about', 'p-about']]) {
  TABS[k] = [t, p]; GROUP_OF[k] = 'help';
  $(t)?.addEventListener('click', (e) => { e.stopPropagation(); show(k); });
}
TABS.ib = ['t-ib', 'p-ib']; GROUP_OF.ib = 'docs';
$('t-ib')?.addEventListener('click', (e) => { e.stopPropagation(); show('ib'); });
TABS.models = ['t-models', 'p-models']; GROUP_OF.models = 'help';
TABS.home = ['t-home', 'p-home'];
document.addEventListener('uc-show', (e) => document.querySelector('.app')?.classList.toggle('on-home', e.detail === 'home'));
TABS.meet = ['t-meet', 'p-meet']; GROUP_OF.meet = 'help';
TABS.nguon = ['t-nguon', 'p-nguon']; GROUP_OF.nguon = 'help';
TABS.settings = ['t-set', 'p-set']; GROUP_OF.settings = 'help';
