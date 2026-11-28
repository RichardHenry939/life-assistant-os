// Đồng bộ nguồn trường với MÁY CHỦ GIẢ 127.0.0.1 (trang/JSON mẫu tự viết, tài khoản giả). Không gọi host thật.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from './store.mjs';
import { runSync, createSchoolSync, makeGuard, REAL_BASES, lockFiles, tables, parseForm } from './school-sync.mjs';

const PW = 'MatKhauGia-P39-zq81!';
const EMAIL = 'sv.gia@sis.hust.edu.vn';
const BEFORE = Date.parse('2026-11-25T12:00:00+07:00');

function mockSchool(mode = 'ok') {
  const seen = [];
  const html = b => `<!doctype html><html><body>${b}</body></html>`;
  const srv = createServer((req, res) => {
    const parts = [];
    req.on('data', c => parts.push(c));
    req.on('end', () => {
      const body = Buffer.concat(parts).toString('utf8');
      const path = req.url.split('?')[0];
      seen.push({ method: req.method, path, body });
      const authed = /(^|;\s*)sess=ok/.test(req.headers.cookie || '');
      const send = (code, b, type = 'text/html; charset=utf-8', h = {}) => { res.writeHead(code, { 'Content-Type': type, ...h }); res.end(b); };
      const go = (to, h = {}) => send(302, '', 'text/plain', { Location: to, ...h });
      switch (path) {
        case '/api/semesters/current': return authed ? send(200, '{"id":1}', 'application/json') : send(401, '{}', 'application/json');
        case '/qldt/': return send(200, html('<a href="/login/start">Đăng nhập</a>'));
        case '/login/start': return send(200, html('<form method="post" action="/login/email"><input name="loginfmt"><input type="hidden" name="ctx" value="c1"></form>'));
        case '/login/email': return send(200, html('<form method="post" action="/login/pw"><input type="hidden" name="loginfmt" value=""><input name="passwd" type="password"><input type="hidden" name="ctx" value="c2"></form>'));
        case '/login/pw': {
          const f = new URLSearchParams(body);
          if (mode === '2fa') return send(200, html('<div id="idDiv_SAOTCAS_Title">Xác minh</div><input name="otc">'));
          if (f.get('passwd') !== PW) return send(200, html('<div id="passwordError">Mật khẩu sai</div><form method="post" action="/login/pw"><input name="passwd" type="password"></form>'));
          return send(200, html('<form method="post" action="/qldt/acs"><input type="hidden" name="SAMLResponse" value="gia"></form>'));
        }
        case '/qldt/acs': return go('/qldt/students', { 'Set-Cookie': 'sess=ok; Path=/; HttpOnly' });
        case '/qldt/students': return send(200, html('ok'));
        case '/qldt/students/learn/timetable': return send(200, html(`<p>Kỳ 20261</p><table><thead><tr><th>Thứ</th><th>Mã lớp</th></tr></thead>
          <tbody><tr><td>2</td><td>XX9991 - Môn giả A</td></tr><tr><td>4</td><td>XX9992 - Môn giả B</td></tr></tbody></table>`));
        case '/qldt/students/learn/personal-transcript': return send(200, html(`<table><thead><tr><th>Mã HP</th><th>Điểm</th></tr></thead><tbody><tr><td>XX9991</td><td>8.0</td></tr></tbody></table>
          <table><thead><tr><th>Kỳ</th><th>GPA</th></tr></thead><tbody><tr><td>20261</td><td>3.2</td></tr></tbody></table>`));
        case '/qldt/students/learn/education-program': return send(200, html('<table><tbody><tr><td>XX9991</td><td>Bắt buộc</td></tr></tbody></table>'));
        case '/api/courses/XX9991': return send(200, JSON.stringify({ name: 'Môn giả A', credit: 3, slideUrls: ['http://127.0.0.1/x.pdf', 5] }), 'application/json');
        case '/api/courses/XX9992': return send(404, '{}', 'application/json');
        case '/api/payment/query': return send(200, JSON.stringify({ data: [{ ma: 'XX9991', tien: 100 }] }), 'application/json');
        case '/sis/Students/CheckTuition.aspx': return authed ? send(200, html(`<p>Học kỳ: 20261</p><p>Còn phải đóng: 1,000,000 đ</p>
          <table><tr><td>XX9991</td><td>Môn giả A</td><td>700,000 đ</td><td>3</td><td>1</td><td>2,100,000 đ</td></tr>
          <tr><td>Học phí</td><td>2,100,000 đ</td><td>1</td><td>1,100,000 đ</td><td>01/10/2026</td></tr></table>`)) : go('/sis/Account/Login');
        case '/ctsv/cham-diem-ren-luyen': return authed ? send(200, html('<p>Xin chào bạn</p><p>Tổng SV: 80 - GV: 75</p>')) : go('/ctsv/login');
        case '/ctsv/api-t/Activity/GetPublishActivity': return send(200, JSON.stringify({ RespCode: 0, Activities: [{ AId: 1, AName: ' Hoạt động giả ', ADesc: '<b>Mô tả</b>' }] }), 'application/json');
        case '/ctsv/api-t/HWScholarship/GetApprovedScholarship': return send(200, JSON.stringify({ RespCode: 0, ScholarshipLst: [{ DocumentId: 9, Title: 'Học bổng giả' }] }), 'application/json');
        default: return send(404, 'khong co');
      }
    });
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => {
    const o = `http://127.0.0.1:${srv.address().port}`;
    ok({ srv, seen, bases: { qldt: o + '/qldt', api: o + '/api', ctsv: o + '/ctsv', sis: o + '/sis' }, loginBases: [o + '/login/'] });
  }));
}

const fakeCred = (v = { user: EMAIL, secret: PW }) => ({ get: async () => v, has: async () => !!v });

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-school-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, store: openStore(dir) };
}
async function withMock(t, mode) {
  const m = await mockSchool(mode);
  t.after(() => m.srv.close());
  return m;
}
const pwPosts = seen => seen.filter(s => s.body.includes(PW) || [...new URLSearchParams(s.body).values()].some(v => v.includes(PW)));

test('school-sync: đi trọn một lượt qua máy chủ giả, ghi data/school-latest + school-last đúng dạng', async t => {
  const { store } = setup(t);
  const m = await withMock(t);
  const last = await runSync({ store, cred: fakeCred(), bases: m.bases, loginBases: m.loginBases, now: () => BEFORE });
  assert.equal(last.ok, true, last.error);
  assert.deepEqual([last.nguon.qldt, last.nguon.sis, last.nguon.ctsv, last.nguon.teams, last.nguon.ictsv_app], ['ok', 'ok', 'ok', 'chua_lam', 'chua_lam']);
  const L = store.readJson('school-latest');
  assert.equal(L.tkb.sem, '20261');
  assert.deepEqual(L.tkb.heads, ['Thứ', 'Mã lớp']);
  assert.equal(L.tkb.rows.length, 2);
  assert.deepEqual(L.summary.rows, [['20261', '3.2']]);
  assert.deepEqual(Object.keys(L.course_info), ['XX9991']);
  assert.deepEqual(L.course_info.XX9991.files.slideUrls, ['http://127.0.0.1/x.pdf']);
  assert.equal(L.tuition.ok, true);
  assert.equal(L.sis_tuition.con_phai_dong, 1000000);
  assert.equal(L.sis_tuition.hoc_phan[0].tien, 2100000);
  assert.equal(L.sis_tuition.cong_no.length, 1);
  assert.deepEqual(L.drl, { sv: '80', gv: '75' });
  assert.equal(L.ctsv.open[0].name, 'Hoạt động giả');
  assert.equal(L.ctsv.mine, null);
  assert.equal(L.ctsv.scholarships[0].name, 'Học bổng giả');
  // mật khẩu chỉ gửi đúng một lần, đúng trang đăng nhập
  assert.deepEqual(pwPosts(m.seen).map(s => s.path), ['/login/pw']);
  assert.equal(new URLSearchParams(m.seen.find(s => s.path === '/login/email').body).get('loginfmt'), EMAIL);
});

test('school-sync: bị từ chối mật khẩu → ghi login.lock, lượt sau KHÔNG gửi mật khẩu nữa; lượt lỗi không đè dữ liệu tốt', async t => {
  const { store, dir } = setup(t);
  const m = await withMock(t);
  store.writeJson('school-latest', { cu: true });
  const r1 = await runSync({ store, cred: fakeCred({ user: EMAIL, secret: 'sai-mat-khau' }), bases: m.bases, loginBases: m.loginBases, now: () => BEFORE });
  assert.deepEqual([r1.ok, r1.need_login, r1.can_dang_nhap], [false, true, 'tu_choi']);
  assert.ok(existsSync(lockFiles(dir).truong));
  const n = m.seen.filter(s => s.path === '/login/pw').length;
  const r2 = await runSync({ store, cred: fakeCred(), bases: m.bases, loginBases: m.loginBases, now: () => BEFORE });
  assert.equal(r2.can_dang_nhap, 'khoa');
  assert.equal(m.seen.filter(s => s.path === '/login/pw').length, n, 'không thử lại mật khẩu khi đang khoá');
  assert.deepEqual(store.readJson('school-latest'), { cu: true });
  assert.equal(store.readJson('school-last').ok, false);
});

test('school-sync: gặp xác minh 2 bước / captcha → dừng, báo, không khoá', async t => {
  const { store, dir } = setup(t);
  const m = await withMock(t, '2fa');
  const r = await runSync({ store, cred: fakeCred(), bases: m.bases, loginBases: m.loginBases, now: () => BEFORE });
  assert.deepEqual([r.ok, r.need_login, r.can_dang_nhap], [false, true, 'xac_minh']);
  assert.equal(existsSync(lockFiles(dir).truong), false);
});

test('school-sync: chưa cất tài khoản → báo cần đăng nhập; trang đăng nhập ngoài danh sách → dừng, không điền', async t => {
  const { store } = setup(t);
  const m = await withMock(t);
  const r = await runSync({ store, cred: fakeCred(null), bases: m.bases, loginBases: m.loginBases, now: () => BEFORE });
  assert.equal(r.can_dang_nhap, 'chua_co_tk');
  const r2 = await runSync({ store, cred: fakeCred(), bases: m.bases, loginBases: ['http://127.0.0.1:1/khac/'], now: () => BEFORE });
  assert.equal(r2.can_dang_nhap, 'trang_la');
  assert.equal(pwPosts(m.seen).length, 0);
});

test('school-sync: không có allowReal thì chỉ gọi 127.0.0.1, không chốt theo ngày', async () => {
  const calls = [];
  const fetch = async u => { calls.push(u); return new Response('', { status: 500 }); };
  const g = makeGuard();
  assert.throws(() => g('https://qldt.hust.edu.vn/'), /UC_SCHOOL_REAL/);
  assert.doesNotThrow(() => g('http://127.0.0.1:9/x'));
  assert.throws(() => g('http://localhost:9/x'), /UC_SCHOOL_REAL/);
  assert.doesNotThrow(() => makeGuard({ allowReal: true })('https://ctsv.hust.edu.vn/'));
  const dir = mkdtempSync(join(tmpdir(), 'uc-school-'));
  try {
    const store = openStore(dir);
    const r2 = await runSync({ store, cred: fakeCred(), fetch, now: () => BEFORE, allowReal: false });
    assert.equal(r2.chan_host, true);
    assert.equal(calls.length, 0);
    assert.equal(REAL_BASES.qldt, 'https://qldt.hust.edu.vn');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('school-sync: chuyển hướng sang host thật giữa chừng cũng bị chặn', async t => {
  const { store } = setup(t);
  const srv = createServer((req, res) => { res.writeHead(302, { Location: 'https://qldt.hust.edu.vn/' }); res.end(); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  t.after(() => srv.close());
  const o = `http://127.0.0.1:${srv.address().port}`;
  const r = await runSync({ store, cred: fakeCred(), bases: { qldt: o, api: o, ctsv: o, sis: o }, loginBases: [o], now: () => BEFORE });
  assert.equal(r.chan_host, true);
});

test('school-sync: việc nền mặc định TẮT, không đọc Credential Manager; trạng thái không lộ tài khoản', async t => {
  const { store } = setup(t);
  let hasCalls = 0, runs = 0;
  const cred = { get: async () => { throw new Error('không được đọc'); }, has: async () => { hasCalls++; return true; } };
  const off = createSchoolSync({ store, cred, run: async () => { runs++; } });
  assert.deepEqual(await off.tick(), { status: 'tat' });
  const s = await off.status();
  assert.deepEqual([s.enabled, s.creds, s.realOpen, s.da_dang_nhap_that, hasCalls, runs], [false, null, false, false, 0, 0]);
  const on = createSchoolSync({ store, cred, enabled: true, run: async () => { runs++; return { ok: true }; } });
  await on.tick();
  const s2 = await on.status();
  assert.deepEqual([runs, s2.creds], [1, { truong: true, ictsv: true }]);
  assert.ok(!JSON.stringify(s2).includes('@'));
});

test('school-sync: mật khẩu giả không xuất hiện trong stdout / stderr / tệp đã ghi', async t => {
  const { store, dir } = setup(t);
  const m = await withMock(t);
  const cap = [];
  const ow = process.stdout.write.bind(process.stdout), ew = process.stderr.write.bind(process.stderr);
  process.stdout.write = (c, ...a) => { cap.push(String(c)); return ow(c, ...a); };
  process.stderr.write = (c, ...a) => { cap.push(String(c)); return ew(c, ...a); };
  try {
    await runSync({ store, cred: fakeCred(), bases: m.bases, loginBases: m.loginBases, now: () => BEFORE });
    await runSync({ store, cred: fakeCred({ user: EMAIL, secret: PW + 'x' }), bases: m.bases, loginBases: m.loginBases, now: () => BEFORE });
  } finally { process.stdout.write = ow; process.stderr.write = ew; }
  assert.ok(!cap.join('').includes(PW));
  const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = walk(dir);
  assert.ok(files.length >= 2);
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    assert.ok(!s.includes(PW), `mật khẩu lọt vào ${f}`);
    assert.ok(!s.includes(EMAIL), `email lọt vào ${f}`);
  }
});

test('school-sync: đọc bảng / biểu mẫu HTML', () => {
  const t = tables('<table><tr><th>A</th></tr><tbody><tr><td> x&amp;y </td></tr><tr><td></td></tr></tbody></table>');
  assert.deepEqual(t, [{ heads: ['A'], rows: [['x&y']] }]);
  const f = parseForm('<form action="/p" method="POST"><input type="hidden" name="a" value="1"></form>', 'http://127.0.0.1:1/q');
  assert.deepEqual(f, { action: 'http://127.0.0.1:1/p', method: 'post', fields: { a: '1' }, hiddenOnly: true });
});
