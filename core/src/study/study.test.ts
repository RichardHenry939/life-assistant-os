import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, certExpiry, certLevel, certStatus, daysBetween, peChoose, peCount, summerCheck, type CatalogCert, type PeItem } from './study.ts';

const IELTS: CatalogCert = { lang: 'Tiếng Anh', name: 'IELTS mẫu', months: 24, bands: [{ band: '5.0', lv: 3 }, { band: '6.5', lv: 4 }] };
const FOUR: CatalogCert = {
  lang: 'Tiếng Anh', name: 'Bốn kỹ năng mẫu', months: 24,
  parts: { Nghe: [{ band: '300', lv: 3 }, { band: '400', lv: 4 }], Nói: [{ band: '120', lv: 3 }, { band: '160', lv: 4 }] },
};
const JLPT: CatalogCert = { lang: 'Tiếng Nhật', name: 'JLPT mẫu', months: 0, bands: [{ band: 'N3', lv: 3 }] };

test('study: cộng tháng giống bản cũ (setUTCMonth, tràn sang tháng sau)', () => {
  assert.equal(addMonths('2025-03-01', 24), '2027-03-01');
  assert.equal(addMonths('2026-01-31', 1), '2026-03-03');
  assert.equal(daysBetween('2026-11-15', '2026-11-20'), 5);
  assert.equal(daysBetween('2026-11-20', '2026-11-15'), -5);
});

test('study: bậc theo band; nhiều kỹ năng lấy kỹ năng thấp nhất, thiếu kỹ năng → null', () => {
  assert.equal(certLevel(IELTS, '6.5'), 4);
  assert.equal(certLevel(IELTS, ''), null);
  assert.equal(certLevel(FOUR, '', { Nghe: '400', Nói: '120' }), 3);
  assert.equal(certLevel(FOUR, '', { Nghe: '400', Nói: '160' }), 4);
  assert.equal(certLevel(FOUR, '', { Nghe: '400' }), null);
});

test('study: ngày hết hạn từ ngày cấp, quên ngày cấp, không thời hạn', () => {
  assert.deepEqual(certExpiry(IELTS, { issued: '2025-03-01' }), { expiry: '2027-03-01', noExpiry: false });
  assert.deepEqual(certExpiry(IELTS, {}), { expiry: null, noExpiry: false });
  assert.deepEqual(certExpiry(IELTS, { forgot: true, expiry: '2027-01-02' }), { expiry: '2027-01-02', noExpiry: false });
  assert.deepEqual(certExpiry(JLPT, { issued: '2020-01-01' }), { expiry: null, noExpiry: true });
});

test('study: Đã có quá hạn tự sang Đã hết hạn; Mục tiêu giữ nguyên', () => {
  assert.deepEqual(certStatus('Đã có', '2027-03-01', '2026-11-15'), { muc: 'Đã có', daysLeft: 106 });
  assert.deepEqual(certStatus('Đã có', '2026-11-14', '2026-11-15'), { muc: 'Đã hết hạn', daysLeft: -1 });
  assert.deepEqual(certStatus('Đã có', null, '2026-11-15'), { muc: 'Đã có', daysLeft: null });
  assert.deepEqual(certStatus('Mục tiêu', null, '2026-11-15'), { muc: 'Mục tiêu', daysLeft: null });
});

const SEMS = ['S1', 'S2', 'S3', 'S4', 'S5'];
const items = (): PeItem[] => [
  { code: 'A1', base: 'A', level: '1', state: 'passed' },
  { code: 'A2', base: 'A', level: '2', state: 'open' },
  { code: 'B1', base: 'B', level: '1', state: 'open' },
  { code: 'B2', base: 'B', level: '2', state: 'locked' },
  { code: 'Y', base: 'Y', state: 'open' },
];

test('study: chọn môn GDTC mở khoá cấp sau; bỏ chọn khoá lại', () => {
  const [ok, msg, xs] = peChoose(items(), 'B1', 'S3', SEMS);
  assert.equal(ok, true, msg);
  assert.equal(xs.find((i) => i.code === 'B1')?.state, 'chosen');
  assert.equal(xs.find((i) => i.code === 'B1')?.sem, 'S3');
  assert.equal(xs.find((i) => i.code === 'B2')?.state, 'open');
  assert.deepEqual(peCount(xs), { passed: 1, chosen: 1 });
  const [ok2, , ys] = peChoose(xs, 'B1', '', SEMS);
  assert.equal(ok2, true);
  assert.equal(ys.find((i) => i.code === 'B1')?.state, 'open');
  assert.equal(ys.find((i) => i.code === 'B2')?.state, 'locked');
});

test('study: chặn chọn môn khoá, môn đã đạt, cấp sau học trước cấp trước, bỏ chọn khi cấp sau đã chọn', () => {
  assert.equal(peChoose(items(), 'B2', 'S3', SEMS)[0], false);
  assert.equal(peChoose(items(), 'A1', 'S3', SEMS)[0], false);
  const [, , xs] = peChoose(items(), 'B1', 'S3', SEMS);
  assert.deepEqual(peChoose(xs, 'B2', 'S3', SEMS).slice(0, 2), [false, 'B2 phải học sau kỳ của cấp trước (S3).']);
  const [ok, , ys] = peChoose(xs, 'B2', 'S4', SEMS);
  assert.equal(ok, true);
  assert.deepEqual(peChoose(ys, 'B1', '', SEMS).slice(0, 2), [false, 'Bỏ chọn B2 trước (cấp sau đã chọn).']);
  assert.equal(peChoose(items(), 'Y', 'S9', SEMS)[0], false);
});

test('study: biểu mẫu kỳ hè', () => {
  assert.deepEqual(summerCheck({ choice: '' }, 8), [false, 'Chọn học hè, nghỉ hay thực tập.']);
  assert.deepEqual(summerCheck({ choice: 'Internship', company: '  ' }, 8), [false, 'Thực tập: điền tên công ty.']);
  assert.deepEqual(summerCheck({ choice: 'Internship', company: 'Công ty mẫu' }, 8), [true, '']);
  assert.deepEqual(summerCheck({ choice: 'Study Summer', credits: '9' }, 8), [false, 'Số tín học hè từ 1 đến 8.']);
  assert.deepEqual(summerCheck({ choice: 'Study Summer', credits: '' }, 8), [true, '']);
  assert.deepEqual(summerCheck({ choice: 'Relax' }, 8), [true, '']);
});
