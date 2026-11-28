# -*- coding: utf-8 -*-
"""Chỗ duy nhất định nghĩa giờ khoá đêm, cờ bỏ giờ xám và đợt mở Messenger điện thoại theo từng ngày (GMT+7); hết đợt tự về 22:00–06:00. Muốn nhiều đợt thì đổi hằng thành danh sách.
Đi tắt: quy tắc chép thêm ở 2 nơi không gọi được Python, sửa ở đây thì sửa cả hai: D:\\Tools\\uc-cloud\\functions\\phonedns.js (mây, khi laptop tắt)
và android\\src\\vn\\uc\\app\\UcWidget.java (widget). Giao diện web không chép: đọc view() qua /api/timetable/all -> "quiet".
"""
import datetime as dt

DEFAULT_START, DEFAULT_END = '22:00', '06:00'
CAMP_START, CAMP_END = '21:30', '05:00'
EVENING = ('2026-11-09', '2026-11-26')   # tối các ngày này khoá từ CAMP_START
MORNING = ('2026-11-10', '2026-11-27')   # sáng các ngày này hết khoá lúc CAMP_END
NO_GRAY = ('2026-11-08', '2026-11-27')   # các ngày này không có giờ xám
MESSENGER_OPEN = ('2026-11-08', '2026-11-27')   # các ngày này điện thoại không chặn Messenger ở mọi chế độ (để liên lạc khi ở khu huấn luyện)


def _day(d):
    """date / datetime / 'YYYY-MM-DD...' -> 'YYYY-MM-DD'. Datetime có múi giờ thì đổi về GMT+7 trước."""
    if isinstance(d, dt.datetime):
        if d.tzinfo: d = d.astimezone(dt.timezone(dt.timedelta(hours=7)))
        return d.date().isoformat()
    return d.isoformat() if isinstance(d, dt.date) else str(d)[:10]


def _in(d, rng): return rng[0] <= _day(d) <= rng[1]


def night_start(d):
    """Giờ bắt đầu khoá đêm vào TỐI ngày d -> 'HH:MM'."""
    return CAMP_START if _in(d, EVENING) else DEFAULT_START


def night_end(d):
    """Giờ hết khoá đêm vào SÁNG ngày d -> 'HH:MM'."""
    return CAMP_END if _in(d, MORNING) else DEFAULT_END


def no_gray(d):
    """Ngày d không coi giờ trống là xám / lãng phí?"""
    return _in(d, NO_GRAY)


def messenger_open(now=None):
    """Điện thoại đang được mở Messenger (app + tên miền app dùng)? now: datetime / ngày; thiếu thì lấy bây giờ GMT+7. Web Facebook vẫn chặn. Khoá trên laptop không đổi."""
    return _in(now if now is not None else dt.datetime.now(dt.timezone(dt.timedelta(hours=7))), MESSENGER_OPEN)


def spans(d):
    """Hai đoạn đêm trong ngày d: (('00:00', hết khoá sáng), (bắt đầu khoá tối, '24:00'))."""
    return (('00:00', night_end(d)), (night_start(d), '24:00'))


def is_night(now):
    """now (datetime) đang trong khoá đêm? So theo ngày của chính now, kể cả rạng sáng."""
    if now.tzinfo: now = now.astimezone(dt.timezone(dt.timedelta(hours=7)))
    hm = now.strftime('%H:%M')
    return hm >= night_start(now) or hm < night_end(now)


# (chủ 26/11 05:25) Khoá tối 3 bậc, lịch CỨNG mỗi tối (không cần tín hiệu): 21:00 tập trung, 21:30 ngủ trưa, rồi khoá đêm như trên.
# Chỉ THÊM chặn: tới 24:00; sau nửa đêm khoá đêm đã phủ. Bậc nào trùng khoá đêm (vd đợt quân sự 21:30) thì khoá đêm thắng (phone_lock.mode xét night trước).
# Đi tắt: DNS trên mây (laptop tắt) và widget Android CHƯA có 2 bậc này.
EVENING_FOCUS, EVENING_NAP = '21:00', '21:30'


def evening_level(now):
    """Bậc khoá tối theo lịch cứng lúc now -> 'nap' | 'focus' | None."""
    if now.tzinfo: now = now.astimezone(dt.timezone(dt.timedelta(hours=7)))
    hm = now.strftime('%H:%M')
    return 'nap' if hm >= EVENING_NAP else 'focus' if hm >= EVENING_FOCUS else None


def label(now):
    """Khoảng đêm chứa now -> '21:30–05:00' (tối: tới sáng mai; rạng sáng: từ tối qua). Ngoài đêm: tính như tối nay."""
    if now.tzinfo: now = now.astimezone(dt.timezone(dt.timedelta(hours=7)))
    if now.strftime('%H:%M') < night_end(now): return f'{night_start(now - dt.timedelta(days=1))}–{night_end(now)}'
    return f'{night_start(now)}–{night_end(now + dt.timedelta(days=1))}'


def view(d):
    """Cho giao diện: giờ ngủ của đúng ngày đang vẽ. Đồng hồ vẽ theo ngày nên đoạn đêm là 2 cung: 00:00–wake và sleep–24:00."""
    return {'date': _day(d), 'sleep': night_start(d), 'wake': night_end(d), 'no_gray': no_gray(d)}
