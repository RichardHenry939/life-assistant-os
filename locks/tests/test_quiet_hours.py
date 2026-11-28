# -*- coding: utf-8 -*-
"""Biên ngày của khoá đêm đợt quân sự và cờ bỏ giờ xám (quiet_hours.py), cùng các chỗ gọi vào."""
import datetime as dt
import json

import pytest

import nap as N
import phone_lock as pl
import quiet_hours as Q

TZ = dt.timezone(dt.timedelta(hours=7))
at = lambda day, h, m=0, mon=11: dt.datetime(2026, mon, day, h, m, tzinfo=TZ)


@pytest.mark.parametrize('d,start', [('2026-11-08', '22:00'), ('2026-11-09', '21:30'), ('2026-11-26', '21:30'), ('2026-11-27', '22:00'), ('2026-11-28', '22:00')])
def test_toi(d, start):
    assert Q.night_start(d) == start


@pytest.mark.parametrize('d,end', [('2026-11-08', '06:00'), ('2026-11-09', '06:00'), ('2026-11-10', '05:00'), ('2026-11-27', '05:00'), ('2026-11-28', '06:00')])
def test_sang(d, end):
    assert Q.night_end(d) == end


@pytest.mark.parametrize('now,dem', [
    (at(8, 21, 59), False), (at(8, 22, 0), True),      # tối 08/11: 22:00
    (at(9, 5, 59), True), (at(9, 6, 0), False),        # sáng 09/11: 06:00
    (at(9, 21, 29), False), (at(9, 21, 30), True),     # tối 09/11: 21:30
    (at(10, 4, 59), True), (at(10, 5, 0), False),     # sáng 10/11: 05:00
    (at(26, 21, 29), False), (at(26, 21, 30), True),   # tối 26/11: 21:30
    (at(27, 4, 59), True), (at(27, 5, 0), False),     # sáng 27/11: 05:00
    (at(27, 21, 59), False), (at(27, 22, 0), True),    # tối 27/11: 22:00
    (at(28, 5, 59), True), (at(28, 6, 0), False),      # sáng 28/11: 06:00
])
def test_is_night_bien(now, dem):
    assert Q.is_night(now) is dem
    if dem: assert pl.mode(now, focus=False, nap=False, exam=False) == 'night'


def test_is_night_doi_mui_gio():
    assert Q.is_night(dt.datetime(2026, 11, 9, 14, 30, tzinfo=dt.timezone.utc))   # 21:30 GMT+7


@pytest.mark.parametrize('d,v', [('2026-11-07', False), ('2026-11-08', True), ('2026-11-27', True), ('2026-11-28', False)])
def test_co_xam(d, v):
    assert Q.no_gray(d) is v and Q.view(d)['no_gray'] is v


def test_label_qua_nua_dem():
    assert Q.label(at(9, 21, 40)) == '21:30–05:00'    # tối 09 -> sáng 10
    assert Q.label(at(9, 2, 0)) == '22:00–06:00'      # rạng sáng 09: tối 08 và sáng 09 đều ngoài đợt
    assert Q.label(at(10, 2, 0)) == '21:30–05:00'
    assert Q.label(at(27, 23, 0)) == '22:00–06:00'    # tối 27 về như cũ, sáng 28 cũng vậy
    assert Q.label(at(8, 23, 0)) == '22:00–06:00'     # sáng 09 vẫn 06:00


def test_phone_lock_truoc_gio_cu_trong_dot():
    assert pl.mode(at(9, 21, 45), focus=False, nap=False, exam=False) == 'night'
    assert pl.mode(at(10, 5, 45), focus=False, nap=False, exam=False) != 'night'
    assert pl.mode(at(8, 21, 45), focus=False, nap=False, exam=False) != 'night'   # chưa vào đợt


@pytest.mark.parametrize('now,want', [
    (at(28, 20, 59), 'default'), (at(28, 21, 0), 'focus'), (at(28, 21, 29), 'focus'),
    (at(28, 21, 30), 'nap'), (at(28, 21, 59), 'nap'), (at(28, 22, 0), 'night'), (at(29, 5, 59), 'night'), (at(29, 6, 0), 'default'),
    (at(26, 21, 0), 'focus'), (at(26, 21, 30), 'night'),   # đợt quân sự: bậc 21:30 trùng khoá đêm tạm -> khoá đêm thắng
])
def test_khoa_toi_3_bac(now, want):
    """(chủ 26/11) lịch cứng, không cần tín hiệu: chỉ thêm chặn, bậc sau >= bậc trước."""
    assert pl.mode(now, focus=False, nap=False, exam=False) == want
    assert pl.mode(at(28, 21, 0), focus=False, nap=True, exam=False) == 'nap'   # nap đang bật không bị bậc focus hạ xuống


ORCA = 'com.facebook.orca'


@pytest.mark.parametrize('now,v', [(at(7, 23, 59), False), (at(8, 0, 0), True), (at(27, 23, 59), True), (at(28, 0, 0), False)])
def test_messenger_bien(now, v):
    assert Q.messenger_open(now) is v


@pytest.mark.parametrize('mode', ['default', 'nap', 'focus', 'class', 'night'])
def test_phone_lock_khong_khoa_messenger_trong_dot(mode):
    inst = {ORCA, 'com.facebook.katana'}
    want = pl.wanted(mode, inst, social=(ORCA,), now=at(27, 23, 59))   # có trong danh sách riêng phone_apps.json cũng không khoá
    assert ORCA not in want


def test_phone_lock_night_khoa_lai_sau_dot():
    assert ORCA in pl.wanted('night', {ORCA}, now=at(28, 0, 0))
    assert 'com.facebook.katana' in pl.wanted('night', {'com.facebook.katana', ORCA}, now=at(20, 23))   # gói khác không đổi


def test_dns_bien_messenger():
    import phone_dns as P
    # đường của app Messenger không bao giờ chặn qua DNS (app khoá bằng shell); web Messenger theo đợt
    for n in ('graph.facebook.com', 'messenger.com', 'h.facebook.com', 'edge-mqtt.facebook.com'):
        assert not P.blocked(n, 'night', at(27, 23, 59)), n
        assert not P.blocked(n, 'night', at(28, 0, 0)), n
    assert not P.blocked('www.messenger.com', 'night', at(27, 23, 59))
    assert P.blocked('www.messenger.com', 'night', at(28, 0, 0))
    assert not any(n in P.ZONES for n in ('facebook.com', 'messenger.com'))   # không giao cả miền cho laptop
    assert set(P.RETIRED_ZONES) == {'facebook.com', 'messenger.com'}
    for n in ('www.facebook.com', 'm.facebook.com', 'facebook.com', 'fb.com', 'www.youtube.com', 'r1.googlevideo.com', 'instagram.com'):
        for t in (at(8, 23), at(27, 23, 59)): assert P.blocked(n, 'night', t), n
    assert P.blocked('www.facebook.com', 'default', at(20, 12))


@pytest.fixture
def signal(tmp_path, monkeypatch):
    monkeypatch.setattr(N, 'OUT', tmp_path / 'nap.json')
    monkeypatch.setattr(N, 'WAKE', tmp_path / 'wake.json')
    monkeypatch.setattr(N, 'CHOICE', tmp_path / 'choice.json')
    monkeypatch.setattr(N, 'events', lambda post: [])
    return tmp_path / 'nap.json'


@pytest.mark.parametrize('now,want', [
    (at(8, 12), [['00:00', '06:00'], ['13:00', '15:00'], ['22:00', '24:00']]),
    (at(9, 12), [['00:00', '06:00'], ['13:00', '15:00'], ['21:30', '24:00']]),
    (at(10, 12), [['00:00', '05:00'], ['13:00', '15:00'], ['21:30', '24:00']]),
    (at(26, 12), [['00:00', '05:00'], ['13:00', '15:00'], ['21:30', '24:00']]),
    (at(27, 12), [['00:00', '05:00'], ['13:00', '15:00'], ['22:00', '24:00']]),
    (at(28, 12), [['00:00', '06:00'], ['13:00', '15:00'], ['22:00', '24:00']]),
])
def test_nap_json_spans(signal, now, want):
    d = N.write(None, now)
    assert d['spans'] == want and d['nap_spans'] == [['13:00', '15:00']]
    assert json.loads(signal.read_text(encoding='utf-8'))['spans'] == want


def test_nap_json_buoi_hoc_van_cat_vang(signal, monkeypatch):
    monkeypatch.setattr(N, 'events', lambda post: [{'kind': 'Class', 'title': 'Lớp tối', 'start': '2026-11-09T20:00:00+07:00', 'end': '2026-11-09T21:45:00+07:00'}])
    assert N.write(None, at(9, 12))['spans'][-1] == ['21:45', '24:00']
