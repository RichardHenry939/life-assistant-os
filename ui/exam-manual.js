const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dm = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : 'chưa rõ ngày');
const FIELDS = [['code', 'Mã học phần *', 'MIL1210'], ['name', 'Tên học phần', ''], ['date', 'Ngày thi (để trống nếu chưa rõ)', '', 'date'],
  ['slot', 'Kíp / giờ', '8h10-9h40'], ['room', 'Phòng / địa điểm', ''], ['format', 'Hình thức thi', 'Thực hành'], ['score', 'Điểm (nếu có)', '7/10'],
  ['expected', 'Dự kiến (khi chưa rõ ngày)', 'dự kiến tuần 16'], ['source', 'Nguồn', 'lời chủ']];

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch {}
  return [r.status, j ?? {}];
}

function mount() {
  const host = $('cal-exams');
  if (!host || $('exm-box')) return null;
  const st = document.createElement('style');
  st.textContent = '#exm-box{margin-top:10px}#exm-box summary{cursor:pointer;font-size:14px;color:var(--ink-2)}#exm-box ul{list-style:none;padding:0;margin:8px 0;display:grid;gap:6px}' +
    '#exm-box li{border:1px solid var(--line);border-radius:var(--r-m);padding:7px 10px;background:var(--sheet);font-size:14px;display:flex;gap:8px;align-items:center;justify-content:space-between}' +
    '#exm-box form{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;margin-top:8px}#exm-box label{display:grid;gap:3px;font-size:12.5px;color:var(--ink-2)}' +
    '#exm-box input,#exm-box select{font:inherit;font-size:14px;padding:5px 8px;border:1px solid var(--line);border-radius:var(--r-s);background:var(--paper);color:var(--ink)}' +
    '#exm-box button{font:inherit;font-size:13.5px;border-radius:999px;padding:5px 14px;cursor:pointer;border:1px solid var(--line);background:var(--sheet);color:var(--ink)}' +
    '#exm-box .pri{background:var(--blue);border-color:var(--blue);color:var(--blue-ink)}#exm-box .out{font-size:13px}#exm-box .err{color:var(--red)}';
  document.head.appendChild(st);
  const box = document.createElement('details'); box.id = 'exm-box';
  host.insertAdjacentElement('afterend', box);
  return box;
}

async function render() {
  const box = $('exm-box') ?? mount(); if (!box) return;
  const open = box.open;
  const [c, r] = await api('/api/events/lich-thi').catch(() => [0, {}]);
  const items = c === 200 ? r.nhap_tay : [];
  box.innerHTML = `<summary>Lịch thi nhập tay (môn chỉ báo miệng) · ${items.length}</summary>` +
    (c !== 200 ? '<p class="out err">Chưa đọc được máy chủ LifeAOS.</p>' : '') +
    `<ul>${items.map((x) => `<li data-id="${esc(x.id)}"><span><b>${esc(x.name || x.code)}</b> (${esc(x.code)}${x.kind ? ' · ' + esc(x.kind) : ''}) · ${esc(dm(x.date))}${x.slot ? ' · ' + esc(x.slot) : ''}${x.room ? ' · ' + esc(x.room) : ''}${x.format ? ' · ' + esc(x.format) : ''}${x.score ? ' · điểm ' + esc(x.score) : ''}${!x.date && x.expected ? ' · ' + esc(x.expected) : ''}</span>` +
      '<span><button type="button" data-k="sua">Sửa</button> <button type="button" data-k="bo">Bỏ</button></span></li>').join('')}</ul>` +
    `<form><input type="hidden" name="id">${FIELDS.map(([k, l, ph, t]) => `<label>${esc(l)}<input name="${k}" ${t ? `type="${t}"` : ''} placeholder="${esc(ph)}" maxlength="120"${k === 'code' ? ' required' : ''}></label>`).join('')}` +
    '<label>Loại<select name="kind"><option value="GK">Giữa kỳ</option><option value="CK">Cuối kỳ</option><option value="">Khác</option></select></label>' +
    '<div><button class="pri" type="submit">Lưu</button> <span class="out" aria-live="polite"></span></div></form>';
  box.open = open;
  const f = box.querySelector('form'), out = f.querySelector('.out');
  box.querySelectorAll('li').forEach((li) => {
    const x = items.find((i) => i.id === li.dataset.id);
    li.querySelector('[data-k="sua"]').onclick = () => { for (const el of f.elements) if (el.name && el.name in x) el.value = x[el.name] ?? ''; f.id.value = x.id; f.code.focus(); };
    li.querySelector('[data-k="bo"]').onclick = async () => {
      const [c2, r2] = await api('/api/events/thi-tay/bo', { id: x.id }).catch(() => [0, {}]);
      if (c2 !== 200) { out.className = 'out err'; out.textContent = r2.msg || 'Lỗi'; return; }
      await render(); document.dispatchEvent(new CustomEvent('uc-lich-doi'));
    };
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries([...f.elements].filter((el) => el.name).map((el) => [el.name, el.value.trim()]));
    if (!body.id) delete body.id;
    const [c2, r2] = await api('/api/events/thi-tay', body).catch(() => [0, { msg: 'Không gọi được máy chủ LifeAOS.' }]);
    if (c2 !== 200) { out.className = 'out err'; out.textContent = r2.msg || 'Lỗi'; return; }
    box.open = true; await render(); document.dispatchEvent(new CustomEvent('uc-lich-doi'));
    const o = $('exm-box').querySelector('.out'); o.className = 'out'; o.textContent = 'Đã lưu. Có kíp giờ thì lên lịch sau khi tải lại tab.';
  };
}

const wait = setInterval(() => { if ($('cal-exams')) { clearInterval(wait); render(); } }, 300);
