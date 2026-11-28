# -*- coding: utf-8 -*-
"""Khoá app trên máy ảo + điện thoại thật qua adb, chế độ neo vào khoá máy tính: mặc định (MXH) < tập trung / trưa (+ YouTube cả ReVanced, store, game) < đêm (+ Messenger).
Luôn chừa LinkedIn, iCTSV, eHUST và app ngoài mọi nhóm (danh sách riêng: school/phone_apps.json). Khoá bằng `cmd package suspend`, không được thì `pm disable-user`; chỉ mở lại app có trong sổ school/phone_lock.json.
Giới hạn: chỉ áp khi adb thấy máy (app đã khoá giữ khoá khi mất kết nối); ai có adb vẫn mở lại được — rào cho lúc lười, không phải két sắt.
"""
import datetime as dt, json, subprocess, time
import phone_pause   # tạm ngừng khoá điện thoại thật (mốc ở phone_pause.py)
from pathlib import Path
import ket_noi

HERE = Path(__file__).resolve().parent
STATE = ket_noi.rieng('phone_lock.json')
APPS = ket_noi.rieng('phone_apps.json')
NAP = ket_noi.tin_hieu('nap.json')
ADB = ket_noi.adb_path()
TZ = dt.timezone(dt.timedelta(hours=7))

SOCIAL = ('com.facebook.katana', 'com.facebook.lite', 'com.instagram.android', 'com.instagram.barcelona',   # Threads
          'com.zhiliaoapp.musically', 'com.ss.android.ugc.trill', 'com.twitter.android', 'com.reddit.frontpage',
          'com.snapchat.android', 'com.discord', 'com.pinterest', 'com.tumblr', 'xyz.blueskyweb.app')
YOUTUBE = ('com.google.android.youtube', 'app.revanced.android.youtube')   # ReVanced = YouTube đã sửa, bỏ Shorts (chỉ chừa ở mặc định)
MESSENGER = ('com.facebook.orca',)
BROWSERS = ('com.android.chrome', 'org.mozilla.firefox', 'com.microsoft.emmx', 'com.opera.browser', 'com.brave.browser',
            'com.sec.android.app.sbrowser', 'com.coccoc.trinhduyet', 'org.torproject.torbrowser',   # Tor: trình duyệt, không phải MXH
            'com.google.android.googlequicksearchbox')   # app Google mở kết quả tìm kiếm bằng trình xem web riêng
STORE = ('com.android.vending', 'com.sec.android.app.samsungapps')   # chặn cài app mới trong giờ khoá
NEVER = {'com.linkedin.android', 'com.bk.ctsv', 'uni.hust.ehust', 'com.everytime.v2',   # LinkedIn, iCTSV, eHUST, Everytime (cộng đồng SV)
         'com.locket.Locket'}   # Locket: app chụp ảnh cho nhóm bạn hẹp, không lướt được — không bao giờ khoá


def _apps_cfg():
    try: return json.loads(APPS.read_text(encoding='utf-8'))
    except Exception: return {}


def apps():
    """Danh sách riêng (game, MXH thêm) chủ đã duyệt. Không có file -> rỗng."""
    d = _apps_cfg()
    return tuple(d.get('games') or ()), tuple(d.get('social') or ())


def approved(serial):
    """Chỉ khoá máy ảo (emulator-*) và điện thoại chủ đã duyệt ("devices" trong phone_apps.json):
    cắm một máy lạ / máy bạn bè vào laptop thì UC không đụng."""
    return serial.startswith('emulator-') or serial in (_apps_cfg().get('devices') or ())


def _focus_on():
    return ket_noi.focus_on()   # UC mới ghi focus false ở quãng nghỉ / giải trí / UC tự dừng; true khi bạn tự dừng


def _nap_on(now):
    """Đang trong phần vàng ngủ trưa. Tín hiệu cũ > 10 phút / sai ngày -> không khoá trưa (giống phía máy tính)."""
    try:
        d = json.loads(NAP.read_text(encoding='utf-8'))
        if d.get('date') != now.date().isoformat(): return False
        if (now - dt.datetime.fromisoformat(d['at'])).total_seconds() > 600: return False
        hm = now.strftime('%H:%M')
        return any(a <= hm < b for a, b in d.get('nap_spans') or [])
    except Exception: return False


FORCE = ket_noi.rieng('phone_force_night.json')


CLASS = ket_noi.rieng('phone_class_lock.json')
# PhoneClassLock: giờ học cấm điện thoại (giảng viên rất nghiêm) -> khoá MỌI app có biểu tượng, chỉ chừa:
CLASS_ALLOW = {'vn.uc.app', 'com.tailscale.ipn', 'com.samsung.android.dialer', 'com.google.android.dialer',
               'com.sec.android.app.launcher', 'com.sec.android.app.clockpackage'}   # UC (để mở khoá), Tailscale (đường adb), gọi điện, màn hình chính, báo thức
# mở trước khi hết giờ: camera / app trường / trình duyệt (để điểm danh ngay)
CLASS_FIRST = ('com.sec.android.app.camera', 'com.bk.ctsv', 'uni.hust.ehust', 'com.android.chrome', 'com.zing.zalo')


def class_until(now=None):
    """Khoá giờ học đang bật tới lúc nào (datetime) hoặc None. Mở sớm chỉ bằng MSSV nhập 2 lần (copilot_app /api/class-lock)."""
    try:
        u = dt.datetime.fromisoformat(json.loads(CLASS.read_text(encoding='utf-8'))['until'])
        return u if (now or dt.datetime.now(TZ)) < u else None
    except Exception: return None


def launchable(serial):
    rc, out = adb(serial, 'shell', 'cmd', 'package', 'query-activities', '--brief', '-a', 'android.intent.action.MAIN',
                  '-c', 'android.intent.category.LAUNCHER', timeout=40)
    return {l.strip().split('/')[0] for l in out.splitlines() if '/' in l} if rc == 0 else set()


def _forced_night(now):
    """school/phone_force_night.json {"until": ISO} -> khoá đêm cho điện thoại tới giờ đó (tự hết hạn)."""
    try: return now < dt.datetime.fromisoformat(json.loads(FORCE.read_text(encoding='utf-8'))['until'])
    except Exception: return False


EXAM_PAD = 15   # phút trước giờ thi
_exam = {'at': 0.0, 'v': []}


def exam_until(now=None, evs=None):
    """Đang trong giờ thi (từ EXAM_PAD phút trước giờ bắt đầu tới hết giờ thi) -> giờ hết thi, không thì None.
    Danh sách thi đọc lại tối đa 10 phút / lần (exam_watch.exams). Đi tắt: thi không có giờ kết thúc thì bỏ qua."""
    now = now or dt.datetime.now(TZ)
    try:
        if evs is None:
            import time
            if time.time() - _exam['at'] > 600:
                _exam['at'] = time.time()   # đặt trước: đọc lỗi thì 10 phút sau mới thử lại, không đọc mỗi lượt
                import exam_watch
                _exam['v'] = exam_watch.exams()
            evs = _exam['v']
        for e in evs:
            if 'T' not in str(e.get('start')) or not e.get('end'): continue
            a, b = dt.datetime.fromisoformat(str(e['start'])), dt.datetime.fromisoformat(str(e['end']))
            if a - dt.timedelta(minutes=EXAM_PAD) <= now < b: return b
    except Exception: pass
    return None


def mode(now=None, focus=None, nap=None, exam=None):
    """-> 'night' | 'nap' | 'focus' | 'default'."""
    now = now or dt.datetime.now(TZ)
    import quiet_hours
    if ket_noi.is_night(now): return 'night'   # giờ đêm theo ngày (quiet_hours)
    if class_until(now): return 'class'   # khoá giờ học: cao nhất ban ngày
    if (exam_until(now) if exam is None else exam): return 'night'   # giờ thi: khoá đêm
    import sleep_tonight
    if sleep_tonight.lock_until(now): return 'night'   # ngủ bù: khoá như đêm từ sớm
    if _forced_night(now): return 'night'   # khoá đêm tạm cho điện thoại (giờ học cấm dùng điện thoại)
    ev = ket_noi.evening_level(now)   # khoá tối 3 bậc: giờ từ Cài đặt (chỉ sớm hơn lịch cứng quiet_hours), night xét ở trên
    if ev == 'nap' or (_nap_on(now) if nap is None else nap): return 'nap'
    if ev == 'focus' or (_focus_on() if focus is None else focus): return 'focus'
    return 'default'


def wanted(m, installed, games=(), social=(), now=None):
    """Các gói cần khoá ở chế độ m, chỉ trong số đang cài. Trong đợt quiet_hours.messenger_open không khoá Messenger, kể cả có trong phone_apps.json."""
    import quiet_hours
    # trình duyệt thường KHÔNG tạm dừng (đi qua laptop để chặn theo tên miền); riêng Tor khoá cứng vì lách được mọi chặn tên miền
    tor = ('org.torproject.torbrowser',)
    yt = ('com.google.android.youtube',)   # app YouTube gốc có Shorts -> khoá; xem bằng ReVanced là đủ
    groups = {'default': SOCIAL + social + yt,
              'focus': SOCIAL + social + tor + STORE + games + YOUTUBE,   # tập trung: ReVanced cũng khoá (vẫn xem được Shorts chế)
              'nap': SOCIAL + social + tor + STORE + games + YOUTUBE,
              'night': SOCIAL + social + tor + STORE + games + YOUTUBE + MESSENGER}.get(m or 'default', ())
    return {p for p in groups if p in installed} - NEVER - (set(MESSENGER) if quiet_hours.messenger_open(now) else set())


def adb(serial, *a, timeout=20):
    try:
        r = subprocess.run([ADB, *(['-s', serial] if serial else []), *a], capture_output=True, timeout=timeout,
                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return r.returncode, r.stdout.decode('utf-8', 'replace') + r.stderr.decode('utf-8', 'replace')
    except Exception as e: return -1, str(e)


def devices():
    """Các máy adb đang sẵn sàng (bỏ máy 'unauthorized' / 'offline')."""
    rc, out = adb(None, 'devices', timeout=10)
    return [l.split('\t')[0] for l in out.splitlines()[1:] if l.endswith('\tdevice')] if rc == 0 else []


def installed(serial):
    rc, out = adb(serial, 'shell', 'pm', 'list', 'packages')
    return {l[8:].strip() for l in out.splitlines() if l.startswith('package:')} if rc == 0 else None


_recon = [0.0]


def reconnect(now=None, every=600):
    """Điện thoại thật rớt adb (mất mạng, hoặc chủ TỰ tắt gỡ lỗi khi dùng app ngân hàng — app NH ngừng phục vụ nếu thấy
    gỡ lỗi bật) -> UC tự thử nối lại mỗi 10 phút. CHỈ gọi 'adb connect' tới địa chỉ Tailscale của điện thoại (phone_apps.json 'adb_addr');
    KHÔNG BAO GIỜ đụng công tắc gỡ lỗi. Gỡ lỗi đang tắt -> connect fail vô hại; chủ bật lại -> trong 10 phút tự nối. Thiếu 'adb_addr' -> bỏ qua."""
    addr = _apps_cfg().get('adb_addr') or ''
    if not addr or any(not s.startswith('emulator-') for s in devices()): return None   # chưa cấu hình, hoặc điện thoại đang nối sẵn (5555 hay TLS)
    t = (now or dt.datetime.now(TZ)).timestamp()
    if t - _recon[0] < every: return None            # mới thử dưới 10 phút
    _recon[0] = t
    adb(None, 'disconnect', addr, timeout=10)         # dọn mục offline cũ
    rc, out = adb(None, 'connect', addr, timeout=15)
    ok = 'connected' in out.lower() and addr in devices()
    if not ok: ok = _restore_5555(addr)
    log(f'adb reconnect {addr}: ' + ('ok' if ok else 'chưa được (gỡ lỗi không dây tắt / khác Wi-Fi / mất mạng)'))
    return ok


def _restore_5555(addr):
    """Gỡ lỗi không dây đổi cổng ngẫu nhiên mỗi lần bật lại / đổi Wi-Fi / khởi động lại máy (và bật gỡ lỗi USB làm adb
    khởi động lại) -> cổng 5555 mất. Laptop cùng Wi-Fi thì dò cổng mới qua mDNS, nối vào, đặt lại cổng 5555, rồi nối lại địa chỉ Tailscale.
    Khác Wi-Fi thì mDNS không thấy -> chịu, chờ chủ bật lại. Chỉ dùng máy đã ghép đôi sẵn; không ghép đôi mới, không đụng công tắc nào."""
    rc, out = adb(None, 'mdns', 'services', timeout=15)
    eps = [l.split()[-1] for l in out.splitlines() if '_adb-tls-connect' in l]
    # KHÔNG 'adb tcpip 5555': lệnh đó khởi động lại adbd trên điện thoại, rớt luôn đường không dây; gỡ lỗi USB tắt thì 5555 không lên.
    # Laptop đã ghép mã với Gỡ lỗi không dây -> nối thẳng cổng TLS là đủ.
    if any('_adb-tls-connect' in s for s in devices()): return True   # adb đã tự nối qua mDNS; nối thêm theo IP sẽ thành 2 bản cùng một máy
    for ep in eps:
        adb(None, 'connect', ep, timeout=15)
        if ep in devices() or any('_adb-tls-connect' in s for s in devices()):
            log(f'adb: nối gỡ lỗi không dây qua mDNS ({ep}) -> ok'); return True
    return False


_usb_nag = [0.0]


def usb_guard(serial, now=None, every=1800):
    """Đã thử: ngân hàng CHỈ chặn khi Gỡ lỗi USB bật (Dev options + Gỡ lỗi không dây thì không). Cấu hình chuẩn:
    Gỡ lỗi USB TẮT. Thấy nó bật -> báo chủ (tối đa 30 phút/lần). UC KHÔNG tự tắt / bật công tắc này."""
    rc, out = adb(serial, 'shell', 'settings', 'get', 'global', 'adb_enabled', timeout=10)
    if rc != 0 or out.strip() != '1': return False
    t = (now or dt.datetime.now(TZ)).timestamp()
    if t - _usb_nag[0] >= every:
        _usb_nag[0] = t; log('canh bao: Go loi USB dang BAT -> ngan hang se chan')
        try:
            import alerts
            alerts.notify('UC · Gỡ lỗi USB đang bật', 'App ngân hàng sẽ ngừng phục vụ. Tắt "Gỡ lỗi USB", giữ "Gỡ lỗi không dây" để UC vẫn điều khiển được.', level='red')
        except Exception as e: log(f'usb_guard notify loi: {e}')
    return True


def _load():
    try: st = json.loads(STATE.read_text(encoding='utf-8'))
    except Exception: st = {}
    if 'locked' in st and 'devices' not in st:   # dạng cũ (chỉ máy ảo) -> chuyển sang theo từng máy
        st = {'devices': {'emulator-5554': {'locked': st['locked']}}}
    st.setdefault('devices', {})
    return st


def _save(st):
    STATE.parent.mkdir(parents=True, exist_ok=True); STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1), encoding='utf-8')


def lock(serial, pkg):
    """-> 'suspend' | 'disable' | None. force-stop trước để app đang mở bị đóng ngay."""
    adb(serial, 'shell', 'am', 'force-stop', pkg)
    rc, out = adb(serial, 'shell', 'cmd', 'package', 'suspend', '--user', '0', pkg)
    if rc == 0 and 'new suspended state: true' in out.lower(): return 'suspend'
    rc, out = adb(serial, 'shell', 'pm', 'disable-user', '--user', '0', pkg)
    return 'disable' if rc == 0 and 'disabled' in out.lower() else None


def unlock(serial, pkg, how):
    if how == 'suspend': rc, _ = adb(serial, 'shell', 'cmd', 'package', 'unsuspend', '--user', '0', pkg)
    else: rc, _ = adb(serial, 'shell', 'pm', 'enable', '--user', '0', pkg)
    return rc == 0


# Mỗi khoá điện thoại NEO vào khoá tương ứng của máy tính (cùng nguồn tín hiệu, không tự đặt giờ); khoá sau bao trùm khoá trước,
# nên chặn = khoá cao nhất đang bật. Default luôn bật · Focus theo ví · Nap theo school/nap.json · Night theo giờ đêm.
LOCK_NAME = {'class': 'PhoneClassLock', 'default': 'PhoneDefaultLock', 'focus': 'PhoneFocusLock', 'nap': 'PhoneNapLock', 'night': 'PhoneNightLock'}
def set_exit(serial, on):
    """Bật / tắt exit node trên app Tailscale của điện thoại (lệnh USE_EXIT_NODE qua adb). Tên laptop trong tailnet: "exit_node" ở phone_apps.json; thiếu -> không đổi.
    Lưu ý: app phải TẮT "Run as exit node"."""
    node = _apps_cfg().get('exit_node') or ''
    if not node: return False
    rc, out = adb(serial, 'shell', 'am', 'broadcast', '-a', 'com.tailscale.ipn.USE_EXIT_NODE', '-n', 'com.tailscale.ipn/.IPNReceiver',
                  '--es', 'exitNode', node if on else "''", '--ez', 'allowLanAccess', 'true')   # '' rỗng bị adb nuốt -> phải gửi cặp nháy
    return rc == 0


_swept = set()   # điện thoại đã quét gỡ cả danh sách trong lần chạy UC này (sau đó chỉ gỡ theo sổ)


def _pause_clear(s, inst, st, games, social, done):
    """Đang tạm ngừng: gỡ mọi khoá UC còn sót trên điện thoại s, không khoá gì thêm.
    Sổ của MỌI serial điện thoại (USB R..., Tailscale ip:5555 là cùng một máy) gộp lại. App UC ghi 'disable' -> pm enable;
    còn lại unsuspend (lần đầu mỗi lần chạy UC: cả danh sách nhóm của UC, phòng app bị khoá mà sổ không ghi).
    shell unsuspend chỉ gỡ lớp tạm dừng do shell đặt, không đụng app chủ tự tạm dừng; app chủ tự tắt (disabled) không nằm trong sổ nên để nguyên.
    Gói trong phone_pause.KEEP giữ nguyên trạng thái."""
    keep = phone_pause.KEEP
    rec = {}
    for k, v in st['devices'].items():
        if not k.startswith('emulator-'): rec.update(v.get('locked') or {})
    rec = {p: h for p, h in rec.items() if p not in keep}
    sus = {p for p, h in rec.items() if h == 'suspend'}
    if s not in _swept: sus |= set(SOCIAL + social + YOUTUBE + MESSENGER + BROWSERS + STORE + games)
    sus = sorted((sus & inst) - keep)
    ok = set()
    if sus:
        rc, out = adb(s, 'shell', 'cmd', 'package', 'unsuspend', '--user', '0', *sus, timeout=120)
        lines = {l.split()[1] for l in out.splitlines() if l.lower().startswith('package ') and 'new suspended state: false' in l.lower()}
        ok |= lines if lines else (set(sus) if rc == 0 else set())
        if rc == 0: _swept.add(s)
    for p in sorted(p for p, h in rec.items() if h != 'suspend' and p in inst):
        if unlock(s, p, 'disable'): ok.add(p)
    for k, v in st['devices'].items():
        if k.startswith('emulator-'): continue
        lk = v.setdefault('locked', {})
        for p in list(lk):
            if p in keep: continue
            if p in ok or p not in inst:
                lk.pop(p)
                if p in rec and f'{s}:{p}' not in done['unlocked']: done['unlocked'].append(f'{s}:{p}')
            elif f'{s}:{p}' not in done['failed']: done['failed'].append(f'{s}:{p}')
    done['tam_ngung'] = phone_pause.UNTIL.isoformat()


def tick(now=None, m='auto'):
    """Một lượt trên mọi máy: khoá app còn thiếu, mở app hết giờ khoá. -> dict báo cáo (không gửi thông báo)."""
    ds = devices()
    if not ds: return {'device': False}
    m = mode(now) if m == 'auto' else m
    games, social = apps()
    st, done = _load(), {'mode': m, 'locked': [], 'unlocked': [], 'failed': []}
    # exit node luôn tắt: nó làm mất split DNS (bật lên thì web YouTube / Facebook mở); chặn web điện thoại chỉ dựa vào PhoneDNS.
    # set_exit giữ lại để trả điện thoại về đường thường nếu trước đó đang bật.
    phones = [s for s in ds if approved(s) and not s.startswith('emulator-')]
    ex = st.setdefault('exit', {}); want_exit = False
    t = (now or dt.datetime.now(TZ)).timestamp()
    if phones and (ex.get('on') != want_exit or t - ex.get('at', 0) > 600):
        if set_exit(phones[0], want_exit): ex.update(on=want_exit, at=t); done['exit_node'] = want_exit
    done['khoa'] = LOCK_NAME.get(m, m)
    for s in ds:
        if not approved(s): continue
        if not s.startswith('emulator-'): usb_guard(s)   # gỡ lỗi USB bật = ngân hàng chặn -> báo
        inst = installed(s)
        if inst is None: continue
        mine = st['devices'].setdefault(s, {'locked': {}})['locked']
        if not s.startswith('emulator-') and phone_pause.active(now):   # tạm ngừng khoá điện thoại thật (phone_pause.py)
            _pause_clear(s, inst, st, games, social, done); continue
        want = wanted(m, inst, games, social, now)
        import quiet_hours
        mes_open = quiet_hours.messenger_open(now)
        if mes_open:   # đang khoá Messenger từ trước (kể cả adb vừa nối lại, kể cả đang giờ học: nhánh class bên dưới không mở app) -> mở ngay
            for p in MESSENGER:
                if p in mine:
                    if p not in inst or unlock(s, p, mine[p]): mine.pop(p); done['unlocked'].append(f'{s}:{p}')
                    else: done['failed'].append(f'{s}:{p}')
        if m == 'class':   # khoá theo lô: 1 lệnh adb cho cả trăm app (từng app một mất vài phút)
            want = (want | launchable(s)) - CLASS_ALLOW - NEVER - (set(MESSENGER) if mes_open else set())
            new = sorted(want - set(mine))
            if new:
                for p in new: adb(s, 'shell', 'am', 'force-stop', p, timeout=10) if p in ('com.android.chrome',) else None
                rc, out = adb(s, 'shell', 'cmd', 'package', 'suspend', '--user', '0', *new, timeout=120)
                # dòng kết quả: "Package <tên> new suspended state: true"
                ok = {l.split()[1] for l in out.splitlines() if l.lower().startswith('package ') and 'new suspended state: true' in l.lower()}
                for p in new:
                    if p in ok: mine[p] = 'suspend'; done['locked'].append(f'{s}:{p}')
                    else: done['failed'].append(f'{s}:{p}')
            continue
        lot = sorted([p for p in set(mine) - want if mine[p] == 'suspend' and p in inst], key=lambda p: (p not in CLASS_FIRST, p))
        if len(lot) > 5:   # mở theo lô (hết khoá giờ học): ưu tiên camera / app trường trước, rồi phần còn lại 1 lệnh
            first = [p for p in lot if p in CLASS_FIRST]
            for part in (first, [p for p in lot if p not in CLASS_FIRST]):
                if part and adb(s, 'shell', 'cmd', 'package', 'unsuspend', '--user', '0', *part, timeout=120)[0] == 0:
                    for p in part: mine.pop(p); done['unlocked'].append(f'{s}:{p}')
        for p in sorted(want - set(mine)):
            how = lock(s, p)
            if how: mine[p] = how; done['locked'].append(f'{s}:{p}')
            else: done['failed'].append(f'{s}:{p}')
        for p in sorted(set(mine) - want):
            if p not in inst or unlock(s, p, mine[p]): mine.pop(p); done['unlocked'].append(f'{s}:{p}')
            else: done['failed'].append(f'{s}:{p}')
    st['mode'], st['at'] = m, (now or dt.datetime.now(TZ)).isoformat(timespec='seconds')
    _save(st)
    return done


LOG = ket_noi.rieng('phone_lock.log')


def log(msg, now=None):
    """UC chạy bằng pythonw nên print mất hết -> ghi nhật ký để kiểm được khoá có chạy thật."""
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with LOG.open('a', encoding='utf-8') as f: f.write(f"{(now or dt.datetime.now(TZ)).isoformat(timespec='seconds')} {msg}\n")
    except Exception: pass


def loop(every=60):
    """Vòng canh trong UC: mỗi phút. Không thấy máy nào thì bỏ qua (nối lại thì lượt kế tiếp tự khoá đúng).
    Nhật ký: mỗi lần khoá / mở / lỗi, và mỗi lần chế độ hoặc trạng thái máy đổi (không ghi mỗi phút)."""
    last = None
    if phone_pause.active(): log(f'PhoneLock: TAM NGUNG khoa dien thoai that toi {phone_pause.UNTIL.isoformat()} (phone_pause.py, chu 12/11); may ao van khoa nhu cu')
    while True:
        try:
            reconnect()   # điện thoại rớt adb -> thử nối lại mỗi 10 phút (không đụng gỡ lỗi)
            r = tick()
            key = (r.get('device', True), r.get('mode'), tuple(devices()))
            if r.get('locked') or r.get('unlocked') or r.get('failed') or key != last:
                # ghi ai đang dừng phiên: thiếu thì lỗi "bấm dừng rồi điện thoại mở" không tra lại được
                try: import wallet; by = ((wallet.load() or {}).get('active') or {}).get('paused_by')
                except Exception: by = None
                log(json.dumps({**r, 'devices': list(key[2]), 'paused_by': by}, ensure_ascii=False)); last = key
        except Exception as e: log(f'loi: {e}')
        u = class_until()
        left = (u - dt.datetime.now(TZ)).total_seconds() if u else every
        time.sleep(max(1, min(every, left + 1)))   # hết khoá giờ học thì mở NGAY, không chờ tới phút sau


if __name__ == '__main__':
    import sys
    if '--mode' in sys.argv: print(mode())
    else: print(json.dumps(tick(), ensure_ascii=False, indent=1))
