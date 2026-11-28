# -*- coding: utf-8 -*-
"""Ngủ trưa 2 giờ (mặc định 13:00–15:00): buổi học / thi chen vào thì dời cả khung (window()), không cắt ngắn; phần vàng đồng hồ = phần bị khoá.
Ghi school/nap.json mỗi phút ("spans" mọi đoạn vàng hôm nay, "nap_spans" riêng ngủ trưa, "why"); khoá giờ ngủ chỉ ĐỌC file này.
An toàn: file thiếu / cũ quá 10 phút (UC tắt) -> bên khoá dùng khoá đêm cố định, không khoá trưa.
"""
import datetime as dt, json
from pathlib import Path

import ket_noi
HERE = Path(__file__).resolve().parent
OUT = ket_noi.tin_hieu('nap.json')
TZ = dt.timezone(dt.timedelta(hours=7))
NAP = ('13:00', '15:00')
NAP_LEN = 120
STEP = 15
RANGE = ('08:00', '18:00')   # khung ngủ trưa dời được trong khoảng này (khoá trưa cũng chỉ nhận trong khoảng này)
LUNCH = ('12:00', '13:00')
DINNER = ('19:00', '20:00')
DINNER_CAMP = ('17:30', '18:30')   # đi tắt: giờ ăn chép lại lần nữa (focus_rules.MEALS, ui); sửa lịch ăn thì sửa cả ba


def events(post):
    import timetable
    ev = list(timetable.get(post).get('events') or [])
    try:
        import fami; ev += fami.exam_events()
    except Exception as e: print('nap exams:', e)
    try:
        import teams_overrides; ev = teams_overrides.apply(ev)
    except Exception as e: print('nap teams:', e)
    return ev


NIGHT = (('00:00', '06:00'), ('22:00', '24:00'))   # giờ đêm mặc định; giờ thật theo ngày ở quiet_hours
YELLOW = (NIGHT[0], NAP, NIGHT[1])   # mọi phần vàng của đồng hồ trong 1 ngày mặc định: đêm + ngủ trưa


def yellow(today):
    """Mọi phần vàng của đúng ngày today (giờ đêm theo quiet_hours)."""
    import quiet_hours
    morning, evening = quiet_hours.spans(today)
    return (morning, NAP, evening)


# "Tôi đã dậy": chỉ nhận từ giờ bắt đầu khung + 90 phút, khi đang trong phần vàng ngủ trưa; giờ ngủ trưa kết thúc tại giờ bấm.
# Cắt ngay trong spans() nên mọi nơi đọc giờ ngủ trưa (khoá trưa, PhoneLock, đồng hồ, focus_rules, agent qua nap.json) cùng thấy. Không đụng khoá đêm.
WAKE = ket_noi.rieng('nap_wake.json')
WAKE_AFTER = 90


def _m(hm): return int(hm[:2]) * 60 + int(hm[3:5])


def _hm(m): return f'{m // 60:02d}:{m % 60:02d}'


def _blue(evs, today):
    """Các buổi học / thi hôm nay: [(bắt đầu, kết thúc, tên)]."""
    out = []
    for e in evs:
        st, en = str(e.get('start') or ''), str(e.get('end') or e.get('start') or '')
        if e.get('kind') not in ('Class', 'Exam') or 'T' not in st or st[:10] != today or 'NGHỈ' in str(e.get('title') or ''): continue
        out.append((st[11:16], en[11:16] if en[:10] == today else '24:00', e.get('title')))
    return out


def _camp(today):
    """⛺ Camp hôm nay? Chỉ đọc cache của focus_rules (nap.write làm mới mỗi phút, tối đa 30 phút đọc Notion 1 lần).
    Đi tắt: UC vừa bật, chưa có cache -> coi như ngày thường trong vài giây đầu."""
    try:
        import focus_rules
        return focus_rules._camp['day'] == today and bool(focus_rules._camp['v'])
    except Exception: return False


# Bẫy: tự dời sang SAU giờ thi trong khi người dùng đã ngủ ở khoảng TRƯỚC -> còn chỗ cả hai phía thì hỏi chọn, chưa chọn thì KHÔNG khoá trưa.
# Chỉ một phía có chỗ -> tự dời. Lựa chọn lưu ở school/nap_choice.json {"date", "start", "end"}.
CHOICE = ket_noi.rieng('nap_choice.json')


def choice(today):
    """Khung ngủ trưa bạn đã chọn hôm nay (start, end) hoặc None."""
    try:
        d = json.loads(CHOICE.read_text(encoding='utf-8'))
        return (d['start'], d['end']) if d.get('date') == today else None
    except Exception: return None


def window(evs, today, camp=None):
    """Khung ngủ trưa hôm nay -> (bắt đầu, kết thúc, lý do dời). Không dời được thì trả NAP (spans() cắt phần bị chiếm như cũ).
    Đang chờ bạn chọn 1 trong 2 khung -> (None, None, lý do)."""
    ch = choice(today)
    if ch: return ch[0], ch[1], f'Ngủ trưa bạn chọn: {ch[0]}–{ch[1]}'
    opts, hit = options(evs, today, camp)
    if not hit: return NAP[0], NAP[1], ''
    why = '; '.join(f'{t} {a}–{b}' for a, b, t in hit)
    if not opts: return NAP[0], NAP[1], ''
    if len(opts) == 2: return None, None, f'Chờ bạn chọn ngủ trưa {opts[0][0]}–{opts[0][1]} hay {opts[1][0]}–{opts[1][1]} (vì {why})'
    s, e = opts[0]
    return s, e, f'Dời ngủ trưa sang {s}–{e} vì {why}'


def options(evs, today, camp=None):
    """-> ([(bắt đầu, kết thúc)] tối đa 2, các buổi chen vào 13–15h).
    Ước 2 tiếng sát TRƯỚC buổi chen vào (kết thúc ở giờ vào học, làm tròn xuống 15 phút) và sát SAU (bắt đầu ở giờ tan, tròn lên).
    Chỉ buổi học / thi khác mới tính là bị chiếm (giờ ăn không tính). Còn trống cả hai -> hỏi cả hai; trống một -> dời sang đó.
    Cả hai bị chiếm -> cách cũ: khung trống gần 13:00 nhất (không chồng học / thi / giờ ăn), trong 08:00–18:00."""
    blue = _blue(evs, today)
    hit = [b for b in blue if b[0] < NAP[1] and b[1] > NAP[0]]
    if not hit: return [], []
    e0 = _m(min(a for a, _, _ in hit)) // STEP * STEP
    e1 = -(-_m(max(b for _, b, _ in hit) if max(b for _, b, _ in hit) != '24:00' else 1440) // STEP) * STEP
    adj = [s for s in (e0 - NAP_LEN, e1) if _m(RANGE[0]) <= s and s + NAP_LEN <= _m(RANGE[1])
           and not any(_hm(s) < b and _hm(s + NAP_LEN) > a for a, b, _ in blue)]
    if adj: return [(_hm(s), _hm(s + NAP_LEN)) for s in adj], hit
    busy = [(a, b) for a, b, _ in blue] + [LUNCH, DINNER_CAMP if (_camp(today) if camp is None else camp) else DINNER]
    grid = range(_m(RANGE[0]), _m(RANGE[1]) - NAP_LEN + 1, STEP)
    cand = [s for s in grid if not any(_hm(s) < b and _hm(s + NAP_LEN) > a for a, b in busy)]
    if not cand:   # giờ học không tròn lưới 15 phút (vd hết 10:05, ngủ 10:00–12:00): nới cho buổi học lấn < 1 bước; spans() cắt phần lấn
        meals_ = busy[len(blue):]
        lap = lambda s, a, b: max(0, min(s + NAP_LEN, _m(b)) - max(s, _m(a))) if b != '24:00' else max(0, s + NAP_LEN - max(s, _m(a)))
        cand = [s for s in grid if not any(_hm(s) < b and _hm(s + NAP_LEN) > a for a, b in meals_) and all(lap(s, a, b) < STEP for a, b, _ in blue)]
    if not cand: return [], hit
    s = min(cand, key=lambda s: (abs(s - _m(NAP[0])), s))
    return [(_hm(s), _hm(s + NAP_LEN))], hit


def choose(post, start, now=None):
    """Ghi khung bạn chọn (bạn tự bấm trong UC). start phải là giờ bắt đầu của 1 trong 2 khung UC đưa ra."""
    now = now or dt.datetime.now(TZ); today = now.date().isoformat()
    opts, _ = options(events(post), today)
    pick = [o for o in opts if o[0] == start]
    if len(opts) < 2 or not pick: return {'ok': False, 'loi': 'Không có khung này để chọn.'}
    CHOICE.parent.mkdir(parents=True, exist_ok=True)
    CHOICE.write_text(json.dumps({'date': today, 'start': pick[0][0], 'end': pick[0][1]}), encoding='utf-8')
    return {'ok': True, 'start': pick[0][0], 'end': pick[0][1], 'signal': write(post, now)}


def woke(today):
    """Giờ bạn xác nhận đã dậy hôm nay ('HH:MM') hoặc None."""
    try:
        d = json.loads(WAKE.read_text(encoding='utf-8'))
        return d['at'] if d.get('date') == today else None
    except Exception: return None


def wake_min(evs, today):
    """Mốc sớm nhất được bấm "Tôi đã dậy": giờ bắt đầu khung ngủ trưa hôm nay + 90 phút."""
    s = window(evs, today)[0]
    return _hm(_m(s) + WAKE_AFTER) if s else None


def can_wake(nap_free, hm, earliest=None):
    """Đang trong phần vàng ngủ trưa và đã tới mốc sớm nhất?"""
    return hm >= (earliest or _hm(_m(NAP[0]) + WAKE_AFTER)) and any(a <= hm < b for a, b in nap_free)


def wake(post, now=None):
    """Ghi 'đã dậy' (bạn tự bấm + Xác nhận trong UC). -> dict trạng thái."""
    now = now or dt.datetime.now(TZ); today, hm = now.date().isoformat(), now.strftime('%H:%M')
    ev = events(post); free, _ = spans(ev, today); earliest = wake_min(ev, today)
    if woke(today): return {'ok': False, 'loi': f'Hôm nay đã xác nhận dậy lúc {woke(today)}.'}
    if not any(a <= hm < b for a, b in free): return {'ok': False, 'loi': 'Không đang trong giờ ngủ trưa.'}
    if not can_wake(free, hm, earliest): return {'ok': False, 'loi': f'Chưa tới {earliest}: ngủ ít nhất 1 chu kỳ đã.'}
    WAKE.parent.mkdir(parents=True, exist_ok=True)
    WAKE.write_text(json.dumps({'date': today, 'at': hm}), encoding='utf-8')
    return {'ok': True, 'at': hm, 'signal': write(post, now)}


def spans(evs, today, base=(NAP,)):
    """Đồng hồ 24 giờ không có chỗ cho 2 lịch chồng nhau: chỉ xanh biển (học / thi) đè được vàng.
    Khung ngủ trưa dời theo window(); còn chồng (không dời được, đêm) thì phần vàng mất đúng chỗ đó.
    -> (các đoạn vàng còn lại [["13:00","14:00"], ...], lý do: khung đã dời / các buổi đã chiếm chỗ). base = các khung vàng gốc (mặc định chỉ ngủ trưa)."""
    wa, wb, moved = window(evs, today)
    free = [[wa, wb] if tuple(b) == NAP else list(b) for b in base if wa or tuple(b) != NAP]   # chờ chọn khung: chưa khoá trưa
    took = [moved] if moved else []
    for s, t, title in _blue(evs, today):
        if not any(s < b and t > a for a, b in free): continue
        took.append(f"{title} {s}–{t}")
        free = [p for a, b in free for p in ([[a, min(b, s)]] if a < s else []) + ([[max(a, t), b]] if t < b else []) if p[0] < p[1]]
    w = woke(today)
    if w and wa:   # đã dậy: phần vàng trong khung ngủ trưa dừng tại giờ dậy (đêm giữ nguyên)
        free = [[a, min(b, w)] if wa <= a < wb else [a, b] for a, b in free if not (wa <= a < wb and a >= w)]
        free = [p for p in free if p[0] < p[1]]
    return free, took


def decide(evs, today):
    """-> (còn ngủ trưa không, lý do). Giữ cho chỗ gọi cũ."""
    free, took = spans(evs, today)
    return bool(free), '; '.join(took)


def write_night(now):
    """Tín hiệu riêng cho khoá đêm: chỉ giờ đêm theo quiet_hours, không có gì khác (woke, nap_spans, khung trưa không chạm tới; không có nút).
    Đổi giờ đêm chỉ cần sửa quiet_hours. 'at' = nhịp sống; thiếu / hỏng / sai ngày / cũ quá 10 phút thì bên khoá dùng mốc dự phòng của chính nó.
    Ghi nguyên tử để bên đọc không gặp file dở dang; ghi hỏng lượt này (bên đọc đang giữ file) thì lượt sau ghi lại."""
    import quiet_hours
    today = now.date().isoformat(); f = OUT.with_name('night.json'); tmp = f.with_suffix('.tmp')
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_text(json.dumps({'date': today, 'at': now.isoformat(timespec='seconds'), 'spans': [list(p) for p in quiet_hours.spans(today)]}), encoding='utf-8')
    tmp.replace(f)


def write(post, now=None):
    now = now or dt.datetime.now(TZ); today = now.date().isoformat()
    try: write_night(now)   # trước mọi thứ cần lịch: Notion / n8n chết không được làm tín hiệu giờ đêm cũ đi
    except Exception as e: print('nap night:', e)
    ev = events(post)
    if post and _blue(ev, today):   # làm mới cache Camp cho window() (chỉ cần khi có buổi học / thi có thể làm dời khung)
        try: __import__('focus_rules').camp_today(post, today)
        except Exception as e: print('nap camp:', e)
    free, took = spans(ev, today, yellow(today))   # khoá đúng MỌI phần vàng UC tô, không theo giờ cố định
    nap_free, _ = spans(ev, today)
    # 'at' đổi mỗi lần ghi = nhịp sống: khoá thấy tín hiệu cũ quá 10 phút (UC tắt) thì quay về khoá đêm cố định 22–6h
    d = {'date': today, 'at': now.isoformat(timespec='seconds'), 'spans': free, 'nap': bool(nap_free), 'nap_spans': nap_free, 'why': '; '.join(took),
         'woke': woke(today), 'wake_min': wake_min(ev, today),
         'choose': [list(o) for o in options(ev, today)[0]] if window(ev, today)[0] is None else []}   # 2 khung chờ bạn chọn; 'woke' = giờ bạn xác nhận đã dậy (nap_spans đã cắt tại đó), None = chưa
    OUT.parent.mkdir(parents=True, exist_ok=True); OUT.write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8')
    return d
