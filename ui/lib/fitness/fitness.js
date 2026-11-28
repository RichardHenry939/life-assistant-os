// Luật tab Fitness: kiểm số bước / số đo, gộp số bước nhiều nguồn, chỉ số suy ra, lập bài tập tại chỗ.
// Luật lập bài tự đặt (bản cũ dùng Gemini), KHÔNG phải tư vấn y tế; có luật tốt hơn thì thay planWorkout.
/** Trần số bước nhập tay (như `max` của ô nhập bản cũ). */
export const STEPS_MAX = 100_000;
const num = (raw) => {
    const s = String(raw ?? '').trim();
    if (!/^-?\d+(\.\d+)?$/.test(s))
        return null;
    return Number(s);
};
/** Số bước nhập tay: số nguyên 0..STEPS_MAX. Trả [true, số] hoặc [false, lý do]. */
export function checkSteps(raw) {
    const n = num(raw);
    if (n === null)
        return [false, 'Nhập tổng bước hôm nay bằng chữ số.'];
    if (!Number.isInteger(n))
        return [false, 'Số bước phải là số nguyên.'];
    if (n < 0 || n > STEPS_MAX)
        return [false, 'Số bước phải từ 0 tới ' + STEPS_MAX.toLocaleString('vi-VN') + '.'];
    return [true, n];
}
/** Bước cả ngày = số lớn nhất trong các nguồn có số (điện thoại, nhập tay, giải tính). */
export function stepsToday(sources) {
    const ok = sources.filter((x) => typeof x === 'number' && Number.isFinite(x));
    return ok.length ? Math.max(...ok) : null;
}
/** Khoảng hợp lệ (tự đặt, rộng để chỉ chặn gõ nhầm). */
export const PROFILE_RANGE = {
    weight_kg: [25, 250], height_cm: [100, 230], fat_pct: [3, 60], muscle_kg: [5, 120],
};
const LABEL = { weight_kg: 'Cân nặng', height_cm: 'Chiều cao', fat_pct: '% mỡ', muscle_kg: 'Khối cơ' };
export const TYPE_MAX = 40;
/** Kiểm biểu mẫu số đo: cân nặng + chiều cao bắt buộc; % mỡ, khối cơ, thể trạng tuỳ chọn. */
export function checkProfile(raw) {
    const out = {};
    for (const k of Object.keys(PROFILE_RANGE)) {
        const s = String(raw[k] ?? '').trim();
        if (!s) {
            if (k === 'weight_kg' || k === 'height_cm')
                return [false, 'Thiếu ' + LABEL[k].toLowerCase() + '.'];
            out[k] = null;
            continue;
        }
        const n = num(s);
        const [lo, hi] = PROFILE_RANGE[k];
        if (n === null || n < lo || n > hi)
            return [false, LABEL[k] + ' phải là số từ ' + lo + ' tới ' + hi + '.'];
        out[k] = n;
    }
    const type = String(raw.type ?? '').trim();
    if (type.length > TYPE_MAX)
        return [false, 'Thể trạng tối đa ' + TYPE_MAX + ' ký tự.'];
    return [true, { weight_kg: out.weight_kg, height_cm: out.height_cm, fat_pct: out.fat_pct ?? null, muscle_kg: out.muscle_kg ?? null, type }];
}
const r1 = (x) => Math.round(x * 10) / 10;
/** Chỉ số suy ra như dòng nhỏ bản cũ: BMI, kg mỡ, bước chân (ước tính phổ biến 0,415 × chiều cao), bước/km. */
export function derived(p) {
    const h = p.height_cm / 100;
    const stride = h * 0.415;
    return {
        bmi: r1(p.weight_kg / (h * h)),
        fat_kg: p.fat_pct == null ? null : r1(p.weight_kg * p.fat_pct / 100),
        stride_m: Math.round(stride * 100) / 100,
        steps_per_km: Math.round(1000 / stride),
    };
}
export const GOAL_LABEL = { giam: 'Đốt mỡ, nhẹ khớp', tang: 'Tăng sức cơ', deu: 'Cân bằng sức bền + sức cơ' };
/** Danh mục mặc định: chỉ thảm, sàn, ghế; không dụng cụ. Thứ tự trong danh mục = thứ tự ưu tiên. */
export const DEFAULT_EXERCISES = [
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
/** Hướng bài: BMI ≥ 25 hoặc % mỡ ≥ 25 → giảm; BMI < 18,5 → tăng; còn lại → đều. */
export function goalOf(p) {
    const { bmi } = derived(p);
    if (bmi >= 25 || (p.fat_pct != null && p.fat_pct >= 25))
        return 'giam';
    if (bmi < 18.5)
        return 'tang';
    return 'deu';
}
/**
 * Lập bài trong trần `maxMin` phút: lấy khởi động, rồi giữ chỗ giãn cơ, rồi lấp bài chính theo thứ tự danh mục.
 * Mục không vừa trần ghi vào `dropped`. Không bao giờ vượt trần.
 */
export function planWorkout(p, maxMin, catalog = DEFAULT_EXERCISES) {
    const goal = goalOf(p);
    const fit = catalog.filter((x) => x.goals.includes(goal));
    let used = 0;
    const dropped = [];
    const take = (x) => { if (used + x.min <= maxMin) {
        used += x.min;
        return true;
    } dropped.push(x.name); return false; };
    const warmup = fit.filter((x) => x.part === 'warmup').filter(take);
    const cooldown = fit.filter((x) => x.part === 'cooldown').filter(take);
    const main = fit.filter((x) => x.part === 'main').filter(take);
    return { goal, focus: GOAL_LABEL[goal], warmup, main, cooldown, total_min: used, dropped };
}
