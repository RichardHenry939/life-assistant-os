// Nhóm "Học tập" (Học kỳ, Ngoại ngữ, ĐK tốt nghiệp, GDTC · Kỳ hè · Học lại), dựng theo lớp CSS bản cũ. Luật chung ở lõi study.
// Học phần kỳ này đọc thật từ kho trường (data.js); GPA/CPA, tín tích luỹ, chương trình, chuẩn đầu ra: chưa có nguồn → "–" / Đang chờ dữ liệu.
// Kho: localStorage (KEY; ?reset xoá), chỉ máy này; thay loadStore/saveStore khi vỏ có kho thật.
import * as S from './lib/study/index.js';
import * as D from './data.js';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f2 = (x) => x == null ? '–' : Number(x).toFixed(2);
const fmtD = (x) => x ? x.slice(8, 10) + '/' + x.slice(5, 7) + '/' + x.slice(0, 4) : '';
const HUST = 'gói nguồn trường (M5)';   // không ghi tên trường: tên lấy từ Cài đặt › Trường

const C = (code, name, credits, category, status, extra = {}) => ({ code, name, credits, category, status, ...extra });
// Khung trống: điền bằng dữ liệu thật ở fillFromSchool() (kho trường: tkb.sem, hoc_phan). Số chưa có nguồn (GPA, CPA, tín tích luỹ,
// nợ tín, chuẩn đầu ra, kỳ trong chương trình) để null → giao diện hiện "–" / "Đang chờ dữ liệu", không bịa.
const SAMPLE = {
  currentLabel: '–', period: 'Semester', current: 'cur',
  overall: { cpa: null, earned: null, debt: null },
  electives: { passed: 0, need: 4, chosen: 0, unlocked: true, items: [] },
  semesters: [{ sem: 'cur', label: '–', status: 'Đang học', gpa: null, cpa: null, done: null, credits: null, debt: null, conduct: null, courses: [] }],
  summer: [],
  retake: { debt: null, items: [] },
  improve: { items: [], candidates: [] },
  certs: {
    gradNeed: null,       // mức chuẩn đầu ra: chờ gói trường
    // Chứng chỉ lưu dạng THÔ (mục, loại, band / kỹ năng, ngày); bậc, hạn, số ngày còn lại tính bằng lõi `study` mỗi lần vẽ.
    items: [
    ],
    // Danh mục + quy đổi MẪU (không phải bảng chính thức). TOEIC 4 kỹ năng: mỗi kỹ năng một thang, bậc = kỹ năng thấp nhất.
    catalog: [
      { lang: 'Tiếng Anh', name: 'IELTS Academic', months: 24, bands: [{ band: '5.0', lv: 3, cefr: 'B1' }, { band: '6.5', lv: 4, cefr: 'B2' }, { band: '7.5', lv: 5, cefr: 'C1' }] },
      { lang: 'Tiếng Anh', name: 'TOEFL iBT', months: 24, bands: [{ band: '46', lv: 3, cefr: 'B1' }, { band: '72', lv: 4, cefr: 'B2' }, { band: '95', lv: 5, cefr: 'C1' }] },
      { lang: 'Tiếng Anh', name: 'TOEIC 4 kỹ năng', months: 24, parts: {
        Nghe: [{ band: '275', lv: 3 }, { band: '400', lv: 4 }], 'Đọc': [{ band: '275', lv: 3 }, { band: '385', lv: 4 }],
        'Nói': [{ band: '120', lv: 3 }, { band: '160', lv: 4 }], 'Viết': [{ band: '120', lv: 3 }, { band: '150', lv: 4 }] } },
      { lang: 'Tiếng Nhật', name: 'JLPT', months: 0, bands: [{ band: 'N3', lv: 3, cefr: 'B1' }, { band: 'N2', lv: 4, cefr: 'B2' }] },
    ],
  },
  graduation: { earned: null, min: null, max: null, unlocked: false, eligible: false, cpa: null, cpaOk: false, cert: {}, rules: { lang: null, cpa: null } },
};

const nn = (x) => (x == null ? '–' : x);
// Chương trình học: /api/db/mon-hoc (Notion đã nhập + sửa tay, máy chủ kiểm). Kỳ S1…S8 → nhãn năm học tính từ kỳ đang học (tkb.sem).
const ST_VI = { Taking: 'Đang học', Completed: 'Đã học', Planned: 'Chưa học' };
let PROG = null, GRAD_DB = null, SUMMER_SRV = {};   // danh sách môn từ API; null = chưa có API / lỗi
function semLabelOf(k, curSem, curLabel) {
  const n = Number(String(k).slice(1)), c = Number(String(curSem).slice(1));
  const m = String(curLabel).match(/^(\d{4})\.(\d)$/);
  if (!n || !c || !m) return k;
  const idx = (Number(m[1]) * 2 + Number(m[2]) - 1) + (n - c);
  return Math.floor(idx / 2) + '.' + (idx % 2 + 1);
}
function buildFromProg(mon, curLabelHint) {
  const sems = [...new Set(mon.map((x) => x.semester).filter(Boolean))].sort();
  const cur = sems.find((k) => mon.some((x) => x.semester === k && x.status === 'Taking')) || sems[0] || 'S1';
  const label = curLabelHint && curLabelHint !== '–' ? curLabelHint : cur;
  SAMPLE.current = cur; SAMPLE.currentLabel = semLabelOf(cur, cur, label);
  SAMPLE.semesters = sems.map((k) => {
    const cs = mon.filter((x) => x.semester === k);
    const st = cs.some((x) => x.status === 'Taking') ? 'Đang học' : cs.length && cs.every((x) => x.status === 'Completed') ? 'Đã học' : k < cur ? 'Đã học' : 'Chưa học';
    return { sem: k, label: semLabelOf(k, cur, label), status: st, gpa: null, cpa: null, done: cs.filter((x) => x.status === 'Completed').reduce((t, x) => t + (x.credits || 0), 0),
      credits: cs.reduce((t, x) => t + (x.credits || 0), 0), debt: null, conduct: null,
      courses: cs.map((x) => C(x.code || '–', x.name, x.credits ?? 0, x.category || '', x.status || 'Planned',
        { id: x.notion_id, gpa4: x.current_gpa_4 ?? null, result: x.result || null, notes: [x.retake ? 'học lại' : '', x.hoc_cai_thien ? 'học cải thiện' : '', x.nguon === 'tay' ? 'bạn thêm' : x.nguon === 'notion+tay' ? 'đã sửa tay' : ''].filter(Boolean).join(' · ') })) };
  });
  // Kỳ hè sau S2 / S4 / S6 (như bản cũ); giữ lựa chọn bạn đã lưu theo k.
  const saved = Object.fromEntries((SAMPLE.summer || []).map((x) => [x.k, x]));
  SAMPLE.summer = [2, 4, 6].filter((k) => sems.includes('S' + k)).map((k) => {
    const after = semLabelOf('S' + k, cur, label), y = Number(String(after).slice(0, 4)) + 1;
    return { ...(saved[k] || { choice: null }), ...(SUMMER_SRV[k] || {}), k, label: 'Hè ' + (y || ''), after, past: 'S' + k < cur };
  });
  const pe = mon.filter((x) => /^PE\d/.test(x.code || '') && x.category === 'Thể chất' && !/^PE1/.test(x.code || ''));
  SAMPLE.electives.items = pe.map((x) => { const lv = (x.name.match(/\s(\d)$/) || [])[1];
    return { code: x.code, name: x.name, base: lv ? x.name.replace(/\s\d$/, '') : x.name, level: lv, state: x.status === 'Completed' ? 'passed' : x.semester ? 'chosen' : 'open', sem: x.semester || undefined, why: 'chương trình học' }; });
}
async function fillFromDb() {
  try {
    const r = await fetch('/api/db/mon-hoc', { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    if (!Array.isArray(j.mon) || !j.mon.length) return false;
    PROG = j.mon;
    const su = await fetch('/api/study/summer', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null);
    if (su?.max_tin) SUMMER_MAX_CR = su.max_tin;
    SUMMER_SRV = Object.fromEntries((su?.items ?? []).map((x) => [x.k, x]));
    // Chứng chỉ + hồ sơ xét tốt nghiệp đã nhập từ Notion (chỉ đọc ở đây; id "db-…" không ghi vào kho trình duyệt).
    const [cc, tn] = await Promise.all(['chung_chi_cua_toi', 'xet_tot_nghiep'].map((b) => fetch('/api/db/' + b + '?limit=100', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null)));
    const dbCerts = (cc?.hang ?? []).filter((x) => x.chung_chi).map((x) => ({ id: 'db-' + x.notion_id, muc: x.muc || 'Đã có', cert: x.chung_chi, band: x.band || '',
      issued: x.date_ngay_cap_start || '', expiry: x.quen_ngay_cap ? x.date_ngay_het_han_start || '' : '', forgot: !!x.quen_ngay_cap, nguon: 'Notion', dat: x.dat_chuan_dau_ra ?? null, mien: x.mien_hoc_phan || '' }));
    SAMPLE.certs.items = [...dbCerts, ...SAMPLE.certs.items.filter((c) => !String(c.id).startsWith('db-') && !dbCerts.some((d) => d.cert === c.cert && d.band === c.band && d.muc === c.muc))];
    GRAD_DB = tn?.hang?.[0] ?? null;
    const L = await D.school();
    const sem = String(L?.tkb?.sem ?? '');
    schoolAt = L?.at ?? null;
    buildFromProg(PROG, /^\d{5}$/.test(sem) ? sem.slice(0, 4) + '.' + sem.slice(4) : '');
    return true;
  } catch { return false; }
}
async function fillFromSchool() {
  if (await fillFromDb()) return true;
  const L = await D.school();
  if (!L) return false;
  schoolAt = L.at ?? null;
  const sem = String(L.tkb?.sem ?? '');
  const label = /^\d{5}$/.test(sem) ? sem.slice(0, 4) + '.' + sem.slice(4) : sem || '–';
  const courses = Object.entries(L.hoc_phan ?? {}).map(([code, v]) => C(code, v.ten, v.tin_chi ?? 0,
    v.tin_chi > 0 ? 'Có tín chỉ' : 'Không tính tín chỉ (0 tín)', 'Taking', { notes: v.khoi_luong ? 'Khối lượng ' + v.khoi_luong : '' }));
  SAMPLE.currentLabel = label;
  SAMPLE.semesters = [{ ...SAMPLE.semesters[0], label, credits: courses.reduce((t, c) => t + (c.credits || 0), 0), courses }];
  return true;
}

/* ---------- kho cục bộ (dữ liệu MẪU người dùng đã sửa) ---------- */
const KEY = 'uc-mau-hoctap-v1';   // tên khoá giữ nguyên để không mất chứng chỉ bạn đã nhập
const TODAY = /[?&]frozen\b/.test(location.search) ? '2026-11-15'   // ?frozen: cùng ngày đứng của ảnh Ví
  : new Date(new Date().getTime() + 7 * 3600e3).toISOString().slice(0, 10);   // ngày theo GMT+7
function loadStore() {
  try {
    if (/[?&]reset\b/.test(location.search)) localStorage.removeItem(KEY);
    const j = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!j || j.v !== 1) return;
    // Bỏ mục còn sót từ bộ mẫu cũ (mã MAU…, môn thể chất ghi "môn mẫu", chứng chỉ mẫu c1/c2).
    const real = (x) => !/MAU\d|mẫu/i.test(JSON.stringify(x));
    SAMPLE.certs.items = (j.certs ?? []).filter((c) => c.id !== 'c1' && c.id !== 'c2');
    SAMPLE.electives.items = (j.pe ?? []).filter(real); SAMPLE.summer = (j.summer ?? []).filter(real);
    SAMPLE.retake.items = (j.retake ?? []).filter(real); SAMPLE.improve = { items: (j.improve?.items ?? []).filter(real), candidates: [] };
  } catch (e) { /* không có / hỏng kho → để trống */ }
}
function saveStore() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, certs: SAMPLE.certs.items.filter((c) => !String(c.id).startsWith('db-')), pe: SAMPLE.electives.items, summer: SAMPLE.summer,
      retake: SAMPLE.retake.items, improve: SAMPLE.improve }));
    return true;
  } catch (e) { return false; }
}
const saved = () => saveStore() ? 'Đã ghi (kho trình duyệt trên máy này).' : 'Đã đổi trong trang, nhưng trình duyệt không cho ghi kho — tải lại sẽ mất.';
loadStore();
// Hộp Xác nhận như askHtml bản cũ; "Ghi vào Notion?" → "Ghi vào kho trên máy?" (không còn Notion).
const askHtml = (lines, title = 'Ghi vào kho trên máy?') => '<div class="sask" role="alertdialog"><b>' + title + '</b><ul>' + lines.map((l) => '<li>' + l + '</li>').join('') + '</ul>' +
  '<div class="row"><button class="primary" data-a="ok">Xác nhận</button> <button class="ghost" data-a="no">Hủy</button></div><div class="smsg"></div></div>';
const semOrder = () => SAMPLE.semesters.map((x) => x.sem).sort();
const semLabel = (k) => (SAMPLE.semesters.find((x) => x.sem === k) || {}).label || k;
const futureSems = () => SAMPLE.semesters.filter((x) => x.status !== 'Đã học').sort((a, b) => a.sem.localeCompare(b.sem));

/* ---------- Học kỳ ---------- */
let semSel = null;
function renderSchoolBar() {
  // Bản cũ: thanh "🏫 Dữ liệu trường" đồng bộ qldt + iCTSV. Khác có chủ đích: thuộc gói trường → chỗ trống.
  const at = schoolAt ? new Date(schoolAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
  $('#school-bar').innerHTML = '<div class="schoolbar"><div class="row1"><b>🏫 Dữ liệu trường</b> <span>' + (schoolOk ? 'Đọc lúc ' + esc(at) : D.WAIT) + '</span>' +
    '<span class="sub">' + (schoolOk ? 'Học phần kỳ này từ qldt; điểm, chuyên cần, chương trình đào tạo: chưa có nguồn.' : 'Chưa đọc được kho trường.') + '</span></div></div>';
}
function renderSem() {
  const P = SAMPLE, body = $('#sem-body'), sems = P.semesters;
  if (!semSel) semSel = P.current;
  const suSel = /^H\d$/.test(semSel || '') ? P.summer.find((s) => 'H' + s.k === semSel) : null;
  const cur = sems.find((x) => x.sem === semSel) || sems[0];
  const periodVi = { Semester: 'đang học' }[P.period] || P.period;
  $('#sem-title').textContent = 'Học kỳ ' + P.currentLabel + ' · ' + periodVi;
  const o = P.overall;
  let html = '<div class="overall">' +
    '<div class="stat"><strong>' + f2(o.cpa) + '</strong><span>CPA tích luỹ</span><em>theo các môn đã tổng kết</em></div>' +
    '<div class="stat"><strong>' + nn(o.earned) + '</strong><span>tín tích luỹ</span><em>' + (P.graduation.min != null ? 'xét tốt nghiệp từ ' + P.graduation.min + ' tín' : D.WAIT + ' (bảng điểm)') + '</em></div>' +
    '<div class="stat"><strong' + (o.debt ? ' style="color:var(--red)"' : '') + '>' + nn(o.debt) + '</strong><span>tín đang nợ</span><em>môn trượt chưa học lại qua · thanh Học lại</em></div>' +
    '<div class="stat"><strong>' + P.electives.passed + '/' + P.electives.need + '</strong><span>GDTC tự chọn đã đạt</span><em>xem mục “GDTC tự chọn” cạnh bảng điểm</em></div></div>';
  const stCls = { 'Đang học': 'dang', 'Đã học': 'da', 'Chưa học': 'chua' };
  const order = sems.map((x) => x.sem).sort();
  const summerAfter = { S2: 2, S4: 4, S6: 6 };   // thẻ kỳ hè chèn sau S2/S4/S6 như bản cũ (lưới .semcards 11 cột)
  html += '<div class="semcards" role="group" aria-label="Chọn học kỳ">' + order.map((k) => sems.find((x) => x.sem === k)).map((x) =>
    '<button class="semcard" data-s="' + x.sem + '" aria-pressed="' + (x.sem === cur.sem && !suSel) + '">' +
    '<span class="lbl">' + x.label + '</span><span class="st ' + stCls[x.status] + '">' + x.status + '</span>' +
    '<dl><dt>GPA</dt><dd>' + f2(x.gpa) + '</dd><dt>CPA</dt><dd>' + f2(x.cpa) + '</dd>' +
    '<dt>Hoàn tất</dt><dd>' + nn(x.done) + '/' + (x.credits ?? '–') + '</dd><dt>Nợ tín</dt><dd' + (x.debt ? ' class="bad"' : '') + '>' + nn(x.debt) + '</dd></dl></button>' +
    (summerAfter[x.sem] && P.summer.some((s) => s.k === summerAfter[x.sem]) ? '<button class="semcard summer" data-s="H' + summerAfter[x.sem] + '" aria-pressed="' + (!!suSel && suSel.k === summerAfter[x.sem]) + '"><span class="lbl">' +
      esc(P.summer.find((s) => s.k === summerAfter[x.sem]).label) + '</span><span class="sub">Kỳ hè</span></button>' : '')).join('') + '</div>';
  if (suSel) {
    html += '<div class="semhead"><h2>' + esc(suSel.label) + '</h2><span style="color:var(--ink-3);font-size:13.5px">sau học kỳ ' + esc(suSel.after) + '</span></div>' +
      '<p class="lead">' + (suSel.choice ? 'Bạn đã chọn: <b>' + suVi[suSel.choice] + '</b>' : 'Chưa tới hè. Khi vào hè, LifeAOS sẽ hỏi bạn học hè, nghỉ hay thực tập.') + '</p>';
    body.innerHTML = html; wireSem(body); return;
  }
  html += '<div class="semhead"><h2>Học kỳ ' + cur.label + '</h2><span class="st ' + stCls[cur.status] + '" style="font-size:12.5px;border-radius:999px;padding:1px 9px;font-weight:600">' + cur.status + '</span>' +
    '<span style="color:var(--ink-3);font-size:13.5px">dự kiến ' + (cur.credits ?? '–') + (cur.required != null ? '/' + cur.required : '') + ' tín theo chương trình</span></div>';
  const totalAbs = cur.courses.some((c) => c.abs) ? cur.courses.reduce((a, c) => a + (c.abs ? c.abs.absent : 0), 0) : '–';
  html += '<div class="stats">' +
    '<div class="stat"><strong>' + f2(cur.gpa) + '</strong><span>GPA kỳ</span><em>' + (cur.gpa != null ? 'theo môn đã tổng kết' : 'chưa có điểm tổng kết') + '</em></div>' +
    '<div class="stat"><strong>' + f2(cur.cpa) + '</strong><span>CPA đến hết kỳ</span><em>tự tính từ các kỳ trước</em></div>' +
    '<div class="stat"><strong>' + nn(cur.done) + '</strong><span>tín hoàn tất</span><em>' + (cur.debt != null ? 'nợ ' + cur.debt + ' tín' : D.WAIT) + '</em></div>' +
    '<div class="stat"><strong>' + totalAbs + '</strong><span>buổi vắng</span><em>báo vắng cho Copilot để ghi</em></div></div>';
  const absC = cur.courses.filter((c) => c.abs && c.abs.absent > 0);
  if (absC.length) html += '<p class="lead" style="margin:-10px 0 14px">Vắng: ' + absC.map((c) => {
    const ds = (c.abs.dates || []).map((x) => x.slice(8, 10) + '/' + x.slice(5, 7));
    return '<b>' + esc(c.code) + '</b> ' + esc(c.name) + ' ' + c.abs.absent + ' buổi' + (ds.length ? ' (' + ds.join(', ') + (ds.length < c.abs.absent ? ', còn ' + (c.abs.absent - ds.length) + ' buổi chưa rõ ngày' : '') + ')' : ' (chưa rõ ngày)');
  }).join(' · ') + '</p>';
  const rl = cur.conduct;
  html += '<p class="lead" style="margin:-10px 0 20px">Điểm rèn luyện ' + cur.label + ': ' + (rl && rl.diem != null ? '<b>' + rl.diem + '</b> · ' + esc(rl.xep_loai) : 'chưa có — báo cho Copilot khi có') + '</p>';
  const groupOrder = ['Môn Đại cương', 'Môn Cơ sở ngành', 'Môn Chuyên ngành', 'Thực hành', 'Chính trị', 'Thể chất', 'Kỹ năng mềm'];
  const groups = {};
  for (const c of cur.courses) (groups[c.category || 'Khác'] = groups[c.category || 'Khác'] || []).push(c);
  const statusVi = { Taking: 'Đang học', Planned: 'Chưa học', Completed: 'Hoàn thành' };
  const rank = { Taking: 0, Completed: 1, Planned: 2 };
  // GDTC là mục con ngay trên bảng điểm (chip "Bảng điểm kỳ | GDTC tự chọn x/4"), bỏ khỏi thanh bên.
  const elv = P.electives;
  html += '<div class="sidetabs semsub" role="tablist" aria-label="Bảng điểm" style="max-width:420px;margin:0 0 12px">' +
    '<button role="tab" data-ss="grades" aria-selected="' + (semSub !== 'pe') + '" aria-controls="sem-grades">Bảng điểm kỳ</button>' +
    '<button role="tab" data-ss="pe" aria-selected="' + (semSub === 'pe') + '" aria-controls="sem-pe">GDTC tự chọn<span class="count" style="margin-left:6px;font-size:12px;font-weight:700;opacity:.85">' + elv.passed + '/' + elv.need + '</span></button></div>';
  html += '<div id="sem-pe" role="tabpanel"' + (semSub === 'pe' ? '' : ' hidden') + '><p class="sub">Đạt ít nhất ' + elv.need + ' học phần. Môn có số học lần lượt (1 → 2 → 3…); môn không số học một lần là đủ. ' +
    'Học phần GDTC 0 tín, không tính vào GPA/CPA (quy định thật: ' + HUST + '). Bấm môn để chọn kỳ khi đăng ký.</p><div id="pe-body"><p class="skeleton">Đang đọc…</p></div></div>' +
    '<div id="sem-grades" role="tabpanel"' + (semSub === 'pe' ? ' hidden' : '') + '>';
  if (!cur.courses.length) html += schoolOk ? '<p class="note">Kỳ này chưa có môn nào.</p>' : D.waitHTML('Chưa có danh sách học phần (kho trường chưa đọc được).');
  else {
    html += '<table class="ctable"><thead><tr><th>Môn</th><th>Tín</th><th>Trạng thái</th><th>Điểm</th><th>Vắng</th></tr></thead><tbody>';
    const keys = [...groupOrder.filter((k) => groups[k]), ...Object.keys(groups).filter((k) => !groupOrder.includes(k))];
    for (const g of keys) {
      html += '<tr class="grp"><td colspan="5">' + esc(g) + '</td></tr>';
      for (const c of groups[g].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9))) {
        const gs = (c.grades || []).map((x) => esc(x.component) + ' ' + (x.score ?? '–')).join(' · ');
        const a = c.abs || {};
        const av = a.absent == null ? '–' : a.absent + (c.max_abs != null ? '/' + c.max_abs : '');
        const note = (c.group ? '<br><small>Tự chọn GDTC</small>' : '') + (c.notes ? '<br><small>' + esc(c.notes) + '</small>' : '');
        const res = c.result ? ' · ' + (c.result === 'Pass' ? 'Đạt' : c.result === 'Fail' ? 'Trượt' : esc(c.result)) + (c.gpa4 != null ? ' (' + c.gpa4 + ')' : '') : '';
        html += '<tr class="crow" data-code="' + esc(c.code) + '" tabindex="0" title="Bấm để xem lớp thành phần và điểm"><td><b>' + esc(c.code) + '</b> · ' + esc(c.name) + ' <small class="caret">▸</small>' + note + '</td><td class="n">' + c.credits + '</td>' +
          '<td><span class="pill ' + esc(c.status) + '">' + (statusVi[c.status] || esc(c.status)) + '</span></td>' +
          '<td>' + (gs || '<small>chưa có</small>') + res + '</td><td class="n">' + av + '</td></tr>' +
          // Khác có chủ đích: chi tiết môn bản cũ ghép Teams + qldt + MOOC (nguồn trường) → chỗ trống gói trường.
          '<tr class="cdet" data-for="' + esc(c.code) + '" hidden><td colspan="5"><div class="cdbox"><p class="note">Lớp thành phần, điểm thành phần và cách tính: chỗ trống cho ' + HUST + '.</p></div></td></tr>';
      }
    }
    html += '</tbody></table>';
  }
  html += progHTML(cur) + '</div>';
  body.innerHTML = html; wireSem(body); wireProg(body); renderPE();
}

// ---------- Sửa chương trình học kiểu bảng (mỗi ô một lần ghi; máy chủ kiểm kiểu / giá trị hợp lệ, có nhật ký + Hoàn tác) ----------
let progMsg = '', progAdd = false;
const optsOf = (field) => [...new Set((PROG || []).map((x) => x[field]).filter((v) => v != null && v !== ''))].sort();
function progHTML(cur) {
  if (!PROG) return '<section class="progx"><h3>Sửa chương trình học</h3>' + D.waitHTML('API chương trình học (/api/db/mon-hoc) chưa trả dữ liệu — máy chủ LifeAOS cần khởi động lại để nạp bản mới, hoặc chưa nhập Notion.') + '</section>';
  const rows = PROG.filter((x) => x.semester === cur.sem);
  const sel = (id, f, v, opts) => '<select data-id="' + esc(id) + '" data-f="' + f + '" aria-label="' + f + '"><option value=""' + (v ? '' : ' selected') + '>–</option>' +
    opts.map((o) => '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + esc(f === 'status' ? ST_VI[o] || o : o) + '</option>').join('') + '</select>';
  const inp = (id, f, v, extra = '') => '<input data-id="' + esc(id) + '" data-f="' + f + '" value="' + esc(v ?? '') + '" ' + extra + '>';
  let h = '<section class="progx"><div class="prog-top"><h3>Sửa chương trình học · ' + esc(cur.label) + '</h3>' +
    '<button class="ghost" id="prog-undo" title="Hoàn tác lần sửa gần nhất">↶ Hoàn tác</button> <button class="ghost" id="prog-add">+ Thêm môn</button></div>' +
    '<p class="sub">Sửa thẳng trong ô, rời ô là lưu. Chỉ sửa được mã, tên, tín, kỳ, trạng thái, nhóm; lựa chọn lấy từ dữ liệu đang có. Ẩn thay cho xoá; mọi lần sửa đều Hoàn tác được. Sửa tay không bị lần nhập Notion sau đè.</p>';
  h += '<div class="prog-wrap"><table class="ctable prog-t"><thead><tr><th>Mã</th><th>Tên môn</th><th>Tín</th><th>Kỳ</th><th>Trạng thái</th><th>Nhóm</th><th></th></tr></thead><tbody>' +
    rows.map((x) => '<tr><td>' + inp(x.notion_id, 'code', x.code, 'size="8" maxlength="9"') + '</td><td>' + inp(x.notion_id, 'name', x.name, 'maxlength="200"') + '</td>' +
      '<td>' + inp(x.notion_id, 'credits', x.credits, 'type="number" min="0" max="10" step="1" style="width:4.5em"') + '</td>' +
      '<td>' + sel(x.notion_id, 'semester', x.semester, optsOf('semester')) + '</td><td>' + sel(x.notion_id, 'status', x.status, optsOf('status')) + '</td>' +
      '<td>' + sel(x.notion_id, 'category', x.category, optsOf('category')) + '</td><td><button class="ghost" data-an="' + esc(x.notion_id) + '" title="Ẩn môn (không xoá)">Ẩn</button></td></tr>').join('') +
    (progAdd ? '<tr class="prog-new"><td><input id="pn-code" size="8" maxlength="9" placeholder="IT1234"></td><td><input id="pn-name" maxlength="200" placeholder="Tên môn"></td>' +
      '<td><input id="pn-cr" type="number" min="0" max="10" step="1" style="width:4.5em"></td><td colspan="3">kỳ ' + esc(cur.label) + '</td><td><button class="primary" id="pn-go">Thêm</button></td></tr>' : '') +
    '</tbody></table></div><p class="smsg" id="prog-msg" aria-live="polite">' + esc(progMsg) + '</p></section>';
  progMsg = '';
  return h;
}
async function progCall(method, path, body) {
  const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'mã ' + r.status);
  return j;
}
async function progReload(msg) {
  progMsg = msg;
  const cur = semSel; await fillFromDb(); semSel = cur; renderSem(); renderPE();
}
function wireProg(body) {
  const box = body.querySelector('.progx'); if (!box || !PROG) return;
  const say = (t) => { const m = $('#prog-msg'); if (m) m.textContent = t; };
  box.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', async () => {
    const f = el.dataset.f, raw = el.value.trim();
    const v = raw === '' ? null : f === 'credits' ? Number(raw) : f === 'code' ? raw.toUpperCase() : raw;
    const row = PROG.find((x) => x.notion_id === el.dataset.id);
    if (row && (row[f] ?? null) === v) return;   // không đổi thì không ghi (tránh dòng nhật ký rỗng)
    try { await progCall('PATCH', '/api/db/mon-hoc/' + encodeURIComponent(el.dataset.id), { [f]: v }); await progReload('Đã lưu.'); }
    catch (e) { say('Không lưu: ' + e.message + '. Ô giữ giá trị cũ khi tải lại.'); }
  }));
  box.querySelectorAll('[data-an]').forEach((b) => b.onclick = async () => {
    try { await progCall('POST', '/api/db/mon-hoc/' + encodeURIComponent(b.dataset.an) + '/an'); await progReload('Đã ẩn môn (Hoàn tác được).'); } catch (e) { say('Không ẩn được: ' + e.message); }
  });
  $('#prog-undo').onclick = async () => { try { await progCall('POST', '/api/db/mon-hoc/hoan-tac'); await progReload('Đã hoàn tác một bước.'); } catch (e) { say('Không hoàn tác: ' + e.message); } };
  $('#prog-add').onclick = () => { progAdd = !progAdd; renderSem(); };
  const go = $('#pn-go'); if (go) go.onclick = async () => {
    const b = { name: $('#pn-name').value.trim(), semester: semSel };
    if ($('#pn-code').value.trim()) b.code = $('#pn-code').value.trim().toUpperCase();
    if ($('#pn-cr').value.trim()) b.credits = Number($('#pn-cr').value);
    try { await progCall('POST', '/api/db/mon-hoc', b); progAdd = false; await progReload('Đã thêm môn.'); } catch (e) { say('Không thêm: ' + e.message); }
  };
}
// Mục con của bảng điểm: 'grades' | 'pe' (nhớ trong trình duyệt; không có localStorage thì về 'grades').
let semSub = 'grades';
try { semSub = localStorage.getItem('uc-sem-sub') === 'pe' ? 'pe' : 'grades'; } catch (e) { /* trình duyệt chặn: dùng mặc định */ }
function semSubShow(t) {
  semSub = t === 'pe' ? 'pe' : 'grades';
  try { localStorage.setItem('uc-sem-sub', semSub); } catch (e) { /* bỏ qua */ }
  document.querySelectorAll('.semsub [data-ss]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ss === semSub)));
  const a = $('#sem-pe'), g = $('#sem-grades'); if (a) a.hidden = semSub !== 'pe'; if (g) g.hidden = semSub === 'pe';
}
function wireSem(body) {
  body.querySelectorAll('.semcard').forEach((b) => b.onclick = () => { semSel = b.dataset.s; renderSem(); });
  body.querySelectorAll('.semsub [data-ss]').forEach((b) => b.onclick = () => semSubShow(b.dataset.ss));
  body.querySelectorAll('.crow').forEach((r) => {
    const go = () => { const d = r.nextElementSibling; d.hidden = !d.hidden; r.querySelector('.caret').textContent = d.hidden ? '▸' : '▾'; };
    r.onclick = go; r.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  });
}

/* ---------- Ngoại ngữ ---------- */
const catOf = (name) => SAMPLE.certs.catalog.find((c) => c.name === name);
// Chứng chỉ thô → thẻ hiển thị: bậc (lõi certLevel), hạn (certExpiry), mục + số ngày còn (certStatus).
function certView(x) {
  const c = catOf(x.cert) || { lang: '', months: 0, bands: [] };
  const lv = S.certLevel(c, x.band || '', x.parts || {});
  const b = !c.parts && (c.bands || []).find((y) => y.band === x.band);
  const ex = x.muc === 'Mục tiêu' ? { expiry: null, noExpiry: false } : S.certExpiry(c, x);
  const st = S.certStatus(x.muc, ex.expiry, TODAY);
  const english = c.lang === 'Tiếng Anh';
  return { ...x, lang: c.lang, muc: st.muc, daysLeft: st.daysLeft, expiry: ex.expiry, noExpiry: ex.noExpiry, lv,
    lvLabel: lv != null ? 'Bậc ' + lv : '', cefr: b ? b.cefr : '', english,
    // Mức chuẩn đầu ra chưa có nguồn: chỉ tin cờ "đạt chuẩn" của hồ sơ Notion; không có thì không kết luận (grad = null).
    grad: SAMPLE.certs.gradNeed != null ? english && lv != null && lv >= SAMPLE.certs.gradNeed : x.dat != null ? !!x.dat : null };
}
function certCard(x) {
  const cls = x.muc === 'Mục tiêu' ? 'goal' : x.muc === 'Đã hết hạn' ? 'old' : '';
  const band = x.parts && Object.keys(x.parts).length ? Object.entries(x.parts).map(([k, v]) => k + ' ' + v).join(' · ') : x.band;
  let meta = '';
  if (x.muc !== 'Mục tiêu') meta = (x.issued ? 'Cấp ' + fmtD(x.issued) : 'Không rõ ngày cấp') + ' · ' +
    (x.noExpiry ? 'không thời hạn' : x.expiry ? (x.daysLeft >= 0 ? 'hết hạn ' + fmtD(x.expiry) + ' (còn ' + x.daysLeft + ' ngày)' : 'đã hết hạn ' + fmtD(x.expiry)) : '');
  const badges = [];
  if (x.muc === 'Đã có') {
    badges.push('<span class="badge">Miễn học phần: ' + esc(x.mien || HUST) + '</span>');
    if (x.grad) badges.push('<span class="badge ok">Đủ mức chuẩn đầu ra</span>');
    else if (x.english && x.grad === false) badges.push('<span class="badge">Dưới mức chuẩn đầu ra</span>');
    if (x.daysLeft != null && x.daysLeft >= 0 && x.daysLeft <= 90) badges.push('<span class="badge warn">Sắp hết hạn</span>');
  }
  if (x.muc === 'Mục tiêu') badges.push('<span class="badge info">Mục tiêu</span>');
  const ask = certDel === x.id ? askHtml(['Xoá <b>' + esc(x.cert) + '</b> (' + esc(band || '') + ') khỏi danh sách.', 'Chỉ xoá trong kho trình duyệt trên máy này.'], 'Xoá chứng chỉ?') : '';
  return '<div class="cert ' + cls + '" data-id="' + esc(x.id) + '"><span class="lv">' + esc(x.lvLabel || '') + (x.cefr ? ' · ' + esc(x.cefr) : '') + '</span><b>' + esc(x.cert) + '</b><div>' + esc(band || '') + '</div>' +
    (meta ? '<div class="meta">' + meta + '</div>' : '<div class="meta">' + esc(x.lang || '') + '</div>') +
    '<div class="badges">' + badges.join('') + '</div><div class="acts">' +
    (x.muc === 'Mục tiêu' ? '<button data-act="got" data-id="' + esc(x.id) + '">Đã đạt → nhập chứng chỉ</button>' : '') +
    (String(x.id).startsWith('db-') ? '<small class="meta">Từ hồ sơ Notion đã nhập (chỉ đọc ở đây)</small>'
      : '<button data-act="edit" data-id="' + esc(x.id) + '">Sửa</button><button class="del" data-act="del" data-id="' + esc(x.id) + '">Xoá</button>') + '</div>' + ask + '</div>';
}
let cfMuc = 'Đã có', cfEdit = null, cfForgot = false, certDel = null, cfNote = '';
function renderLang() {
  const Cc = SAMPLE.certs, body = $('#lang-body');
  const items = Cc.items.map(certView);
  const best = items.filter((x) => x.muc === 'Đã có' && x.english && x.lv != null).sort((a, b) => b.lv - a.lv)[0];
  const need = Cc.gradNeed != null ? 'Bậc ' + Cc.gradNeed : 'chưa có mức';
  let html = '<div class="stats">' +
    '<div class="stat"><strong>' + (best ? esc(best.lvLabel) : '–') + '</strong><span>trình độ tiếng Anh đang có</span><em>' + (best ? esc(best.cert) + (best.cefr ? ' · ' + esc(best.cefr) : '') : 'chưa có chứng chỉ còn hạn') + '</em></div>' +
    '<div class="stat"><strong>–</strong><span>học phần tiếng Anh cơ sở</span><em>danh sách học phần miễn: ' + HUST + '</em></div>' +
    '<div class="stat"><strong>' + (Cc.gradNeed == null ? '–' : best && best.grad ? 'Đủ mức' : 'Chưa') + '</strong><span>mức chuẩn đầu ra (' + esc(need) + ')</span><em>' + (Cc.gradNeed != null ? 'tham khảo · chỉ xét ở tab ĐK tốt nghiệp' : D.WAIT + ': quy định chuẩn đầu ra') + '</em></div>' +
    '<div class="stat"><strong>' + items.filter((x) => x.muc === 'Mục tiêu').length + '</strong><span>mục tiêu</span><em>chứng chỉ bạn nhắm tới</em></div></div>';
  const cols = [['Mục tiêu', '🎯 Mục tiêu', 'Chưa đặt mục tiêu.'], ['Đã có', '✅ Đã có', 'Chưa có chứng chỉ còn hạn.'], ['Đã hết hạn', '⌛ Đã hết hạn', 'Không có.']];
  html += '<div class="ccols">' + cols.map(([k, t, e]) => {
    const xs = items.filter((x) => x.muc === k);
    return '<div class="ccol"><h2>' + t + '<span>' + xs.length + '</span></h2>' + (xs.map(certCard).join('') || '<div class="empty">' + e + '</div>') + '</div>';
  }).join('') + '</div>';
  html += '<div class="cform" id="cform"><h2>' + (cfEdit ? 'Sửa chứng chỉ' : 'Nhập chứng chỉ') + '</h2>' +
    '<div class="seg" role="group" aria-label="Mục"><button data-m="Đã có" aria-pressed="' + (cfMuc === 'Đã có') + '">Đã có</button><button data-m="Mục tiêu" aria-pressed="' + (cfMuc === 'Mục tiêu') + '">Mục tiêu</button></div>' +
    '<div class="grid"><label>Ngôn ngữ<select id="cf-lang"></select></label><label>Loại chứng chỉ<select id="cf-cert"></select></label><span id="cf-bands" style="display:contents"></span>' +
    '<span id="cf-dates" style="display:contents"></span></div><div class="preview" id="cf-prev">Chọn band điểm để xem quy đổi.</div>' +
    '<div class="grid" style="margin-top:10px"><button class="primary" id="cf-save">' + (cfEdit ? 'Lưu thay đổi' : 'Thêm chứng chỉ') + '</button>' + (cfEdit ? '<button class="ghost" id="cf-cancel">Huỷ</button>' : '') + '</div>' +
    '<div class="msg" id="cf-msg" aria-live="polite"' + (cfNote ? ' style="color:var(--ink-3)"' : '') + '>' + esc(cfNote) + '</div></div>';
  cfNote = '';
  // Khác có chủ đích: bảng miễn học phần + danh mục chứng chỉ trường công nhận là quy định riêng của trường.
  html += '<h2 style="font-size:17px;margin:0 0 8px">Miễn học phần tiếng Anh cơ bản</h2><p class="note" style="padding:0 0 14px">Bảng học phần được miễn theo bậc: chỗ trống cho ' + HUST + '.</p>';
  html += '<h2 style="font-size:17px;margin:0 0 8px">Danh mục chứng chỉ trường công nhận</h2><p class="note" style="padding:0 0 14px">Danh mục và bảng quy đổi chính thức: chỗ trống cho ' + HUST + '. Ô chọn phía trên dùng bảng quy đổi CEFR tham khảo, không phải bảng chính thức của trường.</p>';
  body.innerHTML = html;
  cfWire();
}
// Theo cfWire bản cũ: band hoặc 4 ô kỹ năng, "Quên ngày cấp" đổi sang ô ngày hết hạn, xem trước quy đổi, Sửa / Xoá / Đã đạt.
// Khác bản cũ: Thêm / Lưu ghi thẳng kho như bản cũ ghi thẳng Notion (không có bước Xác nhận, giống bản cũ); Xoá dùng hộp
// Xác nhận trong thẻ thay cho window.confirm (để chạy được cả trong trình duyệt không giao diện).
function cfWire() {
  const cat = SAMPLE.certs.catalog, ed = cfEdit && SAMPLE.certs.items.find((x) => x.id === cfEdit.id);
  const langSel = $('#cf-lang'), certSel = $('#cf-cert');
  langSel.innerHTML = [...new Set(cat.map((c) => c.lang))].map((l) => '<option>' + esc(l) + '</option>').join('');
  if (ed) langSel.value = (catOf(ed.cert) || {}).lang || langSel.value;
  const fillCerts = () => { certSel.innerHTML = cat.filter((c) => c.lang === langSel.value).map((c) => '<option>' + esc(c.name) + '</option>').join(''); };
  fillCerts(); if (ed) certSel.value = ed.cert;
  const cur = () => catOf(certSel.value);
  const readParts = () => { const o = {}; $('#cf-bands').querySelectorAll('[data-part]').forEach((x) => { if (x.value) o[x.dataset.part] = x.value; }); return o; };
  const fillBands = () => {
    const c = cur(); if (!c) return;
    const opt = (bs, v) => '<option value="">— chọn —</option>' + bs.map((b) => '<option value="' + esc(b.band) + '"' + (v === b.band ? ' selected' : '') + '>' + esc(b.band) + '</option>').join('');
    $('#cf-bands').innerHTML = c.parts
      ? Object.entries(c.parts).map(([k, bs]) => '<label>' + esc(k) + '<select data-part="' + esc(k) + '">' + opt(bs, ed && ed.parts && ed.parts[k]) + '</select></label>').join('')
      : '<label>Band điểm<select id="cf-band">' + opt(c.bands, ed && ed.cert === c.name ? ed.band : '') + '</select></label>';
    $('#cf-bands').querySelectorAll('select').forEach((x) => x.onchange = preview);
    fillDates(); preview();
  };
  const fillDates = () => {
    if (cfMuc === 'Mục tiêu') { $('#cf-dates').innerHTML = ''; return; }
    $('#cf-dates').innerHTML = cfForgot
      ? '<label>Ngày hết hạn<input type="date" id="cf-exp" value="' + esc((ed && ed.forgot && ed.expiry) || '') + '"></label><button class="link" type="button" id="cf-forgot">Nhớ ngày cấp? Nhập ngày cấp</button>'
      : '<label>Ngày cấp<input type="date" id="cf-iss" value="' + esc((ed && !ed.forgot && ed.issued) || '') + '"></label><button class="link" type="button" id="cf-forgot">Quên ngày cấp</button>';
    $('#cf-forgot').onclick = () => { cfForgot = !cfForgot; fillDates(); preview(); };
    $('#cf-dates').querySelectorAll('input').forEach((x) => x.oninput = preview);
  };
  const draft = () => {
    const c = cur();
    return { muc: cfMuc, cert: c.name, band: c.parts ? '' : (($('#cf-band') || {}).value || ''), parts: c.parts ? readParts() : {},
      issued: (!cfForgot && ($('#cf-iss') || {}).value) || '', expiry: (cfForgot && ($('#cf-exp') || {}).value) || '', forgot: cfMuc === 'Đã có' && cfForgot };
  };
  const preview = () => {
    const c = cur(); if (!c) return;
    const d = draft(), lv = S.certLevel(c, d.band, d.parts);
    if (lv == null) { $('#cf-prev').textContent = c.parts ? 'Chọn band cho đủ 4 kỹ năng — bậc tính theo kỹ năng thấp nhất.' : 'Chọn band điểm để xem quy đổi.'; return; }
    const b = !c.parts && c.bands.find((x) => x.band === d.band);
    const en = c.lang === 'Tiếng Anh';
    let exp = '';
    if (cfMuc === 'Đã có') {
      const e = S.certExpiry(c, d);
      exp = e.noExpiry ? 'không thời hạn' : e.expiry ? 'hết hạn ' + fmtD(e.expiry) : cfForgot ? 'nhập ngày hết hạn' : 'nhập ngày cấp để tính hạn (hiệu lực ' + c.months + ' tháng)';
    }
    $('#cf-prev').innerHTML = '→ <b>Bậc ' + lv + '</b>' + (b && b.cefr ? ' (' + esc(b.cefr) + ')' : '') + ', quy đổi MẪU · ' +
      (en ? (SAMPLE.certs.gradNeed == null ? 'chưa có mức chuẩn đầu ra để so' : lv >= SAMPLE.certs.gradNeed ? 'đủ mức chuẩn đầu ra' : 'dưới mức chuẩn đầu ra') : 'chỉ dùng cho CTĐT có ngoại ngữ chính là ' + esc(c.lang)) + (exp ? ' · ' + exp : '');
  };
  langSel.onchange = () => { fillCerts(); fillBands(); };
  certSel.onchange = fillBands;
  fillBands();
  $('#cform').querySelectorAll('.seg button').forEach((b) => b.onclick = () => { cfMuc = b.dataset.m; renderLang(); $('#cform').scrollIntoView({ block: 'nearest' }); });
  if ($('#cf-cancel')) $('#cf-cancel').onclick = () => { cfEdit = null; cfMuc = 'Đã có'; cfForgot = false; renderLang(); };
  $('#cf-save').onclick = () => {
    const c = cur(), d = draft(), msg = $('#cf-msg');
    msg.style.color = '';
    if (S.certLevel(c, d.band, d.parts) == null) { msg.textContent = c.parts ? 'Chọn band cho đủ 4 kỹ năng.' : 'Chọn band điểm.'; return; }
    if (d.forgot && c.months && !d.expiry) { msg.textContent = 'Quên ngày cấp: nhập ngày hết hạn.'; return; }
    const rec = { muc: d.muc, cert: d.cert, band: d.band, parts: d.parts, issued: d.issued, expiry: d.expiry, forgot: d.forgot };
    if (cfEdit) { const i = SAMPLE.certs.items.findIndex((x) => x.id === cfEdit.id); if (i >= 0) SAMPLE.certs.items[i] = { id: cfEdit.id, ...rec }; }
    else SAMPLE.certs.items.push({ id: 'c' + Date.now().toString(36), ...rec });
    cfEdit = null; cfMuc = 'Đã có'; cfForgot = false; cfNote = saved();
    renderLang(); renderGrad();
  };
  $('#lang-body').querySelectorAll('.cert .acts button').forEach((b) => b.onclick = () => {
    const x = SAMPLE.certs.items.find((i) => i.id === b.dataset.id); if (!x) return;
    if (b.dataset.act === 'del') { certDel = certDel === x.id ? null : x.id; renderLang(); return; }
    cfEdit = { id: x.id, fromGoal: b.dataset.act === 'got' };
    cfMuc = b.dataset.act === 'got' || x.muc !== 'Mục tiêu' ? 'Đã có' : 'Mục tiêu'; cfForgot = !!x.forgot;
    renderLang(); $('#cform').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  const box = $('#lang-body').querySelector('.cert .sask');
  if (box) {
    box.querySelector('[data-a="no"]').onclick = () => { certDel = null; renderLang(); };
    box.querySelector('[data-a="ok"]').onclick = () => {
      SAMPLE.certs.items = SAMPLE.certs.items.filter((i) => i.id !== certDel);
      if (cfEdit && cfEdit.id === certDel) cfEdit = null;
      certDel = null; cfNote = saved(); renderLang(); renderGrad();
    };
  }
}

/* ---------- ĐK tốt nghiệp ---------- */
function renderGrad() {
  const g = SAMPLE.graduation, body = $('#grad-body');
  if (g.earned == null || g.min == null) {
    const G = GRAD_DB;
    body.innerHTML = (G ? '<div class="gengine"><div class="big">' + esc(G.tin_tich_luy ?? '–') + ' <small>tín tích luỹ (hồ sơ Notion)</small></div><p class="verdict no">' + esc(G.ket_luan || '') + '</p>' +
        '<p class="note">Hạng dự kiến: ' + esc(G.hang_tot_nghiep_du_kien || '–') + ' · đủ tín: ' + (G.du_tin ? 'có' : 'chưa') + ' · đủ CPA: ' + (G.du_cpa ? 'có' : 'chưa') + ' · đủ ngoại ngữ: ' + (G.du_ngoai_ngu ? 'có' : 'chưa') +
        (G.date_cap_nhat_start ? ' · cập nhật ' + esc(fmtD(String(G.date_cap_nhat_start).slice(0, 10))) : '') + '</p></div>'
      : D.waitHTML('Cần số tín tích luỹ (bảng điểm) và quy định tốt nghiệp của chương trình (gói trường). LifeAOS chưa đọc được hai nguồn này nên chưa xét.')) +
      '<section class="gsec"><h2>1 · Chuẩn ngoại ngữ đầu ra</h2><p>Chỉ lấy chứng chỉ ở mục <b>Đã có</b> còn hạn của tab Ngoại ngữ — không bao giờ lấy chứng chỉ đã hết hạn.</p>' +
      '<p style="margin:10px 0 0"><button class="ghost" id="g-golang">Mở tab Ngoại ngữ</button></p></section>' +
      '<section class="gsec"><h2>2 · CPA</h2><p class="note">' + D.WAIT + ': CPA tích luỹ.</p></section>' +
      '<section class="gsec"><h2>3 · Hạng tốt nghiệp dự kiến</h2><p class="note">' + D.WAIT + ': ngưỡng xếp hạng và luật hạ hạng của trường.</p></section>';
    $('#g-golang').onclick = () => document.getElementById('t-lang')?.click();
    return;
  }
  const pct = Math.min(100, g.earned / g.max * 100);
  body.innerHTML = '<div class="gengine"><div class="big">' + g.earned + ' <small>/ ' + g.min + '–' + g.max + ' tín tích luỹ</small></div>' +
    '<div class="gbar' + (g.unlocked ? ' ok' : '') + '"><i style="width:' + pct + '%"></i></div>' +
    '<p class="verdict ' + (g.unlocked ? 'ok' : 'no') + '">' + (g.unlocked ? 'Bạn đã đủ số tín để xét tốt nghiệp.' : 'Còn ' + Math.max(0, g.min - g.earned) + ' tín nữa mới đủ điều kiện xét tốt nghiệp.') + '</p></div>' +
    '<section class="gsec"><h2>CPA</h2><div class="big" style="font-size:28px;font-weight:700">' + f2(g.cpa) + ' <small style="font-size:15px;color:var(--ink-3)">/ 4.0</small></div></section>';
}

/* ---------- GDTC (mục con bảng điểm) · thanh bên Kỳ hè · Học lại ---------- */
const suVi = { 'Study Summer': 'Học hè', Relax: 'Nghỉ', Internship: 'Thực tập' };
let peOpen = null;
function renderPE() {
  const el = SAMPLE.electives, cnt = S.peCount(el.items);
  el.passed = cnt.passed; el.chosen = cnt.chosen;
  $('#c-pe').textContent = el.passed + '/' + el.need;
  document.querySelectorAll('.semsub [data-ss="pe"] .count').forEach((c) => { c.textContent = el.passed + '/' + el.need; });
  const gc = document.querySelector('.grp[data-g="study"] .gcount'); if (gc) { gc.textContent = el.passed + '/' + el.need; gc.hidden = false; }
  const pct = Math.min(100, el.passed / el.need * 100);
  let html = '<div><b>Đã đạt ' + el.passed + '/' + el.need + '</b> · đã chọn ' + el.chosen + '</div><div class="pebar"><i style="width:' + pct + '%"></i></div>';
  const groups = {};
  for (const i of el.items) (groups[i.level ? i.base : 'Học một lần'] = groups[i.level ? i.base : 'Học một lần'] || []).push(i);
  const names = Object.keys(groups).sort((a, b) => (a === 'Học một lần') - (b === 'Học một lần') || a.localeCompare(b, 'vi'));
  for (const gname of names) html += '<div class="pegroup"><h3>' + esc(gname) + '</h3><div class="row">' + groups[gname].map((i) => {
    const sub = i.state === 'passed' ? 'Đã đạt' : i.state === 'chosen' ? 'Kỳ ' + esc(semLabel(i.sem)) : 'gợi ý kỳ ' + esc(i.hint || '–');
    return '<button class="pe ' + i.state + '" data-code="' + esc(i.code) + '" title="' + esc(i.code + ' ' + i.name + ' — ' + i.why) + '" aria-expanded="' + (peOpen === i.code) + '"' +
      (i.state !== 'open' && i.state !== 'chosen' ? ' aria-disabled="true"' : '') + '>' + esc(i.name) + '<small>' + sub + '</small></button>';
  }).join('') + '</div>' + (groups[gname].some((i) => i.code === peOpen) ? pePicker(el.items.find((i) => i.code === peOpen)) : '') + '</div>';
  if (!el.items.length) html += D.waitHTML('Danh sách môn thể chất tự chọn chính thức chưa có nguồn (' + HUST + ').');
  const body = $('#pe-body');
  if (!body) return;   // đang xem kỳ hè: bảng điểm (và mục GDTC) không vẽ
  body.innerHTML = html;
  body.querySelectorAll('.pe').forEach((b) => b.onclick = () => {
    const it = el.items.find((i) => i.code === b.dataset.code);
    if (!it || !['open', 'chosen'].includes(it.state)) return;
    peOpen = peOpen === it.code ? null : it.code; renderPE();
  });
  const pk = body.querySelector('.pepick');
  if (pk) {
    pk.querySelector('[data-act="ok"]').onclick = () => peSave(peOpen, pk.querySelector('select').value, pk);
    const rm = pk.querySelector('[data-act="rm"]'); if (rm) rm.onclick = () => peSave(peOpen, '', pk);
  }
}
// Như pePicker bản cũ: chọn kỳ + Chọn môn / Đổi kỳ / Bỏ chọn, ghi thẳng (bản cũ cũng không có bước Xác nhận ở đây).
// Danh sách kỳ: các kỳ chưa học / đang học đã biết (bản cũ lấy từ chương trình đào tạo — gói HUST).
function pePicker(it) {
  const opts = futureSems().map((x) => '<option value="' + x.sem + '"' + ((it.sem || '') === x.sem ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('');
  return '<div class="pepick"><b>' + esc(it.code + ' ' + it.name) + '</b><br><small>' + esc(it.why) + '</small><div class="row">' +
    '<select aria-label="Học kỳ">' + opts + '</select> <button class="primary" data-act="ok">' + (it.state === 'chosen' ? 'Đổi kỳ' : 'Chọn môn') + '</button>' +
    (it.state === 'chosen' ? ' <button class="ghost" data-act="rm">Bỏ chọn</button>' : '') + '</div><div class="msg" aria-live="polite"></div></div>';
}
function peSave(code, sem, pk) {
  const [ok, why, items] = S.peChoose(SAMPLE.electives.items, code, sem, semOrder());
  if (!ok) { pk.querySelector('.msg').textContent = why.replace(/\((\w+)\)/g, (m, k) => '(' + semLabel(k) + ')'); return; }   // mã kỳ → nhãn kỳ
  SAMPLE.electives.items = items; peOpen = null; saveStore(); renderPE();
}

let suOpen = null, suDraft = null, rtOpen = null, rtDraft = null, sideAsk = null;
let SUMMER_MAX_CR = 8;   // ghi đè bằng max_tin của GET /api/study/summer
function suForm(d) {
  let h = '<div class="sform"><div class="choices">' + Object.keys(suVi).map((c) => '<button class="ghost" data-ch="' + c + '" aria-pressed="' + (d.choice === c) + '">' + suVi[c] + '</button>').join('') + '</div>';
  if (d.choice === 'Internship') h += '<label>Công ty<input data-f="company" value="' + esc(d.company) + '"></label><label>Vị trí<input data-f="position" value="' + esc(d.position) + '"></label>' +
    '<label>Giờ làm<input data-f="hours" placeholder="vd T2–T6, 8:00–17:00" value="' + esc(d.hours) + '"></label>';
  if (d.choice === 'Study Summer') h += '<label>Số tín dự kiến (tối đa ' + SUMMER_MAX_CR + ')<input data-f="credits" type="number" min="1" max="' + SUMMER_MAX_CR + '" step="1" value="' + esc(d.credits ?? '') + '"></label>' +
    '<label>Học phần dự kiến<input data-f="courses" placeholder="mã hoặc tên môn" value="' + esc(d.courses) + '"></label>';
  if (d.choice) h += '<label>Ghi chú<input data-f="notes" value="' + esc(d.notes) + '"></label>';
  h += sideAsk && sideAsk.kind === 'su' ? askHtml(sideAsk.lines) :
    '<div class="row" style="margin-top:10px"><button class="primary" data-a="save"' + (d.choice ? '' : ' disabled') + '>Lưu…</button> <button class="ghost" data-a="cancel">Đóng</button></div><div class="smsg"></div>';
  return h + '</div>';
}
function renderSummer() {
  const body = $('#su-body'), L = SAMPLE.summer;
  body.innerHTML = L.map((s) => {
    let h = '<div class="sucard' + (s.past ? ' past' : '') + '"><h3><span>' + esc(s.label) + '</span><span class="chip">' + (s.choice ? suVi[s.choice] : 'Chưa chọn') + '</span></h3>' +
      '<div class="smeta">Sau kỳ ' + esc(s.after) + (s.past ? ' · đã qua' : '') + '</div>';
    const det = s.choice === 'Internship' ? [s.company, s.position, s.hours && 'giờ làm ' + s.hours] : s.choice === 'Study Summer' ? [s.credits && s.credits + ' tín', s.courses] : [];
    if (det.some(Boolean)) h += '<div>' + det.filter(Boolean).map(esc).join(' · ') + '</div>';
    if (s.choice && s.notes) h += '<div class="smeta">' + esc(s.notes) + '</div>';
    if (!s.past) h += suOpen === s.k ? suForm(suDraft) : '<div class="row"><button class="ghost" data-su="' + s.k + '">' + (s.choice ? 'Đổi lựa chọn' : 'Chọn cho hè này') + '</button></div>';
    return h + '</div>';
  }).join('');
  body.querySelectorAll('[data-su]').forEach((b) => b.onclick = () => {
    const s = L.find((x) => String(x.k) === b.dataset.su);
    suOpen = s.k; sideAsk = null;
    suDraft = { choice: s.choice, company: s.company, position: s.position, hours: s.hours, credits: s.credits ?? '', courses: s.courses, notes: s.choice ? s.notes : '' };
    renderSummer();
  });
  const f = body.querySelector('.sform'); if (!f) return;
  const s = L.find((x) => x.k === suOpen), q = (a) => f.querySelector('[data-a="' + a + '"]');
  f.querySelectorAll('[data-ch]').forEach((b) => b.onclick = () => { suDraft.choice = b.dataset.ch; sideAsk = null; renderSummer(); });
  f.querySelectorAll('[data-f]').forEach((i) => i.oninput = () => { suDraft[i.dataset.f] = i.value; });
  if (q('cancel')) q('cancel').onclick = () => { suOpen = null; sideAsk = null; renderSummer(); };
  if (q('save')) q('save').onclick = () => {
    const d = suDraft, [ok, why] = S.summerCheck(d, SUMMER_MAX_CR);
    if (!ok) { f.querySelector('.smsg').textContent = why; return; }
    const extra = d.choice === 'Internship' ? [d.company, d.position, d.hours] : d.choice === 'Study Summer' ? [d.credits && d.credits + ' tín', d.courses] : [];
    const what = suVi[d.choice] + (extra.some(Boolean) ? ' (' + extra.filter(Boolean).join(', ') + ')' : '');
    sideAsk = { kind: 'su', lines: ['☀️ ' + esc(s.label) + ' = ' + esc(what) + '.',
      d.choice === 'Relax' ? 'Không tạo việc nào cho hè này.' : 'Không tự tạo việc hay đưa giờ vào lịch — phần đó vẫn do bạn quyết.'] };
    renderSummer();
  };
  if (q('no')) q('no').onclick = () => { sideAsk = null; renderSummer(); };
  if (q('ok')) q('ok').onclick = () => {
    const d = suDraft, keep = d.choice === 'Internship' ? ['company', 'position', 'hours'] : d.choice === 'Study Summer' ? ['credits', 'courses'] : [];
    const i = L.findIndex((x) => x.k === suOpen), rec = { k: s.k, label: s.label, after: s.after, choice: d.choice, notes: d.notes || '' };
    for (const k of keep) rec[k] = d[k] || '';
    // Ghi ở máy chủ (POST /api/study/summer, confirm: true sau hộp Xác nhận); máy chủ kiểm luật summerCheck.
    fetch('/api/study/summer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...rec, credits: rec.credits ? Number(rec.credits) : undefined, confirm: true }) })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); L[i] = { ...rec, ...(j.item || {}) }; suOpen = null; sideAsk = null; saveStore(); renderSummer(); })
      .catch((e) => { const m = f.querySelector('.smsg'); if (m) m.textContent = 'Chưa lưu được: ' + e.message; });
    return;
    if (/^H\d$/.test(semSel || '')) renderSem();   // thẻ kỳ hè ở tab Học kỳ hiện "Bạn đã chọn"
  };
}
// Học lại / cải thiện: kỳ chọn được = kỳ chưa học + kỳ hè chưa qua (không xếp vào kỳ đang học) (bản cũ lấy từ server; luật mở lớp = gói HUST).
const rtOptions = () => futureSems().filter((x) => x.status === 'Chưa học').map((x) => ({ sem: x.sem, label: x.label }))
  .concat(SAMPLE.summer.filter((s) => !s.past).map((s) => ({ sem: 'H' + s.k, label: s.label })));
const optLabel = (sem) => (rtOptions().find((o) => o.sem === sem) || {}).label || sem;
function rtForm(i, opts) {
  let h = '<div class="sform"><label>' + (opts.title || 'Học lại ở kỳ') + '<select data-f="sem">' + rtOptions().map((o) => '<option value="' + o.sem + '"' + (opts.draft === o.sem ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') + '</select></label>';
  h += sideAsk && sideAsk.kind === opts.kind ? askHtml(sideAsk.lines) :
    '<div class="row" style="margin-top:10px"><button class="primary" data-a="save">Lưu…</button> <button class="ghost" data-a="cancel">Đóng</button></div><div class="smsg"></div>';
  return h + '</div>';
}
function renderRetake() {
  const body = $('#rt-body'), R = SAMPLE.retake;
  const pending = R.items.filter((i) => i.state !== 'passed');
  $('#c-rt').textContent = pending.length ? pending.length : '';
  let h = '<div style="margin:0 0 10px"><b' + (R.debt ? ' style="color:var(--red)"' : '') + '>Nợ ' + R.debt + ' tín</b> · ' + pending.length + ' môn chưa học lại qua</div>';
  if (!pending.length) h += '<p class="smeta">Chưa có môn nào phải học lại.</p>';
  h += pending.map((i) => '<div class="sucard"><h3><span>' + esc(i.code + ' ' + i.name) + '</span><span class="chip">' + i.credits + ' tín</span></h3>' +
    '<div class="smeta">Trượt kỳ ' + esc(i.failedIn) + (i.state === 'planned' ? ' · học lại kỳ ' + esc(optLabel(i.sem)) : '') + '</div><div>' + esc(i.why) + '</div>' +
    (rtOpen === i.id ? rtForm(i, { kind: 'rt', draft: rtDraft }) : '<div class="row"><button class="ghost" data-rt="' + esc(i.id) + '">' + (i.state === 'planned' ? 'Đổi kỳ học lại' : 'Xếp kỳ học lại') + '</button></div>') + '</div>').join('');
  body.innerHTML = h;
  body.querySelectorAll('[data-rt]').forEach((b) => b.onclick = () => {
    const i = R.items.find((x) => x.id === b.dataset.rt);
    rtOpen = i.id; sideAsk = null; rtDraft = i.state === 'planned' ? i.sem : rtOptions()[0].sem; renderRetake();
  });
  const f = body.querySelector('.sform'); if (!f) { renderImprove(); return; }
  const i = R.items.find((x) => x.id === rtOpen), q = (a) => f.querySelector('[data-a="' + a + '"]');
  f.querySelector('[data-f="sem"]').onchange = (e) => { rtDraft = e.target.value; sideAsk = null; renderRetake(); };
  if (q('cancel')) q('cancel').onclick = () => { rtOpen = null; sideAsk = null; renderRetake(); };
  if (q('save')) q('save').onclick = () => {
    if (i.state === 'planned' && rtDraft === i.sem) { f.querySelector('.smsg').textContent = 'Môn đã ở kỳ này rồi.'; return; }
    const lb = esc(optLabel(rtDraft));
    sideAsk = { kind: 'rt', lines: (i.state === 'planned'
      ? [esc(i.code) + ' chuyển từ kỳ ' + esc(optLabel(i.sem)) + ' sang kỳ ' + lb + ' (vẫn là môn học lại).']
      : [esc(i.code) + ' xếp học lại kỳ ' + lb + ', kết quả về “Chưa có”; giữ ghi chú kỳ đã trượt (' + esc(i.failedIn) + ').'])
      .concat(['Nợ ' + i.credits + ' tín vẫn tính đến khi môn này đạt.', 'Thời khoá biểu kỳ đó mới xác nhận bạn có thật sự học.']) };
    renderRetake();
  };
  if (q('no')) q('no').onclick = () => { sideAsk = null; renderRetake(); };
  if (q('ok')) q('ok').onclick = () => { i.state = 'planned'; i.sem = rtDraft; rtOpen = null; sideAsk = null; saveStore(); renderRetake(); };
  renderImprove();
}
/* học cải thiện (như renderImprove bản cũ) */
let imOpen = null, imDraft = null, imCancel = false;
// Thang chữ A–F của điểm hệ 4: dùng như bản cũ để hiển thị; thang chính thức = gói HUST (M5).
const g4L = (x) => x == null ? '–' : (+x).toFixed(1) + ' (' + ({ 4: 'A', 3.5: 'B+', 3: 'B', 2.5: 'C+', 2: 'C', 1.5: 'D+', 1: 'D', 0: 'F' }[+x] || '') + ')';
function renderImprove() {
  const body = $('#im-body'), I = SAMPLE.improve;
  const form = (it) => {
    let f = '<div class="sform">';
    if (!imCancel) f += '<label>Học cải thiện ở kỳ<select data-f="sem">' + rtOptions().map((o) => '<option value="' + o.sem + '"' + (imDraft === o.sem ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') + '</select></label>';
    f += sideAsk && sideAsk.kind === 'im' ? askHtml(sideAsk.lines) :
      '<div class="row" style="margin-top:10px"><button class="primary" data-a="save">' + (imCancel ? 'Huỷ học cải thiện…' : 'Lưu…') + '</button> <button class="ghost" data-a="cancel">Đóng</button></div><div class="smsg"></div>';
    return f + '</div>';
  };
  let h = I.items.map((i) => '<div class="sucard"><h3><span>' + esc(i.code + ' ' + i.name) + '</span><span class="chip">' + i.credits + ' tín</span></h3>' +
    '<div class="smeta">Lần trước ' + g4L(i.prev4) + ' · kỳ ' + esc(i.from) + ' → cải thiện kỳ ' + esc(optLabel(i.sem)) + '</div>' +
    (imOpen === i.id ? form(i) : '<div class="row"><button class="ghost" data-im="' + esc(i.id) + '">Đổi kỳ</button> <button class="ghost" data-imx="' + esc(i.id) + '">Huỷ</button></div>') + '</div>').join('');
  if (I.candidates.length) {
    h += '<h3 style="font-size:13px;color:var(--ink-2);margin:10px 0 6px">Môn đã đạt có thể cải thiện</h3>' + I.candidates.map((i) => '<div class="sucard"><h3><span>' + esc(i.code + ' ' + i.name) + '</span><span class="chip">' + i.credits + ' tín</span></h3>' +
      '<div class="smeta">Điểm hiện tại ' + g4L(i.gpa4) + ' · kỳ ' + esc(i.semLabel) + '</div>' +
      (imOpen === i.id ? form(i) : '<div class="row"><button class="ghost" data-im="' + esc(i.id) + '">Học cải thiện</button></div>') + '</div>').join('');
  } else if (!I.items.length) h += '<p class="smeta">Chưa có bảng điểm để tìm môn cải thiện (Đang chờ dữ liệu).</p>';
  body.innerHTML = h;
  const find = (id) => I.items.find((x) => x.id === id) || I.candidates.find((x) => x.id === id);
  body.querySelectorAll('[data-im]').forEach((b) => b.onclick = () => { const i = find(b.dataset.im); imOpen = i.id; imCancel = false; sideAsk = null; imDraft = i.state === 'planned' ? i.sem : rtOptions()[0].sem; renderImprove(); });
  body.querySelectorAll('[data-imx]').forEach((b) => b.onclick = () => { imOpen = b.dataset.imx; imCancel = true; sideAsk = null; renderImprove(); });
  const f = body.querySelector('.sform'); if (!f) return;
  const i = find(imOpen), q = (a) => f.querySelector('[data-a="' + a + '"]'), isNew = !i.state;
  const sel = f.querySelector('[data-f="sem"]'); if (sel) sel.onchange = (e) => { imDraft = e.target.value; sideAsk = null; renderImprove(); };
  if (q('cancel')) q('cancel').onclick = () => { imOpen = null; sideAsk = null; renderImprove(); };
  if (q('save')) q('save').onclick = () => {
    if (!imCancel && !isNew && imDraft === i.sem) { f.querySelector('.smsg').textContent = 'Môn đã ở kỳ này rồi.'; return; }
    const lb = imCancel ? '' : esc(optLabel(imDraft));
    sideAsk = { kind: 'im', lines: imCancel
      ? [esc(i.code) + ' trở về kỳ ' + esc(i.from) + ' với điểm đạt cũ ' + g4L(i.prev4) + ', bỏ đánh dấu “Học cải thiện”.']
      : isNew ? [esc(i.code) + ' xếp học cải thiện kỳ ' + lb + '; điểm hiện tại ' + g4L(i.gpa4) + ' giữ làm “lần trước” và vẫn tính GPA kỳ ' + esc(i.semLabel) + '.',
                 i.credits + ' tín đã tích luỹ giữ nguyên.', 'Cách lấy điểm khi học cải thiện và tính vào hạng tốt nghiệp: quy chế trường (' + HUST + ').']
      : [esc(i.code) + ' đổi kỳ học cải thiện từ ' + esc(optLabel(i.sem)) + ' sang ' + lb + '.'] };
    renderImprove();
  };
  if (q('no')) q('no').onclick = () => { sideAsk = null; renderImprove(); };
  if (q('ok')) q('ok').onclick = () => {
    if (imCancel) {
      I.items = I.items.filter((x) => x.id !== i.id);
      I.candidates.push({ id: i.id, code: i.code, name: i.name, credits: i.credits, gpa4: i.prev4, sem: i.fromSem, semLabel: i.from });
    } else if (isNew) {
      I.candidates = I.candidates.filter((x) => x.id !== i.id);
      I.items.push({ id: i.id, code: i.code, name: i.name, credits: i.credits, prev4: i.gpa4, from: i.semLabel, fromSem: i.sem, state: 'planned', sem: imDraft });
    } else i.sem = imDraft;
    imOpen = null; imCancel = false; sideAsk = null; saveStore(); renderImprove();
  };
}
function sideShow(t) {
  if (t === 'pe') t = 'su';   // GDTC đã rời thanh bên
  document.querySelectorAll('.sidetabs [data-st]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.st === t)));
  ['su', 'rt'].forEach((x) => { $('#sp-' + x).hidden = x !== t; });
}
function peToggle(open) {
  const app = $('.app'), on = open ?? !app.classList.contains('r-open');
  app.classList.toggle('r-open', on);
}
// Gỡ mục GDTC khỏi thanh bên (khung #side-pe giữ cho Kỳ hè · Học lại); đi tắt bằng JS để không sửa khối HTML chung —
// khi dọn index.html thì xoá hẳn #sp-pe + nút sidetab "GDTC" và bỏ đoạn này.
$('#sp-pe')?.remove();
document.querySelector('.sidetabs [data-st="pe"]')?.remove();
// Nút "GDTC" trong thả xuống Học tập: mở tab Học kỳ ở mục con GDTC (như UC cũ), không mở thanh bên.
function goPE() {
  peToggle(false);
  document.getElementById('t-sem')?.click();
  if (/^H\d$/.test(semSel || '')) { semSel = SAMPLE.current; renderSem(); }
  semSubShow('pe');
  setTimeout(() => document.querySelector('.semsub')?.scrollIntoView({ block: 'start' }), 60);
}
$('#t-pe').removeAttribute('aria-expanded'); $('#t-pe').removeAttribute('aria-controls');
document.querySelectorAll('.sidetabs [data-st]').forEach((b) => b.onclick = () => sideShow(b.dataset.st));
$('#t-pe').addEventListener('click', goPE);
$('#pe-close').onclick = () => peToggle(false);
document.querySelectorAll('[data-go^="pe:"]').forEach((b) => b.addEventListener('click', () => { const t = b.dataset.go.slice(3); if (t === 'pe') { goPE(); return; } sideShow(t); peToggle(true); }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('.app').classList.contains('r-open')) peToggle(false); });

let schoolOk = false, schoolAt = null;
renderSchoolBar(); renderSem(); renderLang(); renderGrad(); renderPE(); renderSummer(); renderRetake(); sideShow('su');
fillFromSchool().then((ok) => { schoolOk = ok; renderSchoolBar(); renderSem(); renderLang(); renderGrad(); renderSummer(); renderRetake(); }).catch(() => {});
