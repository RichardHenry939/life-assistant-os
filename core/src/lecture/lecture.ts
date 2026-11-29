import { instantOf } from '../time/instant.ts';
import { type ClassOverride, type OverridableEvent, applyOverrides, isCancelled } from '../overrides/overrides.ts';

export type Processor = 'claude' | 'gemini';
export type StopSource = 'recorder' | 'live_caption' | 'vtt';

export interface ClaudeState {
  ok: boolean;
  reason?: string;
}

export interface ChooseInput {
  stopAt: string;
  source: StopSource;
  events: readonly OverridableEvent[];
  overrides?: readonly ClassOverride[];
  claude?: ClaudeState;
}

export interface Choice {
  processor: Processor;
  reason: string;
  session: { title: string; start: string; end: string } | null;
  fellBack: boolean;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function sessionAt(events: readonly OverridableEvent[], t: number): OverridableEvent | null {
  for (const e of events) {
    if (e.kind !== 'Class' || isCancelled(e) || !str(e.start).includes('T') || !str(e.end).includes('T')) continue;
    const a = instantOf(str(e.start));
    const b = instantOf(str(e.end));
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    if (a <= t && t < b) return e;
  }
  return null;
}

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


export type SegSource = 'caption' | 'audio';
export interface Seg { from: number; to: number; text: string }
export interface Span { from: number; to: number }
export interface Block { source: SegSource; from: number; to: number; text: string }

export const CAPTION_GAP_S = 15;
export const OVERLAP_DROP = 0.5;

const okSeg = (s: Seg) => Number.isFinite(s.from) && Number.isFinite(s.to) && s.to >= s.from && str(s.text).trim() !== '';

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

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${p(h)}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`;
}

export function renderBlocks(blocks: readonly Block[]): string {
  return blocks.map((b) => `[${SOURCE_LABEL[b.source]} ${clock(b.from)}–${clock(b.to)}] ${b.text}`).join('\n');
}
