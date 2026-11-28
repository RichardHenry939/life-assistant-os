# -*- coding: utf-8 -*-
"""Bộ nối duy nhất giữa bộ khoá (chép từ UC cũ) và UC mới: mọi đường dẫn cấu hình / tín hiệu đi qua đây.
Tín hiệu UC mới ghi (night/nap/focus, định dạng ở data/locks/DINH-DANG.md) nằm ở gốc; tệp riêng của bộ khoá ở thư mục con."""
import datetime as dt, json, os
from pathlib import Path

TZ = dt.timezone(dt.timedelta(hours=7))
GOC_MAC_DINH = Path(__file__).resolve().parent.parent / 'data' / 'locks'
ADB_MAC_DINH = r'D:\Android\Sdk\platform-tools\adb.exe'


def goc():
    return Path(os.environ.get('UC_LOCKS_DIR') or GOC_MAC_DINH)


def tin_hieu(ten):
    return goc() / ten


# Tách khỏi gốc vì DINH-DANG.md quy định gốc chỉ chứa tín hiệu một chiều UC -> khoá.
def rieng(ten):
    return goc() / 'dien-thoai' / ten


def adb_path():
    return os.environ.get('UC_LOCKS_ADB') or ADB_MAC_DINH


def _doc(ten):
    try: return json.loads(tin_hieu(ten).read_text(encoding='utf-8'))
    except Exception: return None


def _hm_ok(s):
    return isinstance(s, str) and len(s) == 5 and s[2] == ':' and s[:2].isdigit() and s[3:].isdigit() and int(s[:2]) < 24 and int(s[3:]) < 60


def night_spans(now):
    """Hai đoạn đêm hôm nay từ night.json nếu còn tươi và đúng dạng, không thì None."""
    d = _doc('night.json')
    try:
        if d.get('date') != now.date().isoformat(): return None
        tuoi = (now - dt.datetime.fromisoformat(d['at'])).total_seconds()
        if tuoi > 600 or tuoi < -120: return None
        (a0, a1), (b0, b1) = d['spans']
        if a0 != '00:00' or b1 != '24:00' or not (_hm_ok(a1) and _hm_ok(b0)): return None
        return (a0, a1), (b0, b1)
    except Exception: return None


def is_night(now):
    """night.json tươi thì theo nó; thiếu / cũ / hỏng thì lùi về quiet_hours (giờ cứng của bản cũ)."""
    if now.tzinfo: now = now.astimezone(TZ)
    sp = night_spans(now)
    if sp is None:
        import quiet_hours
        return quiet_hours.is_night(now)
    hm = now.strftime('%H:%M')
    return hm < sp[0][1] or hm >= sp[1][0]


def focus_on(now=None):
    """focus.json: focus true và until trong (bây giờ, bây giờ + 9 giờ]."""
    now = now or dt.datetime.now(TZ)
    d = _doc('focus.json')
    try:
        if d.get('focus') is not True: return False
        u = dt.datetime.fromisoformat(d['until'])
        return now < u <= now + dt.timedelta(hours=9)
    except Exception: return False


def tam_ngung(now=None):
    """dien-thoai/pause.json {"until": ISO}: tạm ngừng khoá điện thoại thật tới giờ đó, tự hết hạn."""
    now = now or dt.datetime.now(TZ)
    try: return now < dt.datetime.fromisoformat(json.loads(rieng('pause.json').read_text(encoding='utf-8'))['until'])
    except Exception: return False


def _cai_dat_goc():
    if os.environ.get('UC_SETTINGS_DIR'): return Path(os.environ['UC_SETTINGS_DIR'])
    if os.environ.get('UC_DATA_DIR'): return Path(os.environ['UC_DATA_DIR']) / 'settings'
    return Path(__file__).resolve().parent.parent / 'data' / 'settings'


def gio_toi():
    """(giờ bậc tập trung, giờ bậc ngủ trưa) của khoá tối, từ Cài đặt › Giờ ngủ (gio-ngu.json) của UC mới.
    Chỉ nhận SỚM hơn lịch cứng quiet_hours và không trước 18:00; tệp thiếu / hỏng / muộn hơn -> lịch cứng."""
    import quiet_hours
    mac = (quiet_hours.EVENING_FOCUS, quiet_hours.EVENING_NAP)
    try: v = json.loads((_cai_dat_goc() / 'gio-ngu.json').read_text(encoding='utf-8')).get('values') or {}
    except Exception: v = {}
    ra = []
    for k, d in zip(('toi_tap_trung', 'toi_ngu_trua'), mac):
        s = v.get(k)
        ra.append(s if _hm_ok(s) and '18:00' <= s <= d else d)
    # bậc tập trung muộn hơn bậc ngủ trưa thì kéo về bằng: bậc sau luôn >= bậc trước
    return min(ra[0], ra[1]), ra[1]


def evening_level(now):
    """Bậc khoá tối lúc now theo gio_toi() -> 'nap' | 'focus' | None. Khoá đêm do is_night xét trước."""
    if now.tzinfo: now = now.astimezone(TZ)
    f, n = gio_toi()
    hm = now.strftime('%H:%M')
    return 'nap' if hm >= n else 'focus' if hm >= f else None
