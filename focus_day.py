# -*- coding: utf-8 -*-
"""(chủ 07/11) Ngày tập trung: cả ngày chạy theo lịch cố định, xanh lá định sẵn trên đồng hồ. Khác phiên tập trung thường (bấm tay, tự chọn tổng giờ).

Lịch: học 07:30–11:30, 14:30–17:30, 20:00–21:30 (khối 25 phút học + 5 phút nghỉ, dùng lại wallet.plan); giải trí 17:30–19:00, 21:30–22:00.
Ăn, ngủ trưa, thể dục, giờ đi học, buổi học / thi, ngoại khoá đã đăng ký giữ nguyên màu và luật cũ: trùng chỗ nào thì lịch cố định bị cắt chỗ đó.
Kích hoạt: D-2, D-1 trước thi tự bật, kể cả có lịch (thay focus_rules.auto_exam); ngày có thi (D-0) KHÔNG tự bật.
Ngày khác: nút trong UC, chỉ khi hôm nay trống hẳn; xác nhận ngày DD/MM/YY + MSSV 2 lần (so trong bộ nhớ, không ghi, không trả số).
Khung học: focus_rules gọi tick() mỗi 30 giây, tới khung thì mở một phiên wallet thường có a['day'] -> phút vào ví, đồng hồ như tập trung thường.
Hết khung (hoặc lịch vừa cắt ngang) thì enforce() chốt phiên. Khung giải trí không trừ ví, không khoá: chỉ là phần không có phiên.
uc_stopfocus (connector): lệnh về máy qua uc_mcp/push.py -> /api/focus-stop -> apply_stop(): chốt phiên, tắt phần lịch còn lại hôm nay.
Dữ liệu: school/focus_day.json {date, source, at, subject, off, study, fun}. Không đụng khoá đêm.
Đi tắt: ngoại khoá chỉ tính mục "Đã đăng ký" có giờ, bắt đầu đúng hôm nay (nhiều ngày thì 2 giờ ở ngày đầu, cùng cách lịch UC hiện); CTSV không có cờ "bắt buộc".
"""
import datetime as dt, hmac, json
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILE = HERE / 'school' / 'focus_day.json'
XK = HERE / 'school' / 'extracurricular.json'
STOP_LOG = HERE / 'school' / 'stopfocus.log'
STOP_DONE = HERE / 'school' / 'stopfocus_done.json'
TZ = dt.timezone(dt.timedelta(hours=7))
STUDY = (('07:30', '11:30'), ('14:30', '17:30'), ('20:00', '21:30'))
FUN = (('17:30', '19:00'), ('21:30', '22:00'))
HOURS = ('06:00', '22:00')
MIN_SLICE = 5   # wallet.start_focus cần tối thiểu 5 phút; đoạn lẻ ngắn hơn thì bỏ


def _m(hm): return int(hm[:2]) * 60 + int(hm[3:5])


def load():
    try: return json.loads(FILE.read_text(encoding='utf-8'))
    except Exception: return {}


def save(d):
    FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = FILE.with_suffix('.tmp'); tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8'); tmp.replace(FILE)


def on(d, today): return d.get('date') == today and not d.get('off')


def subtract(wins, cuts):
    """Các khung wins trừ các đoạn cuts; bỏ đoạn ngắn hơn MIN_SLICE phút. Đầu vào / ra dạng [['HH:MM', 'HH:MM'], ...]."""
    out = [list(w) for w in wins]
    for c0, c1 in cuts:
        out = [p for a, b in out for p in ([[a, min(b, c0)]] if a < c0 else []) + ([[max(a, c1), b]] if c1 < b else []) if p[0] < p[1]]
    return [p for p in out if _m(p[1]) - _m(p[0]) >= MIN_SLICE]


def _xk_today(today):
    """Ngoại khoá đã đăng ký bắt đầu hôm nay -> [['HH:MM', 'HH:MM', tên]]."""
    try: items = json.loads(XK.read_text(encoding='utf-8')).get('items') or []
    except Exception: return []
    out = []
    for x in items:
        st, en = str(x.get('start') or ''), str(x.get('end') or '')
        reg = x.get('loai') == 'Đã đăng ký' or (x.get('loai') == 'Sự kiện (mail/Teams)' and x.get('status') == 'Đã đăng ký')
        if not reg or 'T' not in st or st[:10] != today: continue
        a = st[11:16]
        out.append([a, en[11:16] if en[:10] == today and en[11:16] > a else min('24:00', f'{_m(a) // 60 + 2:02d}:{a[3:5]}'), x.get('name') or ''])
    return out


def busy(post, today, now=None):
    """Các đoạn UC đã có màu hôm nay -> [['HH:MM', 'HH:MM'], ...]: lịch cố định phải nhường."""
    import focus_rules, nap
    ev = nap.events(post); out = [[a, b] for a, b, _ in nap._blue(ev, today)]
    out += nap.spans(ev, today)[0]   # phần ngủ trưa còn lại (đã trừ "Tôi đã dậy")
    out += [list(v) for v in focus_rules.meals_today(post, today).values()]
    out += [x[:2] for x in _xk_today(today)]
    try:
        import late
        out += [[a[11:16], b[11:16]] for a, b in late.prep_spans(ev, today)]
    except Exception as e: print('focus_day late:', e)
    try:
        import walk
        out += [[a[11:16], b[11:16]] for a, b in walk.view(now).get('redSpans') or [] if a[:10] == today]
    except Exception as e: print('focus_day walk:', e)
    return out


def plan(post, today, now=None):
    cuts = busy(post, today, now)
    return {'study': subtract(STUDY, cuts), 'fun': subtract(FUN, cuts)}


def activate(post, now, source, subject):
    today = now.date().isoformat()
    d = {'date': today, 'source': source, 'at': now.isoformat(timespec='seconds'), 'subject': subject, 'off': None, **plan(post, today, now)}
    save(d)
    return d


def refresh(post, now):
    """Lịch đổi (thêm buổi, bấm "Tôi đã dậy", khung thể dục dời) -> xếp lại. Đọc lỗi thì giữ bản cũ."""
    today, d = now.date().isoformat(), load()
    if not on(d, today): return d
    try: p = plan(post, today, now)
    except Exception as e: print('focus_day refresh:', e); return d
    if p['study'] != d.get('study') or p['fun'] != d.get('fun'): d.update(p); save(d)
    return d


def _slice(d, hm): return next((p for p in d.get('study') or [] if p[0] <= hm < p[1]), None)


def enforce(st, now):
    """Trong wallet.lock. Phiên của ngày tập trung mà đã ra khỏi khung học (hết khung, lịch vừa cắt, đã tắt, sang ngày) -> chốt. -> kết quả hoặc None."""
    import wallet
    today, hm, d = now.date().isoformat(), now.strftime('%H:%M'), load()
    out_of = lambda a: bool(a and a.get('day')) and (a['day'] != today or not on(d, today) or not _slice(d, hm))
    if out_of(st.get('held')): return wallet.end_held(st, now, cut='hết khung ngày tập trung')
    a = st.get('active')
    if a and a.get('type') == 'focus' and out_of(a): return wallet.end_focus(st, now, at=now, cut='hết khung ngày tập trung')
    return None


def _exam_off(today):
    import focus_rules
    try: return json.loads(focus_rules.EXAM_OFF.read_text(encoding='utf-8')).get('date') == today   # (chủ 06/11) nghỉ ốm / đi khám: hôm đó không tự bật
    except Exception: return False


def auto(post, notify, now):
    """D-2, D-1 trước thi: tự kích hoạt, kể cả có lịch. Ngày có thi (D-0) không bật dù ngày đó cũng là D-1 của môn khác."""
    import exam_focus
    today = now.date().isoformat()
    if load().get('date') == today or not HOURS[0] <= now.strftime('%H:%M') < HOURS[1]: return None
    subj = exam_focus.subject(today)
    if not subj or exam_focus.exam_today(today) or _exam_off(today): return None
    d = activate(post, now, 'auto', subj)
    notify('UC · đã bật Ngày tập trung', f"{subj}. Khung học: " + ', '.join(f'{a}–{b}' for a, b in d['study']) + '. Tới khung UC tự chặn, giải trí trong ví vẫn dùng được.')
    return d


def tick(post, notify, now):
    """Không có phiên nào đang chạy: tự kích hoạt nếu tới ngày, tới khung học thì mở phiên."""
    import focus_rules, wallet
    hm, today = now.strftime('%H:%M'), now.date().isoformat()
    if not HOURS[0] <= hm < HOURS[1]: return None
    auto(post, notify, now)
    d = load()
    if not on(d, today): return None
    sl = _slice(d, hm)
    if not sl: return None
    total = _m(sl[1]) - _m(hm)
    if total < MIN_SLICE or focus_rules.color_now(post, now)[0] != 'white': return None
    subj = d.get('subject') or 'Ngày tập trung'
    with wallet.lock:
        st = wallet.load()
        if st.get('active'): return None
        wallet.start_focus(st, total, subj, now); st['active']['day'] = today; wallet.save(st)
    notify('UC · Ngày tập trung: vào khung học', f'{sl[0]}–{sl[1]}, khối 25 phút học + 5 phút nghỉ. Đã chặn.')
    return ('auto_start', subj)


def view(now):
    today, d = now.date().isoformat(), load()
    if d.get('date') != today: return {'on': False, 'date': today}
    return {'on': on(d, today), 'date': today, 'source': d.get('source'), 'subject': d.get('subject'), 'off': d.get('off'),
            'study': d.get('study') or [], 'fun': d.get('fun') or []}


def eligible(post, now):
    """Nút bấm tay: hôm nay trống hẳn? -> (được không, lý do). Đọc lịch lỗi thì KHÔNG cho bấm."""
    import nap
    today, hm = now.date().isoformat(), now.strftime('%H:%M')
    d = load()
    if on(d, today): return False, 'Hôm nay đang là ngày tập trung.'
    if d.get('date') == today: return False, 'Hôm nay ngày tập trung đã dừng, không bật lại.'
    if not HOURS[0] <= hm < HOURS[1]: return False, 'Chỉ bật được từ 06:00 đến trước 22:00.'
    if not any(b > hm for _, b in STUDY): return False, 'Hôm nay không còn khung học nào.'
    try: ev = nap.events(post)
    except Exception as e: print('focus_day eligible:', e); return False, 'Không đọc được lịch hôm nay, chưa bật được.'
    for s, _, title in nap._blue(ev, today):
        return False, f'Hôm nay có lịch: {title} lúc {s}. Chỉ ngày trống hẳn mới bấm tay được.'
    x = _xk_today(today)
    if x: return False, f'Hôm nay có ngoại khoá đã đăng ký: {x[0][2]}.'
    try:
        import exam_focus
        if exam_focus.exam_today(today): return False, 'Hôm nay có thi.'
    except Exception as e: print('focus_day eligible exam:', e); return False, 'Không đọc được lịch thi, chưa bật được.'
    return True, ''


def manual_start(post, date_txt, m1, m2, now):
    """Bấm tay. Máy chủ kiểm lại mọi điều kiện. MSSV chỉ so trong bộ nhớ, không ghi log, không trả về."""
    import mssv_store
    if str(date_txt or '').strip() != now.strftime('%d/%m/%y'): return {'ok': False, 'loi': 'Ngày hiện tại phải đúng dạng DD/MM/YY.'}
    saved = mssv_store.load()
    if not saved: return {'ok': False, 'loi': 'Chưa lưu MSSV. Lưu ở tab Giới thiệu trước.'}
    a, b = str(m1 or '').strip().encode(), str(m2 or '').strip().encode()
    if not (a and hmac.compare_digest(a, b) and hmac.compare_digest(a, saved.encode())): return {'ok': False, 'loi': 'MSSV không khớp (phải đúng cả 2 ô). Chưa bật.'}
    ok, why = eligible(post, now)
    if not ok: return {'ok': False, 'loi': why}
    activate(post, now, 'manual', 'Ngày tập trung')
    return {'ok': True, 'focus_day': view(now)}


def _log(rec):
    try:
        STOP_LOG.parent.mkdir(parents=True, exist_ok=True)
        with STOP_LOG.open('a', encoding='utf-8') as f: f.write(json.dumps(rec, ensure_ascii=False) + '\n')
    except Exception as e: print('stopfocus log:', e)


def apply_stop(cmd, now):
    """Lệnh uc_stopfocus đã được máy chủ connector duyệt. Mỗi lệnh chạy đúng 1 lần (id). Chỉ dừng phiên bắt đầu trước lúc gọi lệnh:
    máy tắt lúc gọi, mở lại mới nhận thì phiên mở sau đó không bị dừng oan. Ngày tập trung: tắt phần còn lại nếu lệnh thuộc hôm nay."""
    import exam_focus, wallet
    cid, at = str(cmd.get('id') or ''), cmd.get('at') or ''
    if not cid or not at: return {'ok': False, 'loi': 'lệnh thiếu id / at'}
    try: done = json.loads(STOP_DONE.read_text(encoding='utf-8'))
    except Exception: done = []
    if cid in done: return {'ok': True, 'bo_qua': 'đã chạy lệnh này'}
    cut = f"uc_stopfocus: {cmd.get('loai') or ''}"
    t = dt.datetime.fromisoformat(at.replace('Z', '+00:00'))
    res = None
    with wallet.lock:
        st = wallet.load(); wallet.view(st, now); a = st.get('active')
        if a and a.get('type') == 'focus' and wallet._t(a['start']) <= t: res = wallet.end_focus(st, now, at=now, cut=cut)
        elif st.get('held') and wallet._t(st['held']['start']) <= t: res = wallet.end_held(st, now, cut=cut)
        wallet.save(st)
    today, d = now.date().isoformat(), load()
    day_off = False
    if cmd.get('ngay') == today:
        if on(d, today): d['off'] = {'at': now.isoformat(timespec='seconds'), 'loai': cmd.get('loai'), 'ly_do': str(cmd.get('ly_do') or '')[:300]}; save(d); day_off = True
        elif d.get('date') != today and exam_focus.subject(today):   # ngày trước thi chưa kịp tự bật: không để tự bật lại sau lệnh dừng
            save({'date': today, 'source': 'auto', 'off': {'at': now.isoformat(timespec='seconds'), 'loai': cmd.get('loai')}, 'study': [], 'fun': []}); day_off = True
    STOP_DONE.parent.mkdir(parents=True, exist_ok=True); STOP_DONE.write_text(json.dumps((done + [cid])[-200:]), encoding='utf-8')
    out = {'ok': True, 'phien': res, 'tat_ngay': day_off}
    _log({'at': now.isoformat(timespec='seconds'), 'id': cid, 'loai': cmd.get('loai'), 'ly_do': str(cmd.get('ly_do') or '')[:300], 'goi_luc': at, **out})
    return out
