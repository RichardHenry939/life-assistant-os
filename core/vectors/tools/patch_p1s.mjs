// Tệp vá bộ ví dụ theo đáp án của chủ (phiếu P1.S, 22/11/2026). Chạy: `node vectors/tools/patch_p1s.mjs` trong core/.
// Không cần Python bản cũ: mỗi vá ghi rõ dòng, hàm, giá trị CŨ (bản cũ sinh) và giá trị MỚI (tính tay theo đáp án,
// đối chiếu lõi TS sau khi sửa). Vá chạy lại được: dòng đã mang giá trị mới thì bỏ qua; dòng không khớp CŨ lẫn MỚI thì dừng.
// Dòng đã vá được thêm trường `p1s` = "câu N: lý do" để để vết. Các dòng khác giữ nguyên từng byte.
// Đi tắt: giá trị MỚI không do bản cũ sinh (bản cũ ném lỗi / làm khác) — đúng tinh thần "sửa bản cũ sai"; nếu sau này
// sinh lại bằng gen_vectors.py thì phải chạy lại tệp này ngay sau đó.
import { readFileSync, writeFileSync } from 'node:fs';
import { PATCHES } from './p1s_patches.mjs';

const here = new URL('../', import.meta.url);

/** Ghi JSON kiểu `json.dumps(sort_keys=True, ensure_ascii=False)` của Python (", " và ": "). */
function py(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(py).join(', ') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ': ' + py(v[k])).join(', ') + '}';
}

const getAt = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
function setAt(o, path, val) {
  const ks = path.split('.');
  const last = ks.pop();
  const t = ks.reduce((x, k) => x[k], o);
  if (val === undefined) delete t[last];
  else t[last] = val;
}
const same = (a, b) => py(a) === py(b);

const byFile = new Map();
for (const p of PATCHES) {
  if (!byFile.has(p.file)) byFile.set(p.file, []);
  byFile.get(p.file).push(p);
}

let changed = 0;
let skipped = 0;
for (const [file, ps] of byFile) {
  const url = new URL(file, here);
  const lines = readFileSync(url, 'utf8').split('\n');
  for (const p of ps) {
    const i = p.line - 1;
    const row = JSON.parse(lines[i]);
    if (row.fn !== p.fn || (p.note !== undefined && row.note !== p.note)) {
      throw new Error(`${file}:${p.line}: không đúng dòng (fn=${row.fn}, note=${row.note})`);
    }
    const edits = p.edits;
    const isNew = edits.every((e) => same(getAt(row, e.path), e.new)) && row.p1s === p.why;
    if (isNew) {
      skipped++;
      continue;
    }
    for (const e of edits) {
      const cur = getAt(row, e.path);
      if (!same(cur, e.old) && !same(cur, e.new)) {
        throw new Error(`${file}:${p.line} ${e.path}: giá trị lạ ${py(cur)} (chờ ${py(e.old)})`);
      }
      setAt(row, e.path, e.new);
    }
    row.p1s = p.why;
    lines[i] = py(row);
    changed++;
  }
  writeFileSync(url, lines.join('\n'));
}
console.log(`patch_p1s: vá ${changed} dòng, bỏ qua ${skipped} dòng đã vá, ${byFile.size} tệp`);
