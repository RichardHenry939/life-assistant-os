// Đám mây tối thiểu của UC mới, tách khỏi ucmcp UC cũ (codebase uc2, khoá riêng, collection uc2_cloud). Sai khoá -> 404.
// POST /push (X-UC2-Push = PUSH_KEY): tín hiệu sống { at, ma_kiem_tra }; POST /m/<MCP_KEY>: MCP 3 công cụ chỉ đọc; uc2weather: Open-Meteo mỗi 30 phút.
// Đi tắt: tóm tắt chỉ có mã kiểm tra + giờ; đưa dữ liệu thật lên thì soát lại giới hạn kích thước, kiểu và luật dữ liệu cá nhân.
const crypto = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();
const COL = db.collection('uc2_cloud');
const HEART = COL.doc('heartbeat');
const WEATHER = COL.doc('weather');
const STALE_MIN = 3;          // tín hiệu 60 s/lần -> quá 3 phút coi như UC mới đã tắt
const PROTOS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const NO_ARGS = { type: 'object', properties: {} };
const LAT = 21.0050, LON = 105.8430;

const TOOLS = [
  { name: 'uc2_status', description: 'UC mới: lần cuối máy gửi tín hiệu sống và tuổi tín hiệu (phút). online=false nghĩa là UC mới trên máy đang tắt.', inputSchema: NO_ARGS },
  { name: 'uc2_ma_kiem_tra', description: 'UC mới: mã kiểm tra mới nhất máy đã gửi và giờ gửi (dùng cho bài test sống không cần máy).', inputSchema: NO_ARGS },
  { name: 'uc2_thoi_tiet', description: 'Thời tiết ĐH Bách khoa Hà Nội mới nhất do đám mây tự lấy từ Open-Meteo, kèm giờ lấy (fetchedAt).', inputSchema: NO_ARGS },
];

function same(a, b) {
  const A = Buffer.from(String(a || '')), B = Buffer.from(String(b || ''));
  return A.length > 0 && A.length === B.length && crypto.timingSafeEqual(A, B);
}

async function callTool(name) {
  if (!TOOLS.some(t => t.name === name)) return null;
  if (name === 'uc2_thoi_tiet') {
    const w = await WEATHER.get();
    return w.exists ? w.data() : { co_du_lieu: false, thong_bao: 'đám mây chưa lấy thời tiết lần nào' };
  }
  const h = await HEART.get();
  const at = h.exists ? h.get('at') : null;
  const age = at ? (Date.now() - Date.parse(at)) / 60000 : Infinity;
  const base = { online: age <= STALE_MIN, lan_cuoi_song: at, phut_truoc: Number.isFinite(age) ? Math.round(age * 10) / 10 : null };
  if (name === 'uc2_status') return base;
  return { ...base, ma_kiem_tra: h.exists ? h.get('ma_kiem_tra') : null, gui_luc: at };
}

async function rpc(msg) {
  const { id, method, params = {} } = msg || {};
  if (id === undefined || id === null) return null;
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') {
      const v = PROTOS.includes(params.protocolVersion) ? params.protocolVersion : PROTOS[1];
      return ok({ protocolVersion: v, capabilities: { tools: {} }, serverInfo: { name: 'uc2', version: '0.1.0' },
        instructions: 'UC mới (bản dựng lại), chỉ đọc. Luôn xem trường online; false thì nói rõ máy đang tắt.' });
    }
    if (method === 'tools/list') return ok({ tools: TOOLS });
    if (method === 'ping') return ok({});
    if (method === 'tools/call') {
      const out = await callTool(params.name);
      if (out === null) return err(-32602, 'không có công cụ ' + params.name);
      return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], isError: false });
    }
    return err(-32601, 'không hỗ trợ ' + method);
  } catch (e) {
    return ok({ content: [{ type: 'text', text: 'Lỗi: ' + (e && e.message) }], isError: true });
  }
}

exports.uc2mcp = onRequest({ region: 'asia-southeast1', maxInstances: 1, memory: '256MiB', timeoutSeconds: 30, invoker: 'public' }, async (req, res) => {
  res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.set('Cache-Control', 'no-store');
  const path = req.path || '/';

  if (path === '/push') {
    if (req.method !== 'POST' || !same(req.get('X-UC2-Push'), process.env.PUSH_KEY)) return res.status(404).send('Not found');
    const b = req.body;
    if (!b || typeof b !== 'object' || typeof b.at !== 'string' || !Number.isFinite(Date.parse(b.at))
      || typeof b.ma_kiem_tra !== 'string' || b.ma_kiem_tra.length > 64) return res.status(400).json({ ok: false });
    await HEART.set({ at: b.at, ma_kiem_tra: b.ma_kiem_tra, received: admin.firestore.FieldValue.serverTimestamp() });
    return res.status(200).json({ ok: true });
  }

  const m = path.match(/^\/m\/([A-Za-z0-9_-]+)\/?$/);
  if (!m || !same(m[1], process.env.MCP_KEY)) return res.status(404).send('Not found');
  if (req.method === 'GET') return res.status(405).set('Allow', 'POST').json({ loi: 'dùng POST' });
  if (req.method === 'DELETE') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).end();
  const body = req.body;
  if (Array.isArray(body)) {
    const outs = (await Promise.all(body.map(rpc))).filter(Boolean);
    return outs.length ? res.status(200).json(outs) : res.status(202).end();
  }
  const out = await rpc(body);
  return out ? res.status(200).json(out) : res.status(202).end();
});

async function layThoiTiet() {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&timezone=Asia%2FHo_Chi_Minh';
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status);
  const j = await r.json();
  const doc = { noi: 'ĐH Bách khoa Hà Nội', lat: LAT, lon: LON, nguon: 'open-meteo.com', current: j.current || null,
    don_vi: j.current_units || null, fetchedAt: new Date().toISOString() };
  await WEATHER.set(doc);
  return doc;
}

exports.uc2weather = onSchedule({ schedule: 'every 30 minutes', timeZone: 'Asia/Ho_Chi_Minh', region: 'asia-southeast1', maxInstances: 1, memory: '256MiB', timeoutSeconds: 60, retryCount: 0 },
  () => layThoiTiet().then(() => undefined));

exports._test = { rpc, TOOLS, same };
