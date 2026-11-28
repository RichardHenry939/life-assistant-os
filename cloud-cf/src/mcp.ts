// MCP chỉ đọc (Streamable HTTP, không phiên) sau lớp OAuth. Dùng @modelcontextprotocol/sdk trực tiếp thay vì `agents`
// vì gói `agents` kéo theo rất nhiều peer (ai, react, vite...) mà connector đọc không cần; createMcpHandler của agents cũng chỉ bọc transport này.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { docBang, mucLucInbox, tongQuan } from './doc';
import type { Env } from './env';

const trang = { limit: z.number().int().min(1).max(500).optional(), offset: z.number().int().min(0).optional() };
const text = (o: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(o) }] });

export function taoMcp(env: Env): McpServer {
  const s = new McpServer({ name: 'uc-guong', version: '0.1.0' }, {
    instructions: 'Gương dữ liệu UC (chỉ đọc). Mỗi kết quả có cap_nhat_luc: laptop tắt thì dữ liệu dừng ở giờ đó, hãy nói rõ cho người dùng. Có total: lặp offset để lấy đủ.' });
  s.registerTool('uc_tong_quan', { description: 'Các bảng đã lên mây, số hàng, giờ cập nhật; trạng thái từng nguồn trường.', inputSchema: {} },
    async () => text(await tongQuan(env)));
  s.registerTool('uc_lich', { description: 'Lịch học / thi / cá nhân (14 ngày tới lúc chụp). tu, den: ISO.',
    inputSchema: { tu: z.string().optional(), den: z.string().optional(), ...trang } }, async a => text(await docBang(env, 'lich', a)));
  s.registerTool('uc_han', { description: 'Hạn (deadline) còn tới.', inputSchema: trang }, async a => text(await docBang(env, 'han', a)));
  s.registerTool('uc_thi', { description: 'Lịch thi; trang_thai du_kien (chưa rõ ngày, ngay = null) | sap_thi | da_thi.', inputSchema: trang },
    async a => text(await docBang(env, 'lich_thi', a)));
  s.registerTool('uc_ngoai_khoa', { description: 'Hoạt động ngoại khoá: nhom cua_toi (đã đăng ký) | mo (đang mở đăng ký).',
    inputSchema: { nhom: z.enum(['cua_toi', 'mo']).optional(), ...trang } }, async a => text(await docBang(env, 'ngoai_khoa', a)));
  s.registerTool('uc_inbox_muc_luc', { description: 'Mục lục Inbox: thư mục (môn) → danh mục → số tệp. "Hành chính" có la_mon = 0.', inputSchema: {} },
    async () => text(await mucLucInbox(env)));
  s.registerTool('uc_inbox', { description: 'Tệp trong Inbox (tên + link Drive, không nội dung). mon: tên thư mục hoặc mã môn; q: tìm theo tên.',
    inputSchema: { mon: z.string().optional(), danh_muc: z.string().optional(), q: z.string().optional(), ...trang } },
    async a => text(await docBang(env, 'inbox_tep', a)));
  return s;
}

export const mcpHandler = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const server = taoMcp(env);
    const t = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(t);
    return t.handleRequest(req);
  },
};
