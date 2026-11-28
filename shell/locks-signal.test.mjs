import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { isoLocal, nightDoc, napDoc, focusDoc, pauseDoc, clipNap, writeLockSignals } from './locks-signal.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const T = join(ROOT, '.tmp', 'test-locks'); mkdirSync(T, { recursive: true });
const REAL = join(ROOT, 'data', 'locks');
const CAMP = {
  sleep: '22:00', wake: '06:00',
  periods: [{ evening: { from: '2026-11-09', to: '2026-11-26' }, morning: { from: '2026-11-10', to: '2026-11-27' }, sleep: '21:30', wake: '05:00' }],
};
const at = (s) => new Date(`${s}+07:00`);

test('isoLocal ghi giờ GMT+7 có độ lệch', () => {
  assert.equal(isoLocal(new Date('2026-11-26T14:30:05Z')), '2026-11-26T21:30:05+07:00');
  assert.equal(isoLocal(new Date('2026-11-26T17:00:00Z')), '2026-11-27T00:00:00+07:00');
});

test('nightDoc: hai đoạn đêm theo đợt, về 22:00/06:00 sau đợt', () => {
  assert.deepEqual(nightDoc(at('2026-11-26T12:00:00'), CAMP), { date: '2026-11-26', at: '2026-11-26T12:00:00+07:00', spans: [['00:00', '05:00'], ['21:30', '24:00']] });
  assert.deepEqual(nightDoc(at('2026-11-27T12:00:00'), CAMP).spans, [['00:00', '05:00'], ['22:00', '24:00']]);
  assert.deepEqual(nightDoc(at('2026-11-28T00:30:00'), CAMP).spans, [['00:00', '06:00'], ['22:00', '24:00']]);
});

test('napDoc: khung mặc định 13–15, cắt ngoài 08–18, có date/at', () => {
  const d = napDoc(at('2026-11-30T12:59:00'));
  assert.deepEqual(d, { date: '2026-11-30', at: '2026-11-30T12:59:00+07:00', nap_spans: [['13:00', '15:00']], why: '' });
  assert.deepEqual(clipNap([['07:00', '09:00'], ['17:30', '19:00'], ['18:30', '19:00']]), [['08:00', '09:00'], ['17:30', '18:00']]);
  const lop = { kind: 'Class', title: 'IT1108', start: '2026-11-30T12:30:00+07:00', end: '2026-11-30T17:30:00+07:00' };
  assert.deepEqual(napDoc(at('2026-11-30T08:00:00'), { events: [lop] }).nap_spans, [['10:30', '12:30']]);
});

test('focusDoc / pauseDoc', () => {
  assert.deepEqual(focusDoc(at('2026-11-30T16:00:00')), { focus: true, until: '2026-11-30T16:00:00+07:00' });
  assert.deepEqual(focusDoc(null), { focus: false, until: null });
  assert.deepEqual(pauseDoc(at('2026-11-27T22:00:00')), { until: '2026-11-27T22:00:00+07:00' });
  assert.equal(pauseDoc(null), null);
});

test('writeLockSignals: bắt buộc thư mục, ghi đủ tệp, null gỡ tệp tạm ngừng', () => {
  assert.throws(() => writeLockSignals(undefined, {}), /thư mục/);
  const dir = mkdtempSync(join(T, 'ghi-'));
  const n = nightDoc(at('2026-11-30T12:00:00'));
  const out = writeLockSignals(dir, { night: n, focus: focusDoc(null), pause: pauseDoc(at('2026-12-01T00:00:00')) });
  assert.deepEqual(out, ['night.json', 'focus.json', 'dien-thoai/pause.json']);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'night.json'), 'utf8')), n);
  assert.equal(existsSync(join(dir, 'nap.json')), false);
  writeLockSignals(dir, { pause: null });
  assert.equal(existsSync(join(dir, 'dien-thoai', 'pause.json')), false);
});

// UC mới ghi -> bộ khoá Python đọc. Mỗi mốc một thư mục; Python đọc lần lượt bằng phone_lock.mode (không giờ thi).
const PY = `
import json, os, sys, datetime as dt
sys.path.insert(0, sys.argv[1])
import ket_noi, phone_lock
out = []
for d, now in json.loads(sys.argv[2]):
    os.environ['UC_LOCKS_DIR'] = d
    phone_lock.NAP = ket_noi.tin_hieu('nap.json')
    out.append(phone_lock.mode(dt.datetime.fromisoformat(now), exam=False))
print(json.dumps(out))
`;

function pyModes(cases) {
  // Khoá tối 3 bậc đọc Cài đặt › Giờ ngủ; trỏ UC_SETTINGS_DIR vào thư mục trống để luôn dùng lịch cứng (21:00 focus, 21:30 nap), không phụ thuộc cài đặt thật.
  const env = { ...process.env, UC_SETTINGS_DIR: join(T, 'khong-co-cai-dat') };
  const r = execFileSync('python', ['-I', '-c', PY, join(ROOT, 'locks'), JSON.stringify(cases)], { encoding: 'utf8', timeout: 60000, env });
  return JSON.parse(r.trim().split('\n').pop());
}

function caseDir(now, { quiet = CAMP, nap = true, focusUntil = null, nightAt = now } = {}) {
  const dir = mkdtempSync(join(T, 'moc-'));
  assert.notEqual(resolve(dir), resolve(REAL));
  writeLockSignals(dir, { night: nightDoc(nightAt, quiet), nap: nap ? napDoc(now) : undefined, focus: focusDoc(focusUntil) });
  return [dir, isoLocal(now)];
}

test('nối: các mốc biên night/nap/default đọc đúng ở bộ khoá Python', () => {
  const moc = [
    ['2026-11-26T20:59:00', 'default'], ['2026-11-26T21:00:00', 'focus'],
    ['2026-11-26T21:29:00', 'focus'], ['2026-11-26T21:30:00', 'night'],
    ['2026-11-27T04:59:00', 'night'], ['2026-11-27T05:00:00', 'default'],
    ['2026-11-27T21:29:00', 'focus'], ['2026-11-27T21:30:00', 'nap'],
    ['2026-11-27T21:59:00', 'nap'], ['2026-11-27T22:00:00', 'night'],
    ['2026-11-28T05:59:00', 'night'], ['2026-11-28T06:00:00', 'default'],
    ['2026-11-30T12:59:00', 'default'], ['2026-11-30T13:00:00', 'nap'],
    ['2026-11-30T14:59:00', 'nap'], ['2026-11-30T15:00:00', 'default'],
  ];
  const got = pyModes(moc.map(([s]) => caseDir(at(s))));
  assert.deepEqual(moc.map(([s, m], i) => [s, got[i]]), moc);
});

test('nối: giờ đêm lấy từ night.json, tệp cũ quá 10 phút thì lùi về giờ cứng', () => {
  const late = { sleep: '23:00', wake: '06:00', periods: [] };
  const now = at('2026-12-05T22:30:00');
  const got = pyModes([caseDir(now, { quiet: late }), caseDir(now, { quiet: late, nightAt: at('2026-12-05T22:15:00') })]);
  // 22:30 chưa tới giờ đêm 23:00 của night.json nhưng đã qua bậc tối 21:30 -> nap; tệp cũ -> giờ cứng 22:00 -> night
  assert.deepEqual(got, ['nap', 'night']);
});

// focus_on() của bộ khoá đọc đồng hồ thật, nên mốc phải là bây giờ; đêm giả đặt 23:59–24:00 để không chen vào.
test('nối: tập trung (focus.json) và tắt tập trung', (t) => {
  const now = new Date(Math.floor(Date.now() / 60000) * 60000);
  if (isoLocal(now).slice(11, 16) >= '23:58') { t.skip('sát phút đêm giả'); return; }
  const until = new Date(now.getTime() + 3600e3);
  const [d1] = caseDir(now, { quiet: { sleep: '23:59', wake: '00:00', periods: [] }, nap: false, focusUntil: until });
  const [d2] = caseDir(now, { quiet: { sleep: '23:59', wake: '00:00', periods: [] }, nap: false, focusUntil: null });
  writeFileSync(join(d1, 'nap.json'), '{}'); writeFileSync(join(d2, 'nap.json'), '{}');
  // Từ 21:00 khoá tối 3 bậc (lịch cứng) chen vào: 21:00–21:29 cả hai là focus, từ 21:30 là nap.
  const hm = isoLocal(now).slice(11, 16);
  const ky_vong = hm >= '21:30' ? ['nap', 'nap'] : hm >= '21:00' ? ['focus', 'focus'] : ['focus', 'default'];
  assert.deepEqual(pyModes([[d1, isoLocal(now)], [d2, isoLocal(now)]]), ky_vong);
});
