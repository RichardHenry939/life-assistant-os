import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { nhap } from '../tools/nhap-notion.mjs';
import { moMonHoc } from './mon-hoc-ghi.mjs';
import { register } from './du-lieu.mjs';
import { allowWrite } from './models-api.mjs';

const ID = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MON = [
  { id: ID(1), Name: 'Môn Bịa A', Code: 'AA1001', Credits: 3, Semester: 'S1', Status: 'Taking', Category: 'Nhóm Bịa' },
  { id: ID(2), Name: 'Môn Bịa B', Code: 'BB2002', Credits: 2, Semester: 'S2', Status: 'Planned', Category: 'Nhóm Khác' },
];

function taoDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-hoc-'));
  const raw = path.join(dir, 'raw');
  fs.mkdirSync(raw);
  const viet = rows => fs.writeFileSync(path.join(raw, 'courses.json'), JSON.stringify({ table: 'courses', rows }));
  viet(MON);
  const file = path.join(dir, 'uc.sqlite');
  nhap({ rawDir: raw, dbPath: file, schemaOut: null });
  return { file, nhapLai: rows => { viet(rows); nhap({ rawDir: raw, dbPath: file, schemaOut: null }); } };
}

test('thêm, sửa, ẩn, hiện, hoàn tác', () => {
  const { file } = taoDb();
  const g = moMonHoc(file);
  const moi = g.them({ name: 'Môn tự thêm', code: 'cc3003', credits: 4, semester: 'S1' });
  assert.match(moi.notion_id, /^tay-/);
  assert.equal(moi.code, 'CC3003');
  assert.equal(moi.nguon, 'tay');
  assert.equal(g.sua(ID(1), { credits: 5 }).nguon, 'notion+tay');
  assert.equal(g.doc().find(r => r.notion_id === ID(1)).credits, 5);
  g.datAn(ID(2), true);
  assert.ok(!g.doc().some(r => r.notion_id === ID(2)));
  assert.ok(g.doc({ an: true }).some(r => r.notion_id === ID(2)));
  g.datAn(ID(2), false);
  assert.ok(g.doc().some(r => r.notion_id === ID(2)));
  g.hoanTac();                       // bỏ "hiện"
  assert.ok(!g.doc().some(r => r.notion_id === ID(2)));
  g.hoanTac(); g.hoanTac();          // bỏ "ẩn", bỏ sửa tín chỉ
  assert.equal(g.doc().find(r => r.notion_id === ID(1)).credits, 3);
  assert.equal(g.doc().find(r => r.notion_id === ID(1)).nguon, 'notion');
  g.hoanTac();                       // bỏ môn tự thêm
  assert.ok(!g.doc({ an: true }).some(r => r.notion_id === moi.notion_id));
  assert.equal(g.hoanTac(), null);
  assert.ok(g.nhatKy().length >= 5);
  g.close();
});

test('kiểu sai, trường cấm, Hành chính bị từ chối', () => {
  const g = moMonHoc(taoDb().file);
  const sai = [{ credits: 11 }, { credits: 2.5 }, { credits: '3' }, { code: 'abc' }, { name: '' }, { name: 'x'.repeat(201) },
    { semester: 'S9' }, { status: 'Bịa' }, { notion_id: 'x' }, { url: 'x' }, { is_course: 0 }, { name: 'Hành chính' },
    { category: 'Hành chính' }, { retake: 'yes' }, {}];
  for (const b of sai) assert.throws(() => g.sua(ID(1), b), undefined, JSON.stringify(b));
  assert.throws(() => g.them({ code: 'DD4004' }));
  assert.equal(g.sua('khong-co', { credits: 1 }), null);
  assert.equal(g.doc().find(r => r.notion_id === ID(1)).credits, 3);
  g.close();
});

test('nhập lại Notion không đè sửa tay', () => {
  const { file, nhapLai } = taoDb();
  const g = moMonHoc(file);
  g.sua(ID(1), { name: 'Tên sửa tay' });
  g.close();
  nhapLai([{ ...MON[0], Name: 'Tên Notion mới', Credits: 4 }, MON[1]]);
  const g2 = moMonHoc(file);
  const r = g2.doc().find(x => x.notion_id === ID(1));
  assert.equal(r.name, 'Tên sửa tay');
  assert.equal(r.credits, 4);
  g2.close();
});

function goi(file, { method, url, body, origin, addr = '127.0.0.1' }) {
  const h = register({ file, send: (_r, code, b) => { out = { code, body: b }; },
    readBody: async () => (body === undefined ? '' : JSON.stringify(body)), allowWrite: r => allowWrite(r, 8420) });
  let out = null;
  const req = Object.assign(Readable.from([]), { method, url, socket: { remoteAddress: addr },
    headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) } });
  return h(req, {}, url.split('?')[0], false).then(() => out);
}

test('API ghi: Origin lạ và máy khác bị chặn, Origin UC được nhận', async () => {
  const { file } = taoDb();
  assert.equal((await goi(file, { method: 'PATCH', url: `/api/db/mon-hoc/${ID(1)}`, body: { credits: 6 }, origin: 'http://evil.example' })).code, 403);
  assert.equal((await goi(file, { method: 'PATCH', url: `/api/db/mon-hoc/${ID(1)}`, body: { credits: 6 }, addr: '192.168.1.5' })).code, 403);
  const ok = await goi(file, { method: 'PATCH', url: `/api/db/mon-hoc/${ID(1)}`, body: { credits: 6 }, origin: 'http://127.0.0.1:8420' });
  assert.equal(ok.code, 200);
  assert.equal(ok.body.mon.credits, 6);
  assert.equal((await goi(file, { method: 'PATCH', url: `/api/db/mon-hoc/${ID(1)}`, body: { url: 'x' } })).code, 400);
  const them = await goi(file, { method: 'POST', url: '/api/db/mon-hoc', body: { name: 'Môn API', code: 'EE5005' } });
  assert.equal(them.code, 201);
  assert.equal((await goi(file, { method: 'POST', url: `/api/db/mon-hoc/${encodeURIComponent(them.body.mon.notion_id)}/an` })).code, 200);
  const list = await goi(file, { method: 'GET', url: '/api/db/mon-hoc' });
  assert.ok(!list.body.mon.some(m => m.code === 'EE5005'));
  assert.ok((await goi(file, { method: 'GET', url: '/api/db/mon-hoc?an=1' })).body.mon.some(m => m.code === 'EE5005'));
  assert.equal((await goi(file, { method: 'POST', url: '/api/db/mon-hoc/hoan-tac' })).code, 200);
  assert.ok((await goi(file, { method: 'GET', url: '/api/db/mon-hoc' })).body.mon.some(m => m.code === 'EE5005'));
  assert.ok((await goi(file, { method: 'GET', url: '/api/db/mon-hoc/nhat-ky' })).body.nhat_ky.length >= 3);
  assert.equal((await goi(file, { method: 'GET', url: '/api/db/courses' })).body.total, 3);
});
