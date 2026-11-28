// Đo RAM thật của UC mới theo trạng thái mô hình (A không mô hình · B Đọc việc · C + 1 mô hình 8b) qua máy chủ 8420; đo xong gỡ hết.
// An toàn: ngoài kiểm của máy chủ, canh RAM trống mỗi 2 s lúc nạp, dưới 1 GB thì gỡ ngay; không đụng LM Studio.
// Ghi .tmp/mo-hinh-p34-tomtat.md (so-sanh-m2a.mjs chèn nguyên văn). Chạy tay: node tools/do-ram-mo-hinh.mjs
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docTienTrinh, phanNhom, tong, gioVN, MOHINH_TOMTAT } from './so-sanh-m2a.mjs';

const BASE = 'http://127.0.0.1:8420';
const READER = 'liquid/lfm2.5-1.2b';
const BIG = 'qwen3-8b';
const SETTLE_MS = 15000;
const PANIC_GB = 1;

const r1 = x => Math.round(x * 10) / 10;
const gbOf = mb => Math.round(mb / 1024 * 100) / 100;

/** Bảng tóm tắt (thuần, test được). states: [{ ten, gio, server_mb, model_mb, model_ws, free_gb, ghi }] */
export function vietTomTat({ gio, engine, states, pids, note }) {
  const L = ['## P3.4 Bộ nạp mô hình — RAM thật theo trạng thái', ''];
  L.push(`Đo: ${gio} (GMT+7) bằng \`tools/do-ram-mo-hinh.mjs\` qua API 8420. Nhân: ${engine}. CPU (\`--device none -ngl 0\`), \`--load-mode none\` (tệp đọc vào RAM riêng), ngữ cảnh 8192.`, '');
  L.push('| Trạng thái | Server MB | Mô hình MB (private) | Mô hình MB (WS) | Tổng UC mới GB | RAM trống máy GB | Ghi chú |', '|---|---:|---:|---:|---:|---:|---|');
  for (const s of states) {
    L.push(`| ${s.ten} | ${s.server_mb ?? '—'} | ${s.model_mb ?? '—'} | ${s.model_ws ?? '—'} | ${s.server_mb == null ? '—' : gbOf(s.server_mb + (s.model_mb ?? 0))} | ${s.free_gb ?? '—'} | ${s.ghi ?? ''} |`);
  }
  L.push('', `Tiến trình đã mở / gỡ: ${pids.length ? pids.join('; ') : 'không'}.`);
  if (note) L.push('', note);
  L.push('', 'Trần (SPEC 25/11 01:30): không AI ≤ 2 GB; + đọc việc ≤ 3,5 GB; ngày + 1 mô hình ≤ 10 GB. Tổng UC mới = server + nhân mô hình (không gồm tác nhân cloud).', '');
  return L.join('\n');
}

async function api(path, body) {
  const r = await fetch(BASE + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  return { code: r.status, json: await r.json() };
}
async function freeNow() { return (await api('/api/models')).json.freeGB; }

async function sample(ten, ghi = '') {
  const { procs, selfPid } = await docTienTrinh();
  const t = tong(phanNhom(procs, [selfPid]));
  return { ten, gio: gioVN(), server_mb: r1(t['uc_moi/server']?.mb ?? 0), model_mb: r1(t['uc_moi/mo_hinh']?.mb ?? 0),
    model_ws: r1(t['uc_moi/mo_hinh']?.mb_ws ?? 0), free_gb: await freeNow(), ghi };
}

async function loadGuarded(id) {
  let panic = false;
  const watch = setInterval(async () => {
    try { const g = await freeNow(); if (g !== null && g < PANIC_GB && !panic) { panic = true; await api('/api/models/unload', { model: id }); } } catch {}
  }, 2000);
  try { const r = await api('/api/models/load', { model: id }); return { ...r, panic }; }
  finally { clearInterval(watch); }
}

export async function main() {
  const gio = gioVN();
  const m = (await api('/api/models')).json;
  const engine = m.engine.kind === 'llama-server' ? `${m.engine.name} (độc lập, cổng 8421+)` : 'không có';
  const states = [], pids = [];
  let note = '';
  states.push(await sample('A — không mô hình'));
  if (m.engine.kind !== 'llama-server') {
    note = 'Chưa đo được B/C: không có nhân độc lập.';
  } else {
    const a = await loadGuarded(READER);
    if (!a.json.ok) states.push({ ten: 'B — chỉ Đọc việc', ghi: 'chưa đo được: ' + a.json.reason });
    else {
      pids.push(`${READER} pid=${a.json.pid}`);
      await new Promise(r => setTimeout(r, SETTLE_MS));
      states.push(await sample('B — chỉ Đọc việc', READER));
      const b = await loadGuarded(BIG);
      if (!b.json.ok) states.push({ ten: 'C — Đọc việc + 1 mô hình 8b', ghi: 'chưa đo được: ' + b.json.reason + (b.panic ? ' (canh RAM gỡ)' : '') });
      else {
        pids.push(`${BIG} pid=${b.json.pid}`);
        await new Promise(r => setTimeout(r, SETTLE_MS));
        states.push(await sample('C — Đọc việc + 1 mô hình 8b', `${READER} + ${BIG}`));
      }
    }
    for (const id of [BIG, READER]) { const u = await api('/api/models/unload', { model: id }); if (u.json.ok) pids.push(`gỡ ${id} pid=${u.json.pid}`); }
    await new Promise(r => setTimeout(r, 3000));
    states.push(await sample('Sau khi gỡ', 'kiểm không còn nhân'));
  }
  const md = vietTomTat({ gio, engine, states, pids, note });
  writeFileSync(MOHINH_TOMTAT, md, 'utf8');
  return { states, pids };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(r => console.log(JSON.stringify(r, null, 1))).catch(e => { console.error(e); process.exit(1); });
}
