# -*- coding: utf-8 -*-
"""Điểm vào của tác vụ khoá: DNS điện thoại (luồng nền) + vòng khoá app qua adb. Một bản duy nhất (mutex).
Không chạy song song với khoá của UC cũ: hai bên cùng cổng 53 và cùng ra lệnh adb sẽ đánh nhau."""
import sys, threading

MUTEX = 'Local\\UcMoiKhoa'


def mot_ban():
    import ctypes
    k = ctypes.windll.kernel32
    h = k.CreateMutexW(None, False, MUTEX)
    return h if h and k.GetLastError() != 183 else None   # 183 = ERROR_ALREADY_EXISTS


def main():
    if not mot_ban(): return 0
    import phone_dns, phone_lock
    threading.Thread(target=phone_dns.run, daemon=True).start()
    phone_lock.loop()


if __name__ == '__main__':
    sys.exit(main())
