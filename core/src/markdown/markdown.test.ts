import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, safeHref, escapeHtml } from './markdown.ts';

test('markdown: đoạn, xuống dòng, đậm / nghiêng / gạch / mã inline', () => {
  assert.equal(render('Xin chào\nbạn'), '<p>Xin chào<br>bạn</p>');
  assert.equal(render('a\n\nb'), '<p>a</p><p>b</p>');
  assert.equal(render('**đậm** và __đậm__'), '<p><strong>đậm</strong> và <strong>đậm</strong></p>');
  assert.equal(render('*nghiêng* và _nghiêng_'), '<p><em>nghiêng</em> và <em>nghiêng</em></p>');
  assert.equal(render('~~bỏ~~'), '<p><del>bỏ</del></p>');
  assert.equal(render('dùng `a < b` nhé'), '<p>dùng <code>a &lt; b</code> nhé</p>');
  // Trong mã inline không đổi đậm / nghiêng.
  assert.equal(render('`**x**`'), '<p><code>**x**</code></p>');
  // Tên tệp có gạch dưới không bị nghiêng.
  assert.equal(render('ten_file_mau.pdf'), '<p>ten_file_mau.pdf</p>');
  assert.equal(render('2 * 3 * 4'), '<p>2 * 3 * 4</p>');
});

test('markdown: tiêu đề, vạch, trích dẫn', () => {
  assert.equal(render('# Một\n### Ba ###'), '<h1>Một</h1><h3>Ba</h3>');
  assert.equal(render('#khong'), '<p>#khong</p>');
  assert.equal(render('a\n\n---\n\nb'), '<p>a</p><hr><p>b</p>');
  assert.equal(render('> trích **dẫn**\n> dòng 2'), '<blockquote><p>trích <strong>dẫn</strong><br>dòng 2</p></blockquote>');
  assert.equal(render('> - một\n> - hai'), '<blockquote><ul><li>một</li><li>hai</li></ul></blockquote>');
});

test('markdown: danh sách có / không thứ tự', () => {
  assert.equal(render('- a\n* b\n+ c'), '<ul><li>a</li><li>b</li><li>c</li></ul>');
  assert.equal(render('1. a\n2. b'), '<ol><li>a</li><li>b</li></ol>');
  assert.equal(render('3) ba\n4) bốn'), '<ol start="3"><li>ba</li><li>bốn</li></ol>');
  assert.equal(render('Trước:\n- a\n\nSau'), '<p>Trước:</p><ul><li>a</li></ul><p>Sau</p>');
  // Đi tắt: thụt đầu dòng không lồng, cùng một cấp.
  assert.equal(render('- a\n  - b'), '<ul><li>a</li><li>b</li></ul>');
});

test('markdown: khối mã giữ nguyên, thoát HTML, tên ngôn ngữ được lọc', () => {
  assert.equal(render('```js\nconst a = 1 < 2;\n**x**\n```'), '<pre><code class="lang-js">const a = 1 &lt; 2;\n**x**</code></pre>');
  assert.equal(render('```\n<b>\n```'), '<pre><code>&lt;b&gt;</code></pre>');
  // Thiếu dòng đóng: kéo tới hết.
  assert.equal(render('```\nx'), '<pre><code>x</code></pre>');
  assert.ok(!render('```"onload=x\nx\n```').includes('"onload'));
});

test('markdown: bảng đơn giản + căn lề', () => {
  const html = render('| Môn | Hạn |\n|---|:-:|\n| Mẫu A | **T6** |\n| Mẫu B |');
  assert.equal(html, '<table><thead><tr><th>Môn</th><th style="text-align:center">Hạn</th></tr></thead><tbody>'
    + '<tr><td>Mẫu A</td><td style="text-align:center"><strong>T6</strong></td></tr>'
    + '<tr><td>Mẫu B</td><td style="text-align:center"></td></tr></tbody></table>');
  // Không có dòng kẻ → đoạn thường.
  assert.equal(render('a | b'), '<p>a | b</p>');
});

test('markdown: liên kết chỉ http / https / mailto, có rel + target', () => {
  assert.equal(render('[Trang](https://vd.mau/a?x=1&y=2)'),
    '<p><a href="https://vd.mau/a?x=1&amp;y=2" rel="noopener noreferrer" target="_blank">Trang</a></p>');
  assert.equal(render('[thư](mailto:mau@vd.mau)'),
    '<p><a href="mailto:mau@vd.mau" rel="noopener noreferrer" target="_blank">thư</a></p>');
  assert.equal(render('[**đậm**](http://vd.mau)'),
    '<p><a href="http://vd.mau" rel="noopener noreferrer" target="_blank"><strong>đậm</strong></a></p>');
  assert.equal(safeHref('ftp://x'), null);
  assert.equal(safeHref('/duong/tuong/doi'), null);
});

test('markdown chống XSS: <script>, javascript:, thuộc tính on*', () => {
  const bad = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '[bấm](javascript:alert(1))',
    '[bấm](JaVaScRiPt:alert(1))',
    '[bấm](java\tscript:alert(1))',
    '[bấm](&#106;avascript:alert(1))',
    '[bấm](data:text/html;base64,PHNjcmlwdD4=)',
    '[bấm](vbscript:msgbox)',
    '[x](https://vd.mau"onmouseover="alert(1))',
    "[x](https://vd.mau'onmouseover='alert(1))",
    '| <b onclick=x> |\n|---|\n| <svg onload=alert(1)> |',
    '```\n</code></pre><script>alert(1)</script>\n```',
    '> <iframe src="javascript:alert(1)">',
    '`<script>`',
    '# <script>x</script>',
    '- <a href="javascript:x">a</a>',
    '\u0000<script>\u00000\u0000',
  ];
  for (const s of bad) {
    const html = render(s);
    assert.ok(!/<script/i.test(html), 'còn <script: ' + html);
    assert.ok(!/<(img|svg|iframe|b) /i.test(html), 'còn thẻ thô: ' + html);
    assert.ok(!/href="(?!https?:|mailto:)/i.test(html), 'href không an toàn: ' + html);
    assert.ok(!/<[^>]*\son\w+\s*=/i.test(html), 'còn thuộc tính on*: ' + html);
  }
  // Link javascript: rơi về chữ, không thành thẻ a.
  assert.ok(!render('[bấm](javascript:alert(1))').includes('<a'));
  assert.equal(render('[bấm](javascript:x)'), '<p>bấm</p>');
  // Dấu nháy trong URL bị thoát, nằm gọn trong href.
  const q = render('[x](https://vd.mau"onmouseover="alert(1))');
  assert.ok(q.includes('href="https://vd.mau&quot;onmouseover=&quot;alert(1"'), q);
  assert.equal(escapeHtml(`<a href="x" title='y'>&`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;');
});

test('markdown: đầu vào lạ không ném lỗi', () => {
  assert.equal(render(''), '');
  assert.equal(render(null), '');
  assert.equal(render(undefined), '');
  assert.equal(render(42), '<p>42</p>');
  assert.equal(render('a\r\nb'), '<p>a<br>b</p>');
});
