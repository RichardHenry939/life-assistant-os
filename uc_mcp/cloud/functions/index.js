// (v1.00.34) Connector MCP của UC trên Firebase — chỉ đọc, trừ 2 công cụ ghi có luật: uc_xoa_the_duc, uc_stopfocus.
// Máy bạn tự gửi bản tóm tắt lên (uc_mcp/push.py, mỗi 10 phút) qua POST /api/push (khoá PUSH_KEY).
// Claude gọi MCP ở POST /m/<MCP_KEY>: đường dẫn bí mật dài, sai khoá -> 404 như trang không tồn tại.
// Quá STALE_MIN phút không có bản mới -> coi là máy đang tắt: trả bản cuối làm báo cáo sơ bộ, ghi rõ thời điểm.
// Khoá đọc từ functions/.env (không đưa lên repo).
const crypto = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { kiemDung } = require('./stopfocus');

admin.initializeApp();
const db = admin.firestore();
const DOC = db.collection('uc').doc('snapshot');
const STALE_MIN = 20;
const PROTOS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const OFFLINE = 'Máy tính đang tắt (hoặc UC không chạy): không có dữ liệu mới. Hãy nói rõ với người dùng là máy đang tắt. ' +
  'Phần "ban_so_bo" là bản UC gửi lần cuối (xem "lan_cuoi"), chỉ dùng làm báo cáo sơ bộ; muốn mới hơn thì đọc Notion (Academic Work, Calendar).';
const STATUS_VN = { co_lich: 'có lịch thi', du_kien: 'dự kiến', chua_lich: 'có thi, chưa có lịch', chua_co: 'chưa có thông báo', khong_thi: 'không thi giữa kỳ' };
const NO_ARGS = { type: 'object', properties: {} };
const TOOLS = [
  { name: 'uc_status', description: 'Máy tính có đang chạy University Copilot không, UC gửi dữ liệu lần cuối lúc nào, và giờ ngủ trưa hôm nay (ngu_trua.da_day = giờ chủ xác nhận đã dậy; khi đó giờ ngủ trưa đã kết thúc).', inputSchema: NO_ARGS },
  { name: 'uc_today', description: 'Tổng quan từ UC: thi giữa kỳ từng môn, hạn đang mở (cờ môn có thi giữa kỳ), việc hôm nay.', inputSchema: NO_ARGS },
  { name: 'uc_deadlines', description: 'Các hạn nộp còn mở, sắp hết hạn trước (han, tham số days, mặc định 21), kèm toàn bộ hạn đã qua chưa đánh dấu hoàn tất (qua_han).',
    inputSchema: { type: 'object', properties: { days: { type: 'integer', default: 21 } } } },
  // (chủ 08/11) UC trước đây chỉ gửi số đếm hạn đã qua; tool này liệt kê từng hạn.
  { name: 'uc_deadlineoverdue', description: 'Danh sách đầy đủ các hạn ĐÃ QUA mà UC chưa thấy đánh dấu hoàn tất, mới quá hạn trước, kèm số hạn còn mở (so_con_han). "Chưa đánh dấu" KHÔNG chắc là chưa nộp: hỏi lại người dùng hoặc đối chiếu nguồn trước khi kết luận.', inputSchema: NO_ARGS },
  { name: 'uc_exams', description: 'Thi giữa kỳ: lịch chính thức (FAMI) và trạng thái từng môn (dự kiến / chưa có lịch / không thi).', inputSchema: NO_ARGS },
  { name: 'uc_briefing', description: 'Báo cáo sơ bộ một trang. Khi máy tắt: báo máy đang tắt kèm bản cuối.', inputSchema: NO_ARGS },
  { name: 'uc_ngoai_khoa', description: 'Hoạt động ngoại khoá từ iCTSV: đã đăng ký, đang mở, hạn nộp minh chứng; có tên, thời gian, địa điểm, trạng thái.', inputSchema: NO_ARGS },
  { name: 'uc_inbox', description: 'Danh sách file trong University Inbox của UC: tên, trạng thái xếp, thư mục, môn, driveLink (bản sao trên Google Drive, mở bằng connector Drive hoặc đưa vào NotebookLM) và duong_dan (vị trí chính xác trên máy). Không có nội dung file.', inputSchema: NO_ARGS },
  // (v1.00.42) mở rộng: lịch, cảnh báo, chứng chỉ, MOOC
  { name: 'uc_lich', description: 'Lịch học/thi/hạn/sự kiện từ hôm qua tới 21 ngày tới, ĐÃ áp lịch đè từ thông báo Teams (đổi buổi, đổi phòng, nghỉ). Tham số days (mặc định 7, tối đa 21).',
    inputSchema: { type: 'object', properties: { days: { type: 'integer', default: 7 } } } },
  { name: 'uc_canh_bao', description: 'Các cảnh báo đang hiện trên UC: thay đổi lịch, hạn gấp, sự kiện sắp tới, bài MOOC chưa có hạn.', inputSchema: NO_ARGS },
  { name: 'uc_chung_chi', description: 'Chứng chỉ ngoại ngữ đã khai trong UC: loại, điểm, bậc, ngày cấp, hạn, còn hiệu lực, học phần được miễn, chuẩn đầu ra.', inputSchema: NO_ARGS },
  { name: 'uc_mooc', description: 'MOOC SoICT: từng bài có điểm (hạn, điểm đạt/tối đa) và danh sách bài chưa có hạn đúng kỳ (UC không tự xếp lịch được).', inputSchema: NO_ARGS },
  { name: 'uc_fitness', description: 'Fitness của chủ UC (chủ cho phép 02/11): số đo cơ thể (cân nặng, chiều cao, % mỡ, khối cơ, thể trạng), số bước hôm nay / mục tiêu / khung đi bộ, buổi tập tại chỗ hôm nay do Gemini lập (thảm, sàn, ghế; ≤ 20 phút; tránh DOMS) và các buổi 7 ngày qua. Chỉ đọc. Đây là gợi ý tập luyện chung, không phải tư vấn y tế.', inputSchema: NO_ARGS },
  // (v1.00.49, chủ 02/11) công cụ GHI duy nhất. Xem luật dùng trong skill uc-assistant: chỉ lý do sức khoẻ / bất khả kháng cụ thể.
  // (v1.00.62, chủ 04/11) thêm loai bắt buộc; luật 5 buồn ngủ (phải giải trình rõ); trần 7 ngày: ốm không trần, lý do khác tối đa 3/7.
  { name: 'uc_xoa_the_duc', description: 'Xoá khung THỂ DỤC (màu đỏ trên đồng hồ UC) của HÔM NAY, chỉ khi có lý do chính đáng cụ thể. loai: dau (chấn thương / đau), om (ốm, sốt), thoi_tiet (thời tiết nguy hiểm), bat_kha_khang (việc khẩn trùng khung), buon_ngu (luật 5: buồn ngủ thật, PHẢI giải trình rõ — đêm qua ngủ mấy giờ, vì sao thiếu ngủ, ≥ 60 ký tự, có số giờ). KHÔNG dùng khi lười, mệt chung chung hay không thích. Tối đa 1 lần/ngày. Trong 7 ngày gần nhất: ốm không giới hạn, các loại khác cộng lại tối đa 3 ngày. Ghi nhật ký kèm lý do. Lệnh về máy ở lượt đồng bộ kế tiếp (tối đa ~10 phút).',
    inputSchema: { type: 'object', properties: {
      loai: { type: 'string', enum: ['dau', 'om', 'thoi_tiet', 'bat_kha_khang', 'buon_ngu'], description: 'Loại lý do.' },
      ly_do: { type: 'string', description: 'Lý do cụ thể, đúng lời người dùng (tối thiểu 20 ký tự; buon_ngu tối thiểu 60 và có số giờ ngủ), vd "đau cổ chân phải từ sáng, đi lại khó".' } },
      required: ['loai', 'ly_do'], additionalProperties: false } },
  // (chủ 07/11) công cụ GHI thứ hai: kết thúc phiên tập trung. Luật ở stopfocus.js, kiểm giờ ở đây theo GMT+7, luật dùng trong skill uc-assistant.
  { name: 'uc_stopfocus', description: 'KẾT THÚC phiên tập trung đang chạy (chốt khối 25 phút đã trọn, gỡ chặn); nếu đang là Ngày tập trung thì tắt phần lịch còn lại của hôm nay. Chỉ khi có lý do chính đáng. loai: benh (bệnh tật, ghi triệu chứng), buon_ngu (buồn ngủ, ly_do ít nhất 60 TỪ), sinh_hoat (đang ăn, kèm bua: sang 06:30–08:30, trua 11:30–13:30, toi 17:30–21:00, máy chủ kiểm giờ GMT+7). TỪ CHỐI lười, muốn giải trí, lý do trống. Ghi nhật ký mỗi lần gọi. Lệnh về máy ở lượt đồng bộ kế tiếp (tối đa ~10 phút).',
    inputSchema: { type: 'object', properties: {
      loai: { type: 'string', enum: ['benh', 'buon_ngu', 'sinh_hoat'], description: 'Loại lý do.' },
      bua: { type: 'string', enum: ['sang', 'trua', 'toi'], description: 'Chỉ khi loai = sinh_hoat: đang ăn bữa nào.' },
      ly_do: { type: 'string', description: 'Lý do cụ thể, đúng lời người dùng. buon_ngu: ít nhất 60 từ (đếm theo khoảng trắng).' } },
      required: ['loai', 'ly_do'], additionalProperties: false } },
// Đi tắt (08/11): chủ mới duyệt deploy phần hạn, chưa duyệt uc_stopfocus nên ẩn tool này. Khi chủ đồng ý: bỏ .filter, đưa uc_stopfocus lại vào instructions, deploy.
].filter(t => t.name !== 'uc_stopfocus');
const STOP = db.collection('uc').doc('stopfocus');   // {last: {id, ngay, loai, bua, ly_do, at}}: lệnh gần nhất đã duyệt
const CMD = db.collection('uc').doc('xoa_the_duc');   // {'YYYY-MM-DD': {ly_do, at}}
const vnDay = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);

const LOAI = ['dau', 'om', 'thoi_tiet', 'bat_kha_khang', 'buon_ngu'];
const TRAN_7_NGAY = 3;   // loại khác 'om' cộng lại, tính cả hôm nay

function kiemXoa(loai, ly_do, cur, day) {   // tách riêng để thử không cần Firestore; trả lỗi hoặc null
  if (!LOAI.includes(loai)) return 'Thiếu hoặc sai loai (dau, om, thoi_tiet, bat_kha_khang, buon_ngu).';
  if (ly_do.length < 20) return 'Cần lý do cụ thể, ít nhất 20 ký tự (vd triệu chứng, hoàn cảnh). Không chấp nhận lý do lười / mệt chung chung.';
  // Luật 5: chỉ kiểm được hình thức (độ dài + có số giờ); đúng hay bịa vẫn do AI hỏi lại người dùng.
  if (loai === 'buon_ngu' && (ly_do.length < 60 || !/\d/.test(ly_do)))
    return 'Buồn ngủ (luật 5) phải giải trình rõ: đêm qua ngủ mấy giờ, vì sao thiếu ngủ (ít nhất 60 ký tự, có số giờ).';
  if (cur[day]) return 'Hôm nay đã xoá khung thể dục một lần rồi (tối đa 1 lần/ngày).';
  if (loai !== 'om') {
    const tu = new Date(Date.parse(day) - 6 * 86400000).toISOString().slice(0, 10);
    const n = Object.entries(cur).filter(([d, r]) => d >= tu && d <= day && (r || {}).loai !== 'om').length;   // bản ghi cũ không có loai -> tính là lý do thường
    if (n >= TRAN_7_NGAY) return `7 ngày gần nhất đã xoá ${n} ngày vì lý do không phải ốm (trần ${TRAN_7_NGAY}/7). Chỉ còn được xoá khi ốm.`;
  }
  return null;
}

async function xoaTheDuc(args) {
  const ly_do = String((args && args.ly_do) || '').trim(), loai = String((args && args.loai) || '').trim();
  const day = vnDay(), doc = await CMD.get(), cur = doc.exists ? (doc.data() || {}) : {};
  const loi = kiemXoa(loai, ly_do, cur, day);
  if (loi) return { ok: false, loi, ...(cur[day] ? { da_xoa: cur[day] } : {}) };
  const rec = { loai, ly_do: ly_do.slice(0, 300), at: new Date().toISOString() };
  await CMD.set({ [day]: rec }, { merge: true });
  await db.collection('uc_log').add({ cong_cu: 'uc_xoa_the_duc', ngay: day, ...rec });
  return { ok: true, ngay: day, ly_do: rec.ly_do, ghi_chu: 'Đã ghi. Máy UC sẽ bỏ khung đỏ hôm nay ở lượt đồng bộ kế tiếp (tối đa ~10 phút). Việc xoá được ghi nhật ký.' };
}

async function stopFocus(args) {
  const now = Date.now(), loai = String((args && args.loai) || '').trim().slice(0, 20), bua = String((args && args.bua) || '').trim().slice(0, 10);
  const ly_do = String((args && args.ly_do) || '').trim().slice(0, 2000), at = new Date(now).toISOString(), ngay = vnDay();
  const loi = kiemDung(args, now);
  await db.collection('uc_log').add({ cong_cu: 'uc_stopfocus', ngay, at, loai, bua, ly_do, nhan: !loi, ...(loi ? { loi } : {}) });   // ghi cả lần bị từ chối
  if (loi) return { ok: false, loi };
  const rec = { id: crypto.randomUUID(), ngay, loai, bua, ly_do, at };
  await STOP.set({ last: rec });
  return { ok: true, ngay, loai, ghi_chu: 'Đã ghi. Máy UC kết thúc phiên ở lượt đồng bộ kế tiếp (tối đa ~10 phút): chốt khối đã trọn, gỡ chặn; ngày tập trung thì tắt phần còn lại của hôm nay. Việc dừng được ghi nhật ký kèm lý do. Máy tắt thì lệnh chờ tới khi máy mở lại trong hôm nay.' };
}

function same(a, b) {
  const A = Buffer.from(String(a || '')), B = Buffer.from(String(b || ''));
  return A.length > 0 && A.length === B.length && crypto.timingSafeEqual(A, B);
}

function liveDeadlines(snap, days) {   // tính lại số phút còn lại tại lúc đọc (bản tóm tắt có thể cũ vài phút)
  const now = Date.now();
  return (snap.han_tat_ca || []).map(x => ({ ...x, con_phut: x.han ? Math.round((Date.parse(x.han) - now) / 60000) : x.con_phut }))
    .filter(x => x.con_phut >= 0 && (days == null || x.con_phut <= days * 1440))
    .sort((a, b) => a.con_phut - b.con_phut);
}

function overdueDeadlines(snap) {   // gồm cả hạn vừa qua sau lần máy gửi cuối (còn nằm trong han_tat_ca)
  const now = Date.now();
  return [...(snap.han_qua_han || []), ...(snap.han_tat_ca || [])]
    .map(x => { const { con_phut, ...r } = x; return { ...r, qua_phut: x.han ? Math.round((now - Date.parse(x.han)) / 60000) : -(con_phut || 0) }; })
    .filter(x => x.qua_phut > 0)
    .sort((a, b) => a.qua_phut - b.qua_phut);
}

function toolData(name, args, snap) {
  const t = snap.today || {};
  if (name === 'uc_deadlineoverdue') {
    if (!snap.han_qua_han) return { loi: 'Máy UC chưa gửi danh sách quá hạn (chờ lượt đồng bộ kế tiếp).' };
    const h = overdueDeadlines(snap);
    return { so_luong: h.length, so_con_han: liveDeadlines(snap).length, han: h, ghi_chu: 'Chưa đánh dấu hoàn tất, không chắc là chưa nộp.' };
  }
  if (name === 'uc_today') return { ...t, han_dang_mo: liveDeadlines(snap).slice(0, 30) };
  if (name === 'uc_deadlines') { const h = liveDeadlines(snap, Number(args.days) || 21), q = overdueDeadlines(snap);   // (chủ 08/11) kèm quá hạn ngay tại đây: claude.ai giữ danh sách tool cũ, tool mới chưa hiện cho tới khi connector làm mới
    return { so_luong: h.length, han: h, so_qua_han: q.length, qua_han: q, ghi_chu_qua_han: 'Chưa đánh dấu hoàn tất, không chắc là chưa nộp.' }; }
  if (name === 'uc_exams') return { lich_thi_giua_ki: t.lich_thi_giua_ki || [], thi_giua_ki_tung_mon: t.thi_giua_ki_tung_mon || [] };
  if (name === 'uc_ngoai_khoa') return { ngoai_khoa: snap.ngoai_khoa || [], loi: snap.ngoai_khoa_loi || null };
  if (name === 'uc_inbox') return { inbox: snap.inbox || [], loi: snap.inbox_loi || null };
  if (name === 'uc_briefing') return { bao_cao: snap.bao_cao || '' };
  if (name === 'uc_lich') {
    const days = Math.min(Math.max(Number(args.days) || 7, 1), 21), now = Date.now();
    const lich = (snap.lich || []).filter(e => { const t = Date.parse(e.bat_dau); return t >= now - 86400000 && t <= now + days * 86400000; });
    return { so_luong: lich.length, lich, loi: snap.lich_loi || null };
  }
  if (name === 'uc_canh_bao') return { canh_bao: snap.canh_bao || [], loi: snap.canh_bao_loi || null };
  if (name === 'uc_chung_chi') return { ...(snap.chung_chi || {}), loi: snap.chung_chi_loi || null };
  if (name === 'uc_mooc') return { ...(snap.mooc || {}), loi: snap.mooc_loi || null };
  if (name === 'uc_fitness') return { ...(snap.fitness || {}), loi: snap.fitness_loi || null };
  return {};
}

async function callTool(name, args) {
  if (!TOOLS.some(t => t.name === name)) return null;
  if (name === 'uc_xoa_the_duc') return xoaTheDuc(args);
  if (name === 'uc_stopfocus') return stopFocus(args);
  const doc = await DOC.get();
  const at = doc.exists ? doc.get('at') : null;
  const age = at ? (Date.now() - Date.parse(at)) / 60000 : Infinity;
  const online = age <= STALE_MIN;
  // (05/11) kèm giờ ngủ trưa + giờ bạn xác nhận đã dậy (da_day); trễ tối đa 1 nhịp gửi (10 phút)
  if (name === 'uc_status') return { online, lan_cuoi: at, phut_truoc: Number.isFinite(age) ? Math.round(age) : null,
    ngu_trua: doc.exists ? ((doc.get('data') || {}).ngu_trua || null) : null };
  if (!doc.exists) return { online: false, thong_bao: OFFLINE, lan_cuoi: null, ban_so_bo: null };
  const snap = doc.get('data') || {};
  const data = toolData(name, args || {}, snap);
  if (online) return { online: true, lan_cuoi: at, ...data };
  return { online: false, thong_bao: OFFLINE, lan_cuoi: at, ban_so_bo: data };
}

async function rpc(msg) {
  const { id, method, params = {} } = msg || {};
  if (id === undefined || id === null) return null;   // thông báo: không trả lời
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') {
      const v = PROTOS.includes(params.protocolVersion) ? params.protocolVersion : PROTOS[1];
      return ok({ protocolVersion: v, capabilities: { tools: {} }, serverInfo: { name: 'uc', version: '1.3.0' },
        instructions: 'Dữ liệu học tập cá nhân của chủ UC, chỉ đọc — trừ uc_xoa_the_duc (chỉ dùng khi có lý do chính đáng cụ thể đúng lời người dùng, không khi lười). Luôn xem trường online; khi false thì nói rõ máy đang tắt.' });
    }
    if (method === 'tools/list') return ok({ tools: TOOLS });
    if (method === 'ping') return ok({});
    if (method === 'tools/call') {
      const out = await callTool(params.name, params.arguments);
      if (out === null) return err(-32602, 'không có công cụ ' + params.name);
      return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], isError: false });
    }
    return err(-32601, 'không hỗ trợ ' + method);
  } catch (e) {
    return ok({ content: [{ type: 'text', text: 'Lỗi: ' + (e && e.message) }], isError: true });
  }
}

exports.ucmcp = onRequest({ region: 'asia-southeast1', maxInstances: 2, memory: '256MiB', timeoutSeconds: 30, invoker: 'public' }, async (req, res) => {
  res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.set('Cache-Control', 'no-store');
  const path = req.path || '/';

  if (path === '/api/push') {
    if (req.method !== 'POST' || !same(req.get('X-UC-Push'), process.env.PUSH_KEY)) return res.status(404).send('Not found');
    const data = req.body;
    if (!data || typeof data !== 'object' || !data.at) return res.status(400).json({ loi: 'thiếu dữ liệu' });
    await DOC.set({ at: data.at, data, received: admin.firestore.FieldValue.serverTimestamp() });
    const c = await CMD.get(), day = vnDay();   // (v1.00.49) trả lệnh xoá khung thể dục hôm nay (nếu có) cho máy
    const s = await STOP.get(), last = s.exists ? s.get('last') : null;   // (07/11) lệnh uc_stopfocus hôm nay; máy tự bỏ qua lệnh đã chạy (theo id)
    return res.status(200).json({ ok: true, xoa_the_duc: c.exists && c.get(day) ? { ngay: day, ...c.get(day) } : null, stopfocus: last && last.ngay === day ? last : null });
  }

  // (v1.00.60, chủ 04/11) app + widget điện thoại: GET /w/<WIDGET_KEY>, CHỈ ĐỌC, khoá riêng (điện thoại không giữ khoá MCP,
  // vì khoá MCP còn mở được công cụ ghi uc_xoa_the_duc). Không có WIDGET_KEY trong .env -> luôn 404.
  const w = path.match(/^\/w\/([A-Za-z0-9_-]+)\/?$/);
  if (w) {
    if (req.method !== 'GET' || !process.env.WIDGET_KEY || !same(w[1], process.env.WIDGET_KEY)) return res.status(404).send('Not found');
    const doc = await DOC.get();
    if (!doc.exists) return res.status(200).json({ online: false, lan_cuoi: null });
    const at = doc.get('at'), snap = doc.get('data') || {}, t = snap.today || {};
    const age = at ? (Date.now() - Date.parse(at)) / 60000 : Infinity;
    return res.status(200).json({
      online: age <= STALE_MIN, lan_cuoi: at, widget: snap.widget || {},
      han: liveDeadlines(snap, 21).slice(0, 40), lich: snap.lich || [], canh_bao: (snap.canh_bao || []).slice(0, 20),
      thi: { lich_thi_giua_ki: t.lich_thi_giua_ki || [], tung_mon: t.thi_giua_ki_tung_mon || [] },
      ngoai_khoa: (snap.ngoai_khoa || []).slice(0, 80), fitness: snap.fitness || null,
    });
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

exports._test = { rpc, liveDeadlines, overdueDeadlines, TOOLS, toolData, same, STATUS_VN };
