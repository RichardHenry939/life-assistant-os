# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho ôn thi (A2, tệp `exam`): exam_focus.upcoming, exam_today, subject; exam_watch.exempt, review.

Lịch thi là dữ liệu giả: exam_focus nhận `evs` truyền thẳng; exam_watch.review gọi exams() -> fami.exam_events(),
nên `fami` được thế bằng module giả trong sys.modules (không import fami thật: nó đọc PDF / school/).
Không gọi exam_watch.tick (gửi thông báo, ghi school/exam_seen.json); SEEN vẫn trỏ vào tmp cho chắc.
"""
import datetime as dt
import random
import sys
import types


def generate(tmp):
    fake = types.ModuleType('fami')
    fake._evs = []
    fake.exam_events = lambda: [dict(e) for e in fake._evs]
    sys.modules['fami'] = fake
    import exam_focus as F
    import exam_watch as W
    W.SEEN = tmp / 'exam_seen.json'
    rnd = random.Random(20261115)
    rows = []

    def add(fn, inp, now, out, note=''):
        rows.append({'fn': fn, 'in': inp, 'state_in': None, 'now': now, 'out': out, 'state_out': None, 'note': note})

    def ev(code, name, start, loc='D5-101', gk=False):
        return {'title': ('Thi GK: ' if gk else 'Thi: ') + name, 'notes': (code + ' · Kỹ thuật Máy tính 04') if code else '',
                'start': start, 'location': loc}

    # Lịch mẫu có D-2, D-1, D-0 chồng nhau: thi 20/11 (IT), 21/11 (MI x2 cùng ngày), 22/11 (PH), và môn ngoài danh sách
    E1 = [
        ev('IT1108', 'Nhập môn lập trình', '2026-11-20T08:10:00+07:00'),
        ev('MI1111', 'Giải tích I', '2026-11-21T08:10:00+07:00'),
        ev('MI1141', 'Đại số', '2026-11-21T14:25:00+07:00', 'D6-208'),
        ev('PH1110', 'Vật lý đại cương I', '2026-11-22T09:00:00+07:00'),
        ev('FL1100', 'Tiếng Anh I', '2026-11-21T10:00:00+07:00'),
        ev('PE1010', 'Giáo dục thể chất A', '2026-11-21T07:00:00+07:00'),
        ev('MIL1210', 'Đường lối quốc phòng', '2026-11-22T07:00:00+07:00'),
        ev('EE2000', 'Mạch điện', '2026-11-25', ''),
        ev('ET2010', 'Kỹ thuật điện tử', '2026-11-25T13:00:00+07:00', gk=True),
        ev('', 'Môn không mã', '2026-11-21T09:00:00+07:00'),
        ev('it3000', 'Mã chữ thường', '2026-11-27T08:00:00+07:00'),
        ev('MIX101', 'Tiền tố MI không có số', '2026-11-23T08:00:00+07:00'),
    ]
    E2 = [ev('MI1111', 'Giải tích I', '2026-12-05T08:10:00+07:00'), ev('MI1111', 'Giải tích I', '2026-12-03T08:10:00+07:00')]
    days = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24',
            '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-12-01', '2026-12-02', '2026-12-03']

    def runs(fn, f):
        for d in days:
            for nm, E in (('E1', E1), ('E2', E2)):
                if nm == 'E2' and d < '2026-11-28':
                    continue
                add(fn, {'today': d, 'evs': E}, None, f(d, E), f'lịch {nm}; D-2/D-1/D-0 chồng nhau quanh 20–22/11')
        add(fn, {'today': '2026-11-20', 'evs': []}, None, f('2026-11-20', []), 'không có lịch thi')
        for _ in range(16):
            E = []
            for _k in range(rnd.randint(1, 5)):
                code = rnd.choice(['MI1111', 'PH1110', 'IT1108', 'EE2000', 'ET2010', 'FL1100', 'PE1010', 'SSH1110', ''])
                day = dt.date(2026, 12, 1) + dt.timedelta(days=rnd.randint(0, 20))
                st = day.isoformat() + (f'T{rnd.choice([7, 8, 9, 13, 14])}:{rnd.choice(["00", "10", "25"])}:00+07:00' if rnd.random() < 0.8 else '')
                E.append(ev(code, 'Môn ' + (code or 'X'), st))
            d = (dt.date(2026, 12, 1) + dt.timedelta(days=rnd.randint(0, 20))).isoformat()
            add(fn, {'today': d, 'evs': E}, None, f(d, E), 'ngẫu nhiên')

    runs('upcoming', lambda d, E: F.upcoming(d, E))
    runs('exam_today', lambda d, E: F.exam_today(d, E))
    runs('subject', lambda d, E: F.subject(d, E))

    # ---- exempt(e)
    X = [
        ev('PE1010', 'Giáo dục thể chất A', 'x'), ev('pe2000', 'Bóng rổ', 'x'), ev('MIL1210', 'Đường lối', 'x'),
        ev('MI1111', 'Giải tích I', 'x'), ev('', 'Giáo dục quốc phòng', 'x'), ev('', 'GDQP&AN', 'x'),
        ev('SSH1111', 'An ninh mạng', 'x'), ev('IT3080', 'Thể dục buổi sáng', 'x'), ev('', 'TDTT', 'x'),
        ev('PEX', 'Không số', 'x'), ev('MIL', 'MIL thiếu số', 'x'), ev('PH1110', 'Vật lý', 'x'),
        {'title': 'Thi GK: Giáo dục Thể Chất', 'notes': None, 'start': 'x'}, {'title': None, 'notes': None, 'start': 'x'},
        {'title': 'Thi: Quốc Phòng', 'notes': 'MI1111', 'start': 'x'}, ev('IT1108', 'Nhập môn lập trình', 'x', gk=True),
        {'title': 'Thi:Giải tích', 'notes': 'MIL2000 · x · y', 'start': 'x'}, {'title': 'Thi chơi', 'notes': ' PE1 ', 'start': 'x'},
    ]
    for e in X:
        add('exempt', {'e': e}, None, W.exempt(e), '')
    pool = ['Giải tích', 'Thể chất', 'quốc phòng', 'An Ninh', 'Đại số', 'Lập trình', 'TDTT nâng cao', 'Hoá học']
    for _ in range(15):
        code = rnd.choice(['PE', 'MIL', 'MI', 'IT', 'pe', 'Mil', '']) + (str(rnd.randint(1000, 9999)) if rnd.random() < 0.8 else '')
        e = ev(code, rnd.choice(pool), 'x', gk=rnd.random() < 0.3)
        add('exempt', {'e': e}, None, W.exempt(e), 'ngẫu nhiên')

    # ---- review(today, now) với fami giả
    now = '2026-11-19T09:00:00+07:00'
    for d in days:
        for nm, E in (('E1', E1), ('E2', E2)):
            fake._evs = E
            add('review', {'today': d, 'fami_exam_events': E}, now, W.review(d, dt.datetime.fromisoformat(now)),
                f'lịch {nm}; bỏ PE/MIL; gộp cùng môn lấy buổi gần nhất')
    for _ in range(4):
        E = [ev(rnd.choice(['MI1111', 'PE1010', 'IT1108', '']), rnd.choice(pool),
                (dt.date(2026, 12, 1) + dt.timedelta(days=rnd.randint(0, 9))).isoformat() + 'T08:00:00+07:00') for _k in range(4)]
        fake._evs = E
        d = (dt.date(2026, 12, 1) + dt.timedelta(days=rnd.randint(0, 9))).isoformat()
        add('review', {'today': d, 'fami_exam_events': E}, now, W.review(d, dt.datetime.fromisoformat(now)), 'ngẫu nhiên')
    fake._evs = []
    return rows
