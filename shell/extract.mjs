// Đọc chữ trong tệp thay Tika: TXT/MD/CSV, DOCX/PPTX/XLSX (fflate + regex trên XML), PDF (pdfjs-dist legacy, chỉ getTextContent, không canvas). Chỉ đọc, không mạng.
// Trả { text, loai, loi }, không ném. Đi tắt: XML đọc bằng regex (không chữ trong hình, biểu đồ, SmartArt, VML; ô số XLSX lấy giá trị thô);
// PDF quét không lớp chữ ra rỗng (không OCR). Làm lại bằng bộ phân tích thật khi đối chiếu Tika lệch nhiều.
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';

export const LOAI = { '.txt': 'txt', '.md': 'txt', '.csv': 'txt', '.docx': 'docx', '.pptx': 'pptx', '.xlsx': 'xlsx', '.pdf': 'pdf' };
export const MAX_BYTES = 30 * 1024 * 1024;          // trần cỡ tệp vào
const MAX_UNZIPPED = 300 * 1024 * 1024;              // trần tổng XML giải nén (chống bom zip)

export function loaiCua(path) { return LOAI[extname(String(path)).toLowerCase()] ?? null; }

export function decodeText(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder('utf-8').decode(b); // byte sai UTF-8 → U+FFFD, không ném
}

export function decodeXml(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
  });
}

// Lấy chữ trong các thẻ chữ <p:t> (p = w | a | không tiền tố); xuống dòng ở cuối đoạn, tab/ngắt dòng theo thẻ.
function xmlText(xml, ns) {
  const pre = ns ? `${ns}:` : '';
  const re = new RegExp(`<${pre}t(?:\\s[^>]*)?>([\\s\\S]*?)</${pre}t>|<${pre}t(?:\\s[^>]*)?/>|</${pre}p>|<${pre}(tab|br|cr)\\b[^>]*>`, 'g'); // <a:br> của pptx không tự đóng
  let out = '';
  for (const m of xml.matchAll(re)) {
    if (m[1] !== undefined) out += decodeXml(m[1]);
    else if (m[2] === 'tab') out += '\t';
    else if (m[2]) out += '\n';
    else if (m[0].startsWith('</')) out += '\n';
  }
  return out;
}

const soThuTu = name => Number((name.match(/(\d+)\.xml$/) || [])[1] ?? 0);
const theoSo = (a, b) => soThuTu(a) - soThuTu(b) || a.localeCompare(b);

function moZip(buf, want) {
  let total = 0;
  const files = unzipSync(buf, {
    filter: f => {
      if (!want(f.name)) return false;
      total += f.originalSize;
      if (total > MAX_UNZIPPED) throw Object.assign(new Error('bom zip'), { ma: 'zip_qua_lon' });
      return true;
    },
  });
  const xml = {};
  for (const [k, v] of Object.entries(files)) xml[k] = strFromU8(v);
  return xml;
}

export function docxText(buf) {
  const xml = moZip(buf, n => /^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(n));
  if (!xml['word/document.xml']) throw Object.assign(new Error('thieu word/document.xml'), { ma: 'docx_hong' });
  const phu = Object.keys(xml).filter(k => k !== 'word/document.xml').sort(theoSo);
  return [xml['word/document.xml'], ...phu.map(k => xml[k])].map(x => xmlText(x, 'w')).join('\n');
}

export function pptxText(buf) {
  const xml = moZip(buf, n => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(n));
  const slides = Object.keys(xml).filter(k => k.startsWith('ppt/slides/')).sort(theoSo);
  if (!slides.length) throw Object.assign(new Error('khong co slide'), { ma: 'pptx_hong' });
  const notes = Object.keys(xml).filter(k => k.startsWith('ppt/notesSlides/')).sort(theoSo);
  return [...slides, ...notes].map(k => xmlText(xml[k], 'a')).join('\n');
}

export function xlsxText(buf) {
  const xml = moZip(buf, n => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [];
  for (const m of (xml['xl/sharedStrings.xml'] ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    // Bỏ phần phiên âm <rPh> (chữ Nhật) để không lặp chữ.
    shared.push(xmlText(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), ''));
  }
  const sheets = Object.keys(xml).filter(k => k.startsWith('xl/worksheets/')).sort(theoSo);
  if (!sheets.length) throw Object.assign(new Error('khong co sheet'), { ma: 'xlsx_hong' });
  const out = [];
  for (const k of sheets) {
    for (const row of xml[k].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const t = (c[1].match(/\st="([^"]*)"/) || [])[1];
        const body = c[2] ?? '';
        let v = '';
        if (t === 'inlineStr') v = xmlText(body.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), '');
        else {
          const raw = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
          if (raw === undefined) continue;
          v = t === 's' ? (shared[Number(raw)] ?? '') : decodeXml(raw);
        }
        if (v !== '') cells.push(v);
      }
      if (cells.length) out.push(cells.join('\t'));
    }
    out.push('');
  }
  return out.join('\n');
}

let pdfjs = null;
async function napPdfjs() {
  if (pdfjs) return pdfjs;
  // pdfjs in cảnh báo "không nạp được @napi-rs/canvas / DOMMatrix" lúc import (ta cố ý không cài canvas — chỉ đọc chữ).
  // Đi tắt: tạm tắt console.log/warn trong lúc import để nhật ký không bẩn; nếu pdfjs đổi cách báo thì cảnh báo hiện lại, vô hại.
  const { log, warn } = console;
  console.log = console.warn = () => {};
  try { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); } finally { console.log = log; console.warn = warn; }
  return pdfjs;
}

export async function pdfText(buf) {
  const { getDocument } = await napPdfjs();
  const task = getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false, disableFontFace: true,
    useSystemFonts: false, stopAtErrors: false });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let s = '';
      for (const it of tc.items) { if ('str' in it) s += it.str + (it.hasEOL ? '\n' : ''); }
      pages.push(s);
      page.cleanup();
    }
    return pages.join('\n');
  } catch (e) {
    if (e?.name === 'PasswordException') throw Object.assign(new Error('pdf co mat khau'), { ma: 'pdf_mat_khau' });
    throw Object.assign(new Error(String(e?.message || e)), { ma: 'pdf_hong' });
  } finally {
    await task.destroy().catch(() => {});
  }
}

export async function extractBuffer(buf, loai) {
  try {
    switch (loai) {
      case 'txt': return { text: decodeText(buf), loai, loi: null };
      case 'docx': return { text: docxText(new Uint8Array(buf)), loai, loi: null };
      case 'pptx': return { text: pptxText(new Uint8Array(buf)), loai, loi: null };
      case 'xlsx': return { text: xlsxText(new Uint8Array(buf)), loai, loi: null };
      case 'pdf': return { text: await pdfText(buf), loai, loi: null };
      default: return { text: '', loai: loai ?? null, loi: 'khong_ho_tro' };
    }
  } catch (e) {
    const ma = e?.ma ?? (/zip|invalid|unexpected|end of/i.test(String(e?.message)) ? `${loai}_hong` : 'loi_khac');
    return { text: '', loai, loi: ma };
  }
}

export async function extractFile(path, { maxBytes = MAX_BYTES } = {}) {
  const loai = loaiCua(path);
  if (!loai) return { text: '', loai: null, loi: 'khong_ho_tro' };
  let st;
  try { st = await stat(path); } catch { return { text: '', loai, loi: 'khong_doc_duoc' }; }
  if (!st.isFile()) return { text: '', loai, loi: 'khong_phai_tep' };
  if (st.size > maxBytes) return { text: '', loai, loi: 'qua_lon' };
  let buf;
  try { buf = await readFile(path); } catch { return { text: '', loai, loi: 'khong_doc_duoc' }; }
  return extractBuffer(buf, loai);
}
