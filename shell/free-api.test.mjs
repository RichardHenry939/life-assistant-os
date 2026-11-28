// Tầng API miễn phí + kho khoá + tra web: KHOÁ GIẢ và máy chủ HTTP giả trên 127.0.0.1 (không gọi mạng thật).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as B from '../ui/lib/freeapi/index.js';
import * as Mt from '../ui/lib/meeting/index.js';
import { openStore } from './store.mjs';
import { openKeys, checkKey, TANG } from './keys.mjs';
import { createFreeApi, classify429, toGemini, ptDay } from './free-api.mjs';
import { createWebSearch, vnMonth } from './web-search.mjs';
import { seatsFrom } from './meeting.mjs';

const FAKE = 'gia-khoa-test-0123456789abcdef';   // khoá GIẢ
const NOW = new Date('2026-11-25T05:00:00Z');

function dirs(t) {
  const dir = mkdtempSync(join(tmpdir(), 'uc-fa-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { store: openStore(dir), keys: openKeys(join(dir, 'keys')), dir };
}

/** Máy chủ giả: handler(req, body) → [mã, thân]. Ghi lại từng yêu cầu. */
async function fake(t, handler) {
  const seen = [];
  const srv = createServer((req, res) => {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: b });
      const [code, out] = handler(req, b);
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(typeof out === 'string' ? out : JSON.stringify(out));
    });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  t.after(() => srv.close());
  return { base: `http://127.0.0.1:${srv.address().port}`, seen };
}
const okGemini = text => [200, { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3 } }];
const MSGS = [{ role: 'system', content: 'Bạn là ghế thử.' }, { role: 'user', content: 'Chào' }, { role: 'assistant', content: 'Chào bạn' }, { role: 'user', content: 'Hỏi tiếp' }];

test('keys: chưa có khoá; lưu / xoá; info không bao giờ chứa khoá; khoá sai dạng bị từ chối', t => {
  const { keys, dir } = dirs(t);
  assert.deepEqual(keys.info('free-api'), { hasKey: false, savedAt: null });
  const i = keys.set('free-api', '  ' + FAKE + '\n', NOW);
  assert.deepEqual(i, { hasKey: true, savedAt: NOW.toISOString() });
  assert.ok(!JSON.stringify(i).includes(FAKE.slice(-4)));
  assert.equal(keys.get('free-api'), FAKE);
  assert.equal(keys.has('web-search'), false);
  assert.deepEqual(readdirSync(join(dir, 'keys')), ['free-api.json']);   // không còn tệp tạm
  assert.deepEqual(keys.del('free-api'), { hasKey: false, savedAt: null });
  for (const bad of ['ngan', 'co khoang trang 1234567890', 'x'.repeat(300), 'khóa-có-dấu-1234567890', 42, null]) assert.throws(() => checkKey(bad));
  assert.throws(() => checkKey('co khoang trang 1234567890'), e => !e.message.includes('1234567890'));
  assert.throws(() => keys.set('../store', FAKE), /tầng/);
  assert.deepEqual(Object.keys(TANG), ['free-api', 'web-search']);
});

test('free-api: CHƯA có khoá → tắt, không gọi mạng; ghế api_mien_phi tắt', async t => {
  const { store, keys } = dirs(t);
  let n = 0;
  const fa = createFreeApi({ keys, store, B, fetch: async () => { n++; throw new Error('không được gọi'); }, now: () => NOW });
  const s = fa.status();
  assert.equal(s.state, 'tat_chua_khoa');
  assert.equal(s.hasKey, false);
  assert.equal(s.seat, 'api_mien_phi');
  assert.deepEqual(await fa.generate({ messages: MSGS }), { ok: false, code: 'chua_khoa', reason: 'Chưa có khoá API miễn phí.' });
  await assert.rejects(fa.chat(MSGS), /Chưa có khoá/);
  assert.equal(n, 0);
  assert.equal(seatsFrom({ Mt, hasApiKey: fa.hasKey }).find(x => x.id === 'api:free').enabled, false);
});

test('free-api: có khoá giả → gọi máy chủ giả đúng đường, khoá trong header (không trên URL), đếm token', async t => {
  const { store, keys } = dirs(t);
  keys.set('free-api', FAKE);
  const g = await fake(t, () => okGemini('Xin chào từ máy giả'));
  const fa = createFreeApi({ keys, store, B, base: g.base, now: () => NOW });
  const r = await fa.generate({ messages: MSGS });
  assert.deepEqual(r, { ok: true, text: 'Xin chào từ máy giả', model: 'gemini-3.5-flash', fallbackFrom: null });
  assert.equal(g.seen[0].url, '/v1beta/models/gemini-3.5-flash:generateContent');
  assert.equal(g.seen[0].headers['x-goog-api-key'], FAKE);
  assert.ok(!g.seen[0].url.includes(FAKE));
  const body = JSON.parse(g.seen[0].body);
  assert.equal(body.systemInstruction.parts[0].text, 'Bạn là ghế thử.');
  assert.deepEqual(body.contents.map(c => c.role), ['user', 'model', 'user']);
  const u = store.readJson('free-api-usage');
  assert.equal(u.period, '2026-11-24');   // 05:00Z = 21:00 PST hôm trước
  assert.deepEqual([u.models['gemini-3.5-flash'].requests, u.models['gemini-3.5-flash'].promptTokens], [1, 12]);
  assert.ok(!JSON.stringify(u).includes(FAKE) && !JSON.stringify(fa.status()).includes(FAKE));
  assert.equal(fa.status().state, 'bat');
  assert.equal(await fa.chat(MSGS), 'Xin chào từ máy giả');
  assert.equal(seatsFrom({ Mt, hasApiKey: fa.hasKey }).find(x => x.id === 'api:free').enabled, true);
});

test('free-api: 429 quota ngày → đổi sang Flash-Lite; cả hai 429 → báo ngân sách, model hết quota', async t => {
  const { store, keys } = dirs(t);
  keys.set('free-api', FAKE);
  const daily = [429, { error: { code: 429, details: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] } }];
  const g = await fake(t, req => (req.url.includes('flash-lite') ? okGemini('lite trả lời') : daily));
  const fa = createFreeApi({ keys, store, B, base: g.base, now: () => NOW });
  const r = await fa.generate({ messages: MSGS });
  assert.deepEqual([r.ok, r.model, r.fallbackFrom], [true, 'gemini-3.5-flash-lite', 'gemini-3.5-flash']);
  assert.equal(fa.status().models.find(x => x.model === 'gemini-3.5-flash').state, 'het_quota');
  await fa.generate({ messages: MSGS });   // lần sau không gửi lại model đã hết quota
  assert.equal(g.seen.filter(x => x.url.includes('flash:')).length, 1);
  const g2 = await fake(t, () => daily);
  const fa2 = createFreeApi({ keys, store: dirs(t).store, B, base: g2.base, now: () => NOW });
  const r2 = await fa2.generate({ messages: MSGS });
  assert.equal(r2.ok, false);
  assert.equal(fa2.status().state, 'het_quota');
});

test('free-api: lỗi khoá (403) / mạng không lộ khoá; trần phút tại máy chặn trước khi gửi', async t => {
  const { store, keys } = dirs(t);
  keys.set('free-api', FAKE);
  const g = await fake(t, () => [403, { error: { message: 'API key not valid' } }]);
  const logs = [];
  const fa = createFreeApi({ keys, store, B, base: g.base, now: () => NOW, log: s => logs.push(s) });
  const r = await fa.generate({ messages: MSGS });
  assert.deepEqual([r.ok, r.code], [false, 'http_403']);
  assert.match(r.reason, /kiểm lại khoá/);
  const net = await createFreeApi({ keys, store, B, base: 'http://127.0.0.1:9', now: () => NOW, log: s => logs.push(s), timeoutMs: 3000 })
    .generate({ messages: MSGS });
  assert.equal(net.code, 'mang');
  assert.ok(![...logs, r.reason, net.reason].some(s => s.includes(FAKE)));
  const s3 = dirs(t).store;
  s3.writeJson('free-api-config', { perMinute: { 'gemini-3.5-flash': 1, 'gemini-3.5-flash-lite': 0 } });
  const ok = await fake(t, () => okGemini('một'));
  const fa4 = createFreeApi({ keys, store: s3, B, base: ok.base, now: () => NOW });
  assert.equal((await fa4.generate({ messages: MSGS })).ok, true);
  const d = await fa4.generate({ messages: MSGS });
  assert.deepEqual([d.ok, d.code], [false, 'ngan_sach']);
  assert.equal(ok.seen.length, 1);
});

test('free-api: hàm phụ — phân loại 429, đổi tin nhắn, ngày giờ Thái Bình Dương', () => {
  assert.deepEqual(classify429('{"quotaId":"GenerateRequestsPerMinute","retryDelay":"27s"}'), { kind: 'minute', retryMs: 27000 });
  assert.equal(classify429('RequestsPerDay').kind, 'period');
  assert.deepEqual(classify429(''), { kind: 'minute', retryMs: 60000 });
  assert.equal(toGemini([{ role: 'user', content: 'a' }]).systemInstruction, undefined);
  assert.equal(ptDay(new Date('2026-11-25T08:00:00Z')), '2026-11-25');
  assert.equal(ptDay(new Date('2026-07-01T06:59:00Z')), '2026-06-30');   // PDT (UTC-7)
});

test('web-search: chưa khoá → tắt, không gọi mạng; có khoá giả → Brave giả, kết quả sạch, kỳ tháng', async t => {
  const { store, keys } = dirs(t);
  let n = 0;
  const off = createWebSearch({ keys, store, B, fetch: async () => { n++; }, now: () => NOW });
  assert.equal(off.status().state, 'tat_chua_khoa');
  assert.equal((await off.search('lịch thi')).code, 'chua_khoa');
  assert.equal(n, 0);
  keys.set('web-search', FAKE);
  const g = await fake(t, () => [200, { web: { results: [
    { title: '<b>Trang</b> mẫu', url: 'https://example.org/a', description: 'mô tả <strong>ngắn</strong>' },
    { title: 'lạ', url: 'javascript:alert(1)' },
  ] } }]);
  const ws = createWebSearch({ keys, store, B, base: g.base, now: () => NOW });
  const r = await ws.search(' học bổng 2026 ', { count: 3 });
  assert.deepEqual(r, { ok: true, results: [{ title: 'Trang mẫu', url: 'https://example.org/a', description: 'mô tả ngắn' }] });
  assert.equal(g.seen[0].url, '/res/v1/web/search?q=' + encodeURIComponent('học bổng 2026') + '&count=3');
  assert.equal(g.seen[0].headers['x-subscription-token'], FAKE);
  assert.equal(ws.status().period, '2026-11');
  assert.equal((await ws.search('')).code, 'dau_vao');
  assert.equal(vnMonth(new Date('2026-11-30T18:00:00Z')), '2026-12');
  const bad = await fake(t, () => [401, {}]);
  const r2 = await createWebSearch({ keys, store, B, base: bad.base, now: () => NOW }).search('x');
  assert.equal(r2.code, 'http_401');
  assert.ok(!readFileSync(join(store.dir, 'web-search-usage.json'), 'utf8').includes(FAKE));
});
