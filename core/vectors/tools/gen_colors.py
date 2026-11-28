# -*- coding: utf-8 -*-
"""Bộ ví dụ cho `focus_rules.color_now` bản cũ (P1.1, A2). Chạy qua gen_vectors.py.

color_now đọc 7 nguồn. Ở đây mọi nguồn là module giả cắm vào sys.modules TRƯỚC khi hàm import chúng,
dữ liệu lấy thẳng từ "in" của từng dòng (không đọc school/, không Notion):
  nap.events(post)        -> in.events            (danh sách {kind,title,start,end})
  nap.spans(ev, today)    -> (in.nap_free, [])    (phần ngủ trưa còn lại, 'HH:MM')
  sleep_tonight.lock_until(now) -> in.sleep_until (None hoặc chuỗi ISO)
  walk_phone.load()       -> {'active': in.walk_active}
  walk.view(now)          -> in.walk             ({'red', 'slot': {start,end}})
  late.prep_spans(ev, today) -> in.prep          ([[ISO, ISO], ...])
  focus_rules.camp_today(post, today) -> in.camp
quiet_hours là mã thật của bản cũ (thuần, không đọc tệp): đợt 09–27/11/2026 khoá 21:30–05:00.
Giới hạn: không kiểm được cách nap/late/walk tự tính ra nguồn (thuộc các tệp vector nap, late, walk).
out = [màu, mô tả].
"""
import datetime as dt
import random
import sys
import types

TZ = dt.timezone(dt.timedelta(hours=7))
SRC = {}


def _mod(name, **fns):
    m = types.ModuleType(name)
    for k, v in fns.items():
        setattr(m, k, v)
    sys.modules[name] = m


_mod('nap', events=lambda post: SRC['events'], spans=lambda ev, today, base=None: (SRC['nap_free'], []))
_mod('sleep_tonight', lock_until=lambda now: SRC['sleep_until'])
_mod('walk_phone', load=lambda: {'active': SRC['walk_active']})
_mod('walk', view=lambda now: SRC['walk'])
_mod('late', prep_spans=lambda ev, today: SRC['prep'])

import focus_rules  # noqa: E402

focus_rules.camp_today = lambda post, today: SRC['camp']

ROWS = []


def T(d, h, m=0, month=11):
    return dt.datetime(2026, month, d, h, m, tzinfo=TZ)


def iso(t):
    return t.isoformat(timespec='seconds')


def ev(kind, d, a, b, title='Giải tích', month=11):
    day = f'2026-{month:02d}-{d:02d}'
    return {'kind': kind, 'title': title, 'start': f'{day}T{a}:00+07:00', 'end': f'{day}T{b}:00+07:00'}


def base():
    return {'events': [], 'nap_free': [], 'sleep_until': None, 'walk_active': None,
            'walk': {'red': False, 'slot': None}, 'prep': [], 'camp': False}


def call(now, note, **kw):
    src = base()
    src.update(kw)
    SRC.clear()
    SRC.update(src)
    out = focus_rules.color_now(None, now)
    ROWS.append({'fn': 'color_now', 'in': src, 'state_in': None, 'now': iso(now), 'out': list(out),
                 'state_out': None, 'note': note})


def slot(d, a, b, month=11):
    day = f'2026-{month:02d}-{d:02d}'
    return {'red': True, 'slot': {'start': f'{day}T{a}:00+07:00', 'end': f'{day}T{b}:00+07:00'}}


def prep(d, a, b, month=11):
    day = f'2026-{month:02d}-{d:02d}'
    return [[f'{day}T{a}:00+07:00', f'{day}T{b}:00+07:00']]


def generate(tmp):
    ROWS.clear()
    # 2026-11-16 thứ Hai (trong đợt 21:30–05:00); 2026-12-02 thứ Tư (22:00–06:00); 2026-12-05 thứ Bảy.
    D = 16
    # Từng màu riêng
    call(T(D, 10), 'trắng')
    call(T(D, 9, 30), 'xanh biển: học', events=[ev('Class', D, '09:00', '10:30')])
    call(T(D, 9, 30), 'xanh biển: thi', events=[ev('Exam', D, '09:00', '10:30')])
    call(T(D, 9, 30), '"NGHỈ" trong tiêu đề: không xanh biển', events=[ev('Class', D, '09:00', '10:30', 'NGHỈ - Giải tích')])
    call(T(D, 9, 30), '"nghỉ" chữ thường: vẫn xanh biển', events=[ev('Class', D, '09:00', '10:30', 'nghỉ Giải tích')])
    call(T(D, 9, 30), 'Activity: không xanh biển', events=[ev('Activity', D, '09:00', '10:30')])
    call(T(D, 9, 0), 'đúng giờ vào học', events=[ev('Class', D, '09:00', '10:30')])
    call(T(D, 10, 30), 'đúng giờ tan: hết xanh biển', events=[ev('Class', D, '09:00', '10:30')])
    call(T(D, 8, 59), 'trước giờ học 1 phút', events=[ev('Class', D, '09:00', '10:30')])
    call(T(D, 9, 30), 'buổi học ngày khác', events=[ev('Class', D + 1, '09:00', '10:30')])
    call(T(D, 9, 30), 'start không có giờ (chỉ ngày)', events=[{'kind': 'Class', 'title': 'x', 'start': '2026-11-16', 'end': '2026-11-16'}])
    call(T(D, 9, 30), 'thiếu end: dùng start (không xanh biển)', events=[{'kind': 'Class', 'title': 'x', 'start': '2026-11-16T09:00:00+07:00'}])
    call(T(D, 21, 29), 'trước giờ đêm đợt 21:30')
    call(T(D, 21, 30), 'đúng 21:30 (đợt): vàng')
    call(T(D, 0, 0), '00:00: vàng')
    call(T(D, 4, 59), '04:59 trong đợt: vàng')
    call(T(D, 5, 0), '05:00 đúng giờ dậy trong đợt: không vàng')
    call(T(9, 5, 30), 'sáng 09/11 vẫn hết đêm lúc 06:00: vàng')
    call(T(2, 21, 45, month=12), 'ngoài đợt 21:45: chưa đêm')
    call(T(2, 22, 0, month=12), 'ngoài đợt 22:00: vàng')
    call(T(2, 5, 59, month=12), 'ngoài đợt 05:59: vàng')
    call(T(2, 6, 0, month=12), 'ngoài đợt 06:00: hết vàng (giờ ăn sáng)')
    call(T(D, 16), 'ngủ bù tối nay bật: vàng', sleep_until='2026-11-16T17:00:00+07:00')
    call(T(D, 13, 30), 'ngủ trưa còn lại: vàng', nap_free=[['13:00', '15:00']])
    call(T(D, 15, 0), 'đúng hết ngủ trưa', nap_free=[['13:00', '15:00']])
    call(T(D, 14, 0), 'ngủ trưa bị chia hai đoạn, ở giữa', nap_free=[['13:00', '13:30'], ['14:30', '15:00']])
    call(T(D, 17, 30), 'đỏ: đang đi bộ iCTSV', walk_active={'start': '2026-11-16T17:20:00+07:00'})
    call(T(D, 17, 30), 'đi bộ active thiếu start: không đỏ', walk_active={'start': ''})
    call(T(D, 17, 30), 'đỏ: khung thể dục', walk=slot(D, '17:00', '18:00'))
    call(T(D, 18, 0), 'đúng hết khung thể dục', walk=slot(D, '17:00', '18:00'))
    call(T(D, 17, 30), 'khung thể dục red=False (đủ bước)', walk=dict(slot(D, '17:00', '18:00'), red=False))
    call(T(D, 8, 50), 'tím: chuẩn bị đi học', prep=prep(D, '08:45', '09:00'))
    call(T(D, 9, 0), 'đúng hết chuẩn bị', prep=prep(D, '08:45', '09:00'))
    for t, note in [(T(D, 6, 30), 'ăn sáng 06:30'), (T(D, 7, 29), 'ăn sáng 07:29'), (T(D, 7, 30), 'hết ăn sáng 07:30 ngày thường'),
                    (T(21, 7, 45), 'thứ Bảy 07:45: còn ăn sáng'), (T(22, 7, 59), 'Chủ nhật 07:59'), (T(22, 8, 0), 'Chủ nhật 08:00 hết'),
                    (T(D, 12, 0), 'ăn trưa 12:00'), (T(D, 12, 59), 'ăn trưa 12:59'), (T(D, 13, 0), '13:00 hết ăn trưa'),
                    (T(D, 19, 0), 'ăn tối 19:00'), (T(D, 19, 59), 'ăn tối 19:59'), (T(D, 20, 0), '20:00 hết ăn tối'),
                    (T(D, 17, 45), '17:45 ngày thường: trắng')]:
        call(t, note)
    call(T(D, 17, 45), 'Camp: ăn tối 17:30–18:30', camp=True)
    call(T(D, 19, 15), 'Camp: 19:15 không còn giờ ăn', camp=True)
    call(T(21, 18, 0), 'Camp thứ Bảy 18:00', camp=True)

    # Mỗi cặp màu chồng nhau một ca (thứ tự đúng: xanh biển > vàng > đỏ > tím > trắng)
    cls = [ev('Class', D, '21:00', '22:30')]
    call(T(D, 21, 45), 'xanh biển + vàng (đêm): xanh biển thắng', events=cls)
    call(T(D, 13, 30), 'xanh biển + vàng (ngủ trưa)', events=[ev('Class', D, '13:00', '14:00')], nap_free=[['13:00', '15:00']])
    call(T(D, 16), 'xanh biển + vàng (ngủ bù)', events=[ev('Exam', D, '15:30', '17:00')], sleep_until='2026-11-16T18:00:00+07:00')
    call(T(D, 17, 30), 'xanh biển + đỏ (đi bộ)', events=[ev('Class', D, '17:00', '18:00')], walk_active={'start': '2026-11-16T17:10:00+07:00'})
    call(T(D, 17, 30), 'xanh biển + đỏ (khung)', events=[ev('Class', D, '17:00', '18:00')], walk=slot(D, '17:00', '18:00'))
    call(T(D, 12, 30), 'xanh biển + tím (ăn trưa)', events=[ev('Class', D, '12:15', '13:45')])
    call(T(D, 8, 50), 'xanh biển + tím (chuẩn bị)', events=[ev('Class', D, '08:00', '09:00')], prep=prep(D, '08:45', '09:00'))
    call(T(D, 21, 40), 'vàng (đêm) + đỏ', walk_active={'start': '2026-11-16T21:35:00+07:00'})
    call(T(D, 13, 30), 'vàng (ngủ trưa) + đỏ (khung)', nap_free=[['13:00', '15:00']], walk=slot(D, '13:00', '14:00'))
    call(T(D, 16), 'vàng (ngủ bù) + đỏ', sleep_until='2026-11-16T17:00:00+07:00', walk=slot(D, '15:30', '16:30'))
    call(T(D, 12, 30), 'vàng (ngủ trưa) + tím (ăn trưa)', nap_free=[['12:00', '14:00']])
    call(T(D, 4, 50), 'vàng (đêm) + tím (chuẩn bị)', prep=prep(D, '04:45', '05:00'))
    call(T(2, 22, 15, month=12), 'vàng + tím (Camp ăn tối không chạm đêm)', camp=True)
    call(T(D, 19, 30), 'đỏ (đi bộ) + tím (ăn tối)', walk_active={'start': '2026-11-16T19:20:00+07:00'})
    call(T(D, 12, 30), 'đỏ (khung) + tím (ăn trưa)', walk=slot(D, '12:00', '13:00'))
    call(T(D, 8, 50), 'đỏ + tím (chuẩn bị)', walk=slot(D, '08:30', '09:00'), prep=prep(D, '08:45', '09:00'))
    call(T(D, 7, 0), 'tím (chuẩn bị) + tím (ăn sáng): mô tả chuẩn bị', prep=prep(D, '06:50', '07:05'))
    call(T(D, 17, 30), 'đỏ (đi bộ) + đỏ (khung): mô tả đi bộ', walk_active={'start': '2026-11-16T17:10:00+07:00'},
         walk=slot(D, '17:00', '18:00'))
    call(T(D, 21, 40), 'vàng (đêm) + vàng (ngủ bù): mô tả đêm', sleep_until='2026-11-16T23:00:00+07:00')
    call(T(D, 9, 30), 'hai buổi: lấy buổi đầu khớp', events=[ev('Class', D, '09:00', '10:00', 'Lý'), ev('Exam', D, '09:15', '10:30', 'Hoá')])
    call(T(D, 9, 30), 'buổi NGHỈ + buổi thường chồng nhau', events=[ev('Class', D, '09:00', '10:00', 'NGHỈ Lý'), ev('Class', D, '09:15', '10:30', 'Hoá')])
    call(T(D, 12, 30), '"NGHỈ" + giờ ăn: tím', events=[ev('Class', D, '12:00', '13:30', 'NGHỈ')])

    # Ngẫu nhiên có hạt giống
    rng = random.Random(20261116)
    titles = ['Giải tích', 'NGHỈ Giải tích', 'IT1108', 'Vật lý']
    for i in range(60):
        month, d = rng.choice([(11, 16), (11, 21), (11, 27), (11, 28), (12, 2), (12, 5)])
        t = T(d, rng.randint(0, 23), rng.choice([0, 15, 29, 30, 45, 59]), month=month)
        evs = []
        for _ in range(rng.randint(0, 3)):
            a = rng.randint(6 * 60, 21 * 60)
            b = a + rng.choice([45, 90, 120, 150])
            evs.append(ev(rng.choice(['Class', 'Exam', 'Activity']), d, f'{a // 60:02d}:{a % 60:02d}',
                          f'{min(b, 1439) // 60:02d}:{min(b, 1439) % 60:02d}', rng.choice(titles), month=month))
        kw = {'events': evs, 'camp': rng.random() < 0.2}
        if rng.random() < 0.4:
            kw['nap_free'] = [['13:00', rng.choice(['14:00', '15:00'])]]
        if rng.random() < 0.15:
            kw['sleep_until'] = iso(t + dt.timedelta(hours=1))
        if rng.random() < 0.2:
            kw['walk_active'] = {'start': iso(t - dt.timedelta(minutes=10))}
        if rng.random() < 0.3:
            h = rng.choice([6, 7, 17, 18])
            kw['walk'] = slot(d, f'{h:02d}:00', f'{h:02d}:45', month=month)
        if rng.random() < 0.3:
            h = t.hour
            kw['prep'] = prep(d, f'{h:02d}:00', f'{h:02d}:15', month=month)
        call(t, f'ngẫu nhiên {i}', **kw)
    return list(ROWS)
