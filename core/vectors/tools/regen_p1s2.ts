// Vá bộ ví dụ theo đáp án chủ — P1.S NHÓM 2 (22/11/2026). Cùng cách với `regen_p1s.ts` (nhóm 1): tính lại `out`
// (+ `state_out` với ví / tick) của ĐÚNG các dòng liệt kê trong `REGEN` bằng lõi TS đã sửa, ghi trường `p1s`.
// Riêng nudge (câu 45): `out` cũ (chữ bản cũ) được GIỮ trong trường `p1s_old`; nudge.test.ts dựng lại chữ đó từ dữ
// liệu mới bằng một vỏ mẫu → vẫn đối chiếu độc lập với bản cũ.
// Chạy trong core/:
//   node vectors/tools/regen_p1s2.ts --check   → in các dòng lệch ngoài REGEN (không ghi)
//   node vectors/tools/regen_p1s2.ts           → ghi; in từng thay đổi cũ → mới để người duyệt soát
// Đi tắt (giới hạn): giá trị mới do CHÍNH lõi mới tính (trừ nudge có p1s_old) — dòng vá chỉ còn chống hồi quy.
// Bù lại: người duyệt soát từng thay đổi in ra (ghi trong KHAC-BIET.md mục P1.S nhóm 2).
import { readFileSync, writeFileSync } from 'node:fs';
import * as T from '../../src/tick/tick.vec.test-util.ts';
import * as W from '../../src/wallet/wallet.vec.test-util.ts';
import { OLD_CFG } from '../../src/time/oldcfg.test-util.ts';
import { colorNow } from '../../src/colors/colors.ts';
import { isOnline, offlineClasses, prepSpans } from '../../src/late/late.ts';
import { decide, inClass, quietNow } from '../../src/nudge/nudge.ts';
import { canWake, napOptions, napSpans, napWindow, wakeMin } from '../../src/nap/nap.ts';

const C8 = 'câu 8 = 41: vào giờ ngủ (vàng) giải trí kết thúc, chỉ trừ phút đã dùng (bản cũ: giải trí chạy tiếp)';
const C9 = 'câu 9: ngoại khoá đã đăng ký tô xanh biển như buổi học (bản cũ: trắng)';
const C12 = 'câu 12: các đoạn tím chồng nhau gộp thành một (bản cũ: hai đoạn chồng)';
const C45 = 'câu 45: lõi trả dữ liệu, vỏ ghép chữ (chữ bản cũ giữ ở p1s_old)';
const C35B = 'câu 35 (b): lõi giữ giả định "lấn = hợp các buổi < 15 phút" (chủ chốt giữ); bản cũ khác, kết quả cũ ở p1s_old';
const C35C = 'câu 35 (c): lõi giữ giả định "khung đã chọn chỉ áp khi có buổi chen" (chủ chốt giữ); bản cũ áp cả khi không chen, kết quả cũ ở p1s_old';
const C35D = 'câu 35 (d): lõi giữ giả định "base: bỏ phần 13–15 rồi thêm khung thật" (chủ chốt giữ); bản cũ khác, kết quả cũ ở p1s_old';

/** Dòng (đếm từ 1) → lý do. Điền sau khi chạy --check và soát từng dòng. */
// Soát 22/11 (.tmp/p1s2-check.txt): colors 6/97 trắng → xanh biển; 79 (ngủ bù) và 98 (ngủ trưa) vàng → xanh biển
// (xanh biển thắng vàng, như buổi học); 112 hai mục chồng giờ, mục ngoại khoá đứng trước trong danh sách nên thắng
// mô tả. late 56/82: hai đoạn tím chồng → một đoạn tới giờ vào buổi sau. nudge: 10 dòng decide có tin.
// tick 5: giữ phiên + giải trí lúc vàng → chốt phiên giữ, giải trí kết thúc (trừ 5 phút); tick 6: chỉ giải trí → kết thúc.
// wallet.jsonl không đổi (câu 39 chỉ chuyển chỗ hàm).
const REGEN: Record<string, Record<number, string>> = {
  'colors.jsonl': { 6: C9, 79: C9, 97: C9, 98: C9, 112: C9 },
  'late.jsonl': { 56: C12, 82: C12 },
  'nudge.jsonl': Object.fromEntries([74, 75, 77, 78, 85, 88, 89, 93, 94, 95].map((n) => [n, C45])),
  'tick.jsonl': { 5: C8, 6: C8 },
  'wallet.jsonl': {},
  // Câu 35: 28 dòng mới (341–368) do gen_nap.py sinh từ bản cũ 22/11 08:43. 13 dòng khớp lõi (đối chiếu thật:
  // (a) hoà lấy khung sớm, (b) nhánh lấn KHÔNG chồng giờ ăn, (d) base kề nhau / có chen mà base không có 13–15).
  // 15 dòng bản cũ khác giả định của lõi → vá theo lõi, giữ kết quả cũ ở p1s_old (QUESTIONS lượt P1.S nhóm 2).
  'nap.jsonl': {
    ...Object.fromEntries([345, 346, 347, 348].map((n) => [n, C35B])),
    // 354–360: câu 56 (chủ chốt 22/11) đổi (c) THEO BẢN CŨ → lõi nay ra đúng bản cũ, dòng không còn lệch;
    // regen_p1s3.ts trả `out` về giá trị bản cũ và bỏ `p1s_old`. Giữ khoá ở đây để chuỗi sinh lại vẫn chạy.
    ...Object.fromEntries([354, 355, 356, 358, 359, 360].map((n) => [n, C35C])),
    ...Object.fromEntries([361, 363, 364, 365, 368].map((n) => [n, C35D])),
  },
};

function nap(r: R): { out: unknown } {
  if (r.fn === 'can_wake') return { out: plain(canWake(r.in.hm, r.in.nap_free ?? [], r.in.earliest ?? null)) };
  const st = r.state_in;
  const x = { today: r.in.today, events: r.in.evs ?? [], camp: r.in.camp ?? st.camp, choice: st.choice, wake: st.wake };
  if (r.fn === 'options') return { out: plain(napOptions(x)) };
  if (r.fn === 'window') return { out: plain(napWindow(x)) };
  if (r.fn === 'spans') return { out: plain(napSpans(x, r.in.base ?? null)) };
  if (r.fn === 'wake_min') return { out: plain(wakeMin(x)) };
  throw new Error(`nap: hàm lạ ${r.fn}`);
}

function py(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(py).join(', ') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ': ' + py(o[k])).join(', ') + '}';
}

function diff(a: unknown, b: unknown, p = ''): string[] {
  if (py(a) === py(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...ks].flatMap((k) => diff((a as never)[k], (b as never)[k], p ? `${p}.${k}` : k));
  }
  return [`${p}: ${a === undefined ? '∅' : py(a)} → ${b === undefined ? '∅' : py(b)}`];
}

const plain = (x: unknown): unknown => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
type R = Record<string, any>;
const at = (s: string | null) => (s ? new Date(s) : null);

function colors(r: R): { out: unknown } {
  const i = r.in;
  const got = colorNow(new Date(r.now), {
    events: i.events, napFree: i.nap_free, prep: i.prep, sleepUntil: i.sleep_until,
    walk: i.walk, walkActive: i.walk_active, camp: i.camp, quiet: OLD_CFG,
  });
  return { out: plain(got) };
}

function late(r: R): { out: unknown } {
  const i = r.in;
  if (r.fn === 'online') return { out: plain(isOnline(i.c ?? {})) };
  if (r.fn === 'offline_classes') return { out: plain(offlineClasses(i.day, i.events ?? [])) };
  if (r.fn === 'prep_spans') return { out: plain(prepSpans(i.day, i.events ?? [], OLD_CFG)) };
  throw new Error(`late: hàm lạ ${r.fn}`);
}

function nudge(r: R): { out: unknown } {
  const i = r.in;
  const now = new Date(r.now);
  if (r.fn === '_quiet') return { out: plain(quietNow(now, i.busy, i.in_cls, at(i.last))) };
  if (r.fn === 'in_class') return { out: plain(inClass(i.classes, now)) };
  if (r.fn === 'decide') return { out: plain(decide(now, i.day, i.focus_min, i.busy, i.in_class, at(i.last), OLD_CFG)) };
  throw new Error(`nudge: hàm lạ ${r.fn}`);
}

const check = process.argv.includes('--check');
const files: { name: string; compute: (r: R) => { out: unknown; state_out?: unknown }; keepOld?: boolean }[] = [
  { name: 'colors.jsonl', compute: colors },
  { name: 'late.jsonl', compute: late },
  { name: 'nudge.jsonl', compute: nudge, keepOld: true },
  { name: 'tick.jsonl', compute: (r) => T.compute(r as T.Row) },
  { name: 'wallet.jsonl', compute: (r) => W.compute(r as W.Row) },
  { name: 'nap.jsonl', compute: nap, keepOld: true },
];
for (const f of files) {
  const url = new URL(`../${f.name}`, import.meta.url);
  const lines = readFileSync(url, 'utf8').split('\n');
  const want = REGEN[f.name] ?? {};
  const bad: number[] = [];
  let n = 0;
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const r = JSON.parse(l) as R;
    if (r.fn === 'plan') return;
    const got = f.compute(r);
    const d = [...diff(r.out, got.out, 'out'), ...('state_out' in got ? diff(r.state_out, got.state_out, 'state_out') : [])];
    const why = want[i + 1];
    if (d.length === 0) return; // đã vá (hoặc không đổi)
    if (why === undefined) {
      bad.push(i + 1);
      if (check) console.log(`${f.name}:${i + 1} ${String(r.fn)} (${String(r.note)})\n  ${d.join('\n  ')}`);
      return;
    }
    if (check) return;
    console.log(`${f.name}:${i + 1} ${String(r.fn)} (${String(r.note)}) [${why}]\n  ${d.join('\n  ')}`);
    if (f.keepOld && r.p1s_old === undefined) r.p1s_old = r.out;
    r.out = got.out;
    if ('state_out' in got) r.state_out = got.state_out;
    // Dòng đã có p1s của nhóm 1 thì nối thêm lý do nhóm 2.
    r.p1s = typeof r.p1s === 'string' && !r.p1s.includes(why) ? `${r.p1s}; ${why}` : why;
    lines[i] = py(r);
    n++;
  });
  if (bad.length && !check) throw new Error(`${f.name}: dòng lệch ngoài REGEN: ${bad.join(', ')} — không ghi`);
  if (!check) writeFileSync(url, lines.join('\n'));
  console.log(`${f.name}: ${check ? `lệch ngoài REGEN ${bad.length} dòng` : `vá ${n} dòng`}`);
}
