import { type Day, toDay } from '../time/clock.ts';

export const REASON_MIN_WORDS = 60;

export const CONFIRM_WORDS: readonly string[] = [
  'hoa', 'mai', 'cam', 'lan', 'nam', 'ban', 'cao', 'xanh', 'trang', 'sang',
  'thanh', 'minh', 'linh', 'canh', 'nhanh', 'manh', 'tranh', 'binh', 'an', 'hai',
];

export function wordCount(s: string): number {
  return String(s ?? '')
    .normalize('NFC')
    .split(/\s+/u)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export interface RedClear {
  date: Day;
  reason: string;
}

export function canClearRed(today: Day, reason: string, clears: readonly RedClear[]): [boolean, string] {
  const d = toDay(today);
  if (clears.some((c) => c.date === d)) return [false, 'Hôm nay bạn đã tự xoá khung thể dục một lần rồi.'];
  const n = wordCount(reason);
  if (n < REASON_MIN_WORDS) return [false, `Lý do cần ít nhất ${REASON_MIN_WORDS} chữ (mới có ${n}).`];
  return [true, ''];
}

export function pickWord(rnd: () => number, words: readonly string[] = CONFIRM_WORDS): string {
  if (words.length === 0) throw new Error('Danh sách từ rỗng.');
  const i = Math.min(words.length - 1, Math.max(0, Math.floor(rnd() * words.length)));
  return words[i] as string;
}

const norm = (s: string): string => String(s ?? '').normalize('NFC').trim().toLowerCase();

export function checkWord(expected: string, typed: string): boolean {
  return norm(expected) !== '' && norm(expected) === norm(typed);
}

export function ddmmyy(day: Day): string {
  const d = toDay(day);
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
}

export function checkFocusDay(today: Day, dateTyped: string, word: string, typed1: string, typed2: string): [boolean, string] {
  if (String(dateTyped ?? '').trim() !== ddmmyy(today)) return [false, 'Ngày chưa đúng (gõ ngày hôm nay dạng DD/MM/YY).'];
  if (!checkWord(word, typed1)) return [false, 'Từ xác nhận (lần 1) chưa đúng.'];
  if (!checkWord(word, typed2)) return [false, 'Từ xác nhận (lần 2) chưa đúng.'];
  return [true, ''];
}
