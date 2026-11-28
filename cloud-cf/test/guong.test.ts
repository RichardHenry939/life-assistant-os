import { env, exports } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import schema from '../schema.sql?raw';
import { kyHmac } from '../src/day';

const W = (exports as any).default as { fetch: (r: Request | string, init?: RequestInit) => Promise<Response> };
const E = env as any;
const MA_TB = 'ma-thiet-bi-thu-0123456789abcdef', MA_CHU = 'ma-chu-thu-0123456789abcdef';
const BAM = (c: string) => c.repeat(64);

beforeEach(async () => {
  const lenh = schema.replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  await E.DB.batch(lenh.map((s: string) => E.DB.prepare(s)));
  const xoa = ['bang_meta', 'lich', 'han', 'lich_thi', 'ngoai_khoa', 'inbox_tep', 'nguon', 'dang_nhap_sai'];
  await E.DB.batch(xoa.map(t => E.DB.prepare(`DELETE FROM ${t}`)));
});

let dem = 0;
async function day(than: unknown, { luc = Date.now(), nonce = `nonce-thu-${Date.now()}-${dem++}-abcdef`, khoa = E.PUSH_KEY, sua }: any = {}) {
  const s = JSON.stringify(than), b = new TextEncoder().encode(s);
  const dau = new TextEncoder().encode(`${luc}\n${nonce}\n`), all = new Uint8Array(dau.length + b.length);
  all.set(dau); all.set(b, dau.length);
  const ky = await kyHmac(khoa, all);
  const h: Record<string, string> = { 'Content-Type': 'application/json', 'X-UC-Luc': String(luc), 'X-UC-Nonce': nonce, 'X-UC-Ky': ky, 'Content-Length': String(b.length) };
  if (sua) sua(h);
  return W.fetch(new Request('https://guong.test/day', { method: 'POST', headers: h, body: s }));
}
const doc = (p: string, ma = MA_TB) => W.fetch(new Request(`https://guong.test${p}`, { headers: ma ? { Authorization: `Bearer ${ma}` } : {} }));

const MAU = {
  chup_luc: '2026-01-05T08:00:00.000Z',
  bang: {
    lich: { bam: BAM('a'), hang: [{ id: 'hoc:1', tieu_de: 'XX1234 (LT)', bat_dau: '2026-01-05T06:45:00+07:00', ket_thuc: '2026-01-05T09:10:00+07:00', dia_diem: 'P-101', loai: 'hoc', nguon: 'truong', da_huy: false }] },
    lich_thi: { bam: BAM('b'), hang: [
      { id: 'thi:AB1000', ma_mon: 'AB1000', ten_mon: 'Môn bịa', ngay: null, trang_thai: 'du_kien', nguon: 'tay' },
      { id: 'thi:AB2000', ma_mon: 'AB2000', ngay: '2026-01-10', bat_dau: '2026-01-10T08:10:00+07:00', trang_thai: 'sap_thi' }] },
  },
};

describe('schema', () => {
  it('không có cột định danh (MSSV, email, SĐT, toạ độ, họ tên)', async () => {
    const { results: bang } = await E.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all();
    expect(bang.length).toBeGreaterThanOrEqual(8);
    const xau = /mssv|ma_?sv|student|email|e_mail|mail|sdt|so_?dt|phone|dien_thoai|cccd|cmnd|lat|lng|lon|toa_?do|ho_?ten|ten_?sv|password|mat_khau|token|cookie/i;
    for (const { name } of bang) {
      const { results: cot } = await E.DB.prepare(`PRAGMA table_info(${name})`).all();
      for (const c of cot) expect(c.name, `${name}.${c.name}`).not.toMatch(xau);
    }
  });
});

describe('lối đẩy', () => {
  it('ký đúng thì ghi, đọc lại đúng kèm cap_nhat_luc', async () => {
    const r = await day(MAU);
    expect(r.status).toBe(200);
    const l = await (await doc('/api/v1/lich')).json() as any;
    expect(l.total).toBe(1);
    expect(l.hang[0]).toMatchObject({ id: 'hoc:1', da_huy: 0, dia_diem: 'P-101' });
    expect(l.cap_nhat_luc).toBe(MAU.chup_luc);
    const t = await (await doc('/api/v1/thi')).json() as any;
    expect(t.hang.map((x: any) => [x.ma_mon, x.ngay, x.trang_thai])).toEqual([['AB2000', '2026-01-10', 'sap_thi'], ['AB1000', null, 'du_kien']]);
  });
  it('sai chữ ký → 401', async () => {
    expect((await day(MAU, { khoa: 'khoa-sai-khoa-sai-khoa-sai-khoa-sai-0000' })).status).toBe(401);
  });
  it('chữ ký hết hạn (lệch > 5 phút) → 401', async () => {
    expect((await day(MAU, { luc: Date.now() - 6 * 60_000 })).status).toBe(401);
    expect((await day(MAU, { luc: Date.now() + 6 * 60_000 })).status).toBe(401);
  });
  it('phát lại cùng nonce → 409', async () => {
    const nonce = 'nonce-phat-lai-0123456789';
    expect((await day(MAU, { nonce })).status).toBe(200);
    expect((await day(MAU, { nonce })).status).toBe(409);
  });
  it('thân quá lớn → 413, bảng lạ / cột bắt buộc thiếu → 400', async () => {
    expect((await day(MAU, { sua: (h: any) => { h['Content-Length'] = '3000000'; } })).status).toBe(413);
    expect((await day({ chup_luc: MAU.chup_luc, bang: { mssv: { bam: BAM('c'), hang: [] } } })).status).toBe(400);
    expect((await day({ chup_luc: MAU.chup_luc, bang: { han: { bam: BAM('c'), hang: [{ id: 'x' }] } } })).status).toBe(400);
  });
  it('hai hàng trùng khoá → 400, không ghi đè mất hàng', async () => {
    const h = { id: 'h1', tieu_de: 'A', han: '2026-01-06T23:59:00+07:00' };
    expect((await day({ chup_luc: MAU.chup_luc, bang: { han: { bam: BAM('f'), hang: [h, { ...h, tieu_de: 'B' }] } } })).status).toBe(400);
  });
  it('cột lạ trong hàng bị bỏ, không lên D1', async () => {
    await day({ chup_luc: MAU.chup_luc, bang: { han: { bam: BAM('d'), hang: [{ id: 'h1', tieu_de: 'Nộp bài', han: '2026-01-06T23:59:00+07:00', mssv: '20250000' }] } } });
    const h = await (await doc('/api/v1/han')).json() as any;
    expect(h.hang[0]).not.toHaveProperty('mssv');
  });
});

describe('API đọc cho app', () => {
  it('mã thiết bị sai / thiếu → 401', async () => {
    expect((await doc('/api/v1/lich', 'ma-sai-ma-sai-ma-sai-ma-sai-0000')).status).toBe(401);
    expect((await doc('/api/v1/lich', '')).status).toBe(401);
  });
  it('laptop tắt (không đẩy nữa): vẫn đọc bản cuối, cap_nhat_luc giữ giờ chụp', async () => {
    await day(MAU);
    const q = await (await doc('/api/v1/tong-quan')).json() as any;
    expect(q.bang.map((b: any) => b.bang).sort()).toEqual(['lich', 'lich_thi']);
    const l = await (await doc('/api/v1/lich')).json() as any;
    expect(l.hang).toHaveLength(1);
    expect(l.cap_nhat_luc).toBe(MAU.chup_luc);
    expect(typeof l.may_day_luc).toBe('string');
  });
  it('Inbox phân trang đủ, không cắt dòng; lọc theo môn; Hành chính la_mon = 0', async () => {
    const hang = Array.from({ length: 1234 }, (_, i) => ({ duong_dan: `Mon ${i % 3}/Bai giang/tep_${String(i).padStart(4, '0')}.pdf`, ten: `tep_${i}.pdf`,
      thu_muc: `Mon ${i % 3}`, mon_ma: `AB${1000 + (i % 3)}`, la_mon: true, danh_muc: 'Bai giang', drive_link: `https://drive.google.com/file/d/x${i}/view` }));
    hang.push({ duong_dan: 'Hành chính/giay.pdf', ten: 'giay.pdf', thu_muc: 'Hành chính', mon_ma: null as any, la_mon: false, danh_muc: null as any, drive_link: null as any });
    expect((await day({ chup_luc: MAU.chup_luc, bang: { inbox_tep: { bam: BAM('e'), hang } } })).status).toBe(200);
    const thay = new Set<string>();
    let offset = 0, total = -1;
    do {
      const p = await (await doc(`/api/v1/inbox?limit=500&offset=${offset}`)).json() as any;
      total = p.total; for (const h of p.hang) thay.add(h.duong_dan); offset += p.hang.length;
      if (!p.hang.length) break;
    } while (offset < total);
    expect(total).toBe(1235);
    expect(thay.size).toBe(1235);
    const m = await (await doc('/api/v1/inbox?mon=AB1001&limit=1')).json() as any;
    expect(m.total).toBe(411);
    const hc = await (await doc(`/api/v1/inbox?mon=${encodeURIComponent('Hành chính')}`)).json() as any;
    expect(hc.hang[0]).toMatchObject({ la_mon: 0, mon_ma: null });
    const ml = await (await doc('/api/v1/inbox/muc-luc')).json() as any;
    expect(ml.hang.reduce((a: number, r: any) => a + r.so_tep, 0)).toBe(1235);
  });
});

describe('connector MCP (OAuth)', () => {
  it('không token → 401', async () => {
    const r = await W.fetch(new Request('https://guong.test/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
    expect(r.status).toBe(401);
  });

  it('đăng ký client → đăng nhập mã chủ → token → gọi công cụ', async () => {
    await day(MAU);
    const redirect = 'https://client.test/cb';
    const reg = await W.fetch(new Request('https://guong.test/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [redirect], token_endpoint_auth_method: 'none', client_name: 'thu' }) }));
    expect(reg.status).toBe(201);
    const { client_id } = await reg.json() as any;
    const verifier = 'v'.repeat(50);
    const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const q = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 's1', scope: 'uc:doc' });
    const g = await W.fetch(new Request(`https://guong.test/authorize?${q}`));
    expect(g.status).toBe(200);
    const page = await g.text(), handle = page.match(/name="handle" value="([^"]+)"/)![1];
    const cookie = (g.headers.get('Set-Cookie') ?? '').split(';')[0];
    const post = (ma: string) => W.fetch(new Request('https://guong.test/authorize', { method: 'POST', redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: 'https://guong.test' },
      body: new URLSearchParams({ handle, ma, decision: 'approve' }) }));
    expect((await post('ma-sai-ma-sai-ma-sai-0000')).status).toBe(403);
    const ok = await post(MA_CHU);
    expect(ok.status).toBe(302);
    const code = new URL(ok.headers.get('Location')!).searchParams.get('code')!;
    const tk = await W.fetch(new Request('https://guong.test/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id, code_verifier: verifier }) }));
    expect(tk.status).toBe(200);
    const { access_token } = await tk.json() as any;
    const rpc = (body: unknown) => W.fetch(new Request('https://guong.test/mcp', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${access_token}` }, body: JSON.stringify(body) }));
    const l = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json() as any;
    expect(l.result.tools.map((t: any) => t.name)).toContain('uc_inbox');
    const c = await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'uc_lich', arguments: {} } })).json() as any;
    const kq = JSON.parse(c.result.content[0].text);
    expect(kq.total).toBe(1);
    expect(kq.cap_nhat_luc).toBe(MAU.chup_luc);
  });
});
