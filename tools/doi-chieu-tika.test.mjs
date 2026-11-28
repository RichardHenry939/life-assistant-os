// Tika GIẢ là server HTTP cục bộ; tệp mẫu tự tạo trong .tmp — không dùng tệp thật.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chuanHoa, doGiong, doPhu, duyet, chay, maDinhDanh } from './doi-chieu-tika.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-doi-chieu'); mkdirSync(T, { recursive: true });

test('chuẩn hoá + độ giống', () => {
  assert.equal(chuanHoa('  A\u0000b\t\n\nC­ '), 'a b c');
  assert.equal(chuanHoa('Tiếng'), 'tiếng'); // NFD → NFC
  assert.equal(doGiong('Một hai ba', 'ba, HAI một!'), 1);
  assert.equal(doGiong('', ' '), 1);
  assert.equal(doGiong('abc', ''), 0);
  assert.equal(doGiong('a b c d', 'a b c e'), 0.6);
  assert.equal(doPhu('a b', 'a b c d e'), 1); // bên mới là tập con
  assert.equal(doPhu('', 'x'), null);
});

function lamThuMuc() {
  const d = mkdtempSync(join(T, 'goc-'));
  mkdirSync(join(d, 'Môn A'));
  writeFileSync(join(d, 'Môn A', 'giong.txt'), 'Chào các bạn sinh viên năm nhất');
  writeFileSync(join(d, 'lech.txt'), 'hoàn toàn khác');
  writeFileSync(join(d, 'tika-hong.txt'), 'bình thường');
  writeFileSync(join(d, 'moi-hong.pdf'), 'không phải pdf');
  writeFileSync(join(d, 'bo-qua.doc'), 'đuôi không thuộc danh sách');
  return d;
}

// Tika giả: trả lại đúng nội dung (như Tika đọc txt), trừ vài trường hợp.
function tikaGia() {
  return new Promise(ok => {
    const srv = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/version') return res.end('Apache Tika giả');
      if (req.method !== 'PUT' || req.url !== '/tika') { res.statusCode = 404; return res.end(); }
      const parts = [];
      req.on('data', c => parts.push(c));
      req.on('end', () => {
        const s = Buffer.concat(parts).toString('utf8');
        assert.equal(req.headers.accept, 'text/plain');
        assert.doesNotMatch(String(req.headers['content-disposition']), /giong|lech|hong/); // không gửi tên thật
        if (s === 'bình thường') { res.statusCode = 422; return res.end('loi'); }
        if (s === 'hoàn toàn khác') return res.end('một thứ khác hẳn');
        if (s.startsWith('không phải pdf')) return res.end('');
        res.end(s + '\n\n');
      });
    });
    srv.listen(0, '127.0.0.1', () => ok(srv));
  });
}

test('duyệt chỉ lấy đuôi cho phép, có trần, không ghi gì vào thư mục nguồn', async () => {
  const d = lamThuMuc();
  const truoc = JSON.stringify(readdirSync(d, { recursive: true }).sort());
  const { tong, chon } = await duyet(d);
  assert.equal(tong, 4);
  assert.ok(chon.every(f => f.ext !== '.doc'));
  assert.equal((await duyet(d, { maxFiles: 2 })).chon.length, 2);
  await chay({ root: d, tika: 'http://127.0.0.1:1', out: join(T, 'r0.md'), tomTat: join(T, 't0.md') });
  assert.equal(JSON.stringify(readdirSync(d, { recursive: true }).sort()), truoc);
});

test('đối chiếu với Tika giả: khớp / lệch / lỗi tách hai bên; báo cáo không lộ tên tệp, không chép chữ', async () => {
  const d = lamThuMuc();
  const srv = await tikaGia();
  try {
    const out = join(T, 'r1.md'), tomTat = join(T, 't1.md');
    const r = await chay({ root: d, tika: `http://127.0.0.1:${srv.address().port}`, out, tomTat });
    assert.equal(r.coTika, true);
    const ket = Object.fromEntries(r.rows.map(x => [x.id, x.ket]));
    assert.equal(ket[maDinhDanh(join('Môn A', 'giong.txt'))], 'khop');
    assert.equal(ket[maDinhDanh('lech.txt')], 'lech');
    assert.equal(ket[maDinhDanh('tika-hong.txt')], 'loi_tika');
    assert.equal(ket[maDinhDanh('moi-hong.pdf')], 'loi_moi');
    const md = readFileSync(out, 'utf8');
    for (const bad of ['giong', 'lech.txt', 'Môn A', 'Chào', 'sinh viên', 'khác hẳn', d]) assert.ok(!md.includes(bad), bad);
    assert.match(md, /\| \.txt \| 3 \| 1 \(33\.3%\) \| 1 \(33\.3%\) \| 0 \(0%\) \| 1 \(33\.3%\)/);
    assert.match(readFileSync(tomTat, 'utf8'), /P3\.2 đọc chữ/);
  } finally { srv.close(); }
});

test('Tika không chạy → chỉ bên mới, ghi rõ', async () => {
  const d = lamThuMuc();
  const out = join(T, 'r2.md');
  const r = await chay({ root: d, tika: 'http://127.0.0.1:1', out, tomTat: join(T, 't2.md') });
  assert.equal(r.coTika, false);
  assert.ok(r.rows.every(x => x.ket === 'chi_ben_moi' || x.ket === 'loi_moi'));
  assert.match(readFileSync(out, 'utf8'), /KHÔNG chạy/);
});
