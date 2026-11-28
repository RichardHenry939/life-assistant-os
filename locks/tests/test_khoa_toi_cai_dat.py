# -*- coding: utf-8 -*-
import datetime as dt, json

import pytest

import ket_noi, phone_lock as pl, quiet_hours

TZ = ket_noi.TZ
at = lambda h, m=0: dt.datetime(2026, 12, 3, h, m, tzinfo=TZ)   # sau đợt khung đêm tạm: đêm 22:00


@pytest.fixture
def cd(tmp_path, monkeypatch):
    monkeypatch.setenv('UC_SETTINGS_DIR', str(tmp_path))
    monkeypatch.setenv('UC_LOCKS_DIR', str(tmp_path / 'locks'))
    return lambda values: (tmp_path / 'gio-ngu.json').write_text(json.dumps({'v': 1, 'values': values}), encoding='utf-8')


def test_khong_co_tep_dung_lich_cung(cd):
    assert ket_noi.gio_toi() == (quiet_hours.EVENING_FOCUS, quiet_hours.EVENING_NAP)
    assert [ket_noi.evening_level(at(h, m)) for h, m in ((20, 59), (21, 0), (21, 29), (21, 30))] == [None, 'focus', 'focus', 'nap']


def test_chinh_som_hon_co_hieu_luc(cd):
    cd({'toi_tap_trung': '20:00', 'toi_ngu_trua': '20:45'})
    assert ket_noi.gio_toi() == ('20:00', '20:45')
    assert ket_noi.evening_level(at(19, 59)) is None
    assert ket_noi.evening_level(at(20, 0)) == 'focus'
    assert ket_noi.evening_level(at(20, 45)) == 'nap'


def test_tep_sua_tay_muon_hon_hoac_hong_khong_noi_duoc(cd):
    cd({'toi_tap_trung': '21:45', 'toi_ngu_trua': '23:00'})
    assert ket_noi.gio_toi() == ('21:00', '21:30')
    cd({'toi_tap_trung': '17:00', 'toi_ngu_trua': '25:00'})
    assert ket_noi.gio_toi() == ('21:00', '21:30')
    cd({'toi_tap_trung': 2100})
    assert ket_noi.gio_toi() == ('21:00', '21:30')


def test_bac_tap_trung_khong_muon_hon_bac_ngu_trua(cd):
    cd({'toi_ngu_trua': '20:30'})
    assert ket_noi.gio_toi() == ('20:30', '20:30')
    assert ket_noi.evening_level(at(20, 30)) == 'nap'


def test_phone_lock_mode_doc_gio_toi_tu_cai_dat(cd, monkeypatch):
    monkeypatch.setattr(pl, 'class_until', lambda now: None)
    monkeypatch.setattr(pl, '_forced_night', lambda now: False)
    cd({'toi_tap_trung': '20:00', 'toi_ngu_trua': '20:30'})
    assert pl.mode(at(20, 10), focus=False, nap=False, exam=False) == 'focus'
    assert pl.mode(at(20, 40), focus=False, nap=False, exam=False) == 'nap'
    assert pl.mode(at(22, 0), focus=False, nap=False, exam=False) == 'night'
    assert pl.mode(at(19, 0), focus=False, nap=False, exam=False) == 'default'
