// Bảng tóm tắt RAM mô hình (số tự bịa).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vietTomTat } from './do-ram-mo-hinh.mjs';

test('do-ram-mo-hinh: bảng có đủ trạng thái, tổng GB, dòng chưa đo được', () => {
  const md = vietTomTat({ gio: '2026-01-01 10:00:00', engine: 'nhan-gia', pids: ['a pid=1', 'gỡ a pid=1'], note: '',
    states: [
      { ten: 'A', server_mb: 50, model_mb: 0, model_ws: 0, free_gb: 9 },
      { ten: 'B', server_mb: 50, model_mb: 1998, model_ws: 2000, free_gb: 7, ghi: 'x' },
      { ten: 'C', ghi: 'chưa đo được: RAM' },
    ] });
  assert.match(md, /^## P3\.4/);
  assert.match(md, /\| A \| 50 \| 0 \| 0 \| 0\.05 \| 9 \|/);
  assert.match(md, /\| B \| 50 \| 1998 \| 2000 \| 2 \| 7 \| x \|/);
  assert.match(md, /\| C \| — \| — \| — \| — \| — \| chưa đo được: RAM \|/);
  assert.match(md, /a pid=1; gỡ a pid=1/);
});
