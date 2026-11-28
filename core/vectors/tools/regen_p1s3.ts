// Vá bộ ví dụ theo đáp án chủ — P1.S NHÓM 3 (22/11/2026, QUESTIONS 56, 57). Chạy trong core/:
//   node vectors/tools/regen_p1s3.ts nap      → câu 56 (= 35 c)
//   node vectors/tools/regen_p1s3.ts colors   → câu 57 (= 9)
//   (không tham số = cả hai). Thêm --check: chỉ in, không ghi.
// Thứ tự khi sinh lại từ đầu: gen_vectors.py → patch_p1s.mjs → regen_p1s.ts → regen_p1s2.ts → regen_p1s3.ts.
//
// Câu 56 (c) THEO BẢN CŨ: khung ngủ trưa người dùng đã chọn được tôn trọng cả khi hôm đó không còn buổi chen.
//   Các dòng nap.jsonl nhóm 2 đã vá theo lõi cũ (giữ kết quả bản cũ ở `p1s_old`) nay TRỞ VỀ đúng kết quả bản cũ:
//   `out` ← `p1s_old` SAU KHI kiểm lõi đã sửa tính ra đúng giá trị đó (đối chiếu độc lập với bản cũ thật,
//   sinh 22/11 08:43), bỏ `p1s_old`, ghi `p1s` mới. Dòng đã vá (không còn p1s_old, out = lõi) thì bỏ qua.
// Câu 57 (= 9): mục lịch loại `Activity` chỉ tô xanh biển khi có cờ `registered: true`. Mọi mục `Activity` trong
//   colors.jsonl (dữ liệu bản cũ không có cờ) được thêm `registered: true`; `out` tính lại bằng lõi và PHẢI không đổi
//   (dòng nào đổi thì dừng, không ghi). Ghi `p1s` (nối sau lý do cũ nếu có).
import { readFileSync, writeFileSync } from 'node:fs';
import { OLD_CFG } from '../../src/time/oldcfg.test-util.ts';
import { colorNow } from '../../src/colors/colors.ts';
import { napOptions, napSpans, napWindow, wakeMin } from '../../src/nap/nap.ts';

const C56 = 'câu 56 = 35 (c): theo bản cũ (chủ chốt 22/11) — khung đã chọn được tôn trọng cả khi không còn buổi chen; out = kết quả bản cũ';
const C57 = 'câu 57: Activity chỉ tô xanh biển khi registered: true — thêm cờ vào đầu vào, kết quả không đổi';
/** Dòng nap.jsonl (đếm từ 1) của câu 35 (c) — đúng như KHAC-BIET nhóm 2. */
const NAP_LINES = [354, 355, 356, 358, 359, 360];

type R = Record<string, any>;
const plain = (x: unknown): unknown => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
function py(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(py).join(', ') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ': ' + py(o[k])).join(', ') + '}';
}
const addWhy = (r: R, why: string) => {
  r.p1s = typeof r.p1s === 'string' && r.p1s !== '' ? (r.p1s.includes(why) ? r.p1s : `${r.p1s}; ${why}`) : why;
};

function napOut(r: R): unknown {
  const st = r.state_in;
  const x = { today: r.in.today, events: r.in.evs ?? [], camp: r.in.camp ?? st.camp, choice: st.choice, wake: st.wake };
  if (r.fn === 'options') return plain(napOptions(x));
  if (r.fn === 'window') return plain(napWindow(x));
  if (r.fn === 'spans') return plain(napSpans(x, r.in.base ?? null));
  if (r.fn === 'wake_min') return plain(wakeMin(x));
  throw new Error(`nap: hàm lạ ${r.fn}`);
}

const check = process.argv.includes('--check');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const want = (n: string) => only.length === 0 || only.includes(n);

function edit(name: string, fn: (r: R, line: number) => boolean) {
  const url = new URL(`../${name}`, import.meta.url);
  const lines = readFileSync(url, 'utf8').split('\n');
  let n = 0;
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const r = JSON.parse(l) as R;
    if (fn(r, i + 1)) {
      lines[i] = py(r);
      n++;
    }
  });
  if (!check) writeFileSync(url, lines.join('\n'));
  console.log(`${name}: ${check ? 'sẽ vá' : 'vá'} ${n} dòng`);
}

if (want('nap')) {
  edit('nap.jsonl', (r, line) => {
    if (!NAP_LINES.includes(line)) return false;
    const got = napOut(r);
    if (r.p1s_old === undefined) {
      if (py(got) !== py(r.out)) throw new Error(`nap.jsonl:${line}: không có p1s_old mà lõi ra ${py(got)} ≠ out ${py(r.out)}`);
      return false; // đã vá
    }
    if (py(got) !== py(r.p1s_old)) throw new Error(`nap.jsonl:${line}: lõi ra ${py(got)} ≠ bản cũ ${py(r.p1s_old)} — không ghi`);
    console.log(`nap.jsonl:${line} ${r.fn}: ${py(r.out)} → ${py(r.p1s_old)}`);
    r.out = r.p1s_old;
    delete r.p1s_old;
    r.p1s = C56; // lý do nhóm 2 (giữ giả định) đã hết hiệu lực
    return true;
  });
}

if (want('colors')) {
  edit('colors.jsonl', (r, line) => {
    const acts = (r.in.events as R[]).filter((e) => e.kind === 'Activity' && e.registered !== true);
    if (acts.length === 0) return false;
    for (const e of acts) e.registered = true;
    const i = r.in;
    const got = plain(colorNow(new Date(r.now), {
      events: i.events, napFree: i.nap_free, prep: i.prep, sleepUntil: i.sleep_until,
      walk: i.walk, walkActive: i.walk_active, camp: i.camp, quiet: OLD_CFG,
    }));
    if (py(got) !== py(r.out)) throw new Error(`colors.jsonl:${line}: thêm cờ làm đổi kết quả ${py(r.out)} → ${py(got)} — không ghi`);
    addWhy(r, C57);
    return true;
  });
}
