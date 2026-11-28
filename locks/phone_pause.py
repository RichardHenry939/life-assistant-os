# -*- coding: utf-8 -*-
"""Tạm ngừng mọi khoá điện thoại thật trong START <= giờ < UNTIL (chỗ duy nhất ghi mốc): phone_lock gỡ khoá còn sót mỗi lần nối được, phone_dns không chặn gì; máy ảo, khoá laptop không đổi.
Hết hạn tự khoá lại ở lượt phone_lock kế tiếp. KEEP: gói không đụng (War Thunder thuộc project riêng).
Đi tắt: mốc ghi cứng trong mã; đổi / huỷ sớm thì sửa START / UNTIL rồi khởi động lại UC.
"""
import datetime as dt

TZ = dt.timezone(dt.timedelta(hours=7))
START = dt.datetime(2026, 11, 12, 19, 50, tzinfo=TZ)
UNTIL = dt.datetime(2026, 11, 27, 22, 0, tzinfo=TZ)
KEEP = frozenset({'com.gaijingames.wtm'})


def active(now=None):
    now = now or dt.datetime.now(TZ)
    import ket_noi
    return START <= now < UNTIL or ket_noi.tam_ngung(now)
