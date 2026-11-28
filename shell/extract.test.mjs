// Tệp mẫu TỰ DỰNG trong test — không dùng tệp thật của chủ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractBuffer, extractFile, decodeText, decodeXml, loaiCua } from './extract.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-extract'); mkdirSync(T, { recursive: true });
const DIR = mkdtempSync(join(T, 'x-'));

const zip = files => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

function docxMau(body = 'Xin chào &amp; tạm biệt') {
  return zip({
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>
      <w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1"/></w:tabs></w:pPr><w:r><w:t>${body}</w:t></w:r></w:p>
      <w:p><w:r><w:t xml:space="preserve">Dòng </w:t></w:r><w:r><w:t>hai</w:t><w:tab/><w:t>cột</w:t><w:br/><w:t>ba</w:t></w:r></w:p>
      <w:p><w:del><w:r><w:delText>đã xoá</w:delText></w:r></w:del></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>ô1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>ô2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>`,
    'word/footer1.xml': '<w:ftr xmlns:w="x"><w:p><w:r><w:t>Chân trang</w:t></w:r></w:p></w:ftr>',
  });
}

function pptxMau() {
  const slide = s => `<p:sld xmlns:a="a" xmlns:p="p"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${s}</a:t></a:r><a:br><a:rPr/></a:br><a:r><a:t>tiếp</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  return zip({
    'ppt/slides/slide10.xml': slide('Mười'),
    'ppt/slides/slide2.xml': slide('Hai'),
    'ppt/slides/slide1.xml': slide('Một'),
    'ppt/slides/_rels/slide1.xml.rels': '<Relationships/>',
    'ppt/notesSlides/notesSlide1.xml': '<p:notes xmlns:a="a" xmlns:p="p"><a:p><a:r><a:t>Ghi chú</a:t></a:r></a:p></p:notes>',
    'ppt/slideMasters/slideMaster1.xml': '<x><a:t>KHÔNG LẤY</a:t></x>',
  });
}

function xlsxMau() {
  return zip({
    'xl/sharedStrings.xml': '<sst><si><t>Môn</t></si><si><r><t>Giải </t></r><r><t>tích</t></r></si><si><t>An&amp;Bình</t><rPh><t>PHIÊN</t></rPh></si></sst>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Điểm</t></is></c></row>
      <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>8.5</v></c><c r="C2" t="str"><f>A1</f><v>công thức</v></c><c r="D2" s="1"/></row>
    </sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>2</v></c></row></sheetData></worksheet>',
  });
}

// PDF tối thiểu viết tay (một trang, phông chuẩn Helvetica). xref bỏ qua — pdfjs tự dựng lại.
function pdfMau(text = 'Hello PDF world') {
  const stream = `BT /F1 12 Tf 10 50 Td (${text}) Tj ET`;
  return Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length ${stream.length}>>stream
${stream}
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`, 'latin1');
}

test('loại theo đuôi', () => {
  assert.equal(loaiCua('a/b.PDF'), 'pdf');
  assert.equal(loaiCua('x.md'), 'txt');
  assert.equal(loaiCua('x.doc'), null);
});

test('TXT: bỏ BOM UTF-8, giải UTF-16 theo BOM', () => {
  assert.equal(decodeText(Buffer.from('﻿Chào', 'utf8')), 'Chào');
  assert.equal(decodeText(Buffer.from([0xff, 0xfe, ...Buffer.from('Hà', 'utf16le')])), 'Hà');
  assert.equal(decodeText(Buffer.from('không BOM', 'utf8')), 'không BOM');
});

test('XML: thực thể', () => {
  assert.equal(decodeXml('a&amp;b&lt;c&#233;&#x1EA1;&quot;'), 'a&b<céạ"');
});

test('DOCX: chữ, tab, ngắt dòng, bảng, chân trang; bỏ chữ đã xoá', async () => {
  const r = await extractBuffer(docxMau(), 'docx');
  assert.equal(r.loi, null);
  assert.match(r.text, /Xin chào & tạm biệt/);
  assert.match(r.text, /Dòng hai\tcột\nba/);
  assert.match(r.text, /ô1\n+ô2/);
  assert.match(r.text, /Chân trang/);
  assert.doesNotMatch(r.text, /đã xoá/);
});

test('PPTX: slide theo thứ tự SỐ, <a:br> xuống dòng, có ghi chú, không lấy master', async () => {
  const r = await extractBuffer(pptxMau(), 'pptx');
  assert.equal(r.loi, null);
  const i1 = r.text.indexOf('Một'), i2 = r.text.indexOf('Hai'), i10 = r.text.indexOf('Mười');
  assert.ok(i1 >= 0 && i1 < i2 && i2 < i10, r.text);
  assert.match(r.text, /Một\ntiếp/);
  assert.match(r.text, /Ghi chú/);
  assert.doesNotMatch(r.text, /KHÔNG LẤY/);
});

test('XLSX: chuỗi dùng chung, ô inline, số, công thức chuỗi, nhiều sheet; bỏ phiên âm', async () => {
  const r = await extractBuffer(xlsxMau(), 'xlsx');
  assert.equal(r.loi, null);
  assert.match(r.text, /Môn\tĐiểm/);
  assert.match(r.text, /Giải tích\t8\.5\tcông thức/);
  assert.match(r.text, /An&Bình/);
  assert.doesNotMatch(r.text, /PHIÊN/);
});

test('PDF: lấy chữ trang', async () => {
  const r = await extractBuffer(pdfMau(), 'pdf');
  assert.equal(r.loi, null);
  assert.match(r.text, /Hello PDF world/);
});

test('tệp hỏng → lỗi có mã, không ném', async () => {
  assert.equal((await extractBuffer(Buffer.from('không phải zip'), 'docx')).loi, 'docx_hong');
  assert.equal((await extractBuffer(zip({ 'a.xml': '<x/>' }), 'pptx')).loi, 'pptx_hong');
  assert.equal((await extractBuffer(Buffer.from('rác rác'), 'pdf')).loi, 'pdf_hong');
  assert.equal((await extractBuffer(Buffer.from('x'), 'doc')).loi, 'khong_ho_tro');
});

test('extractFile: đọc từ đĩa, trần cỡ, tệp không có', async () => {
  const f = join(DIR, 'mau.docx'); writeFileSync(f, docxMau('Tệp trên đĩa'));
  assert.match((await extractFile(f)).text, /Tệp trên đĩa/);
  assert.equal((await extractFile(f, { maxBytes: 10 })).loi, 'qua_lon');
  assert.equal((await extractFile(join(DIR, 'khong-co.pdf'))).loi, 'khong_doc_duoc');
  assert.equal((await extractFile(join(DIR, 'a.exe'))).loi, 'khong_ho_tro');
});
