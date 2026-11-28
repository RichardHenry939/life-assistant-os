# -*- coding: utf-8 -*-
"""PhoneDNS: Tailscale split DNS giao các tên trong ZONES cho DNS này (IP Tailscale laptop, cổng 53); tên web (BLOCK) trả "không có", còn lại hỏi tiếp lên mạng thật.
Laptop / UC tắt -> không ai trả lời -> điện thoại vẫn bị chặn; laptop tắt "Use Tailscale DNS" nên không bị chặn. Dữ liệu đi thẳng, không qua exit node.
Giới hạn: tắt Tailscale trên điện thoại là thoát — rào cho lúc lười, không phải két sắt.
"""
import socket, subprocess, threading, time
import quiet_hours
import phone_pause
import ket_noi

# MXH lấy theo danh sách dùng chung của khoá đêm, bỏ những gì Default chừa: Messenger (messenger.com), game.
# facebook.com / fb.com chỉ chặn phần web (BLOCK), vì app Messenger dùng chung tên miền. Còn lại chặn cả miền (BLOCK_ALL).
BLOCK = ('facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'mbasic.facebook.com',
         'touch.facebook.com', 'mobile.facebook.com', 'free.facebook.com', 'd.facebook.com', 'x.facebook.com',
         # h.facebook.com KHÔNG chặn: app Messenger dùng nó khi mở media, chặn thì app báo "no internet"
         'fb.com', 'www.fb.com', 'm.fb.com',
         # YouTube web chặn, xem bằng app ReVanced (app gọi youtubei.googleapis.com / googlevideo.com, không qua các tên này)
         # youtube.com (gốc) + youtu.be KHÔNG chặn: ReVanced cần để mở link chia sẻ; trên web cả hai chỉ chuyển sang www (đã chặn)
         'www.youtube.com', 'm.youtube.com', 'music.youtube.com')
BLOCK_ALL = ('fb.watch', 'instagram.com', 'threads.net', 'threads.com',           # Meta
             'tiktok.com', 'douyin.com', 'lemon8-app.com',                          # ByteDance
             'twitter.com', 'x.com', 'bsky.app', 'mastodon.social',                  # dạng X
             'reddit.com', 'redd.it', '9gag.com', 'imgur.com', 'quora.com', 'voz.vn',  # diễn đàn / ảnh chế
             'snapchat.com', 'bereal.com', 'discord.com', 'discord.gg', 'discordapp.com',
             'pinterest.com', 'pin.it', 'tumblr.com', 'vk.com', 'gapo.vn',
             'weibo.com', 'xiaohongshu.com', 'bilibili.com', 'b23.tv',            # Trung Quốc
             'twitch.tv', 'kick.com')                                               # livestream
# Trưa + đêm chặn cả đường app YouTube / ReVanced qua DNS vì adb hay rớt (lúc đó shell không khoá được); đêm thêm web Messenger + fb.com.
# App Messenger KHÔNG đi qua DNS này: trên 5G điện thoại tới laptop qua relay DERP (~150–200 ms/vòng) nên app báo "no internet" liên tục.
# Split DNS chỉ giao tên web của facebook.com (FB_WEB) và www.messenger.com; graph / edge-mqtt / h.facebook.com / fbcdn đi thẳng.
# Đêm, app Messenger khoá bằng shell (phone_lock.MESSENGER).
# Giới hạn: facebook.com gốc (không www) không qua laptop nữa -> trình duyệt vào được trang chuyển hướng, rồi tới www (bị chặn).
NAP_ALL = ('googlevideo.com', 'youtubei.googleapis.com', 'youtube.com', 'youtu.be')
NIGHT_ALL = NAP_ALL + ('fb.com', 'www.messenger.com')
FB_WEB = tuple(n for n in BLOCK if n.endswith('.facebook.com'))
ZONES = FB_WEB + ('fb.com', 'youtube.com', 'youtu.be', 'googlevideo.com', 'youtubei.googleapis.com',
                  'www.messenger.com') + BLOCK_ALL   # đúng các tên miền phải đặt trong split DNS của Tailscale
RETIRED_ZONES = ('facebook.com', 'messenger.com')   # phone_dns_tailscale.py gỡ hai miền này khỏi split DNS
UPSTREAM = ('1.1.1.1', '8.8.8.8')
_mode = ['default', 0.0]


def lock_mode():
    """Chế độ PhoneLock hiện tại (đọc lại mỗi 30 s). Lỗi -> 'default'."""
    if time.time() - _mode[1] > 30:
        try:
            import phone_lock
            _mode[0] = phone_lock.mode()
        except Exception: _mode[0] = 'default'
        _mode[1] = time.time()
    return _mode[0]


def qname(pkt):
    """Tên hỏi trong gói DNS (chữ thường, bỏ dấu chấm cuối). Lỗi -> ''."""
    i, parts = 12, []
    try:
        while pkt[i]:
            n = pkt[i]; parts.append(pkt[i + 1:i + 1 + n].decode('ascii', 'replace')); i += n + 1
    except IndexError: return ''
    return '.'.join(parts).lower()


def emergency_open():
    """school/phone_dns_open.json {"until": ISO} -> DNS không chặn gì tới giờ đó, tự hết hạn.
    Đi tắt: chỉ mở DNS, không mở app đang bị tạm dừng trên điện thoại, chưa có nút trong UC; muốn dùng lâu dài thì làm nút + nhật ký."""
    try:
        import json, datetime as dt
        from pathlib import Path
        f = ket_noi.rieng('phone_dns_open.json')
        return dt.datetime.now(dt.timezone.utc) < dt.datetime.fromisoformat(json.loads(f.read_text(encoding='utf-8'))['until'])
    except Exception: return False


def _exam_now():
    try:
        import phone_lock
        return bool(phone_lock.exam_until())
    except Exception: return False


def blocked(name, mode=None, now=None):
    if mode is None and emergency_open() and not _exam_now(): return False   # giờ thi = khoá đêm, đè lên mở khẩn cấp
    m = mode or lock_mode()
    # tập trung cũng chặn đường app YouTube qua DNS: adb điện thoại hay rớt (có lần mất cả tối),
    # app mở ở quãng nghỉ 16:22 rồi rớt adb thì không khoá lại được nữa. DNS không cần adb. Quãng nghỉ / giải trí không phải 'focus' nên vẫn mở.
    # trong đợt quiet_hours.messenger_open, đêm không chặn đường của Messenger (facebook.com, fb.com, messenger.com); các tên web trong BLOCK vẫn chặn
    night = NAP_ALL if quiet_hours.messenger_open(now) else NIGHT_ALL
    whole = BLOCK_ALL + (night if m == 'night' else NAP_ALL if m in ('nap', 'focus') else ())
    return name in BLOCK or any(name == z or name.endswith('.' + z) for z in whole)


def should_block(name, now=None):
    """Quyết định thật của máy chủ DNS. Đang tạm ngừng khoá điện thoại (phone_pause.py) -> không chặn gì."""
    if phone_pause.active(now): return False
    return blocked(name, now=now)


def nxdomain(pkt):
    """Trả lời 'không có tên này' (giữ id + câu hỏi, bỏ phần thêm)."""
    i = 12
    while i < len(pkt) and pkt[i]: i += pkt[i] + 1
    q = pkt[12:i + 5]
    flags = 0x8000 | (pkt[2] & 0x01) << 8 | 0x0080 | 3   # QR, giữ RD, RA, rcode 3
    return pkt[:2] + flags.to_bytes(2, 'big') + b'\x00\x01\x00\x00\x00\x00\x00\x00' + q


def forward(pkt):
    for up in UPSTREAM:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(3)
        try: s.sendto(pkt, (up, 53)); return s.recvfrom(4096)[0]
        except OSError: continue
        finally: s.close()
    return None


def _trace(name, bad, ans, t0):
    """school/phone_dns_trace.json {"until": epoch} -> ghi MỌI truy vấn vào school/phone_dns_trace.log, tự hết hạn.
    Đi tắt: chỉ để soát lỗi, ghi thẳng file, không xoay vòng; chỉ thấy các tên miền trong split DNS. Xong việc thì bỏ."""
    try:
        import json
        from pathlib import Path
        d = ket_noi.rieng('')
        if time.time() > json.loads((d / 'phone_dns_trace.json').read_text(encoding='utf-8'))['until']: return
        kq = 'CHAN' if bad else 'KHONG_TRA_LOI' if not ans else f'rcode={ans[3] & 15}'
        with open(d / 'phone_dns_trace.log', 'a', encoding='utf-8') as f:
            f.write(f"{time.strftime('%H:%M:%S')} {name} {kq} {int((time.time() - t0) * 1000)}ms\n")
    except Exception: pass


def tailscale_ip():
    try:
        r = subprocess.run([r'C:\Program Files\Tailscale\tailscale.exe', 'ip', '-4'], capture_output=True, text=True,
                           timeout=10, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return r.stdout.split()[0]
    except Exception: return None


def serve(host=None, port=53, log=print):
    host = host or tailscale_ip()
    if not host: log('phone_dns: không thấy IP Tailscale'); return
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind((host, port))   # chỉ trên Tailscale, không mở ra LAN
    log(f'phone_dns: nghe {host}:{port}' + (f' (TAM NGUNG chan toi {phone_pause.UNTIL.isoformat()})' if phone_pause.active() else ''))
    seen = {}   # tên đã chặn -> lần ghi nhật ký gần nhất (mỗi tên tối đa 1 dòng / giờ), để soát app nào bị chặn nhầm
    while True:
        try: pkt, addr = s.recvfrom(4096)
        except OSError: continue
        def handle(pkt=pkt, addr=addr):
            t0 = time.time(); name = qname(pkt); bad = should_block(name)
            if bad and time.time() - seen.get(name, 0) > 3600:
                seen[name] = time.time(); log(f'phone_dns chan: {name}')
            ans = nxdomain(pkt) if bad else forward(pkt)
            if ans: s.sendto(ans, addr)
            _trace(name, bad, ans, t0)
        threading.Thread(target=handle, daemon=True).start()


def run():
    """Vòng trong UC: Tailscale lên muộn / cổng bận -> thử lại mỗi phút. Ghi vào nhật ký PhoneLock."""
    import time, phone_lock
    while True:
        try: serve(log=phone_lock.log)
        except Exception as e: phone_lock.log(f'phone_dns loi: {e}')
        time.sleep(60)


if __name__ == '__main__':
    import sys
    serve(sys.argv[1] if len(sys.argv) > 1 else None, int(sys.argv[2]) if len(sys.argv) > 2 else 53)
