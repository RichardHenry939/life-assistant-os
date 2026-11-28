import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phanNhom, tong, vietBaoCao, ghiMau, csvRows } from './so-sanh-m2a.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MB = 1048576;
// Dữ liệu tự bịa (luật 5): không phải tiến trình thật của máy.
const procs = [
  { i: 1, p: 0, n: 'explorer.exe', c: 'explorer', w: 50 * MB, v: 40 * MB },
  { i: 10, p: 1, n: 'conhost.exe', c: 'conhost --headless node D:\\Tools\\uc\\shell\\server.mjs', w: 2 * MB, v: 1 * MB },
  { i: 11, p: 10, n: 'node.exe', c: '"node.exe" "D:\\Tools\\uc\\shell\\server.mjs"', w: 60 * MB, v: 50 * MB },
  { i: 12, p: 11, n: 'powershell.exe', c: 'powershell -Command Get-CimInstance', w: 80 * MB, v: 70 * MB }, // bộ lấy mẫu
  { i: 20, p: 1, n: 'pythonw.exe', c: 'pythonw D:\\Tools\\university-copilot\\copilot_app.py', w: 90 * MB, v: 80 * MB },
  { i: 21, p: 20, n: 'node.exe', c: 'node cli.js', w: 100 * MB, v: 100 * MB },
  { i: 30, p: 2, n: 'vmmemWSL', c: null, w: 3000 * MB, v: 3500 * MB },
  { i: 40, p: 1, n: 'pythonw.exe', c: 'pythonw D:\\Tools\\agentchattr\\seat_keeper.py', w: 200 * MB, v: 200 * MB },
  { i: 50, p: 1, n: 'pythonw.exe', c: 'pythonw D:\\x\\speech_gate.py', w: 9 * MB, v: 250 * MB },
  { i: 60, p: 1, n: 'pythonw.exe', c: 'pythonw D:\\x\\gemini_gate.py', w: 8 * MB, v: 20 * MB },
  { i: 70, p: 1, n: 'LectureRecorderCompanion.exe', c: 'x', w: 24 * MB, v: 104 * MB },
  { i: 80, p: 1, n: 'node.exe', c: 'node D:\\Tools\\uc\\cloud\\agent.mjs', w: 28 * MB, v: 70 * MB },
  { i: 90, p: 1, n: 'pythonw.exe', c: 'pythonw D:\\x\\speech-gate\\gemini_gate.py', w: 8 * MB, v: 20 * MB },
  { i: 91, p: 1, n: 'bash.exe', c: 'bash -c "grep D:\\Tools\\agentchattr\\ speech_gate.py"', w: 5 * MB, v: 5 * MB },
  { i: 92, p: 40, n: 'cmd.exe', c: 'cmd /c x', w: 5 * MB, v: 5 * MB },
  // Nhân mô hình do server UC mới mở (con của node 11) và nhân của LM Studio (không có cờ uc2:).
  { i: 93, p: 11, n: 'llama-server.exe', c: 'llama-server.exe -m x.gguf --port 8421 --alias uc2:gia-1b', w: 900 * MB, v: 1000 * MB },
  { i: 94, p: 1, n: 'llama-server.exe', c: 'llama-server.exe -m y.gguf --port 41000', w: 900 * MB, v: 1000 * MB },
];

test('phân nhóm đúng, kéo theo cây con, loại bộ lấy mẫu', () => {
  const g = Object.fromEntries(phanNhom(procs, [12]).map(r => [r.pid, r.nhom]));
  assert.equal(g[11], 'uc_moi/server');
  assert.equal(g[10], 'uc_moi/server', 'conhost cha tính vào UC mới');
  assert.equal(g[12], undefined, 'powershell của bộ lấy mẫu bị loại');
  assert.equal(g[20], 'uc_cu/copilot');
  assert.equal(g[21], 'uc_cu/copilot', 'con của copilot_app');
  assert.equal(g[30], 'uc_cu/wsl_docker');
  assert.equal(g[40], 'uc_cu/agentchattr');
  assert.equal(g[50], 'uc_cu/speech_gate');
  assert.equal(g[60], 'uc_cu/gemini_gate');
  assert.equal(g[70], 'uc_cu/recorder');
  assert.equal(g[1], undefined);
  assert.equal(g[80], undefined, 'tác nhân tín hiệu cloud không thuộc server');
  assert.equal(g[90], 'uc_cu/gemini_gate', 'gemini_gate trong thư mục speech-gate');
  assert.equal(g[91], undefined, 'shell chỉ nhắc tên dịch vụ không bị tính');
  assert.equal(g[92], 'uc_cu/agentchattr', 'shell là con của dịch vụ vẫn tính');
  assert.equal(g[93], 'uc_moi/mo_hinh', 'nhân mô hình UC mới tách khỏi server');
  assert.equal(g[94], undefined, 'nhân của LM Studio không tính vào UC mới');
});

test('kết quả không chứa dòng lệnh / đường dẫn', () => {
  const s = JSON.stringify(phanNhom(procs, [12]));
  assert.ok(!/university-copilot|seat_keeper|tools/i.test(s), s);
});

test('tổng theo nhóm và báo cáo có cả hai nhóm', () => {
  const rows = phanNhom(procs, [12]);
  const t = tong(rows);
  assert.equal(t.uc_moi.mb, 1051);   // server 51 + nhân mô hình 1000
  assert.equal(t.uc_moi.n, 3);
  assert.equal(t['uc_moi/server'].mb, 51);
  assert.equal(t['uc_moi/mo_hinh'].mb, 1000);
  assert.equal(t['uc_cu/copilot'].mb, 180);
  const md = vietBaoCao({ gio: '2026-01-01 00:00:00', rows, ucCu: 200, ucMoi: 200 });
  assert.match(md, /\| \*\*uc_cu\*\* \|/);
  assert.match(md, /\| \*\*uc_moi\*\* \| 3 \| \*\*1051\*\* \|/);
  assert.match(md, /uc_moi\/mo_hinh/);
});

test('ghiMau (bất đồng bộ): tạo CSV có tiêu đề, nối dòng, báo cáo tính cả mẫu cũ và chèn phụ lục có sẵn', async () => {
  const dir = mkdtempSync(join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '.tmp'), 'ghimau-'));
  const csvFile = join(dir, 'ram.csv'), mdFile = join(dir, 'bc.md'), pl = join(dir, 'pl.md');
  writeFileSync(pl, 'PHU LUC TIKA', 'utf8');
  const rows = [{ nhom: 'uc_moi/server', ten: 'node.exe', pid: 1, mb: 50, mb_ws: 60 }];
  await ghiMau({ gio: 'g1', rows, ucCu: 200, ucMoi: 200, csvFile, mdFile, phuLucFiles: [pl, join(dir, 'khong-co.md')] });
  await ghiMau({ gio: 'g2', rows: [{ ...rows[0], mb: 70 }], ucCu: 200, ucMoi: 200, csvFile, mdFile, phuLucFiles: [pl] });
  const text = readFileSync(csvFile, 'utf8');
  assert.equal(text.split('\n')[0], 'gio,nhom,ten,pid,mb,mb_ws');
  assert.deepEqual(csvRows(text).map(r => [r.gio, r.mb]), [['g1', 50], ['g2', 70]]);
  const md = readFileSync(mdFile, 'utf8');
  assert.match(md, /\| uc_moi \| 2 \| 60 \| 70 \| g2 \|/);
  assert.match(md, /PHU LUC TIKA$/);
});
