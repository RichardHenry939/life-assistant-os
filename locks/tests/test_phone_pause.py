# -*- coding: utf-8 -*-
"""Tạm ngừng khoá điện thoại thật (phone_pause.py). Mọi file ghi vào thư mục tạm."""
import datetime as dt, json, sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import phone_dns, phone_lock as pl, phone_pause

TZ = pl.TZ
EMU, PHONE, OLD = 'emulator-5554', '100.1.2.3:5555', 'R9OLDUSB'
TRONG = dt.datetime(2026, 11, 15, 23, 0, tzinfo=TZ)       # giữa đợt, giờ đêm
SAU = dt.datetime(2026, 11, 27, 22, 0, tzinfo=TZ)          # đúng mốc hết hạn


@pytest.fixture(autouse=True)
def isolate(tmp_path, monkeypatch):
    for k, n in (('STATE', 'pl.json'), ('APPS', 'apps.json'), ('LOG', 'pl.log'), ('FORCE', 'force.json'), ('CLASS', 'class.json'), ('NAP', 'nap.json')):
        monkeypatch.setattr(pl, k, tmp_path / n)
    pl.APPS.write_text(json.dumps({'devices': [OLD, PHONE], 'games': ['com.gaijingames.wtm', 'com.roblox.client']}), encoding='utf-8')
    monkeypatch.setattr(pl, '_swept', set())
    monkeypatch.setattr(pl, 'usb_guard', lambda *a, **k: None)
    monkeypatch.setattr(pl, 'set_exit', lambda *a, **k: True)


def fake_adb(devs, inst, calls):
    def f(serial, *a, timeout=20):
        calls.append((serial, *a))
        if a[0] == 'devices': return 0, 'List of devices attached\n' + ''.join(f'{d}\tdevice\n' for d in devs)
        if a[1:3] == ('pm', 'list'): return 0, ''.join(f'package:{p}\n' for p in inst)
        if a[1:4] == ('cmd', 'package', 'suspend'): return 0, '\n'.join(f'Package {p} new suspended state: true' for p in a[6:])
        if a[1:4] == ('cmd', 'package', 'unsuspend'): return 0, '\n'.join(f'Package {p} new suspended state: false' for p in a[6:])
        if a[1:3] == ('pm', 'disable-user'): return 0, f'Package {a[-1]} new state: disabled-user'
        return 0, ''
    return f


INST = ['com.facebook.katana', 'com.discord', 'com.android.vending', 'com.gaijingames.wtm', 'com.roblox.client', 'com.Slack', 'com.bk.ctsv']


def _ghi_so():
    pl.STATE.write_text(json.dumps({'devices': {
        OLD: {'locked': {'com.discord': 'suspend', 'com.android.vending': 'disable', 'com.gaijingames.wtm': 'suspend', 'com.da.go': 'suspend'}},
        PHONE: {'locked': {'com.facebook.katana': 'suspend'}},
        EMU: {'locked': {'com.facebook.katana': 'suspend'}}}}), encoding='utf-8')


def test_moc_mot_cho():
    assert phone_pause.active(TRONG) and not phone_pause.active(SAU)
    assert not phone_pause.active(dt.datetime(2026, 11, 3, 23, 0, tzinfo=TZ))   # trước START: như cũ
    assert phone_pause.UNTIL.isoformat() == '2026-11-27T22:00:00+07:00'


def test_trong_dot_khong_khoa_va_go_het_khoa_con_sot(monkeypatch):
    _ghi_so(); calls = []
    monkeypatch.setattr(pl, 'adb', fake_adb([EMU, PHONE], INST, calls))
    r = pl.tick(TRONG, m='night')
    ph = [c for c in calls if c[0] == PHONE]
    assert not any(c[1:4] == ('shell', 'cmd', 'package') and c[4] == 'suspend' for c in ph)   # không khoá gì trên điện thoại
    assert not any('disable-user' in c for c in ph)
    uns = [c for c in ph if c[1:5] == ('shell', 'cmd', 'package', 'unsuspend')]
    assert uns and {'com.facebook.katana', 'com.discord', 'com.roblox.client'} <= set(uns[0])
    assert (PHONE, 'shell', 'pm', 'enable', '--user', '0', 'com.android.vending') in ph   # UC ghi 'disable' -> enable
    assert not any('com.gaijingames.wtm' in c for c in ph)                          # KEEP: không đụng War Thunder
    assert not any('com.Slack' in c for c in ph)                                    # app ngoài danh sách của UC: để nguyên
    st = json.loads(pl.STATE.read_text(encoding='utf-8'))['devices']
    assert st[PHONE]['locked'] == {} and st[OLD]['locked'] == {'com.gaijingames.wtm': 'suspend'}   # sổ đã sửa (gói đã gỡ cài cũng xoá)
    assert st[EMU]['locked']['com.facebook.katana'] == 'suspend' and 'com.discord' in st[EMU]['locked']   # máy ảo vẫn khoá như cũ (đêm)
    assert r['tam_ngung'].startswith('2026-11-27T22:00')


def test_trong_dot_may_ao_van_khoa(monkeypatch):
    calls = []
    monkeypatch.setattr(pl, 'adb', fake_adb([EMU], ['com.facebook.katana'], calls))
    assert pl.tick(TRONG, m='night')['locked'] == [f'{EMU}:com.facebook.katana']


def test_trong_dot_khoa_gio_hoc_khong_ap_dien_thoai(monkeypatch):
    calls = []
    monkeypatch.setattr(pl, 'adb', fake_adb([PHONE], INST, calls))
    monkeypatch.setattr(pl, 'launchable', lambda s: set(INST))
    r = pl.tick(TRONG.replace(hour=9), m='class')
    assert r['locked'] == [] and not any(c[1:5] == ('shell', 'cmd', 'package', 'suspend') for c in calls)


def test_sau_moc_khoa_lai_nhu_cu(monkeypatch):
    calls = []
    monkeypatch.setattr(pl, 'adb', fake_adb([PHONE], INST, calls))
    r = pl.tick(SAU, m='night')
    assert f'{PHONE}:com.facebook.katana' in r['locked'] and f'{PHONE}:com.gaijingames.wtm' in r['locked']
    assert 'tam_ngung' not in r


def test_dns_trong_dot_khong_chan_sau_moc_chan(monkeypatch):
    monkeypatch.setattr(phone_dns, 'emergency_open', lambda: False)   # không đọc cờ mở khẩn cấp thật
    for name in ('www.facebook.com', 'tiktok.com', 'm.youtube.com'):
        assert phone_dns.should_block(name, now=TRONG) is False
        assert phone_dns.should_block(name, now=SAU) is True
