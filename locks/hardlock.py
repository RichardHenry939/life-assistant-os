# -*- coding: utf-8 -*-
"""Khoá cứng laptop khi tới giờ đi (M09). UC mới (shell/punctual.mjs qua locks/hardlock.mjs) ghi tín hiệu hardlock.json;
bộ này đọc mỗi vài giây và đóng mọi ứng dụng người dùng trừ UC, Moonlight/Sunshine, Tailscale, dịch vụ hệ thống; chặn MỌI AI.

Không ghi gì bền (không hosts, không registry, không cần UAC) -> hết hạn / bị gỡ / cờ tắt / bộ này chết là tự tha ngay.
Cờ: data/settings/punctual.json {"enabled": true} mới làm thật; mặc định TẮT. --dry-run chỉ liệt kê, không đụng gì.
Chạy:  python locks/hardlock.py --dry-run        (liệt kê việc sẽ làm nếu đang khoá, giả lập khoá 10 phút)
       python locks/hardlock.py                  (vòng thật; một bản nhờ mutex; nhật ký data/locks/hardlock.log)
Giới hạn: tiến trình quyền cao (Run as admin) không đóng được bằng quyền thường; Trình quản lý tác vụ giết được bộ này."""
import argparse, datetime as dt, json, os, subprocess, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ket_noi

TZ = ket_noi.TZ
MUTEX = 'Local\\UcMoiHardLock'
TRAN_GIO = 3 * 3600          # khoá đúng giờ là khoá ngắn; tín hiệu đòi lâu hơn thì cắt, tránh kẹt khoá cả ngày
GIA_HAN_DONG = 10            # giây chờ sau WM_CLOSE rồi mới giết (cho app kịp tự đóng)
NHIP = 3
UC_GOC = str(Path(__file__).resolve().parent.parent).lower()
SETTINGS_MAC_DINH = Path(__file__).resolve().parent.parent / 'data' / 'settings'

# Tên ngoại lệ tín hiệu được phép xin; tên lạ bị bỏ qua để tín hiệu không mở rộng được (vd xin "claude").
NGOAI_LE = {
    'uc': set(),             # UC nhận theo đường dẫn / hồ sơ trình duyệt, xem la_uc()
    'moonlight': {'moonlight.exe', 'sunshine.exe', 'sunshinesvc.exe'},
    'tailscale': {'tailscale-ipn.exe', 'tailscale.exe', 'tailscaled.exe'},
}
# Tiến trình phiên người dùng nhưng là một phần của Windows / bộ gõ / hạ tầng máy; đóng là hỏng máy hoặc hỏng UC.
HE_THONG = {
    'explorer.exe', 'dwm.exe', 'csrss.exe', 'winlogon.exe', 'fontdrvhost.exe', 'sihost.exe', 'ctfmon.exe',
    'taskhostw.exe', 'runtimebroker.exe', 'searchhost.exe', 'shellexperiencehost.exe', 'startmenuexperiencehost.exe',
    'textinputhost.exe', 'lockapp.exe', 'securityhealthsystray.exe', 'audiodg.exe', 'conhost.exe', 'openconsole.exe',
    'dllhost.exe', 'smartscreen.exe', 'applicationframehost.exe', 'systemsettingsbroker.exe', 'useroobebroker.exe',
    'unikeynt.exe', 'unikey.exe',
    'docker desktop.exe', 'com.docker.backend.exe', 'com.docker.build.exe', 'vmmem', 'vmmemwsl', 'wsl.exe',
    'wslhost.exe', 'wslrelay.exe', 'wslservice.exe', 'adb.exe', 'llama-server.exe',
}
# Trình thông dịch không bao giờ giết theo tên: tác vụ nền (UC, bộ khoá, hệ bảo vệ giấc ngủ) chạy bằng chúng.
THONG_DICH = {'powershell.exe', 'pwsh.exe', 'python.exe', 'pythonw.exe', 'py.exe', 'cmd.exe', 'wscript.exe',
              'cscript.exe', 'node.exe', 'bun.exe', 'deno.exe'}
AI_TEN = {
    'claude.exe', 'chatgpt.exe', 'codex.exe', 'gemini.exe', 'copilot.exe', 'm365copilot.exe', 'microsoft.copilot.exe',
    'ollama.exe', 'ollama app.exe', 'lm studio.exe', 'lms.exe', 'cursor.exe', 'windsurf.exe', 'perplexity.exe',
    'jan.exe', 'poe.exe', 'msty.exe', 'anythingllm.exe', 'deepseek.exe', 'grok.exe', 'freebuff.exe', 'codebuff.exe',
    'agentchattr.exe', 'kiro.exe', 'trae.exe', 'zed.exe',
}
# CLI AI chạy bằng node/bun: so trên dòng lệnh. KHÔNG dùng "claude" trần vì đường dẫn ~/.claude có script khác.
AI_DONG_LENH = ('@anthropic-ai/claude-code', 'claude-code', '\\claude.exe', '@openai/codex', '\\codex\\', 'gemini-cli',
                '@google/gemini', 'freebuff', 'codebuff', 'aider', 'opencode', '\\cline', 'agentchattr')
TRINH_DUYET = {'chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe', 'opera.exe', 'vivaldi.exe', 'arc.exe'}
HO_SO_UC = os.path.join(UC_GOC, 'data', 'hardlock-uc-window')
UC_URL = 'http://127.0.0.1:8420/'


def bay_gio():
    return dt.datetime.now(TZ)


def settings_dir():
    return Path(os.environ.get('UC_SETTINGS_DIR') or SETTINGS_MAC_DINH)


def co_bat():
    try: return json.loads((settings_dir() / 'punctual.json').read_text(encoding='utf-8')).get('enabled') is True
    except Exception: return False


def _iso(s):
    try:
        t = dt.datetime.fromisoformat(s)
        return t if t.tzinfo else None
    except Exception: return None


def trang_thai(doc, now):
    """(đang_khoá, hết_lúc, ngoại_lệ, lý_do). Mọi chỗ sai dạng -> không khoá (khoá hỏng tệp không được nhốt máy)."""
    if not isinstance(doc, dict) or doc.get('on') is not True: return False, None, set(), None
    at, until = _iso(doc.get('at')), _iso(doc.get('until'))
    if not at or not until or at - now > dt.timedelta(minutes=2): return False, None, set(), None
    until = min(until, at + dt.timedelta(seconds=TRAN_GIO))
    if now >= until: return False, until, set(), None
    allow = {a for a in (doc.get('allow') or []) if a in NGOAI_LE}
    return True, until, allow, str(doc.get('reason') or '')[:200]


def doc_tin_hieu():
    try: return json.loads(ket_noi.tin_hieu('hardlock.json').read_text(encoding='utf-8'))
    except Exception: return None


def _thap(p, k):
    return (p.get(k) or '').lower()


def la_uc(p):
    path, cmd = _thap(p, 'ExecutablePath'), _thap(p, 'CommandLine')
    if (p.get('Name') or '').lower() in TRINH_DUYET:
        return os.path.join(UC_GOC, 'data').lower() in cmd   # hồ sơ trình duyệt của UC (cửa sổ UC, bộ đọc trường CDP)
    return path.startswith(UC_GOC) or UC_GOC in cmd


def la_ai(p):
    ten, cmd = _thap(p, 'Name'), _thap(p, 'CommandLine')
    if ten in AI_TEN: return True
    return ten in THONG_DICH and any(k in cmd for k in AI_DONG_LENH)


def phan_loai(p, allow, giu_cha=frozenset()):
    """'giu' | 'ai' (giết ngay) | 'dong' (chỉ WM_CLOSE: trình duyệt) | 'giet' (WM_CLOSE trước, quá hạn thì giết)."""
    ten = _thap(p, 'Name')
    if p.get('ProcessId') == os.getpid(): return 'giu'
    if la_ai(p): return 'ai'                                      # chủ chốt: AI chặn cả khi là con của UC hay hệ thống
    if p.get('SessionId') == 0: return 'giu'                      # dịch vụ
    windir = (os.environ.get('SystemRoot') or r'C:\Windows').lower()
    if _thap(p, 'ExecutablePath').startswith(windir): return 'giu'
    if ten in HE_THONG or ten in THONG_DICH: return 'giu'
    if any(ten in NGOAI_LE[a] for a in allow): return 'giu'
    if 'uc' in allow and (la_uc(p) or p.get('ParentProcessId') in giu_cha): return 'giu'
    if ten in TRINH_DUYET: return 'dong'
    if not p.get('ExecutablePath'): return 'giu'                  # không đọc được đường dẫn = thường là quyền cao, không đụng được
    return 'giet'


def lap_ke_hoach(procs, allow):
    """Danh sách (pid, tên, việc). Con cháu của tiến trình UC (vd llama-server do UC sinh) được giữ theo."""
    uc = {p['ProcessId'] for p in procs if 'uc' in allow and la_uc(p) and not la_ai(p)}
    by_parent = {}
    for p in procs: by_parent.setdefault(p.get('ParentProcessId'), []).append(p['ProcessId'])
    hang, giu = list(uc), set(uc)
    while hang:
        for c in by_parent.get(hang.pop(), []):
            if c not in giu: giu.add(c); hang.append(c)
    out = []
    for p in procs:
        viec = phan_loai(p, allow, frozenset(giu))
        if viec != 'giu': out.append((p['ProcessId'], p.get('Name') or '?', viec))
    return out


# ---- phần đụng máy thật (test thay bằng giả) ----

def liet_ke_tien_trinh():
    """Một truy vấn CIM cho cả máy (đọc từng tiến trình rất chậm)."""
    ps = ('Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine,SessionId'
          ' | ConvertTo-Json -Compress')
    r = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-Command', ps], capture_output=True, timeout=60,
                       creationflags=0x08000000)
    d = json.loads(r.stdout.decode('utf-8', 'replace') or '[]')
    return d if isinstance(d, list) else [d]


def cua_so_theo_pid():
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    out = {}
    def cb(h, _):
        if u.IsWindowVisible(h) and not u.GetWindow(h, 4):     # 4 = GW_OWNER: chỉ cửa sổ cấp cao
            pid = wintypes.DWORD(); u.GetWindowThreadProcessId(h, ctypes.byref(pid))
            out.setdefault(pid.value, []).append(h)
        return True
    u.EnumWindows(ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(cb), 0)
    return out


def gui_wm_close(hwnds):
    import ctypes
    for h in hwnds: ctypes.windll.user32.PostMessageW(h, 0x0010, 0, 0)


def giet(pid):
    r = subprocess.run(['taskkill', '/PID', str(pid), '/F'], capture_output=True, creationflags=0x08000000)
    return r.returncode == 0


def mo_cua_so_uc():
    """Cửa sổ UC riêng (hồ sơ trong data/ -> nhận ra bằng dòng lệnh, không theo tiêu đề cửa sổ)."""
    for exe in (r'C:\Program Files\Google\Chrome\Application\chrome.exe',
                r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'):
        if os.path.exists(exe):
            subprocess.Popen([exe, f'--app={UC_URL}', f'--user-data-dir={HO_SO_UC}', '--no-first-run'])
            return exe
    return None


def ghi_log(dong):
    try:
        f = ket_noi.tin_hieu('hardlock.log'); f.parent.mkdir(parents=True, exist_ok=True)
        with open(f, 'a', encoding='utf-8') as fh: fh.write(f'{bay_gio().isoformat(timespec="seconds")} {dong}\n')
    except Exception: pass


class BoKhoa:
    def __init__(self, may=None, dry=False, log=ghi_log):
        self.may = may or {'procs': liet_ke_tien_trinh, 'wins': cua_so_theo_pid, 'close': gui_wm_close,
                           'kill': giet, 'uc_window': mo_cua_so_uc}
        self.dry, self.log = dry, log
        self.da_dong = {}           # pid -> lúc gửi WM_CLOSE đầu
        self.dang_khoa = False

    def nhip(self, now, doc, bat):
        on, until, allow, ly_do = trang_thai(doc, now)
        on = on and bat
        if not on:
            if self.dang_khoa: self.log(f'THA khoá ({"cờ tắt" if not bat else "hết hạn / được gỡ"})')
            self.dang_khoa, self.da_dong = False, {}
            return []
        if not self.dang_khoa:
            self.log(f'KHOA tới {until.isoformat(timespec="minutes")} lý do="{ly_do}" ngoại lệ={sorted(allow)}{" [DRY]" if self.dry else ""}')
            if 'uc' in allow and not self.dry: self.may['uc_window']()
        self.dang_khoa = True
        ke_hoach, wins, viec_lam = lap_ke_hoach(self.may['procs'](), allow), self.may['wins'](), []
        self.da_dong = {p: t for p, t in self.da_dong.items() if any(p == k[0] for k in ke_hoach)}
        for pid, ten, viec in ke_hoach:
            dau = self.da_dong.get(pid)
            # AI giết ngay; app thường WM_CLOSE trước, còn sống sau GIA_HAN_DONG giây (kể cả đã ẩn xuống khay) mới giết.
            # App chưa từng có cửa sổ (tiện ích khay, trình điều khiển) không đụng: không phải thứ gây xao nhãng.
            if viec == 'ai' or (viec == 'giet' and dau and (now - dau).total_seconds() >= GIA_HAN_DONG):
                viec_lam.append((pid, ten, 'giết'))
                if not self.dry and not self.may['kill'](pid): self.log(f'không giết được {ten} pid={pid} (quyền cao?)')
            elif wins.get(pid):
                self.da_dong.setdefault(pid, now)
                viec_lam.append((pid, ten, 'WM_CLOSE'))
                if not self.dry: self.may['close'](wins[pid])
        if viec_lam and not self.dry: self.log('đóng: ' + ', '.join(f'{t}({p}):{v}' for p, t, v in viec_lam))
        return viec_lam


def mot_ban():
    import ctypes
    k = ctypes.windll.kernel32
    h = k.CreateMutexW(None, False, MUTEX)
    return h if h and k.GetLastError() != 183 else None


def main(argv=None):
    a = argparse.ArgumentParser()
    a.add_argument('--dry-run', action='store_true', help='giả lập khoá 10 phút, chỉ in việc sẽ làm')
    a.add_argument('--once', action='store_true')
    o = a.parse_args(argv)
    if o.dry_run:
        try: sys.stdout.reconfigure(encoding='utf-8')   # bảng mã cp1252 của cửa sổ lệnh làm vỡ tiếng Việt
        except Exception: pass
        now = bay_gio()
        doc = {'on': True, 'at': now.isoformat(), 'until': (now + dt.timedelta(minutes=10)).isoformat(),
               'reason': 'DryRun', 'allow': ['uc', 'moonlight', 'tailscale']}
        viec = BoKhoa(dry=True, log=lambda s: None).nhip(now, doc, True)
        print(f'cờ punctual.enabled = {co_bat()} (DryRun bỏ qua cờ). Sẽ đóng {len(viec)} tiến trình:')
        for pid, ten, v in sorted(viec, key=lambda x: x[1].lower()): print(f'  {v:9} {ten} (pid {pid})')
        return 0
    if not mot_ban(): return 0
    bk = BoKhoa()
    while True:
        try: bk.nhip(bay_gio(), doc_tin_hieu(), co_bat())
        except Exception as e: ghi_log(f'lỗi nhịp: {e!r}')
        if o.once: return 0
        time.sleep(NHIP)


if __name__ == '__main__':
    sys.exit(main())
