# -*- coding: utf-8 -*-
"""Tín hiệu riêng cho khoá đêm: chỉ giờ đêm theo quiet_hours, không nút nào đổi được."""
import datetime as dt, json

import pytest

import nap as N
import quiet_hours as Q

at = lambda y, mo, d, h, m: dt.datetime(y, mo, d, h, m, tzinfo=N.TZ)


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(N, 'OUT', tmp_path / 'nap.json')
    monkeypatch.setattr(N, 'WAKE', tmp_path / 'wake.json')
    monkeypatch.setattr(N, 'CHOICE', tmp_path / 'choice.json')
    monkeypatch.setattr(N, 'events', lambda post: [])
    return tmp_path


def night(env): return json.loads((env / 'night.json').read_text(encoding='utf-8'))


def test_ghi_cung_cho_voi_nap_va_chi_gom_gio_dem(env):
    now = at(2026, 11, 12, 8, 0)
    N.write(None, now)
    assert night(env) == {'date': '2026-11-12', 'at': now.isoformat(timespec='seconds'), 'spans': [['00:00', '05:00'], ['21:30', '24:00']]}


@pytest.mark.parametrize('day,sang,toi', [('2026-11-09', '06:00', '21:30'), ('2026-11-27', '05:00', '22:00'), ('2026-11-28', '06:00', '22:00')])
def test_lay_dung_gio_tu_quiet_hours(env, day, sang, toi):
    y, mo, d = map(int, day.split('-'))
    N.write(None, at(y, mo, d, 8, 0))
    assert night(env)['spans'] == [['00:00', sang], [toi, '24:00']] == [list(p) for p in Q.spans(day)]


def test_da_day_khong_doi_tin_hieu_dem(env):
    now = at(2026, 11, 12, 14, 35)
    N.write(None, now); truoc = night(env)
    assert N.wake(None, now)['ok']
    assert N.woke('2026-11-12') == '14:35'
    assert night(env) == truoc


def test_khung_trua_da_chon_khong_doi_tin_hieu_dem(env):
    now = at(2026, 11, 12, 8, 0)
    N.write(None, now); truoc = night(env)
    (env / 'choice.json').write_text(json.dumps({'date': '2026-11-12', 'start': '10:00', 'end': '12:00'}), encoding='utf-8')
    N.write(None, now)
    assert night(env) == truoc


def test_lich_loi_van_ghi_tin_hieu_dem(env, monkeypatch):
    def hong(post): raise RuntimeError('notion chết')
    monkeypatch.setattr(N, 'events', hong)
    with pytest.raises(RuntimeError): N.write(None, at(2026, 11, 12, 8, 0))
    assert night(env)['date'] == '2026-11-12'
