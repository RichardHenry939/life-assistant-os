# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho đi bộ (A2, tệp `walk`): target_for, slot, next_after, need_new_slot, military.

Không gọi walk.view (đọc Notion / app iCTSV / school/). cfg() đọc walk.CFG_FILE -> trỏ vào tmp (không có tệp
= dùng DEFAULT), các hằng MANUAL/OVERRIDE cũng trỏ vào tmp. Lịch, số bước, ngày thi đều là dữ liệu giả truyền thẳng.
"""
import datetime as dt
import random


def _t(s):
    return dt.datetime.fromisoformat(s)


def generate(tmp):
    import walk as W
    W.CFG_FILE = tmp / 'walk_config.json'
    W.MANUAL = tmp / 'walk_manual.json'
    W.OVERRIDE = tmp / 'walk_override.json'
    rnd = random.Random(20261116)
    rows = []

    def add(fn, inp, now, out, note=''):
        rows.append({'fn': fn, 'in': inp, 'state_in': None, 'now': now, 'out': out, 'state_out': None, 'note': note})

    C = W.cfg()
    assert C == W.DEFAULT, 'cfg() phải ra DEFAULT khi không có tệp cấu hình'

    # ---- target_for(day, steps_by_day, exam_days, c=None)
    def steps_weeks(start, weeks, per_week_met, t_guess=2200, rr=None):
        """Bước theo ngày từ thứ Hai `start`, mỗi tuần có `met` ngày đạt (đủ lớn) còn lại thiếu."""
        out = {}
        for w, met in enumerate(per_week_met):
            for i in range(7):
                d = start + dt.timedelta(days=7 * w + i)
                out[d.isoformat()] = 20000 if i < met else 500
        return out

    mon = dt.date(2026, 10, 5)
    tcases = [
        (dt.date(2026, 10, 7), {}, [], 'chưa có số bước -> mục tiêu khởi đầu'),
        (dt.date(2026, 10, 7), steps_weeks(mon, 1, [7]), [], 'tuần đầu (chưa hết tuần nào)'),
        (dt.date(2026, 10, 12), steps_weeks(mon, 1, [5]), [], 'tuần 1 đạt 5/7 -> +10%'),
        (dt.date(2026, 10, 12), steps_weeks(mon, 1, [4]), [], 'tuần 1 đạt 4/7 -> giữ'),
        (dt.date(2026, 10, 19), steps_weeks(mon, 2, [5, 5]), [], 'hai tuần đạt'),
        (dt.date(2026, 10, 19), steps_weeks(mon, 2, [5, 5]), ['2026-10-14'], 'tuần qua có thi -> tuần đó không tính tăng'),
        (dt.date(2026, 10, 21), steps_weeks(mon, 2, [5, 5]), ['2026-10-23'], 'tuần thi -> 1200'),
        (dt.date(2026, 10, 25), steps_weeks(mon, 2, [5, 5]), ['2026-10-19'], 'tuần thi (thứ Hai có thi, hôm nay CN)'),
        (dt.date(2026, 10, 26), steps_weeks(mon, 2, [5, 5]), ['2026-10-25'], 'thi CN tuần trước, tuần này thường'),
        (dt.date(2026, 10, 19), steps_weeks(mon, 2, [5, 5]), ['2026-10-14T08:00:00+07:00'], 'ngày thi dạng có giờ (luật tăng so chuỗi ngày)'),
        (dt.date(2027, 6, 7), steps_weeks(mon, 40, [7] * 40), [], 'đủ lâu -> chạm trần 10000'),
        (dt.date(2026, 10, 12), {'2026-10-09': 3000, '2026-10-05': 3000, '2026-10-06': 3000, '2026-10-07': 3000, '2026-10-08': 2200}, [],
         'đúng 2200 tính là đạt'),
        (dt.date(2026, 10, 12), {'2026-10-07': 99999}, ['', None], 'ngày thi rỗng / None bị bỏ'),
        (dt.date(2026, 10, 1), steps_weeks(mon, 2, [7, 7]), [], 'hôm nay trước ngày có số đầu tiên'),
    ]
    for day, st, ex, note in tcases:
        try:
            out = W.target_for(day, st, ex)
        except Exception as e:   # bản cũ ném lỗi -> ghi loại lỗi (xem khac-biet/walk.md)
            out = {'raises': type(e).__name__}
        add('target_for', {'day': day.isoformat(), 'steps_by_day': st, 'exam_days': ex}, None, out, note)
    for _ in range(20):
        nweeks = rnd.randint(1, 10)
        st = {}
        for i in range(nweeks * 7):
            if rnd.random() < 0.85:
                st[(mon + dt.timedelta(days=i)).isoformat()] = rnd.choice([0, 1500, 2200, 2420, 2700, 3200, 5000, 12000])
        ex = [(mon + dt.timedelta(days=rnd.randint(0, nweeks * 7 + 7))).isoformat() for _k in range(rnd.randint(0, 2))]
        day = mon + dt.timedelta(days=rnd.randint(0, nweeks * 7 + 7))
        add('target_for', {'day': day.isoformat(), 'steps_by_day': st, 'exam_days': ex}, None, W.target_for(day, st, ex), 'ngẫu nhiên')

    # ---- slot(events, today, minutes, c=None, after=None)
    T = '2026-11-30'

    def cls(a, b, kind='Class', d=T):
        return {'kind': kind, 'start': f'{d}T{a}:00+07:00', 'end': f'{d}T{b}:00+07:00'}

    scases = [
        ([], 20, None, 'trống -> 06:00'),
        ([cls('06:00', '08:00')], 20, None, 'khung sáng kín -> 17:00'),
        ([cls('06:00', '08:00'), cls('17:00', '19:00')], 20, None, 'cả hai khung kín -> trong nhà'),
        ([cls('06:00', '07:40')], 20, None, 'sáng chỉ còn 07:40 (nửa sau) -> thua 17:00 (nửa đầu)'),
        ([cls('06:00', '07:41')], 20, None, 'sáng còn 19 phút -> 17:00'),
        ([cls('06:30', '07:00')], 30, None, 'chen giữa: 06:00–06:30 đủ 30'),
        ([cls('06:20', '07:00')], 30, None, '06:00–06:20 không đủ; 07:00 là nửa sau -> 17:00'),
        ([cls('06:45', '08:25')], 45, None, 'buổi 06:45 -> 06:00 đủ 45'),
        ([cls('06:45', '08:25')], 50, None, '06:00–06:45 không đủ 50 -> 17:00'),
        ([cls('06:00', '08:00', 'Exam')], 20, None, 'thi cũng chặn'),
        ([cls('06:00', '08:00', 'Event')], 20, None, 'Event không chặn'),
        ([{'kind': 'Class', 'start': T, 'end': T}], 20, None, 'buổi cả ngày (không giờ) không chặn'),
        ([cls('06:00', '08:00', d='2026-12-01')], 20, None, 'buổi ngày khác không chặn'),
        ([], 20, '2026-11-30T06:30:00+07:00', 'after 06:30'),
        ([], 20, '2026-11-30T07:50:00+07:00', 'after 07:50: sáng thiếu -> 17:00'),
        ([], 20, '2026-11-30T18:30:00+07:00', 'after 18:30 -> 18:30 (nửa sau khung chiều)'),
        ([], 20, '2026-11-30T18:41:00+07:00', 'after 18:41 -> trong nhà'),
        ([], 20, '2026-11-30T07:00:00+07:00', 'after 07:00 (đúng giữa khung = nửa sau) -> 17:00'),
        ([], 20, '2026-11-30T06:59:00+07:00', 'after 06:59 vẫn nửa đầu'),
        ([], 120, None, '120 phút = cả khung'),
        ([], 121, None, '121 phút -> trong nhà'),
        ([cls('17:30', '18:00'), cls('06:00', '08:00')], 30, None, 'chiều: 17:00–17:30 đủ 30'),
        ([cls('17:00', '17:20'), cls('17:40', '18:00'), cls('06:00', '08:00')], 20, None, 'chiều chen hai buổi: 17:20'),
        ([{'kind': 'Class', 'start': f'{T}T06:10:00+07:00'}, cls('06:00', '06:05')], 20, None, 'buổi thiếu end (dài 0) vẫn đẩy khung + buổi 5 phút'),
    ]
    for ev, mins, after, note in scases:
        add('slot', {'events': ev, 'today': T, 'minutes': mins, 'after': after}, None,
            W.slot(ev, T, mins, None, _t(after) if after else None), note)
    for _ in range(14):
        ev = []
        for _k in range(rnd.randint(0, 4)):
            a = _t(f'{T}T05:30:00+07:00') + dt.timedelta(minutes=5 * rnd.randint(0, 168))
            b = a + dt.timedelta(minutes=rnd.choice([30, 45, 90, 100]))
            ev.append({'kind': rnd.choice(['Class', 'Exam', 'Event']), 'start': a.isoformat(), 'end': b.isoformat()})
        mins = rnd.choice([10, 20, 30, 45, 60])
        after = (_t(f'{T}T05:00:00+07:00') + dt.timedelta(minutes=rnd.randint(0, 900))).isoformat() if rnd.random() < 0.5 else None
        add('slot', {'events': ev, 'today': T, 'minutes': mins, 'after': after}, None,
            W.slot(ev, T, mins, None, _t(after) if after else None), 'ngẫu nhiên')

    # ---- next_after(past, now, today)
    def p(h):
        return {'start': f'{T}T{h}:00+07:00'}
    ncases = [
        ([], '2026-11-30T06:10:00+07:00', 'chưa lùi'),
        ([p('06:00')], '2026-11-30T06:30:00+07:00', 'lùi 1'),
        ([p('06:00'), p('06:30'), p('07:00')], '2026-11-30T07:30:00+07:00', 'lùi 3 lần: vẫn được sáng'),
        ([p('06:00'), p('06:30'), p('07:00'), p('07:20')], '2026-11-30T07:30:00+07:00', 'lùi lần 4 -> không trước 17:00'),
        ([p('06:00'), p('06:30'), p('07:00'), p('07:20')], '2026-11-30T17:30:00+07:00', 'lùi 4, now sau 17:00'),
        ([p('06:00'), p('06:30'), p('07:00'), p('17:00')], '2026-11-30T17:30:00+07:00', 'chiều không tính là lùi sáng'),
        ([p('11:59'), p('11:00'), p('10:00'), p('09:00')], '2026-11-30T12:00:00+07:00', '4 khung trước 12h'),
        ([p('12:00'), p('11:00'), p('10:00'), p('09:00')], '2026-11-30T12:00:00+07:00', '12:00 không tính sáng'),
        ([p('06:00')] * 5, '2026-11-30T06:00:00+07:00', '5 lần'),
    ]
    for past, now, note in ncases:
        add('next_after', {'past': past, 'today': T}, now, W.next_after(past, _t(now), T).isoformat(), note)
    for _ in range(22):
        past = [p(f'{rnd.randint(6, 18):02d}:{rnd.choice(["00", "20", "40"])}') for _k in range(rnd.randint(0, 6))]
        now = (_t(f'{T}T06:00:00+07:00') + dt.timedelta(minutes=rnd.randint(0, 780))).isoformat()
        add('next_after', {'past': past, 'today': T}, now, W.next_after(past, _t(now), T).isoformat(), 'ngẫu nhiên')

    # ---- need_new_slot(sl, now, app_at)
    SL = {'start': f'{T}T06:00:00+07:00', 'end': f'{T}T06:20:00+07:00'}
    ucases = [
        (None, '2026-11-30T05:00:00+07:00', None, 'chưa có khung'),
        ({}, '2026-11-30T05:00:00+07:00', None, 'khung rỗng'),
        ({'start': None, 'end': None, 'indoor': True}, '2026-11-30T10:00:00+07:00', None, 'khung trong nhà'),
        (SL, '2026-11-30T06:10:00+07:00', None, 'khung chưa hết'),
        (SL, '2026-11-30T06:20:00+07:00', None, 'đúng lúc hết khung'),
        (SL, '2026-11-30T06:21:00+07:00', None, 'hết khung, chưa đọc app'),
        (SL, '2026-11-30T06:21:00+07:00', '2026-11-30T06:20:00+07:00', 'đọc app đúng lúc hết khung'),
        (SL, '2026-11-30T06:21:00+07:00', '2026-11-30T06:19:00+07:00', 'đọc app trước lúc hết khung'),
        (SL, '2026-11-30T06:21:00+07:00', '2026-11-30T06:20:30', 'app_at không múi giờ (coi GMT+7)'),
        (SL, '2026-11-30T07:49:00+07:00', None, 'hết khung 89 phút, chưa đọc'),
        (SL, '2026-11-30T07:50:00+07:00', None, 'hết khung 90 phút -> xếp lại'),
        (SL, '2026-11-30T07:50:00+07:00', '2026-11-30T06:00:00+07:00', 'đọc cũ + quá 90 phút'),
        (SL, '2026-11-29T23:00:00+07:00', None, 'now trước khung'),
    ]
    for sl, now, app, note in ucases:
        add('need_new_slot', {'sl': sl, 'app_at': app}, now, W.need_new_slot(sl, _t(now), app), note)
    for _ in range(20):
        a = _t(f'{T}T06:00:00+07:00') + dt.timedelta(minutes=10 * rnd.randint(0, 72))
        sl = {'start': a.isoformat(), 'end': (a + dt.timedelta(minutes=rnd.choice([10, 20, 30]))).isoformat()}
        now = a + dt.timedelta(minutes=rnd.randint(-30, 200))
        app = (a + dt.timedelta(minutes=rnd.randint(-30, 200))).isoformat() if rnd.random() < 0.6 else None
        add('need_new_slot', {'sl': sl, 'app_at': app}, now.isoformat(), W.need_new_slot(sl, now, app), 'ngẫu nhiên')

    # ---- military(events, today)
    def mil(d):
        return {'title': 'MIL1210 · Quân sự chung', 'start': f'{d}T07:00:00+07:00'}
    M = [mil(f'2026-11-{d:02d}') for d in (9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27)]
    M2 = [mil('2026-12-10'), mil('2026-12-14'), mil('2026-12-19')]   # hở 4 ngày -> hai dải
    other = [{'title': 'IT1108 · Nhập môn', 'start': '2026-11-15T08:00:00+07:00'}, {'title': 'Quân sự MIL', 'start': '2026-11-01'}]
    for d in ('2026-11-08', '2026-11-09', '2026-11-14', '2026-11-15', '2026-11-27', '2026-11-28', '2026-12-01', '2026-12-10',
              '2026-12-12', '2026-12-14', '2026-12-16', '2026-12-19', '2026-12-20'):
        evs = M + M2 + other
        add('military', {'events': evs, 'today': d}, None, W.military(evs, d), 'đợt 09–27/11 (hở cuối tuần <= 3 ngày); 10,14 /12 cách 4 ngày tách dải')
    add('military', {'events': [], 'today': '2026-11-20'}, None, W.military([], '2026-11-20'), 'không có buổi MIL')
    add('military', {'events': other, 'today': '2026-11-20'}, None, W.military(other, '2026-11-20'), 'tiêu đề không bắt đầu MIL')
    add('military', {'events': [mil('2026-11-20')], 'today': '2026-11-20'}, None, W.military([mil('2026-11-20')], '2026-11-20'), 'một buổi')
    add('military', {'events': [{'title': 'MIL', 'start': None}], 'today': ''}, None, W.military([{'title': 'MIL', 'start': None}], ''), 'start None -> ngày rỗng')
    for _ in range(14):
        evs = [mil((dt.date(2026, 11, 1) + dt.timedelta(days=rnd.randint(0, 40))).isoformat()) for _k in range(rnd.randint(1, 8))]
        d = (dt.date(2026, 11, 1) + dt.timedelta(days=rnd.randint(0, 45))).isoformat()
        add('military', {'events': evs, 'today': d}, None, W.military(evs, d), 'ngẫu nhiên')
    return rows
