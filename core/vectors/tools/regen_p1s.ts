// Vá bộ ví dụ ví / tick theo đáp án chủ (P1.S nhóm 1, 22/11/2026): tính lại `out` + `state_out` của ĐÚNG các dòng
// liệt kê trong `REGEN` bằng lõi TS đã sửa, ghi trường `p1s` (câu số, lý do). Chạy trong core/:
//   node vectors/tools/regen_p1s.ts --check   → in các dòng lệch (không ghi), để đối chiếu với REGEN
//   node vectors/tools/regen_p1s.ts           → ghi; in từng thay đổi cũ → mới để người duyệt soát
// Đi tắt (giới hạn): giá trị mới do CHÍNH lõi mới tính, không do bản cũ — nên dòng vá chỉ còn kiểm "không đổi ngoài ý
// muốn" (hồi quy), không kiểm độc lập. Bù lại: người duyệt soát từng thay đổi in ra (đã soát 22/11, ghi trong
// KHAC-BIET.md mục P1.S). Dòng không thuộc REGEN mà lệch → tool dừng, không ghi gì.
import { readFileSync, writeFileSync } from 'node:fs';
import * as W from '../../src/wallet/wallet.vec.test-util.ts';
import * as T from '../../src/tick/tick.vec.test-util.ts';

const C6 = 'câu 6: giải trí / thưởng phiên chốt sớm qua 00:00 ghi sổ về ngày cũ (23:59:59)';
const C29 = 'câu 29: bỏ DAY_RULE_FROM (2026-11-04)';
const C30 = "câu 30: start_focus chỉ nhận số (bản cũ nhận chuỗi '30')";
const C7 = 'câu 7: merge_phone cắt đầu trừ tổng, kiểm hợp lệ rồi mới phone_seen, kẹp tổng 5–480';

/** Dòng (đếm từ 1) → lý do. Điền sau khi chạy --check và soát từng dòng. */
// Soát 22/11: 184/330/332/334 = chốt sớm cùng ngày, dòng thưởng ghi lúc `at` thay vì `now` (cùng gốc câu 6);
// 433 = phiên 03/11 nay bị chốt (câu 29); merge_phone: tổng giảm đúng số phút cắt đầu, phiên bị bỏ không vào phone_seen.
const REGEN: Record<string, Record<number, string>> = {
  'wallet.jsonl': {
    88: C30,
    184: C6,
    330: C6,
    332: C6,
    334: C6,
    419: C6,
    420: C6,
    421: C6,
    423: C6,
    425: C6,
    426: C6,
    427: C6,
    429: C6,
    433: C29,
    434: C6,
    436: C6,
    516: C7,
    518: C7,
    520: C7,
    524: C7,
    529: C7,
    530: C7,
    538: C7,
    539: C7,
    540: C7,
    541: C7,
    542: C7,
    543: C7,
  },
  'tick.jsonl': {
    31: C6,
    32: C6,
    36: C6,
  },
};

function py(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(py).join(', ') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ': ' + py(o[k])).join(', ') + '}';
}

/** Các đường dẫn lá khác nhau giữa a và b (để in gọn). */
function diff(a: unknown, b: unknown, p = ''): string[] {
  if (py(a) === py(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...ks].flatMap((k) => diff((a as never)[k], (b as never)[k], p ? `${p}.${k}` : k));
  }
  return [`${p}: ${a === undefined ? '∅' : py(a)} → ${b === undefined ? '∅' : py(b)}`];
}

const check = process.argv.includes('--check');
const files = [
  { name: 'wallet.jsonl', compute: (r: unknown) => W.compute(r as W.Row) },
  { name: 'tick.jsonl', compute: (r: unknown) => T.compute(r as T.Row) },
];
for (const f of files) {
  const url = new URL(`../${f.name}`, import.meta.url);
  const lines = readFileSync(url, 'utf8').split('\n');
  const want = REGEN[f.name] ?? {};
  const bad: number[] = [];
  let n = 0;
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const r = JSON.parse(l) as Record<string, unknown>;
    if (r.fn === 'plan') return;
    const got = f.compute(r);
    const d = [...diff(r.out, got.out, 'out'), ...diff(r.state_out, got.state_out, 'state_out')];
    const why = want[i + 1];
    if (d.length === 0 && (why === undefined || r.p1s === why)) return;
    if (why === undefined) {
      bad.push(i + 1);
      if (check) console.log(`${f.name}:${i + 1} ${String(r.fn)} (${String(r.note)})\n  ${d.join('\n  ')}`);
      return;
    }
    if (check) return;
    console.log(`${f.name}:${i + 1} ${String(r.fn)} (${String(r.note)}) [${why}]\n  ${d.join('\n  ')}`);
    r.out = got.out;
    r.state_out = got.state_out;
    r.p1s = why;
    lines[i] = py(r);
    n++;
  });
  if (bad.length && !check) throw new Error(`${f.name}: dòng lệch ngoài REGEN: ${bad.join(', ')} — không ghi`);
  if (!check) writeFileSync(url, lines.join('\n'));
  console.log(`${f.name}: ${check ? `lệch ngoài REGEN ${bad.length} dòng` : `vá ${n} dòng`}`);
}
