# -*- coding: utf-8 -*-
"""Ngủ trưa linh hoạt: buổi học / thi chen vào 13–15h thì DỜI cả khung 2 giờ, không cắt ngắn.
Ước 2 tiếng sát trước và sát sau buổi chen vào (tròn 15 phút); chỉ học / thi tính là bị chiếm; trống cả hai thì hỏi chọn."""
import datetime as dt

import pytest

import nap as N

D = '2026-11-06'
at = lambda h, m: dt.datetime(2026, 11, 6, h, m, tzinfo=N.TZ)


def lop(a, b, title='Lớp', kind='Class'):
    return {'kind': kind, 'title': title, 'start': f'{D}T{a}:00+07:00', 'end': f'{D}T{b}:00+07:00'}


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(N, 'WAKE', tmp_path / 'wake.json')
    monkeypatch.setattr(N, 'OUT', tmp_path / 'nap.json')
    monkeypatch.setattr(N, 'CHOICE', tmp_path / 'choice.json')
    monkeypatch.setattr(N, '_camp', lambda today: False)


def test_khong_co_lop_giu_13_15():
    assert N.window([], D) == ('13:00', '15:00', '')
    assert N.spans([], D) == ([['13:00', '15:00']], [])


def test_lop_ngoai_khung_khong_doi():
    ev = [lop('08:25', '11:45'), lop('15:00', '17:00')]
    assert N.spans(ev, D)[0] == [['13:00', '15:00']]


def test_it1108_12h30_17h30_chi_con_truoc():   # sau 17:30 + 2 giờ quá 18:00 -> 1 khả năng, tự dời
    ev = [lop('12:30', '17:30', 'IT1108')]
    free, why = N.spans(ev, D)
    assert free == [['10:30', '12:30']]
    assert why and 'IT1108' in why[0] and '10:30–12:30' in why[0]


def test_ngay_06_11_that():
    ev = [lop('06:45', '08:15', 'MI1141'), lop('08:25', '10:05', 'MI1111'), lop('12:30', '17:30', 'IT1108')]
    assert N.window(ev, D)[:2] == ('10:30', '12:30')
    assert N.wake_min(ev, D) == '12:00'
    assert N.window([lop('08:25', '10:20'), lop('12:30', '17:30')], D)[:2] == ('10:30', '12:30')


def test_tron_15_phut():
    assert N.options([lop('14:25', '15:05')], D)[0] == [('12:15', '14:15'), ('15:15', '17:15')]


def test_trong_ca_hai_thi_hoi():
    assert N.options([lop('14:00', '16:00')], D)[0] == [('12:00', '14:00'), ('16:00', '18:00')]
    assert N.spans([lop('14:00', '16:00')], D)[0] == []   # chưa chọn: không khoá trưa
    assert N.options([lop('13:00', '14:00')], D)[0] == [('11:00', '13:00'), ('14:00', '16:00')]
    assert N.options([lop('13:00', '15:00')], D)[0] == [('11:00', '13:00'), ('15:00', '17:00')]


def test_truoc_bi_chiem_chi_con_sau():
    assert N.window([lop('11:00', '12:00'), lop('13:00', '15:00')], D)[:2] == ('15:00', '17:00')


def test_gio_an_khong_tinh_la_chiem():   # chỉ học / thi là chiếm
    assert N.options([lop('10:00', '11:30'), lop('13:30', '15:00')], D)[0] == [('11:30', '13:30'), ('15:00', '17:00')]
    assert N.window([lop('08:00', '15:45')], D, camp=True)[:2] == ('15:45', '17:45')


def test_ca_hai_bi_chiem_cach_cu():
    ev = [lop('08:00', '13:30'), lop('13:30', '16:30')]   # trước bị chiếm, sau 16:30–18:30 quá 18:00
    assert N.options(ev, D)[0] == []
    free, why = N.spans(ev, D)
    assert free == [] and any('13:30–16:30' in w for w in why)
    assert N.spans([lop('08:00', '18:00')], D)[0] == []


def test_thi_cung_doi_nghi_khong_doi():
    assert N.options([lop('13:00', '14:00', 'Thi', 'Exam')], D)[0][1] == ('14:00', '16:00')
    assert N.spans([lop('13:00', '14:00', 'NGHỈ: Lớp')], D)[0] == [['13:00', '15:00']]


def test_yellow_giu_dem():
    assert N.spans([lop('12:30', '17:30')], D, N.YELLOW)[0] == [['00:00', '06:00'], ['10:30', '12:30'], ['22:00', '24:00']]


def test_tin_hieu_ghi_khung_moi(monkeypatch):
    monkeypatch.setattr(N, 'events', lambda post: [lop('12:30', '17:30', 'IT1108')])
    d = N.write(None, at(7, 30))
    assert d['nap'] and d['nap_spans'] == [['10:30', '12:30']] and d['spans'][1] == ['10:30', '12:30']
    assert d['why'].startswith('Dời ngủ trưa sang 10:30–12:30') and d['wake_min'] == '12:00' and d['choose'] == []


def test_toi_da_day_theo_khung_doi(monkeypatch):
    monkeypatch.setattr(N, 'events', lambda post: [lop('12:30', '17:30')])
    assert not N.wake(None, at(11, 50))['ok']   # chưa đủ 90 phút
    assert not N.wake(None, at(12, 35))['ok']   # hết khung
    r = N.wake(None, at(12, 5))
    assert r['ok'] and r['signal']['nap_spans'] == [['10:30', '12:05']] and r['signal']['woke'] == '12:05'


def test_toi_da_day_khi_khong_doi_van_1430(monkeypatch):
    monkeypatch.setattr(N, 'events', lambda post: [])
    assert not N.wake(None, at(14, 29))['ok']
    assert N.wake(None, at(14, 30))['ok']


def test_hai_kha_nang_hoi_chu(monkeypatch):   # ca thật: thi 08:10–08:50 + 14:25–15:05
    ev = [lop('08:10', '08:50', 'Thi GT', 'Exam'), lop('14:25', '15:05', 'Thi ĐS', 'Exam')]
    monkeypatch.setattr(N, 'events', lambda post: ev)
    assert N.window(ev, D)[:2] == (None, None) and 'Chờ bạn chọn' in N.window(ev, D)[2]
    d = N.write(None, at(9, 0))
    assert d['nap_spans'] == [] and d['choose'] == [['12:15', '14:15'], ['15:15', '17:15']] and d['wake_min'] is None
    assert not N.choose(None, '11:00', at(9, 0))['ok']
    r = N.choose(None, '12:15', at(9, 0))
    assert r['ok'] and r['signal']['nap_spans'] == [['12:15', '14:15']] and r['signal']['choose'] == []
    assert 'bạn chọn' in r['signal']['why']
