# -*- coding: utf-8 -*-
"""Giờ thi -> PhoneLock khoá đêm, từ 15 phút trước giờ thi tới hết giờ."""
import datetime as dt
import phone_lock as P

TZ = dt.timezone(dt.timedelta(hours=7))
EVS = [{'title': 'Thi GK: Giải tích I', 'start': '2026-11-08T08:10:00+07:00', 'end': '2026-11-08T08:50:00+07:00'},
       {'title': 'Thi GK: Đại số', 'start': '2026-11-08T14:25:00+07:00', 'end': '2026-11-08T15:05:00+07:00'},
       {'title': 'Thi không giờ', 'start': '2026-11-08'}]


def t(h, m): return dt.datetime(2026, 11, 8, h, m, tzinfo=TZ)


def test_khung_thi():
    assert P.exam_until(t(7, 54), EVS) is None
    assert P.exam_until(t(7, 55), EVS) == dt.datetime.fromisoformat(EVS[0]['end'])
    assert P.exam_until(t(8, 49), EVS) and P.exam_until(t(8, 50), EVS) is None
    assert P.exam_until(t(14, 10), EVS) and P.exam_until(t(15, 5), EVS) is None
    assert P.exam_until(t(12, 0), EVS) is None


def test_mode_gio_thi_la_dem(monkeypatch):
    monkeypatch.setattr(P, 'class_until', lambda now=None: None)
    assert P.mode(t(8, 20), focus=False, nap=False, exam=True) == 'night'
    assert P.mode(t(8, 20), focus=True, nap=True, exam=False) == 'nap'


def test_doc_loi_khong_khoa(monkeypatch):
    assert P.exam_until(t(8, 20), [{'start': 'xau', 'end': 'xau'}]) is None
