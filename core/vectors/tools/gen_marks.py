# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho mốc nhắc hạn (A2, tệp `marks`): deadlines.MARKS (qua mark_due / mark_at),
alerts.night_at, night_slots, left, head.

Chỉ gọi hàm thuần: không gọi alerts.tick/notify/toast/phone, không đọc school/ (alerts.STATE, deadlines.REVIEW...
được trỏ vào tmp cho chắc). Giờ "now" luôn do file này đặt, không dùng giờ thật.
Lưu ý: bản cũ chặn thông báo nổi ngoài 06:00–23:00 ở alerts.tick; luật đó KHÔNG nằm trong các hàm ở đây
(Q3 đã chốt bỏ luật đó — xem khac-biet/marks.md).
"""
import datetime as dt
import random

TZ = dt.timezone(dt.timedelta(hours=7))


def _iso(x):
    if isinstance(x, dt.datetime):
        return x.isoformat()
    if isinstance(x, dt.date):
        return x.isoformat()
    if isinstance(x, (list, tuple)):
        return [_iso(v) for v in x]
    return x


def _t(s):
    return dt.datetime.fromisoformat(s)


def generate(tmp):
    import deadlines as D
    import alerts as A
    D.REVIEW = tmp / 'deadline_review.json'
    D.KINDS_LOG = tmp / 'deadline_kinds.json'
    D.EXT_LOG = tmp / 'deadline_extend.json'
    A.STATE = tmp / 'alerts.json'
    rnd = random.Random(20261113)
    rows = []

    def add(fn, inp, now, out, note=''):
        rows.append({'fn': fn, 'in': inp, 'state_in': None, 'now': now, 'out': out, 'state_out': None, 'note': note})

    # ---- MARKS (bảng hằng) — một dòng mỗi loại, kèm loại lạ (mark_due rơi về 'Môn học')
    for k, v in D.MARKS.items():
        add('MARKS', {'kind': k}, None, list(v), 'phút trước hạn')

    # ---- mark_at(marks, left, grace)
    allm = sorted(set(m for v in D.MARKS.values() for m in v))
    for m in allm:
        for dl, note in ((0, 'đúng mốc'), (-D.GRACE, 'mép dưới cửa sổ grace'), (-D.GRACE - 1, 'lỡ mốc 1 phút'), (0.5, 'quá mốc nửa phút')):
            left = m + dl
            add('mark_at', {'marks': list(D.MARKS['Môn học']), 'left': left, 'grace': D.GRACE}, None,
                D.mark_at(D.MARKS['Môn học'], left), f'mốc {m}: {note}')
    # mốc trùng: hai mốc cách nhau < grace (5, 2, 1 phút) -> lấy mốc nhỏ nhất thoả
    for left in (1, 2, 3, 4, 5, 0, 0.2, -1):
        add('mark_at', {'marks': [10, 5, 2, 1], 'left': left, 'grace': 10}, None, D.mark_at((10, 5, 2, 1), left),
            'mốc trùng cửa sổ: lấy mốc nhỏ nhất chứa left')
    for _ in range(20):
        mk = sorted(rnd.sample([1, 2, 5, 10, 20, 30, 60, 180, 300, 600, 1440], rnd.randint(1, 5)), reverse=True)
        left = round(rnd.uniform(-5, 1500), 2)
        g = rnd.choice([0, 5, 10])
        add('mark_at', {'marks': mk, 'left': left, 'grace': g}, None, D.mark_at(tuple(mk), left, g), 'ngẫu nhiên')

    # ---- mark_due(x, now) -> [mốc | None, left phút]
    base = _t('2026-11-20T10:00:00+07:00')
    for kind in list(D.MARKS) + ['Loại lạ']:
        marks = D.MARKS.get(kind, D.MARKS['Môn học'])
        for m in marks[::2]:
            due = base + dt.timedelta(minutes=m)
            x = {'due': due.isoformat(), 'kind': kind}
            mk, left = D.mark_due(x, base)
            add('mark_due', x, base.isoformat(), [mk, left], f'{kind}: đúng mốc {m}')
    for due_s, note in (('2026-11-20T23:59:00+07:00', 'hạn 23:59'), ('2026-11-21T02:00:00+07:00', 'hạn 02:00'),
                        ('2026-11-20T10:00:00+07:00', 'hạn = now (left 0)'), ('2026-11-20T09:00:00+07:00', 'quá hạn')):
        for now_s in ('2026-11-20T10:00:00+07:00', '2026-11-20T22:59:00+07:00', '2026-11-20T23:49:00+07:00',
                      '2026-11-21T01:00:00+07:00', '2026-11-18T02:00:00+07:00'):
            x = {'due': due_s, 'kind': 'Môn học'}
            mk, left = D.mark_due(x, _t(now_s))
            add('mark_due', x, now_s, [mk, left], note)
    for _ in range(15):
        kind = rnd.choice(list(D.MARKS))
        now = base + dt.timedelta(minutes=rnd.randint(-3000, 3000))
        due = now + dt.timedelta(minutes=rnd.choice([1, 2, 5, 10, 20, 30, 60, 180, 300, 420, 600, 1440, 2160, 2880, 4320, 4400, 100]) - rnd.randint(0, 12))
        x = {'due': due.isoformat(), 'kind': kind}
        mk, left = D.mark_due(x, now)
        add('mark_due', x, now.isoformat(), [mk, left], 'ngẫu nhiên')

    # ---- night_at(day)
    days = ['2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28',
            '2026-10-31', '2026-12-31', '2027-01-01', '2026-02-28']
    d0 = dt.date(2026, 9, 1)
    days += [(d0 + dt.timedelta(days=rnd.randint(0, 150))).isoformat() for _ in range(22)]
    for d in days:
        out = A.night_at(dt.date.fromisoformat(d))
        add('night_at', {'day': d}, None, [list(x) for x in out], 'đầu/cuối đợt quân sự' if d[:7] == '2026-11' and d[8:] in ('08', '09', '26', '27', '28') else '')

    # ---- night_slots(w, marks)
    MH = list(D.MARKS['Môn học'])
    cases = [
        ('2026-11-01T23:59:00+07:00', [], 'hạn 23:59 (ngoài đợt)'),
        ('2026-11-01T23:59:00+07:00', MH, 'hạn 23:59 + mốc Môn học'),
        ('2026-11-02T02:00:00+07:00', [], 'hạn 02:00 -> ngày thức hôm trước'),
        ('2026-11-02T02:00:00+07:00', MH, 'hạn 02:00 + mốc'),
        ('2026-11-01T23:00:00+07:00', MH, 'mốc trùng: 3 giờ trước = 20:00 bị bỏ'),
        ('2026-11-01T23:00:00+07:00', [], 'hạn 23:00 không mốc'),
        ('2026-11-02T00:00:00+07:00', [], 'hạn 00:00'),
        ('2026-11-02T00:00:00+07:00', [240, 600], 'hạn 00:00, mốc 4h=20:00 trùng'),
        ('2026-11-01T22:00:00+07:00', [], 'đúng giờ ngủ 22:00 (ngoài đợt)'),
        ('2026-11-01T21:59:00+07:00', [], '21:59 không phải đêm'),
        ('2026-11-02T06:00:00+07:00', [], 'đúng giờ dậy 06:00: không phải đêm'),
        ('2026-11-02T05:59:00+07:00', [], '05:59 vẫn đêm'),
        ('2026-11-15T21:30:00+07:00', [], 'đợt quân sự: 21:30 là đêm, mốc cuối 21:00'),
        ('2026-11-15T21:29:00+07:00', [], 'đợt quân sự: 21:29 chưa đêm'),
        ('2026-11-15T23:59:00+07:00', MH, 'đợt quân sự hạn 23:59'),
        ('2026-11-16T04:59:00+07:00', [], 'đợt quân sự 04:59 còn đêm'),
        ('2026-11-16T05:00:00+07:00', [], 'đợt quân sự 05:00 hết đêm'),
        ('2026-11-09T05:30:00+07:00', [], 'sáng 09/11 vẫn hết 06:00'),
        ('2026-11-09T21:45:00+07:00', [], 'tối 09/11 đầu đợt'),
        ('2026-11-26T21:45:00+07:00', [], 'tối 26/11 cuối đợt'),
        ('2026-11-27T05:30:00+07:00', [], 'sáng 27/11 hết 05:00'),
        ('2026-11-27T21:45:00+07:00', [], 'tối 27/11 về 22:00 -> chưa đêm'),
        ('2026-11-27T22:30:00+07:00', [], 'tối 27/11 22:30'),
        ('2026-11-01T23:59:00+07:00', [1439 - 480 - 0.5], 'mốc lệch nửa phút với 08:00 -> bỏ (< 1 phút)'),
        ('2026-11-01T23:59:00+07:00', [1439 - 480 - 1], 'mốc lệch đúng 1 phút -> giữ'),
    ]
    for w, mk, note in cases:
        out = A.night_slots(_t(w), mk)
        add('night_slots', {'w': w, 'marks': mk}, None, _iso(out), note)
    for _ in range(12):
        w = _t('2026-10-20T00:00:00+07:00') + dt.timedelta(minutes=rnd.randint(0, 60 * 24 * 45))
        mk = rnd.choice([[], MH, list(D.MARKS['Tự luyện'])])
        add('night_slots', {'w': w.isoformat(), 'marks': mk}, None, _iso(A.night_slots(w, mk)), 'ngẫu nhiên')

    # ---- left(w, now)
    now = _t('2026-11-20T10:00:00+07:00')
    for mins in (0, 1, 59, 60, 61, 119, 1439, 2879, 2880, 2881, 4320, -1, -179, -180, -181, 0.5, 30.9):
        w = now + dt.timedelta(minutes=mins)
        add('left', {'w': w.isoformat()}, now.isoformat(), A.left(w, now), f'{mins} phút')
    for _ in range(15):
        w = now + dt.timedelta(seconds=rnd.randint(-5 * 3600, 6 * 86400))
        add('left', {'w': w.isoformat()}, now.isoformat(), A.left(w, now), 'ngẫu nhiên')

    # ---- head(name, w, what)
    names = ['Bài tập tuần 3', 'Quiz chương 2 · IT1108', 'Đăng ký học phần', 'Ôn thi giữa kỳ', '', 'Tên rất dài ' * 5]
    for i in range(32):
        w = _t('2026-11-01T00:00:00+07:00') + dt.timedelta(minutes=rnd.randint(0, 60 * 24 * 60))
        if i == 0:
            w = _t('2026-11-01T23:59:00+07:00')
        if i == 1:
            w = _t('2026-11-02T02:00:00+07:00')
        what = ['hạn', 'thi', 'sự kiện'][i % 3]
        nm = names[i % len(names)]
        add('head', {'name': nm, 'w': w.isoformat(), 'what': what}, None, A.head(nm, w, what), '')
    return rows
