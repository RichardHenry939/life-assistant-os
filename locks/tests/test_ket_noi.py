# -*- coding: utf-8 -*-
import datetime as dt, json, os, socket, struct, sys, threading, time
from pathlib import Path

import pytest

import ket_noi, phone_dns, phone_lock as pl, phone_pause

TZ = ket_noi.TZ
at = lambda d, h, m=0, mo=11: dt.datetime(2026, mo, d, h, m, tzinfo=TZ)


@pytest.fixture
def goc(tmp_path, monkeypatch):
    monkeypatch.setenv('UC_LOCKS_DIR', str(tmp_path))
    return tmp_path


def ghi(goc, ten, d): (goc / ten).write_text(json.dumps(d), encoding='utf-8')


def test_duong_dan_theo_bien_moi_truong(goc):
    assert ket_noi.tin_hieu('night.json') == goc / 'night.json'
    assert ket_noi.rieng('phone_lock.json') == goc / 'dien-thoai' / 'phone_lock.json'


def test_test_khong_tro_vao_data_locks_that():
    that = (Path(__file__).resolve().parents[2] / 'data' / 'locks').resolve()
    for p in (pl.STATE, pl.APPS, pl.NAP, pl.LOG, pl.FORCE, pl.CLASS):
        assert that not in p.resolve().parents and p.resolve().parent != that, p
    assert 'khong-co-adb' in pl.ADB


@pytest.mark.parametrize('now,dem', [(at(26, 21, 29), False), (at(26, 21, 30), True), (at(27, 4, 59), True), (at(27, 5, 0), False),
                                     (at(27, 21, 59), False), (at(27, 22, 0), True), (at(28, 5, 59), True), (at(28, 6, 0), False)])
def test_night_json_tuoi_quyet_dinh(goc, now, dem):
    sang, toi = ('05:00' if now.day <= 27 else '06:00'), ('21:30' if now.day <= 26 else '22:00')
    ghi(goc, 'night.json', {'date': now.date().isoformat(), 'at': now.isoformat(), 'spans': [['00:00', sang], [toi, '24:00']]})
    assert ket_noi.is_night(now) is dem
    assert (pl.mode(now, focus=False, nap=False, exam=False) == 'night') is dem


@pytest.mark.parametrize('sua', [
    {'date': '2026-12-04'},                                   # sai ngày
    {'at': '2026-12-05T22:15:00+07:00'},                       # cũ hơn 10 phút
    {'at': '2026-12-05T22:33:00+07:00'},                       # vượt hiện tại hơn 2 phút
    {'spans': [['00:00', '06:00'], ['24:00', '24:00']]},       # 24:00 ở giữa
    {'spans': [['00:00', '06:00']]},                           # thiếu đoạn
])
def test_night_json_hong_thi_lui_ve_gio_cung(goc, sua):
    now = at(5, 22, 30, mo=12)
    d = {'date': '2026-12-05', 'at': now.isoformat(), 'spans': [['00:00', '06:00'], ['23:00', '24:00']]}
    ghi(goc, 'night.json', {**d, **sua})
    assert ket_noi.is_night(now) is True                       # quiet_hours: 22:00
    ghi(goc, 'night.json', d)
    assert ket_noi.is_night(now) is False


def test_focus_json(goc):
    now = dt.datetime.now(TZ)
    assert ket_noi.focus_on(now) is False
    ghi(goc, 'focus.json', {'focus': True, 'until': (now + dt.timedelta(hours=1)).isoformat()})
    assert ket_noi.focus_on(now) is True and pl._focus_on() is True
    ghi(goc, 'focus.json', {'focus': True, 'until': (now + dt.timedelta(hours=9, minutes=1)).isoformat()})
    assert ket_noi.focus_on(now) is False
    ghi(goc, 'focus.json', {'focus': True, 'until': (now - dt.timedelta(minutes=1)).isoformat()})
    assert ket_noi.focus_on(now) is False
    ghi(goc, 'focus.json', {'focus': False, 'until': None})
    assert ket_noi.focus_on(now) is False
    ghi(goc, 'focus.json', {'until': (now + dt.timedelta(hours=1)).isoformat()})
    assert ket_noi.focus_on(now) is False


def test_tam_ngung_qua_tep_va_moc_cung(goc):
    sau = at(10, 12, mo=12)
    assert phone_pause.active(sau) is False
    (goc / 'dien-thoai').mkdir()
    ghi(goc, 'dien-thoai/pause.json', {'until': at(11, 0, mo=12).isoformat()})
    assert phone_pause.active(sau) is True and phone_pause.active(at(11, 0, mo=12)) is False
    assert phone_pause.active(at(15, 12)) is True              # mốc cứng của bản cũ vẫn giữ


def test_adb_gia_in_lenh(tmp_path, monkeypatch):
    log = tmp_path / 'adb.log'
    py = tmp_path / 'adb_gia.py'
    py.write_text("import sys\nopen(sys.argv[1], 'a').write(' '.join(sys.argv[2:]) + '\\n')\n"
                  "print('List of devices attached\\nemulator-5554\\tdevice') if sys.argv[2:3] == ['devices'] else None\n", encoding='utf-8')
    cmd = tmp_path / 'adb.cmd'
    cmd.write_text(f'@"{sys.executable}" -I "{py}" "{log}" %*\r\n', encoding='utf-8')
    monkeypatch.setattr(pl, 'ADB', str(cmd))
    assert pl.devices() == ['emulator-5554']
    pl.adb('emulator-5554', 'shell', 'pm', 'list', 'packages')
    assert log.read_text(encoding='utf-8').splitlines() == ['devices', '-s emulator-5554 shell pm list packages']


def test_khong_co_adb_thi_khong_thay_may():
    assert not Path(pl.ADB).exists() and pl.devices() == []


# DNS thử: chỉ 127.0.0.1, cổng 5353 (máy bận mDNS thì cổng dự phòng); lên mạng thật bị thay bằng trả lời giả.
def _cong():
    for p in (5353, 15353, 25353):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try: s.bind(('127.0.0.1', p)); return p
        except OSError: continue
        finally: s.close()
    pytest.skip('không có cổng thử')


def _hoi(name, port, qid):
    q = struct.pack('>HHHHHH', qid, 0x0100, 1, 0, 0, 0) + b''.join(bytes([len(x)]) + x.encode() for x in name.split('.')) + b'\x00\x00\x01\x00\x01'
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(3)
    try:
        s.sendto(q, ('127.0.0.1', port)); r = s.recvfrom(4096)[0]
    finally: s.close()
    assert r[:2] == q[:2]
    return r[3] & 15


@pytest.fixture(scope='module')
def dns():
    port = _cong()
    orig_fwd = phone_dns.forward
    phone_dns.forward = lambda pkt: pkt[:2] + b'\x81\x80' + pkt[4:]   # rcode 0, không đi ra mạng
    threading.Thread(target=phone_dns.serve, kwargs={'host': '127.0.0.1', 'port': port, 'log': lambda m: None}, daemon=True).start()
    time.sleep(0.3)
    yield port
    phone_dns.forward = orig_fwd


NAMES = sorted(set(phone_dns.BLOCK) | set(phone_dns.BLOCK_ALL) | set(phone_dns.NAP_ALL) | set(phone_dns.NIGHT_ALL) | set(phone_dns.ZONES)
               | {'a.' + n for n in phone_dns.BLOCK_ALL + phone_dns.NAP_ALL}
               | {'h.facebook.com', 'graph.facebook.com', 'edge-mqtt.facebook.com', 'edge-chat.messenger.com', 'r3.googlevideo.com',
                  'i.ytimg.com', 'google.com', 'zalo.me', 'linkedin.com'})


@pytest.mark.parametrize('mode', ['default', 'nap', 'focus', 'night', 'class'])
def test_dns_5353_chan_cho_dung_tung_ten(dns, monkeypatch, mode):
    monkeypatch.setattr(phone_pause, 'active', lambda now=None: False)
    monkeypatch.setattr(phone_dns, 'emergency_open', lambda: False)
    monkeypatch.setattr(phone_dns, '_mode', [mode, time.time() + 3600])
    for i, n in enumerate(NAMES):
        assert (_hoi(n, dns, i) == 3) is phone_dns.blocked(n, mode), (mode, n)
    assert _hoi('www.facebook.com', dns, 9999) == 3 and _hoi('zalo.me', dns, 9998) == 0


def test_dns_5353_tam_ngung_khong_chan(dns, monkeypatch):
    monkeypatch.setattr(phone_pause, 'active', lambda now=None: True)
    monkeypatch.setattr(phone_dns, '_mode', ['night', time.time() + 3600])
    assert all(_hoi(n, dns, i) == 0 for i, n in enumerate(('www.facebook.com', 'tiktok.com', 'm.youtube.com')))
