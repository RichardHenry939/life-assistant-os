
export const STEPS_MAX = 100_000;

const num = (raw: unknown): number | null => {
  const s = String(raw ?? '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
};

export function checkSteps(raw: unknown): [true, number] | [false, string] {
  const n = num(raw);
  if (n === null) return [false, 'Nhập tổng bước hôm nay bằng chữ số.'];
  if (!Number.isInteger(n)) return [false, 'Số bước phải là số nguyên.'];
  if (n < 0 || n > STEPS_MAX) return [false, 'Số bước phải từ 0 tới ' + STEPS_MAX.toLocaleString('vi-VN') + '.'];
  return [true, n];
}

export function stepsToday(sources: readonly (number | null | undefined)[]): number | null {
  const ok = sources.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return ok.length ? Math.max(...ok) : null;
}

export interface Profile { weight_kg: number; height_cm: number; fat_pct: number | null; muscle_kg: number | null; type: string }

export const PROFILE_RANGE = {
  weight_kg: [25, 250], height_cm: [100, 230], fat_pct: [3, 60], muscle_kg: [5, 120],
} as const;
const LABEL: Record<keyof typeof PROFILE_RANGE, string> = { weight_kg: 'Cân nặng', height_cm: 'Chiều cao', fat_pct: '% mỡ', muscle_kg: 'Khối cơ' };
export const TYPE_MAX = 40;

export function checkProfile(raw: Partial<Record<keyof Profile, unknown>>): [true, Profile] | [false, string] {
  const out: Record<string, number | null> = {};
  for (const k of Object.keys(PROFILE_RANGE) as (keyof typeof PROFILE_RANGE)[]) {
    const s = String(raw[k] ?? '').trim();
    if (!s) {
      if (k === 'weight_kg' || k === 'height_cm') return [false, 'Thiếu ' + LABEL[k].toLowerCase() + '.'];
      out[k] = null; continue;
    }
    const n = num(s);
    const [lo, hi] = PROFILE_RANGE[k];
    if (n === null || n < lo || n > hi) return [false, LABEL[k] + ' phải là số từ ' + lo + ' tới ' + hi + '.'];
    out[k] = n;
  }
  const type = String(raw.type ?? '').trim();
  if (type.length > TYPE_MAX) return [false, 'Thể trạng tối đa ' + TYPE_MAX + ' ký tự.'];
  return [true, { weight_kg: out.weight_kg as number, height_cm: out.height_cm as number, fat_pct: out.fat_pct ?? null, muscle_kg: out.muscle_kg ?? null, type }];
}

const r1 = (x: number): number => Math.round(x * 10) / 10;

export function derived(p: Profile): { bmi: number; fat_kg: number | null; stride_m: number; steps_per_km: number } {
  const h = p.height_cm / 100;
  const stride = h * 0.415;
  return {
    bmi: r1(p.weight_kg / (h * h)),
    fat_kg: p.fat_pct == null ? null : r1(p.weight_kg * p.fat_pct / 100),
    stride_m: Math.round(stride * 100) / 100,
    steps_per_km: Math.round(1000 / stride),
  };
}

export type Goal = 'giam' | 'tang' | 'deu';
export const GOAL_LABEL: Record<Goal, string> = { giam: 'Đốt mỡ, nhẹ khớp', tang: 'Tăng sức cơ', deu: 'Cân bằng sức bền + sức cơ' };
export interface Exercise { name: string; part: 'warmup' | 'main' | 'cooldown'; min: number; goals: Goal[]; dose?: string }

export const DEFAULT_EXERCISES: readonly Exercise[] = [
  { name: 'Xoay khớp cổ, vai, hông', part: 'warmup', min: 2, goals: ['giam', 'tang', 'deu'], dose: '10 vòng mỗi khớp' },
  { name: 'Đi bộ tại chỗ nâng gối', part: 'warmup', min: 1, goals: ['giam', 'tang', 'deu'], dose: '60 giây' },
  { name: 'Bước lên ghế (step-up)', part: 'main', min: 3, goals: ['giam', 'deu'], dose: '3 hiệp × 10 mỗi chân' },
  { name: 'Squat chạm ghế', part: 'main', min: 3, goals: ['giam', 'tang', 'deu'], dose: '3 hiệp × 12' },
  { name: 'Chống đẩy sàn (khó thì quỳ gối)', part: 'main', min: 3, goals: ['tang', 'deu'], dose: '3 hiệp × 8' },
  { name: 'Cầu mông', part: 'main', min: 3, goals: ['giam', 'tang', 'deu'], dose: '3 hiệp × 15' },
  { name: 'Chống đẩy dựa ghế', part: 'main', min: 3, goals: ['giam'], dose: '3 hiệp × 10' },
  { name: 'Leo núi tại chỗ', part: 'main', min: 3, goals: ['deu'], dose: '3 hiệp × 20 giây' },
  { name: 'Plank', part: 'main', min: 3, goals: ['giam', 'tang', 'deu'], dose: '3 hiệp × 30 giây' },
  { name: 'Giãn đùi trước, đùi sau', part: 'cooldown', min: 2, goals: ['giam', 'tang', 'deu'], dose: '30 giây mỗi bên' },
  { name: 'Tư thế em bé, thở sâu', part: 'cooldown', min: 1, goals: ['giam', 'tang', 'deu'], dose: '60 giây' },
];

export interface Plan { goal: Goal; focus: string; warmup: Exercise[]; main: Exercise[]; cooldown: Exercise[]; total_min: number; dropped: string[] }

export function goalOf(p: Profile): Goal {
  const { bmi } = derived(p);
  if (bmi >= 25 || (p.fat_pct != null && p.fat_pct >= 25)) return 'giam';
  if (bmi < 18.5) return 'tang';
  return 'deu';
}

export function planWorkout(p: Profile, maxMin: number, catalog: readonly Exercise[] = DEFAULT_EXERCISES): Plan {
  const goal = goalOf(p);
  const fit = catalog.filter((x) => x.goals.includes(goal));
  let used = 0;
  const dropped: string[] = [];
  const take = (x: Exercise): boolean => { if (used + x.min <= maxMin) { used += x.min; return true; } dropped.push(x.name); return false; };
  const warmup = fit.filter((x) => x.part === 'warmup').filter(take);
  const cooldown = fit.filter((x) => x.part === 'cooldown').filter(take);
  const main = fit.filter((x) => x.part === 'main').filter(take);
  return { goal, focus: GOAL_LABEL[goal], warmup, main, cooldown, total_min: used, dropped };
}
