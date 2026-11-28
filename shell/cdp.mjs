// Khách DevTools tối giản (WebSocket toàn cục của Node 22+): liệt kê tab, mở/đóng tab của chính mình, chạy JS trong tab.
// Chỉ nối 127.0.0.1; giá trị trả về từ trang là dữ liệu, không in ra log.
export async function connectCdp({ port = 9333, host = '127.0.0.1', fetch = globalThis.fetch, WS = globalThis.WebSocket, timeoutMs = 45000 } = {}) {
  if (host !== '127.0.0.1') throw new Error('chỉ nối DevTools trên 127.0.0.1');
  const ver = await (await fetch(`http://${host}:${port}/json/version`, { signal: AbortSignal.timeout(5000) })).json();
  const ws = new WS(ver.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('không nối được DevTools')); });
  let seq = 0;
  const wait = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
    const w = m.id && wait.get(m.id);
    if (!w) return;
    wait.delete(m.id);
    m.error ? w.fail(new Error(m.error.message)) : w.ok(m.result);
  };
  const send = (method, params = {}, sessionId, ms = timeoutMs) => new Promise((ok, fail) => {
    const id = ++seq;
    const t = setTimeout(() => { wait.delete(id); fail(new Error(`DevTools quá giờ: ${method}`)); }, ms);
    wait.set(id, { ok: v => { clearTimeout(t); ok(v); }, fail: e => { clearTimeout(t); fail(e); } });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
  const sessions = new Map();
  async function session(targetId) {
    if (!sessions.has(targetId)) sessions.set(targetId, (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId);
    return sessions.get(targetId);
  }
  const pages = async () => (await send('Target.getTargets')).targetInfos.filter(t => t.type === 'page');
  async function evaluate(targetId, expression, { timeoutMs: ms } = {}) {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, await session(targetId), ms);
    if (r.exceptionDetails) throw new Error(`lỗi JS trong tab: ${r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text}`.slice(0, 200));
    return r.result.value;
  }
  const open = async (url, { newWindow = false } = {}) => (await send('Target.createTarget', { url, background: true, newWindow })).targetId;
  // Page.reload chạy ở phía trình duyệt nên vẫn đánh thức được tab Chrome đã bỏ (discard) / renderer treo, khi Runtime.evaluate không trả lời.
  const reload = async targetId => send('Page.reload', {}, await session(targetId), 10000);
  const closeTab = targetId => send('Target.closeTarget', { targetId }).catch(() => {});
  const close = () => { try { ws.close(); } catch {} };
  return { pages, evaluate, reload, open, closeTab, close };
}
