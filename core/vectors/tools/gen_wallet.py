# -*- coding: utf-8 -*-
"""Bộ ví dụ cho `wallet.py` bản cũ (P1.1, A2). Chạy qua gen_vectors.py, không chạy thẳng.

Thế trước khi gọi bản cũ:
  - wallet._signal -> hàm ghi nhận vào danh sách trong bộ nhớ (không đụng đĩa). Lệnh gốc A2 là
    `lambda *a, **k: None`; ghi nhận thay vì bỏ để ví dụ có luôn tín hiệu chặn bật/tắt (out.signals).
  - wallet.FILE, wallet.SIGNAL_CFG -> thư mục tạm (không hàm nào ở đây gọi load/save, đặt cho chắc).
  - wallet.uuid -> bộ đếm tất định. Trong lúc dựng trạng thái id dạng 'p000000001'..; trong đúng lần gọi
    hàm được ghi, bộ đếm đặt lại thành 'x000000001', 'x000000002'... (lõi mới cần nhận bộ sinh id từ ngoài).
Định dạng dòng: in = tham số (trừ st, now), state_in/state_out = trạng thái ví, now = ISO GMT+7,
out = {"ret": giá trị trả về} hoặc {"raise": "ValueError", "msg": ...}, kèm "signals": [[focus, until], ...].
"""
import copy
import datetime as dt
import json
import random

import wallet

TZ = wallet.TZ
SIG = []


class _Uuid:
    def __init__(self):
        self.tag, self.n = 'p', 0

    def uuid4(self):
        self.n += 1
        h = f'{self.tag}{self.n:09d}' + '0' * 22

        class _H:
            hex = h
        return _H()


U = _Uuid()


def _sig(*a, **k):
    SIG.append([a[0] if a else k.get('focus'), a[1] if len(a) > 1 else k.get('until')])


def T(d, h, m=0, s=0, month=11):
    return dt.datetime(2026, month, d, h, m, s, tzinfo=TZ)


def _j(x):
    return json.loads(json.dumps(x, ensure_ascii=False))


ROWS = []


def call(fn, st, now, note, **kw):
    """Gọi wallet.<fn>(st, ..., now) theo đúng chữ ký của nó, ghi một dòng."""
    st_in = _j(st)
    U.tag, U.n = 'x', 0
    SIG.clear()
    f = getattr(wallet, fn)
    try:
        if fn == 'plan':
            r = f(kw['total_min'])
        elif fn == 'start_focus':
            r = f(st, kw['total_min'], kw['subject'], now)
        elif fn == 'pause':
            r = f(st, now, forced=kw.get('forced'), by=kw.get('by', 'user'))
        elif fn in ('end_focus', 'end_held'):
            at = kw.get('at')
            r = f(st, now, at=dt.datetime.fromisoformat(at) if at else None, cut=kw.get('cut', 'hết ngày'))
        elif fn == 'credit_deadline':
            r = f(st, kw['dl_id'], kw['name'], now)
        elif fn == 'revoke_deadline':
            r = f(st, kw['dl_id'], now)
        elif fn == 'merge_phone':
            r = f(st, kw['rows'], now)
        else:
            r = f(st, now)
        out = {'ret': _j(r)}
    except ValueError as e:
        out = {'raise': 'ValueError', 'msg': str(e)}
    out['signals'] = _j(SIG)
    ROWS.append({'fn': fn, 'in': _j(kw), 'state_in': None if fn == 'plan' else st_in,
                 'now': None if fn == 'plan' else now.isoformat(timespec='seconds'),
                 'out': out, 'state_out': None if fn == 'plan' else _j(st), 'note': note})
    U.tag = 'p'
    return st


# ---------- dựng trạng thái ----------
TOTALS = [5, 25, 30, 45, 50, 55, 60, 90, 120, 480]
SUBJ = ['', 'Giải tích', 'IT1108']


def prep(*ops, st=None):
    """ops: (tên, now, kwargs). Lỗi ValueError bỏ qua (thao tác không hợp lệ thì thôi)."""
    st = st or wallet.empty()
    U.tag = 'p'
    for name, now, kw in ops:
        try:
            f = getattr(wallet, name)
            if name == 'start_focus':
                f(st, kw.get('total', 60), kw.get('subject', ''), now)
            elif name == 'pause':
                f(st, now, forced=kw.get('forced'), by=kw.get('by', 'user'))
            elif name == 'credit_deadline':
                f(st, kw.get('dl', 'dl1'), kw.get('name', 'Bài tập'), now)
            elif name == 'revoke_deadline':
                f(st, kw.get('dl', 'dl1'), now)
            elif name == 'end_focus':
                f(st, now, at=kw.get('at'), cut=kw.get('cut', 'hết ngày'))
            else:
                f(st, now)
        except ValueError:
            pass
    return st


def rstate(rng, t0, nops=None):
    """Trạng thái ngẫu nhiên: vài hạn đã cộng (để ví có số dư) rồi một chuỗi thao tác ngẫu nhiên."""
    st = wallet.empty()
    t = t0
    U.tag = 'p'
    for i in range(rng.randint(0, 3)):
        wallet.credit_deadline(st, f'dl{i}', 'Bài tập', t)
    for _ in range(rng.randint(0, 9) if nops is None else nops):
        t += dt.timedelta(minutes=rng.choice([1, 3, 5, 12, 25, 26, 30, 31, 47, 60]), seconds=rng.choice([0, 0, 0, 15, 40]))
        op = rng.choice(['start', 'start', 'pause', 'resume', 'credit', 'end', 'fun', 'endfun', 'dl', 'rv'])
        try:
            if op == 'start':
                wallet.start_focus(st, rng.choice(TOTALS), rng.choice(SUBJ), t)
            elif op == 'pause':
                wallet.pause(st, t, forced=rng.choice([None, None, 'giờ ăn']), by=rng.choice(['user', 'uc']))
            elif op == 'resume':
                wallet.resume(st, t)
            elif op == 'credit':
                wallet.credit_blocks(st, t)
            elif op == 'end':
                a = st['active']
                if a and a['type'] == 'focus' and wallet.progress(st, t)['done']:
                    wallet.end_focus(st, t)
            elif op == 'fun':
                wallet.start_fun(st, t)
            elif op == 'endfun':
                wallet.end_fun(st, t)
            elif op == 'dl':
                wallet.credit_deadline(st, rng.choice(['dl5', 'dl6', 'dl7']), 'Hạn', t)
            elif op == 'rv':
                wallet.revoke_deadline(st, rng.choice(['dl0', 'dl5']), t)
        except ValueError:
            pass
    return st, t


def rnow(rng, t):
    return t + dt.timedelta(minutes=rng.choice([0, 1, 4, 5, 20, 25, 29, 30, 55, 61, 120, 600]), seconds=rng.choice([0, 0, 30, 59]))


def fill(fn, rng, n, mk_kw=None):
    for i in range(n):
        st, t = rstate(rng, T(rng.randint(16, 20), rng.randint(7, 15), rng.randint(0, 59)))
        call(fn, st, rnow(rng, t), f'ngẫu nhiên {i}', **(mk_kw(rng) if mk_kw else {}))


def fset(total=60, start=None, subject=''):
    start = start or T(16, 8)
    return prep(('start_focus', start, {'total': total, 'subject': subject}))


# ---------- từng hàm ----------
def g_plan(rng):
    for n in [0, 1, 4, 5, 24, 25, 26, 29, 30, 31, 35, 54, 55, 56, 59, 60, 61, 85, 90, 100, 120, 150, 180, 240,
              300, 360, 479, 480, 481, 500]:
        call('plan', None, None, f'tổng {n}', total_min=n)
    for i in range(6):
        call('plan', None, None, f'ngẫu nhiên {i}', total_min=rng.randint(5, 480))


def g_progress(rng):
    s = T(16, 8)
    call('progress', wallet.empty(), s, 'không có phiên')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    call('progress', st, s + dt.timedelta(minutes=3), 'đang giải trí -> None')
    for total in (5, 25, 30, 480):
        for off in (0, 1, 4 * 60 + 59, 5 * 60, 24 * 60 + 59, 25 * 60, 29 * 60 + 59, 30 * 60, 31 * 60, 480 * 60, 481 * 60):
            if off > (total + 1) * 60:
                continue
            call('progress', fset(total, s), s + dt.timedelta(seconds=off), f'tổng {total}, đã qua {off} giây')
    st = prep(('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=10), {}))
    call('progress', st, s + dt.timedelta(minutes=40), 'đang tạm dừng từ phút 10')
    st = prep(('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=10), {}), ('resume', s + dt.timedelta(minutes=20), {}))
    call('progress', st, s + dt.timedelta(minutes=35), 'dừng 10 phút rồi tiếp: lùi 10 phút')
    st = fset(60, s)
    st['active']['paused_at'] = (s + dt.timedelta(hours=3)).isoformat()
    call('progress', st, s + dt.timedelta(minutes=50), 'paused_at ở tương lai (kiểu day_cut): bỏ qua')
    fill('progress', rng, 8)


def g_start_focus(rng):
    s = T(16, 9)
    for n in (4, 5, 25, 30, 480, 481, 0, -5, '30'):
        call('start_focus', wallet.empty(), s, f'tổng {n!r}', total_min=n, subject='Giải tích')
    call('start_focus', wallet.empty(), s, 'môn dài hơn 120 ký tự bị cắt', total_min=60, subject='M' * 150)
    call('start_focus', wallet.empty(), s, 'môn None', total_min=60, subject=None)
    call('start_focus', fset(60, s - dt.timedelta(minutes=5)), s, 'đang có phiên tập trung', total_min=30, subject='')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    call('start_focus', st, s + dt.timedelta(minutes=2), 'đang giải trí', total_min=30, subject='')
    call('start_focus', wallet.empty(), T(16, 23, 50), 'gần 00:00', total_min=60, subject='')
    for i in range(12):
        st, t = rstate(rng, T(rng.randint(16, 20), rng.randint(7, 15)))
        call('start_focus', st, rnow(rng, t), f'ngẫu nhiên {i}', total_min=rng.choice(TOTALS + [rng.randint(1, 500)]),
             subject=rng.choice(SUBJ))
    while sum(1 for r in ROWS if r['fn'] == 'start_focus') < 30:
        call('start_focus', wallet.empty(), s, 'tổng ngẫu nhiên', total_min=rng.randint(5, 480), subject='')


def g_pause(rng):
    s = T(16, 8)
    call('pause', wallet.empty(), s, 'không có phiên')
    for by in ('user', 'uc'):
        for forced in (None, 'giờ thể dục'):
            call('pause', fset(60, s), s + dt.timedelta(minutes=10), f'by={by} forced={forced}', by=by, forced=forced)
    call('pause', fset(60, s), s + dt.timedelta(minutes=27), 'dừng trong quãng nghỉ (phút 27)', by='user')
    call('pause', fset(60, s), s + dt.timedelta(minutes=27), 'UC dừng trong quãng nghỉ', by='uc', forced='giờ ăn')
    st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=5), {'by': 'user'}))
    call('pause', st, s + dt.timedelta(minutes=8), 'UC dừng đè lên lúc bạn đang tự dừng', by='uc', forced='giờ thể dục')
    st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=5), {'by': 'uc', 'forced': 'giờ ăn'}))
    call('pause', st, s + dt.timedelta(minutes=8), 'bạn bấm dừng lúc UC đang dừng: giữ uc', by='user')
    st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=5), {'by': 'user'}))
    call('pause', st, s + dt.timedelta(minutes=8), 'bạn bấm dừng hai lần', by='user')
    call('pause', fset(60, s), s, 'dừng đúng lúc bắt đầu', by='user')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    call('pause', st, s + dt.timedelta(minutes=2), 'đang giải trí: không làm gì', by='user')
    call('pause', fset(30, s), s + dt.timedelta(minutes=31), 'phiên đã hết giờ', by='user')
    fill('pause', rng, 18, lambda r: {'by': r.choice(['user', 'uc']), 'forced': r.choice([None, 'giờ ăn'])})


def g_resume(rng):
    s = T(16, 8)
    call('resume', wallet.empty(), s, 'không có phiên')
    call('resume', fset(60, s), s + dt.timedelta(minutes=5), 'không dừng: không làm gì')
    for by in ('user', 'uc'):
        st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=10), {'by': by, 'forced': 'giờ ăn' if by == 'uc' else None}))
        call('resume', st, s + dt.timedelta(minutes=20), f'tiếp sau khi {by} dừng')
    st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=24), {}))
    call('resume', st, s + dt.timedelta(minutes=24, seconds=30), 'tiếp tục rơi vào khối tập trung')
    st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=26), {}))
    call('resume', st, s + dt.timedelta(minutes=40), 'tiếp tục đúng lúc đang quãng nghỉ: giữ gỡ chặn')
    st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=5), {}), ('resume', s + dt.timedelta(minutes=7), {}),
              ('pause', s + dt.timedelta(minutes=9), {}))
    call('resume', st, s + dt.timedelta(minutes=12), 'dừng lần hai: pauses có hai đoạn')
    st = prep(('start_focus', s, {}), ('pause', s + dt.timedelta(minutes=5), {}))
    st['active']['auto'] = 'purple'
    call('resume', st, s + dt.timedelta(minutes=6), 'xoá cờ auto')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    call('resume', st, s + dt.timedelta(minutes=2), 'đang giải trí: không làm gì')
    fill('resume', rng, 22)


def g_end_focus(rng):
    s = T(16, 8)
    call('end_focus', wallet.empty(), s, 'không có phiên')
    for total in (5, 25, 30, 480):
        call('end_focus', fset(total, s), s + dt.timedelta(minutes=total), f'tổng {total}, hết giờ')
        call('end_focus', fset(total, s), s + dt.timedelta(minutes=total) - dt.timedelta(seconds=1), f'tổng {total}, chưa hết: không huỷ')
    call('end_focus', fset(60, s, 'IT1108'), s + dt.timedelta(minutes=40), 'chốt sớm at=now (giờ ngủ)',
         at=(s + dt.timedelta(minutes=40)).isoformat(), cut='giờ ngủ')
    st = prep(('start_focus', s, {'total': 120}), ('credit_blocks', s + dt.timedelta(minutes=26), {}))
    call('end_focus', st, s + dt.timedelta(minutes=120), 'đã cộng ngay 1 khối: chỉ cộng phần còn lại')
    st = prep(('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=10), {}))
    call('end_focus', st, s + dt.timedelta(minutes=40), 'đang dừng mà bị chốt: thêm khoảng dừng cuối',
         at=(s + dt.timedelta(minutes=40)).isoformat(), cut='giờ ngủ')
    st = prep(('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=50), {}))
    call('end_focus', st, s + dt.timedelta(minutes=55), 'dừng sau mốc at (kiểu 00:00): không thêm',
         at=(s + dt.timedelta(minutes=45)).isoformat(), cut='hết ngày')
    st = prep(('start_focus', s, {'total': 60}))
    st['active']['day'] = True
    call('end_focus', st, s + dt.timedelta(minutes=60), 'phiên ngày tập trung có cờ day')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    call('end_focus', st, s + dt.timedelta(minutes=5), 'đang giải trí: lỗi')
    fill('end_focus', rng, 12)
    for i in range(6):
        st, t = rstate(rng, T(17, 8))
        n = rnow(rng, t)
        call('end_focus', st, n, f'ngẫu nhiên chốt at {i}', at=n.isoformat(), cut='giờ ngủ')


def g_credit_blocks(rng):
    s = T(16, 8)
    call('credit_blocks', wallet.empty(), s, 'không có phiên')
    for off in (24 * 60 + 59, 25 * 60, 30 * 60, 54 * 60 + 59, 55 * 60, 85 * 60, 480 * 60):
        call('credit_blocks', fset(480, s, 'Giải tích'), s + dt.timedelta(seconds=off), f'480 phút, qua {off} giây')
    st = prep(('start_focus', s, {'total': 120}), ('credit_blocks', s + dt.timedelta(minutes=26), {}))
    call('credit_blocks', st, s + dt.timedelta(minutes=40), 'đã cộng khối 1, chưa xong khối 2')
    call('credit_blocks', st, s + dt.timedelta(minutes=56), 'xong khối 2')
    call('credit_blocks', fset(30, s), s + dt.timedelta(minutes=30), 'tổng 30: khối 25 trọn')
    call('credit_blocks', fset(5, s), s + dt.timedelta(minutes=5), 'tổng 5: không có khối trọn')
    call('credit_blocks', fset(50, s), s + dt.timedelta(minutes=50), 'tổng 50: khối 2 chỉ 20 phút')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    call('credit_blocks', st, s + dt.timedelta(minutes=5), 'đang giải trí')
    st = prep(('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=20), {}))
    call('credit_blocks', st, s + dt.timedelta(minutes=50), 'đang dừng ở phút 20: chưa đủ khối')
    fill('credit_blocks', rng, 15)


def g_fun_gate(rng):
    s = T(16, 8)
    call('fun_gate', wallet.empty(), s, 'chưa có lần giải trí nào')
    for spent in (1, 2, 3, 10, 19, 20):
        st = prep(('credit_deadline', s, {'dl': 'a'}), ('credit_deadline', s, {'dl': 'b'}), ('start_fun', s, {}),
                  ('end_fun', s + dt.timedelta(minutes=spent), {}))
        call('fun_gate', st, s + dt.timedelta(minutes=spent + 1), f'lần trước dùng {spent} phút, chưa tích luỹ')
        st2 = prep(('credit_deadline', s + dt.timedelta(minutes=spent + 2), {'dl': 'c'}), st=st)
        call('fun_gate', st2, s + dt.timedelta(minutes=spent + 3), f'lần trước {spent} phút, sau đó +15 (hạn)')
    st = prep(('credit_deadline', s, {'dl': 'a'}), ('start_fun', s, {}), ('end_fun', s + dt.timedelta(minutes=10), {}))
    call('fun_gate', st, T(17, 8), 'lần trước là hôm qua: dùng ngay')
    st = prep(('credit_deadline', s, {'dl': 'a'}), ('start_fun', s, {}), ('end_fun', s + dt.timedelta(minutes=10), {}),
              ('credit_deadline', s + dt.timedelta(minutes=11), {'dl': 'b'}), ('revoke_deadline', s + dt.timedelta(minutes=12), {'dl': 'b'}))
    call('fun_gate', st, s + dt.timedelta(minutes=13), 'cộng rồi thu hồi: thu hồi không tính, khoản cộng vẫn tính')
    st = prep(('credit_deadline', s, {'dl': 'a'}), ('start_fun', s, {}), ('end_fun', s + dt.timedelta(minutes=20), {}),
              ('start_focus', s + dt.timedelta(minutes=21), {'total': 60}), ('credit_blocks', s + dt.timedelta(minutes=47), {}))
    call('fun_gate', st, s + dt.timedelta(minutes=48), 'lần trước 20 phút, mới tích 5 (1 khối)')
    fill('fun_gate', rng, 14)


def g_start_fun(rng):
    s = T(16, 10)
    call('start_fun', wallet.empty(), s, 'ví 0: lỗi')
    call('start_fun', prep(('credit_deadline', s, {})), s, 'ví 15: cap 15')
    call('start_fun', prep(('credit_deadline', s, {'dl': 'a'}), ('credit_deadline', s, {'dl': 'b'})), s, 'ví 30: cap 20 (FUN_MAX)')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}))
    call('start_fun', st, s + dt.timedelta(minutes=10), 'đang tập trung chạy: giữ phiên, paused_by=fun')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=5), {'by': 'user'}))
    call('start_fun', st, s + dt.timedelta(minutes=10), 'giải trí khi đang tự dừng: giữ kiểu dừng user')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=5), {'by': 'uc', 'forced': 'giờ ăn'}))
    call('start_fun', st, s + dt.timedelta(minutes=10), 'giải trí khi UC đang dừng')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    call('start_fun', st, s + dt.timedelta(minutes=2), 'đang giải trí: lỗi')
    st = prep(('credit_deadline', s, {'dl': 'a'}), ('credit_deadline', s, {'dl': 'b'}), ('start_fun', s, {}),
              ('end_fun', s + dt.timedelta(minutes=10), {}))
    call('start_fun', st, s + dt.timedelta(minutes=11), 'lần 2 chưa tích đủ: lỗi fun_gate')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}))
    st['ledger'][0]['min'] = 3
    call('start_fun', st, s + dt.timedelta(minutes=27), 'ví 3, đang quãng nghỉ: giữ phiên')
    fill('start_fun', rng, 22)


def g_end_fun(rng):
    s = T(16, 10)
    call('end_fun', wallet.empty(), s, 'không có giải trí: lỗi')
    call('end_fun', fset(60, s), s + dt.timedelta(minutes=5), 'đang tập trung: lỗi')
    base = lambda: prep(('credit_deadline', s, {'dl': 'a'}), ('credit_deadline', s, {'dl': 'b'}), ('start_fun', s, {}))
    for sec in (0, 1, 59, 60, 61, 600, 1199, 1200, 1201, 3600):
        call('end_fun', base(), s + dt.timedelta(seconds=sec), f'giải trí {sec} giây (làm tròn lên, trần cap)')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('start_fun', s + dt.timedelta(minutes=10), {}))
    call('end_fun', st, s + dt.timedelta(minutes=15), 'phiên giữ do giải trí: tự tiếp + chặn lại')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=5), {'by': 'user'}),
              ('start_fun', s + dt.timedelta(minutes=10), {}))
    call('end_fun', st, s + dt.timedelta(minutes=15), 'phiên giữ đang tự dừng: về dừng, giữ chặn')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=5), {'by': 'uc', 'forced': 'giờ ăn'}),
              ('start_fun', s + dt.timedelta(minutes=10), {}))
    call('end_fun', st, s + dt.timedelta(minutes=15), 'phiên giữ do UC dừng: về dừng')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('start_fun', s + dt.timedelta(minutes=27), {}))
    call('end_fun', st, s + dt.timedelta(minutes=28), 'giữ lúc quãng nghỉ, tiếp vẫn trong nghỉ')
    fill('end_fun', rng, 14)


def g_end_held(rng):
    s = T(16, 10)
    call('end_held', wallet.empty(), s, 'không có phiên giữ')
    for k, (fun_at, end_at) in enumerate([(10, 15), (26, 30), (55, 58), (30, 31)]):
        st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('start_fun', s + dt.timedelta(minutes=fun_at), {}))
        call('end_held', st, s + dt.timedelta(minutes=end_at), f'giữ từ phút {fun_at}, chốt phút {end_at}', cut='giờ ngủ')
        call('end_held', st if False else prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}),
                                               ('start_fun', s + dt.timedelta(minutes=fun_at), {})),
             s + dt.timedelta(minutes=end_at), f'giữ từ phút {fun_at}, at sớm hơn now',
             at=(s + dt.timedelta(minutes=fun_at - 1)).isoformat(), cut='hết ngày')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 120}), ('credit_blocks', s + dt.timedelta(minutes=26), {}),
              ('start_fun', s + dt.timedelta(minutes=60), {}))
    call('end_held', st, s + dt.timedelta(minutes=65), 'đã cộng 2 khối? (credit lúc 26) chốt lúc 65', cut='uc_stopfocus')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 60}), ('pause', s + dt.timedelta(minutes=5), {'by': 'user'}),
              ('start_fun', s + dt.timedelta(minutes=10), {}))
    call('end_held', st, s + dt.timedelta(minutes=12), 'giữ khi đang tự dừng', cut='giờ ngủ')
    st = fset(60, s)
    st['held'] = st['active']
    st['active'] = None
    call('end_held', st, s + dt.timedelta(minutes=30), 'held có, active trống')
    fill('end_held', rng, 18, lambda r: {'cut': r.choice(['giờ ngủ', 'hết ngày'])})


def g_credit_deadline(rng):
    s = T(16, 10)
    call('credit_deadline', wallet.empty(), s, 'hạn mới', dl_id='dl1', name='Bài tập tuần 3')
    st = prep(('credit_deadline', s, {'dl': 'dl1'}))
    call('credit_deadline', st, s + dt.timedelta(minutes=1), 'hạn cộng hai lần: không cộng', dl_id='dl1', name='Bài tập tuần 3')
    call('credit_deadline', wallet.empty(), s, 'id rỗng', dl_id='', name='x')
    call('credit_deadline', wallet.empty(), s, 'id None', dl_id=None, name='x')
    call('credit_deadline', wallet.empty(), s, 'tên None', dl_id='dl2', name=None)
    call('credit_deadline', wallet.empty(), s, 'tên dài cắt 120', dl_id='dl3', name='N' * 200)
    st = prep(('credit_deadline', s, {'dl': 'dl1'}), ('revoke_deadline', s + dt.timedelta(minutes=1), {'dl': 'dl1'}))
    call('credit_deadline', st, s + dt.timedelta(minutes=2), 'đã thu hồi rồi hoàn tất lại: cộng lại', dl_id='dl1', name='Bài tập')
    st = prep(('credit_deadline', s, {'dl': 'dl1'}))
    call('credit_deadline', st, s + dt.timedelta(minutes=1), 'hạn khác', dl_id='dl2', name='Bài khác')
    fill('credit_deadline', rng, 24, lambda r: {'dl_id': r.choice(['dl0', 'dl1', 'dl5', 'dl6', 'dl9']), 'name': r.choice(['Hạn', 'Bài tập', ''])})


def g_revoke_deadline(rng):
    s = T(16, 10)
    call('revoke_deadline', wallet.empty(), s, 'chưa cộng: không làm gì', dl_id='dl1')
    st = prep(('credit_deadline', s, {'dl': 'dl1', 'name': 'Bài tập'}))
    call('revoke_deadline', st, s + dt.timedelta(minutes=1), 'thu hồi', dl_id='dl1')
    st = prep(('credit_deadline', s, {'dl': 'dl1'}), ('revoke_deadline', s + dt.timedelta(minutes=1), {'dl': 'dl1'}))
    call('revoke_deadline', st, s + dt.timedelta(minutes=2), 'thu hồi hai lần: không làm gì', dl_id='dl1')
    st = prep(('credit_deadline', s, {'dl': 'dl1'}), ('revoke_deadline', s + dt.timedelta(minutes=1), {'dl': 'dl1'}),
              ('credit_deadline', s + dt.timedelta(minutes=2), {'dl': 'dl1'}))
    call('revoke_deadline', st, s + dt.timedelta(minutes=3), 'cộng - thu - cộng - thu', dl_id='dl1')
    st = prep(('credit_deadline', s, {'dl': 'dl1'}))
    call('revoke_deadline', st, s + dt.timedelta(minutes=1), 'hạn khác: không làm gì', dl_id='dl2')
    st = prep(('credit_deadline', s, {'dl': 'dl1'}))
    st['ledger'].append(dict(st['ledger'][0], id='dup0000000'))
    call('revoke_deadline', st, s + dt.timedelta(minutes=1), 'sổ có hai dòng cộng cùng hạn (dữ liệu hỏng): thu cả hai', dl_id='dl1')
    fill('revoke_deadline', rng, 24, lambda r: {'dl_id': r.choice(['dl0', 'dl1', 'dl2', 'dl5', 'dl6'])})


def g_day_cut(rng):
    call('day_cut', wallet.empty(), T(17, 0, 5), 'không có phiên')
    for total, h, m, now in [(60, 23, 30, T(17, 0, 0)), (60, 23, 30, T(17, 0, 10)), (120, 23, 10, T(17, 0, 30)),
                             (60, 23, 30, T(16, 23, 59, 59)), (480, 20, 0, T(17, 4, 0)), (30, 23, 40, T(18, 9, 0))]:
        call('day_cut', fset(total, T(16, h, m)), now, f'tập trung {total} từ {h}:{m:02d} qua 00:00')
    st = prep(('start_focus', T(16, 23, 0), {'total': 120}), ('pause', T(16, 23, 40), {}))
    call('day_cut', st, T(17, 0, 20), 'qua 00:00 lúc đang dừng (dừng trước 00:00)')
    st = prep(('start_focus', T(16, 23, 0), {'total': 120}), ('pause', T(17, 0, 10), {}))
    call('day_cut', st, T(17, 0, 20), 'dừng sau 00:00 (paused_at > at)')
    st = prep(('credit_deadline', T(16, 23, 0), {}), ('start_fun', T(16, 23, 55), {}))
    call('day_cut', st, T(17, 0, 3), 'giải trí qua 00:00: trừ tới 00:00')
    call('day_cut', st if False else prep(('credit_deadline', T(16, 23, 0), {}), ('start_fun', T(16, 23, 55), {})),
         T(16, 23, 58), 'giải trí chưa qua 00:00')
    st = prep(('credit_deadline', T(16, 22, 0), {}), ('start_focus', T(16, 22, 0), {'total': 180}), ('start_fun', T(16, 23, 50), {}))
    call('day_cut', st, T(17, 0, 2), 'giải trí + phiên giữ qua 00:00: chốt cả hai')
    st = prep(('credit_deadline', T(16, 22, 0), {}), ('start_focus', T(16, 22, 0), {'total': 180}), ('start_fun', T(16, 23, 50), {}))
    call('day_cut', st, T(16, 23, 55), 'giải trí + phiên giữ trước 00:00')
    st = fset(60, T(16, 9))
    st['held'] = st['active']
    st['active'] = None
    call('day_cut', st, T(16, 9, 30), 'held mồ côi: đưa về active')
    st = prep(('start_focus', T(16, 9), {'total': 60}), ('pause', T(16, 9, 10), {'by': 'user'}))
    st['held'] = st['active']
    st['active'] = None
    call('day_cut', st, T(16, 9, 30), 'held mồ côi đang tự dừng')
    call('day_cut', fset(60, dt.datetime(2026, 11, 3, 23, 30, tzinfo=TZ)), dt.datetime(2026, 11, 4, 0, 10, tzinfo=TZ),
         'phiên trước DAY_RULE_FROM: không chốt')
    call('day_cut', fset(60, dt.datetime(2026, 11, 4, 11, 0, tzinfo=TZ)), dt.datetime(2026, 11, 5, 0, 10, tzinfo=TZ),
         'phiên đúng mốc DAY_RULE_FROM')
    call('day_cut', fset(60, T(16, 9)), T(16, 9, 30), 'cùng ngày: không làm gì')
    call('day_cut', fset(60, T(30, 23, 30)), dt.datetime(2026, 12, 1, 0, 5, tzinfo=TZ), 'qua 00:00 sang tháng mới')
    fill('day_cut', rng, 12)


def g_spans_today(rng):
    call('spans_today', wallet.empty(), T(16, 12), 'trống')
    st = prep(('start_focus', T(16, 8), {'total': 60}), ('end_focus', T(16, 9), {}))
    call('spans_today', st, T(16, 12), 'một phiên trọn')
    st = prep(('start_focus', T(16, 8), {'total': 60}), ('pause', T(16, 8, 10), {}), ('resume', T(16, 8, 20), {}), ('end_focus', T(16, 9, 10), {}))
    call('spans_today', st, T(16, 12), 'phiên có một lần dừng')
    st = prep(('start_focus', T(15, 23, 0), {'total': 120}))
    st = prep(('end_focus', T(16, 1), {}), st=st)
    call('spans_today', st, T(16, 12), 'phiên hôm qua qua 00:00 (không qua day_cut): cắt từ 00:00')
    st = fset(120, T(16, 8))
    call('spans_today', st, T(16, 8, 40), 'phiên đang chạy: tới now')
    st = prep(('start_focus', T(16, 8), {'total': 120}), ('pause', T(16, 8, 30), {}))
    call('spans_today', st, T(16, 9), 'phiên đang dừng: cắt từ paused_at')
    st = prep(('credit_deadline', T(16, 8), {}), ('start_focus', T(16, 8), {'total': 120}), ('start_fun', T(16, 8, 30), {}))
    call('spans_today', st, T(16, 8, 40), 'phiên đang giữ trong lúc giải trí')
    st = prep(('start_focus', T(15, 8), {'total': 60}), ('end_focus', T(15, 9), {}))
    call('spans_today', st, T(16, 12), 'phiên hôm qua: không có')
    st = prep(('start_focus', T(16, 8), {'total': 60}), ('end_focus', T(16, 9), {}))
    st['sessions'][0].pop('pauses')
    call('spans_today', st, T(16, 12), 'phiên cũ không có pauses: tính trọn')
    st = prep(('start_focus', T(16, 8), {'total': 60}), ('end_focus', T(16, 9), {}))
    call('spans_today', st, T(16, 8, 30), 'now trước khi phiên kết thúc (dữ liệu tương lai): cắt tới now')
    fill('spans_today', rng, 22)


def g_stats(rng):
    # 2026-11-16 là thứ Hai; 2026-12-01 là thứ Ba.
    st = wallet.empty()
    for day, h in [(1, 8), (8, 9), (15, 10), (16, 8), (16, 14), (18, 20), (22, 7), (23, 8)]:
        st = prep(('start_focus', T(day, h), {'total': 60}), ('end_focus', T(day, h + 1), {}),
                  ('credit_deadline', T(day, h + 1), {'dl': f'd{day}{h}'}), st=st)
    st = prep(('start_fun', T(16, 16), {}), ('end_fun', T(16, 16, 7), {}), ('revoke_deadline', T(16, 17), {'dl': 'd168'}), st=st)
    for now in (T(16, 0), T(16, 23, 59), T(17, 12), T(22, 23), T(23, 0), T(30, 23), dt.datetime(2026, 12, 1, 9, tzinfo=TZ),
                dt.datetime(2026, 12, 7, 9, tzinfo=TZ), T(1, 0), T(15, 23, 59, 59)):
        call('stats', copy.deepcopy(st), now, 'nhiều ngày: ranh giới ngày/tuần/tháng')
    call('stats', wallet.empty(), T(16, 12), 'trống')
    call('stats', fset(60, T(16, 8)), T(16, 8, 30), 'phiên đang chạy không tính')
    fill('stats', rng, 20)


def _ms(t):
    return int(t.timestamp() * 1000)


def g_merge_phone(rng):
    s = T(16, 9)
    row = lambda rid, a, b, total, subj='': {'id': rid, 'start': _ms(a), 'end': _ms(b), 'total': total, 'subject': subj}
    call('merge_phone', wallet.empty(), s, 'không có dòng', rows=[])
    call('merge_phone', wallet.empty(), T(16, 12), 'một phiên 60 phút',
         rows=[row('a1', T(16, 9), T(16, 10), 60, 'Giải tích')])
    st2 = wallet.empty()
    U.tag = 'p'
    wallet.merge_phone(st2, [row('a1', T(16, 9), T(16, 10), 60)], T(16, 12))
    call('merge_phone', st2, T(16, 13), 'id đã thấy: bỏ, vẫn trả id', rows=[row('a1', T(16, 9), T(16, 10), 60)])
    call('merge_phone', wallet.empty(), T(16, 12), 'hai phiên chồng giờ trong cùng lô: phiên sau bị cắt đầu',
         rows=[row('a1', T(16, 9), T(16, 10), 60), row('a2', T(16, 9, 30), T(16, 10, 30), 60)])
    call('merge_phone', wallet.empty(), T(16, 12), 'phiên sau bắt đầu trước, chồng đuôi: cắt cuối',
         rows=[row('a1', T(16, 9), T(16, 10), 60), row('a2', T(16, 8, 30), T(16, 9, 30), 60)])
    st = prep(('start_focus', T(16, 9), {'total': 60}), ('end_focus', T(16, 10), {}))
    call('merge_phone', st, T(16, 12), 'chồng với phiên laptop đã có', rows=[row('a3', T(16, 9, 40), T(16, 11), 90)])
    st = fset(120, T(16, 10))
    call('merge_phone', st, T(16, 10, 30), 'chồng với phiên đang chạy (tới now)', rows=[row('a4', T(16, 9, 30), T(16, 10, 20), 50)])
    call('merge_phone', wallet.empty(), T(16, 23), 'bắt đầu trong giờ đêm (đợt 21:30): bỏ', rows=[row('n1', T(16, 21, 40), T(16, 22, 30), 50)])
    call('merge_phone', wallet.empty(), T(16, 23), 'cắt ở giờ bắt đầu đêm 21:30', rows=[row('n2', T(16, 21, 0), T(16, 22, 0), 60)])
    call('merge_phone', wallet.empty(), dt.datetime(2026, 12, 2, 23, tzinfo=TZ), 'ngoài đợt: cắt ở 22:00',
         rows=[row('n3', dt.datetime(2026, 12, 2, 21, 20, tzinfo=TZ), dt.datetime(2026, 12, 2, 22, 40, tzinfo=TZ), 90)])
    call('merge_phone', wallet.empty(), T(16, 12), 'end vượt start+total: cắt theo total', rows=[row('t1', T(16, 9), T(16, 11), 30)])
    call('merge_phone', wallet.empty(), T(16, 12), 'dưới 60 giây: bỏ', rows=[row('s1', T(16, 9), T(16, 9, 0, 50), 30)])
    call('merge_phone', wallet.empty(), T(16, 12), 'đúng 60 giây', rows=[row('s2', T(16, 9), T(16, 9, 1), 30)])
    call('merge_phone', wallet.empty(), T(16, 12), 'dòng hỏng: thiếu khoá / sai kiểu',
         rows=[{'id': 'b1'}, {'id': 'b2', 'start': 'x', 'end': 1, 'total': 5}, {'start': 1, 'end': 2, 'total': 5},
               {'id': 'b3', 'start': _ms(T(16, 9)), 'end': _ms(T(16, 9, 30)), 'total': 'abc'}, row('ok', T(16, 9), T(16, 9, 30), 30)])
    call('merge_phone', wallet.empty(), T(16, 12), 'phiên 25 trọn: +5 CHƯA XÁC NHẬN', rows=[row('k1', T(16, 9), T(16, 9, 25), 25)])
    call('merge_phone', wallet.empty(), T(16, 12), 'id số được đổi sang chuỗi', rows=[dict(row('x', T(16, 9), T(16, 10), 60), id=12345)])
    call('merge_phone', wallet.empty(), T(16, 12), 'bị phiên trước nuốt hết',
         rows=[row('a1', T(16, 9), T(16, 11), 120), row('a2', T(16, 9, 30), T(16, 10), 30)])
    call('merge_phone', wallet.empty(), T(17, 6), 'bắt đầu rạng sáng 04:59 (đêm, đợt hết 05:00): bỏ', rows=[row('r1', T(17, 4, 59), T(17, 5, 30), 30)])
    call('merge_phone', wallet.empty(), T(17, 6), 'bắt đầu 05:00 đúng giờ dậy', rows=[row('r2', T(17, 5, 0), T(17, 5, 30), 30)])
    for i in range(12):
        st, t = rstate(rng, T(rng.randint(16, 20), rng.randint(7, 15)))
        rows = []
        for j in range(rng.randint(1, 3)):
            a = t - dt.timedelta(minutes=rng.randint(0, 300))
            rows.append(row(f'z{i}{j}', a, a + dt.timedelta(minutes=rng.randint(1, 130)), rng.choice(TOTALS)))
        call('merge_phone', st, t + dt.timedelta(minutes=5), f'ngẫu nhiên {i}', rows=rows)


def generate(tmp):
    wallet._signal = lambda *a, **k: None   # chốt A2; ngay dưới thay bằng bản ghi nhận trong bộ nhớ
    wallet._signal = _sig
    wallet.FILE = tmp / 'wallet.json'
    wallet.SIGNAL_CFG = tmp / 'focus_signal.json'
    wallet.uuid = U
    ROWS.clear()
    rng = random.Random(20261113)
    for g in (g_plan, g_progress, g_start_focus, g_pause, g_resume, g_end_focus, g_credit_blocks, g_fun_gate,
              g_start_fun, g_end_fun, g_end_held, g_credit_deadline, g_revoke_deadline, g_day_cut, g_spans_today,
              g_stats, g_merge_phone):
        g(rng)
    return list(ROWS)
