// Ghi bài giảng, phần luật thuần: chọn bộ xử lý theo giờ dừng ghi đối chiếu TKB đã áp ghi đè; ghép đoạn phụ đề
// với đoạn chép lời từ âm thanh, ghi rõ nguồn từng đoạn. Không thu âm, không UI Automation, không gọi `claude`.
import { instantOf } from '../time/instant.ts';
import { type ClassOverride, type OverridableEvent, applyOverrides, isCancelled } from '../overrides/overrides.ts';

export type Processor = 'claude' | 'gemini';
/** Nguồn của lần dừng ghi: recorder (thu âm), phụ đề trực tiếp đang quét, hay file phụ đề Teams xuất cuối buổi. */
export type StopSource = 'recorder' | 'live_caption' | 'vtt';

export interface ClaudeState {
  ok: boolean;
  /** Lý do không chạy được (vd "hạn mức tuần ≥ trần", "mất mạng"). */
  reason?: string;
}

export interface ChooseInput {
  /** Lúc dừng ghi — ISO CÓ múi giờ (thiếu múi giờ → TzError của lõi). */
  stopAt: string;
  source: StopSource;
  /** Lịch hôm nay (gốc). Lõi tự áp `overrides` trước khi đối chiếu — một nơi cho luật NGHỈ / DỜI. */
  events: readonly OverridableEvent[];
  overrides?: readonly ClassOverride[];
  /** Claude (gói của chủ, `claude -p`) có chạy được không; không truyền = coi như được. */
  claude?: ClaudeState;
}

export interface Choice {
  processor: Processor;
  /** Lý do bằng tiếng Việt, ghi vào ghi chú buổi. */
  reason: string;
  /** Buổi học đang diễn ra lúc dừng ghi (sau khi áp ghi đè), nếu có. */
  session: { title: string; start: string; end: string } | null;
  /** true = theo luật phải là Claude nhưng Claude không chạy được → rơi về Gemini. */
  fellBack: boolean;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Buổi học (kind Class, không NGHỈ, có giờ đầu + cuối) chứa thời điểm `t`: start ≤ t < end. */
export function sessionAt(events: readonly OverridableEvent[], t: number): OverridableEvent | null {
  for (const e of events) {
    if (e.kind !== 'Class' || isCancelled(e) || !str(e.start).includes('T') || !str(e.end).includes('T')) continue;
    const a = instantOf(str(e.start));
    const b = instantOf(str(e.end));
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    // Mốc giờ kết thúc tính là "sau" (dừng đúng giờ hết tiết → Gemini) — giả định, chờ duyệt.
    if (a <= t && t < b) return e;
  }
  return null;
}

/**
 * Chọn bộ xử lý cho phần chữ của một lần dừng ghi:
 *  - nguồn là file .vtt cuối buổi → Gemini (không gấp);
 *  - dừng TRONG khung một buổi học của TKB hôm nay (đã áp ghi đè; buổi NGHỈ không tính) → Claude (model nhanh);
 *    Claude không chạy được → Gemini, ghi lý do;
 *  - còn lại (sau buổi, không trùng buổi nào) → Gemini.
 */
export function chooseProcessor(inp: ChooseInput): Choice {
  const t = instantOf(inp.stopAt);
  if (Number.isNaN(t)) throw new Error(`giờ dừng ghi không hợp lệ: '${inp.stopAt}'`);
  if (inp.source === 'vtt') {
    return { processor: 'gemini', reason: 'File phụ đề Teams xuất cuối buổi: xử lý không gấp (Gemini / Lecture Analysis).', session: null, fellBack: false };
  }
  const evs = applyOverrides(inp.events, inp.overrides ?? []);
  const s = sessionAt(evs, t);
  if (!s) {
    return { processor: 'gemini', reason: 'Dừng ghi ngoài khung buổi học của thời khoá biểu hôm nay: xử lý không gấp (Gemini).', session: null, fellBack: false };
  }
  const session = { title: str(s.title), start: str(s.start), end: str(s.end) };
  if (inp.claude && !inp.claude.ok) {
    return { processor: 'gemini', session, fellBack: true,
      reason: `Dừng ghi trong giờ học nhưng Claude không chạy được (${inp.claude.reason?.trim() || 'không rõ lý do'}): rơi về Gemini.` };
  }
  return { processor: 'claude', session, fellBack: false, reason: 'Dừng ghi trong giờ học: Claude ghi nhanh để bắt kịp buổi đang diễn ra.' };
}

// ---------- Ghép đoạn phụ đề / âm thanh ----------

export type SegSource = 'caption' | 'audio';
/** Một đoạn chữ, mốc tính bằng GIÂY kể từ lúc bắt đầu ghi. */
export interface Seg { from: number; to: number; text: string }
/** Khoảng thời gian bắt được phụ đề (giây). */
export interface Span { from: number; to: number }
export interface Block { source: SegSource; from: number; to: number; text: string }

/** Khoảng trống tối đa giữa hai đoạn phụ đề vẫn coi là "còn bắt được phụ đề" khi không có danh sách khoảng riêng. */
export const CAPTION_GAP_S = 15;
/** Đoạn âm thanh trùng khoảng phụ đề từ tỉ lệ này trở lên thì bỏ (đã có chữ phụ đề cho đoạn đó). */
export const OVERLAP_DROP = 0.5;

const okSeg = (s: Seg) => Number.isFinite(s.from) && Number.isFinite(s.to) && s.to >= s.from && str(s.text).trim() !== '';

/** Gộp các khoảng chồng / sát nhau (khoảng trống ≤ gap). */
export function mergeSpans(spans: readonly Span[], gap = 0): Span[] {
  const a = spans.filter((s) => Number.isFinite(s.from) && Number.isFinite(s.to) && s.to >= s.from).map((s) => ({ ...s })).sort((x, y) => x.from - y.from);
  const out: Span[] = [];
  for (const s of a) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to + gap) last.to = Math.max(last.to, s.to);
    else out.push(s);
  }
  return out;
}

const overlap = (s: Seg, spans: readonly Span[]) => spans.reduce((n, p) => n + Math.max(0, Math.min(s.to, p.to) - Math.max(s.from, p.from)), 0);

/**
 * Ghép phụ đề + chép lời âm thanh thành các khối có đánh dấu nguồn.
 *  - Phụ đề luôn giữ (nguồn chính khi bắt được).
 *  - Đoạn âm thanh bị bỏ nếu ≥ OVERLAP_DROP thời lượng nằm trong khoảng bắt được phụ đề (thu âm chỉ là dự phòng);
 *    đoạn âm thanh dài 0 giây thì bỏ khi mốc của nó nằm trong khoảng phụ đề.
 *  - `captionSpans` = khoảng lớp quét báo "đang bắt được phụ đề"; không có → suy từ các đoạn phụ đề (gộp khoảng trống ≤ CAPTION_GAP_S).
 *  - Đoạn liền nhau cùng nguồn gộp thành một khối. Sắp theo thời gian; hoà mốc thì phụ đề trước.
 */
export function mergeSegments(caption: readonly Seg[], audio: readonly Seg[], captionSpans?: readonly Span[]): Block[] {
  const cap = caption.filter(okSeg);
  const spans = mergeSpans(captionSpans ?? cap.map((s) => ({ from: s.from, to: s.to })), captionSpans ? 0 : CAPTION_GAP_S);
  const keepAudio = audio.filter(okSeg).filter((s) => {
    const len = s.to - s.from;
    if (len === 0) return !spans.some((p) => p.from <= s.from && s.from <= p.to);
    return overlap(s, spans) / len < OVERLAP_DROP;
  });
  const all: Block[] = [
    ...cap.map((s) => ({ source: 'caption' as const, from: s.from, to: s.to, text: s.text.trim() })),
    ...keepAudio.map((s) => ({ source: 'audio' as const, from: s.from, to: s.to, text: s.text.trim() })),
  ].sort((x, y) => x.from - y.from || (x.source === y.source ? 0 : x.source === 'caption' ? -1 : 1));
  const out: Block[] = [];
  for (const b of all) {
    const last = out[out.length - 1];
    if (last && last.source === b.source) { last.to = Math.max(last.to, b.to); last.text += ' ' + b.text; }
    else out.push({ ...b });
  }
  return out;
}

export const SOURCE_LABEL: Readonly<Record<SegSource, string>> = { caption: 'phụ đề', audio: 'âm thanh' };

/** "hh:mm:ss" (hoặc "mm:ss" khi dưới 1 giờ) của số giây kể từ lúc bắt đầu ghi. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${p(h)}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`;
}

/** Ghi chú dạng chữ: mỗi khối một dòng "[phụ đề 00:05–01:10] ...", để chủ thấy rõ đoạn nào lấy từ đâu. */
export function renderBlocks(blocks: readonly Block[]): string {
  return blocks.map((b) => `[${SOURCE_LABEL[b.source]} ${clock(b.from)}–${clock(b.to)}] ${b.text}`).join('\n');
}
