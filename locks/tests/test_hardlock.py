# -*- coding: utf-8 -*-
# Test giả lập: không liệt kê / đóng / giết tiến trình thật; máy được thay bằng dict giả.
import datetime as dt, json, os
import hardlock as H

TZ = H.TZ
NOW = dt.datetime(2026, 11, 27, 7, 0, tzinfo=TZ)
UC = H.UC_GOC


def doc(**k):
    d = {'on': True, 'at': NOW.isoformat(), 'until': (NOW + dt.timedelta(minutes=30)).isoformat(),
         'reason': 'đi học', 'allow': ['uc', 'moonlight', 'tailscale']}
    d.update(k); return d


def P(pid, name, path='', cmd='', sess=1, ppid=1):
    return {'ProcessId': pid, 'ParentProcessId': ppid, 'Name': name, 'ExecutablePath': path, 'CommandLine': cmd, 'SessionId': sess}


PROCS = [
    P(10, 'explorer.exe', r'C:\Windows\explorer.exe'),
    P(11, 'svchost.exe', r'C:\Windows\System32\svchost.exe', sess=0),
    P(12, 'node.exe', r'C:\Program Files\nodejs\node.exe', f'node {UC}\\shell\\server.mjs'),
    P(13, 'llama-server.exe', r'C:\Users\x\.lmstudio\llama-server.exe', '--port 8421', ppid=12),
    P(14, 'chrome.exe', r'C:\Program Files\Google\Chrome\Application\chrome.exe', 'chrome.exe'),
    P(15, 'chrome.exe', r'C:\Program Files\Google\Chrome\Application\chrome.exe', f'chrome.exe --user-data-dir={UC}\\data\\hardlock-uc-window'),
    P(16, 'claude.exe', r'C:\Users\x\AppData\Local\AnthropicClaude\claude.exe'),
    P(17, 'node.exe', r'C:\Program Files\nodejs\node.exe', r'node C:\npm\node_modules\@anthropic-ai\claude-code\cli.js'),
    P(18, 'powershell.exe', r'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe', r'powershell -File C:\Users\x\.claude\x.ps1'),
    P(19, 'WINWORD.EXE', r'C:\Program Files\Microsoft Office\WINWORD.EXE'),
    P(20, 'Moonlight.exe', r'C:\Program Files\Moonlight\Moonlight.exe'),
    P(21, 'tailscale-ipn.exe', r'C:\Program Files\Tailscale\tailscale-ipn.exe'),
    P(22, 'game.exe', r'D:\Games\game.exe'),
    P(23, 'ChatGPT.exe', r'C:\Program Files\WindowsApps\ChatGPT.exe'),
    P(24, 'pythonw.exe', r'C:\Python\pythonw.exe', r'pythonw D:\x\agentchattr\run.py'),
    P(25, 'OneDrive.exe', r'C:\Users\x\OneDrive.exe'),
    P(26, 'python.exe', r'C:\Python\python.exe', f'python {UC}\\locks\\chay.py'),
]
WINS = {14: [1401], 15: [1501], 19: [1901], 20: [2001], 22: [2201], 10: [1001]}


class May:
    def __init__(self, procs=PROCS, wins=WINS):
        self.p, self.w, self.closed, self.killed, self.uc_win = procs, wins, [], [], 0
        self.d = {'procs': lambda: self.p, 'wins': lambda: self.w, 'close': self.closed.extend,
                  'kill': lambda pid: self.killed.append(pid) or True, 'uc_window': self._uc}
    def _uc(self): self.uc_win += 1


def test_trang_thai_va_tu_tha():
    assert H.trang_thai(doc(), NOW)[0] is True
    assert H.trang_thai(doc(), NOW + dt.timedelta(minutes=31))[0] is False          # hết hạn tự tha
    assert H.trang_thai(doc(on=False), NOW)[0] is False
    assert H.trang_thai({'on': True}, NOW)[0] is False                              # hỏng dạng -> không khoá
    assert H.trang_thai(doc(until='2026-11-27T09:00'), NOW)[0] is False            # thiếu múi giờ
    assert H.trang_thai(doc(at=(NOW + dt.timedelta(minutes=10)).isoformat()), NOW)[0] is False  # tín hiệu từ tương lai
    on, until, *_ = H.trang_thai(doc(until=(NOW + dt.timedelta(hours=9)).isoformat()), NOW)
    assert on and until == NOW + dt.timedelta(hours=3)                              # trần 3 giờ
    assert H.trang_thai(doc(allow=['uc', 'claude', 'game']), NOW)[2] == {'uc'}      # tín hiệu không xin thêm ngoại lệ được


def test_ke_hoach_ngoai_le_va_chan_ai():
    k = {pid: v for pid, _, v in H.lap_ke_hoach(PROCS, {'uc', 'moonlight', 'tailscale'})}
    for giu in (10, 11, 12, 13, 15, 18, 20, 21, 26): assert giu not in k, giu      # hệ thống, UC + con, Moonlight, Tailscale, script nền
    for ai in (16, 17, 23, 24): assert k[ai] == 'ai'                                # mọi AI kể cả Claude Code (node)
    assert k[14] == 'dong' and k[19] == 'giet' and k[22] == 'giet' and k[25] == 'giet'


def test_khong_uc_thi_dong_ca_cua_so_uc():
    k = {pid: v for pid, _, v in H.lap_ke_hoach(PROCS, set())}
    assert k[15] == 'dong' and k[20] == 'giet'
    assert 12 not in k                                                              # node UC vẫn là thông dịch -> giữ


def test_nhip_khoa_that_gia_lap():
    m, logs = May(), []
    bk = H.BoKhoa(may=m.d, log=logs.append)
    bk.nhip(NOW, doc(), True)
    assert m.uc_win == 1 and set(m.killed) == {16, 17, 23, 24}                     # AI giết ngay
    assert set(m.closed) == {1401, 1901, 2201}                                     # Chrome người dùng, Word, game: WM_CLOSE
    assert 1501 not in m.closed and 2001 not in m.closed and 1001 not in m.closed
    m.killed.clear()
    bk.nhip(NOW + dt.timedelta(seconds=5), doc(), True)
    assert set(m.killed) == {16, 17, 23, 24}                                       # chưa hết gia hạn: chưa giết Word
    bk.nhip(NOW + dt.timedelta(seconds=12), doc(), True)
    assert 19 in m.killed and 22 in m.killed and 14 not in m.killed                # Chrome không bao giờ bị giết
    assert 25 not in m.killed                                                       # app khay chưa từng có cửa sổ: không đụng
    assert any('KHOA' in l for l in logs)


def test_co_tat_hoac_het_han_thi_khong_dung_gi():
    m, logs = May(), []
    bk = H.BoKhoa(may=m.d, log=logs.append)
    assert bk.nhip(NOW, doc(), False) == [] and not m.killed and not m.closed       # cờ tắt (mặc định)
    bk.nhip(NOW, doc(), True)
    m.killed.clear(); m.closed.clear()
    assert bk.nhip(NOW + dt.timedelta(minutes=31), doc(), True) == []
    assert not m.killed and not m.closed and any('THA' in l for l in logs)


def test_dry_run_khong_dung_may():
    m = May()
    viec = H.BoKhoa(may=m.d, dry=True, log=lambda s: None).nhip(NOW, doc(), True)
    assert viec and not m.killed and not m.closed and m.uc_win == 0


def test_co_mac_dinh_tat(tmp_path, monkeypatch):
    monkeypatch.setenv('UC_SETTINGS_DIR', str(tmp_path))
    assert H.co_bat() is False
    (tmp_path / 'punctual.json').write_text(json.dumps({'enabled': False}), encoding='utf-8')
    assert H.co_bat() is False
    (tmp_path / 'punctual.json').write_text(json.dumps({'enabled': True}), encoding='utf-8')
    assert H.co_bat() is True


def test_doc_tin_hieu_tu_thu_muc_tam():
    f = H.ket_noi.tin_hieu('hardlock.json')
    assert 'test-locks' in str(f)                                                  # conftest đã trỏ ra thư mục tạm
    f.parent.mkdir(parents=True, exist_ok=True); f.write_text(json.dumps(doc()), encoding='utf-8')
    assert H.doc_tin_hieu()['on'] is True
