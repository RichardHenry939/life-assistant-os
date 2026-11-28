// Đối chiếu cây với `vectors/tree.jsonl` (treeCalc nhánh mặc định); mọi dòng đều được kiểm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type TreeLayers, treeCalc, treeFate } from './tree.ts';

interface Row {
  fn: string;
  in: { today: string; nowMs: number; L: TreeLayers; camp: boolean };
  out: unknown;
  note: string;
}

const rows: Row[] = readFileSync(new URL('../../vectors/tree.jsonl', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Row);

test('tree.jsonl: khớp 100% bộ ví dụ bản cũ', () => {
  const fails: string[] = [];
  for (const [n, r] of rows.entries()) {
    try {
      if (r.fn !== 'treeCalc') throw new Error(`hàm lạ trong tree.jsonl: ${r.fn}`);
      const i = r.in;
      assert.deepEqual(JSON.parse(JSON.stringify(treeCalc(i.today, i.nowMs, i.L, i.camp))), r.out);
    } catch (e) {
      const m = e instanceof Error ? e.message.split('\n').slice(0, 20).join('\n') : String(e);
      fails.push(`dòng ${n + 1} ${r.fn} (${r.note}):\n${m}`);
    }
  }
  console.log(`tree.jsonl: khớp ${rows.length - fails.length}/${rows.length} dòng`);
  assert.equal(rows.length, 54, 'số dòng tree.jsonl đổi — sinh lại bộ ví dụ thì sửa số này');
  assert.equal(fails.length, 0, `${fails.length} dòng lệch:\n${fails.slice(0, 6).join('\n\n')}`);
});

// Luật héo không có trong bản cũ nên không có ví dụ; ngày mẫu tự bịa.
test('tree: số phận cây theo Q5', () => {
  const D = '2030-01-07';
  const d0 = Date.parse(`${D}T00:00:00+07:00`);
  const at = (h: number) => d0 + h * 3600000;
  const empty: TreeLayers = { cls: [], red: [], nap: [], fz: [], life: [] };
  assert.equal(treeFate(treeCalc(D, at(22), empty, false)), 'wilted', '0 phút tập trung');
  assert.equal(treeFate(treeCalc(D, at(10), empty, false)), 'growing', 'chưa hết ngày');
  assert.equal(treeFate(treeCalc(D, at(22), { ...empty, fz: [[at(6), at(9)]] }, false)), 'bloom', '180 phút từ giờ dậy');
  assert.equal(treeFate(treeCalc(D, at(22), { ...empty, fz: [[at(20), at(21)]] }, false)), 'alive', 'có tập trung, chưa ra hoa');
  assert.equal(treeFate(treeCalc(D, at(22), { ...empty, noGray: true }, false)), 'alive', 'ngày bỏ giờ xám không héo');
  assert.equal(treeFate(treeCalc(D, at(22), { ...empty, fz: [[at(6), at(6) + 60000]] }, false)), 'wilted', 'p cuối ngày = −1');
});
