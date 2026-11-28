# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho nhắc việc (A2, tệp `nudge`): nudge.decide, nudge._quiet, nudge.in_class.

Không gọi nudge.run (nó đọc ví, Notion qua daymode, ghi school/nudge.json và gửi toast). decide() chỉ import
alerts + quiet_hours (hàm thuần). `day` (kết quả daymode.today_view) và `last` là dữ liệu giả truyền thẳng.
nudge.STATE trỏ vào tmp cho chắc.
"""
import datetime as dt
import random

TZ = dt.timezone(dt.timedelta(hours=7))


def _t(s):
    return dt.datetime.fromisoformat(s)


def generate(tmp):
    import nudge as N
    N.STATE = tmp / 'nudge.json'
    import alerts
    alerts.STATE = tmp / 'alerts.json'
    rnd = random.Random(20261114)
    rows = []

    def add(fn, inp, now, out, note=''):
        rows.append({'fn': fn, 'in': inp, 'state_in': None, 'now': now, 'out': out, 'state_out': None, 'note': note})

    def iso(x):
        return x.isoformat() if isinstance(x, dt.datetime) else x

    TASKS = ['Đọc chương 3', 'Làm bài tập Giải tích', 'Ôn từ vựng', '', None, 'Viết báo cáo thí nghiệm ' * 6]

    def mkday(mode='Camp', n=2, done=0, plan=2.0, ests=None):
        items = []
        for i in range(n):
            it = {'task': TASKS[i % len(TASKS)], 'status': 'Done' if i < done else 'Not started'}
            if ests is not None:
                it['est'] = ests[i % len(ests)]
            items.append(it)
        return {'items': items, 'planHours': plan, 'mode': mode}

    # ---- _quiet(now, busy, in_cls, last)
    q_cases = [
        ('2026-11-20T07:59:00+07:00', False, False, None, '07:59 trước giờ nhắc'),
        ('2026-11-20T08:00:00+07:00', False, False, None, '08:00 đúng giờ mở'),
        ('2026-11-20T21:29:00+07:00', False, False, None, '21:29'),
        ('2026-11-20T21:30:00+07:00', False, False, None, '21:30 hết giờ nhắc'),
        ('2026-11-20T23:00:00+07:00', False, False, None, 'đêm'),
        ('2026-11-20T00:00:00+07:00', False, False, None, '00:00'),
        ('2026-11-20T10:00:00+07:00', True, False, None, 'đang tập trung / giải trí'),
        ('2026-11-20T10:00:00+07:00', False, True, None, 'đang trong giờ học'),
        ('2026-11-20T10:00:00+07:00', False, False, '2026-11-20T09:01:00+07:00', 'nhắc cách 59 phút'),
        ('2026-11-20T10:00:00+07:00', False, False, '2026-11-20T09:00:00+07:00', 'nhắc cách đúng 60 phút'),
        ('2026-11-20T10:00:00+07:00', False, False, '2026-11-20T10:30:00+07:00', 'last ở tương lai'),
        ('2026-11-20T01:30:00+00:00', False, False, None, 'now UTC = 08:30 GMT+7'),
        ('2026-11-20T00:59:00+00:00', False, False, None, 'now UTC = 07:59 GMT+7'),
    ]
    for now, busy, inc, last, note in q_cases:
        out = N._quiet(_t(now), busy, inc, _t(last) if last else None)
        add('_quiet', {'busy': busy, 'in_cls': inc, 'last': last}, now, out, note)
    for _ in range(25):
        now = _t('2026-11-20T00:00:00+07:00') + dt.timedelta(minutes=rnd.randint(0, 1439))
        last = (now - dt.timedelta(minutes=rnd.randint(0, 180))).isoformat() if rnd.random() < 0.5 else None
        busy, inc = rnd.random() < 0.2, rnd.random() < 0.2
        add('_quiet', {'busy': busy, 'in_cls': inc, 'last': last}, now.isoformat(),
            N._quiet(now, busy, inc, _t(last) if last else None), 'ngẫu nhiên')

    # ---- in_class(classes, now)
    C = [
        {'kind': 'Class', 'start': '2026-11-20T08:25:00+07:00', 'end': '2026-11-20T10:05:00+07:00'},
        {'kind': 'Exam', 'start': '2026-11-20T14:00:00+07:00', 'end': '2026-11-20T15:30:00+07:00'},
        {'kind': 'Event', 'start': '2026-11-20T16:00:00+07:00', 'end': '2026-11-20T17:00:00+07:00'},
        {'kind': 'Class', 'start': '2026-11-20', 'end': '2026-11-20'},
        {'kind': 'Class', 'start': '2026-11-20T18:00:00+07:00'},
        {'kind': 'Class', 'start': 'hỏngTgiờ', 'end': 'x'},
    ]
    ic_now = ['2026-11-20T08:24:00+07:00', '2026-11-20T08:25:00+07:00', '2026-11-20T10:05:00+07:00', '2026-11-20T10:06:00+07:00',
              '2026-11-20T14:30:00+07:00', '2026-11-20T16:30:00+07:00', '2026-11-20T18:00:00+07:00', '2026-11-20T18:01:00+07:00',
              '2026-11-20T12:00:00+07:00', '2026-11-20T03:00:00+00:00']
    for now in ic_now:
        add('in_class', {'classes': C}, now, N.in_class(C, _t(now)), 'lịch mẫu: Class 08:25–10:05, Exam 14–15:30, Event, cả ngày, thiếu end, hỏng')
    add('in_class', {'classes': []}, '2026-11-20T09:00:00+07:00', N.in_class([], _t('2026-11-20T09:00:00+07:00')), 'không có lịch')
    add('in_class', {'classes': None}, '2026-11-20T09:00:00+07:00', N.in_class(None, _t('2026-11-20T09:00:00+07:00')), 'None')
    for _ in range(22):
        cls = []
        for _k in range(rnd.randint(0, 3)):
            a = _t('2026-11-20T06:00:00+07:00') + dt.timedelta(minutes=5 * rnd.randint(0, 180))
            b = a + dt.timedelta(minutes=rnd.choice([45, 90, 100, 150]))
            cls.append({'kind': rnd.choice(['Class', 'Exam', 'Event']), 'start': a.isoformat(), 'end': b.isoformat()})
        now = _t('2026-11-20T06:00:00+07:00') + dt.timedelta(minutes=rnd.randint(0, 900))
        add('in_class', {'classes': cls}, now.isoformat(), N.in_class(cls, now), 'ngẫu nhiên')

    # ---- decide(now, day, focus_min, busy, in_class, last)
    d_cases = [
        ('2026-11-30T07:59:00+07:00', mkday(), 0, False, False, None, '07:59'),
        ('2026-11-30T08:00:00+07:00', mkday(), 0, False, False, None, '08:00 (ngoài đợt quân sự, giờ ngủ 22:00)'),
        ('2026-11-30T21:29:00+07:00', mkday(), 0, False, False, None, '21:29'),
        ('2026-11-30T21:30:00+07:00', mkday(), 0, False, False, None, '21:30'),
        ('2026-11-20T08:00:00+07:00', mkday(), 0, False, False, None, '08:00 trong đợt quân sự (giờ ngủ 21:30)'),
        ('2026-11-20T21:29:00+07:00', mkday(), 0, False, False, None, '21:29 trong đợt: còn 1 phút'),
        ('2026-11-30T10:00:00+07:00', mkday(mode='Rest'), 0, False, False, None, 'ngày Rest'),
        ('2026-11-30T10:00:00+07:00', mkday(mode='Rest', done=0), 500, False, False, None, 'ngày Rest dù chưa đủ'),
        ('2026-11-30T10:00:00+07:00', None, 0, False, False, None, 'day None'),
        ('2026-11-30T10:00:00+07:00', {}, 0, False, False, None, 'day rỗng'),
        ('2026-11-30T10:00:00+07:00', mkday(n=2, done=2), 0, False, False, None, 'mọi việc đã Done'),
        ('2026-11-30T10:00:00+07:00', mkday(plan=2.0), 120, False, False, None, 'đủ phút (120/120)'),
        ('2026-11-30T10:00:00+07:00', mkday(plan=2.0), 119, False, False, None, 'thiếu 1 phút'),
        ('2026-11-30T10:00:00+07:00', mkday(plan=0), 0, False, False, None, 'planHours 0 -> không nhắc'),
        ('2026-11-30T10:00:00+07:00', mkday(plan=None), 0, False, False, None, 'planHours None'),
        ('2026-11-30T10:00:00+07:00', mkday(plan=1.25, ests=[1.5, 0, 0.25, None]), 10, False, False, None, 'est lẻ, est 0/None không ghi'),
        ('2026-11-30T10:00:00+07:00', mkday(n=6, done=1, plan=3, ests=[2]), 10, False, False, None, 'tên rỗng/None/dài'),
        ('2026-11-30T10:00:00+07:00', mkday(), 0, True, False, None, 'đang tập trung'),
        ('2026-11-30T10:00:00+07:00', mkday(), 0, False, True, None, 'trong giờ học'),
        ('2026-11-30T10:00:00+07:00', mkday(), 0, False, False, '2026-11-30T09:30:00+07:00', 'nhắc trong 60 phút'),
        ('2026-11-30T10:00:00+07:00', mkday(), 0, False, False, '2026-11-30T09:00:00+07:00', 'đúng 60 phút sau lần trước'),
        ('2026-11-30T10:00:00+07:00', mkday(plan='1.5'), 0, False, False, None, 'planHours dạng chuỗi'),
        ('2026-11-30T19:59:30+07:00', mkday(), 0, False, False, None, 'giây lẻ'),
    ]
    for now, day, fm, busy, inc, last, note in d_cases:
        out = N.decide(_t(now), day, fm, busy, inc, _t(last) if last else None)
        add('decide', {'day': day, 'focus_min': fm, 'busy': busy, 'in_class': inc, 'last': last}, now, out, note)
    for _ in range(20):
        now = _t('2026-11-01T06:00:00+07:00') + dt.timedelta(days=rnd.randint(0, 40), minutes=rnd.randint(0, 17 * 60))
        day = mkday(mode=rnd.choice(['Camp', 'Camp', 'Rest', 'Normal']), n=rnd.randint(0, 4), done=rnd.randint(0, 2),
                    plan=rnd.choice([0, 0.5, 1, 2, 3.5]), ests=rnd.choice([None, [1], [0.5, 2]]))
        fm = rnd.randint(0, 240)
        last = (now - dt.timedelta(minutes=rnd.randint(10, 200))).isoformat() if rnd.random() < 0.4 else None
        add('decide', {'day': day, 'focus_min': fm, 'busy': False, 'in_class': False, 'last': last}, now.isoformat(),
            N.decide(now, day, fm, False, False, _t(last) if last else None), 'ngẫu nhiên')
    return rows
