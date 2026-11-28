# -*- coding: utf-8 -*-
"""Bộ ví dụ cho `focus_rules._tick` và `focus_rules._phase_sync` bản cũ (P1.1, A2). Chạy qua gen_vectors.py.

Thế trước khi gọi:
  - wallet._signal, wallet.FILE, wallet.SIGNAL_CFG, wallet.uuid: như gen_wallet (dùng lại bộ đếm id, bản ghi tín hiệu).
    wallet.FILE trỏ vào thư mục tạm; _tick tự load/save ví ở đó. state_in được ghi vào tệp này trước mỗi lần gọi,
    state_out đọc lại sau khi gọi.
  - focus_rules.color_now -> trả thẳng in.color / in.why (màu lấy theo bảng colors.jsonl, không tính lại ở đây).
  - module focus_day giả: refresh / enforce không làm gì; tick trả chuỗi 'focus_day.tick' (ngày tập trung có bộ
    vector riêng `focusday`). Giới hạn: không kiểm được chỗ enforce chốt / mở phiên bên trong _tick.
out = {"ret": giá trị trả về, "notify": [[tiêu đề, nội dung], ...], "signals": [[focus, until], ...]}.
"""
import datetime as dt
import json
import random
import sys
import types

_fd = types.ModuleType('focus_day')
_fd.refresh = lambda post, now: None
_fd.enforce = lambda st, now: None
_fd.tick = lambda post, notify, now: 'focus_day.tick'
sys.modules['focus_day'] = _fd

import wallet  # noqa: E402
import focus_rules  # noqa: E402
import gen_wallet as gw  # noqa: E402  (chỉ dùng hàm dựng trạng thái)

T, prep, fset = gw.T, gw.prep, gw.fset
TZ = wallet.TZ
COLOR = {}
NOTES = []
ROWS = []


def _j(x):
    return json.loads(json.dumps(x, ensure_ascii=False))


def _write_state(st):
    f = wallet.FILE
    if st is None:
        if f.exists():
            f.unlink()
    else:
        wallet.save(st)


def tick(st, now, color, why, note):
    st_in = _j(st) if st is not None else None
    _write_state(st)
    COLOR.update(color=color, why=why)
    NOTES.clear()
    gw.SIG.clear()
    gw.U.tag, gw.U.n = 'x', 0
    r = focus_rules._tick(None, lambda *a: NOTES.append(list(a)), now)
    ROWS.append({'fn': '_tick', 'in': {'color': color, 'why': why}, 'state_in': st_in,
                 'now': now.isoformat(timespec='seconds'),
                 'out': {'ret': _j(r), 'notify': _j(NOTES), 'signals': _j(gw.SIG)},
                 'state_out': _j(wallet.load()), 'note': note})
    gw.U.tag = 'p'


def phase(st, now, note):
    st_in = _j(st)
    _write_state(None)
    gw.SIG.clear()
    r = focus_rules._phase_sync(st, now)
    ROWS.append({'fn': '_phase_sync', 'in': {}, 'state_in': st_in, 'now': now.isoformat(timespec='seconds'),
                 'out': {'ret': _j(r), 'signals': _j(gw.SIG), 'saved': _j(wallet.load()) if wallet.FILE.exists() else None},
                 'state_out': _j(st), 'note': note})


def m(t, mins, sec=0):
    return t + dt.timedelta(minutes=mins, seconds=sec)


def g_tick(rng):
    s = T(16, 8)
    W, B, Y, R, P = ('white', ''), ('blue', 'giờ học: Giải tích (09:00–10:30)'), ('yellow', 'giờ ngủ đêm (21:30–05:00)'), \
        ('red', 'giờ thể dục (17:00–18:00)'), ('purple', 'giờ ăn trưa (12:00–13:00)')
    tick(None, s, *W, 'không có tệp ví: sang focus_day.tick')
    tick(gw.wallet.empty(), s, *Y, 'ví trống, vàng: sang focus_day.tick')
    # vàng
    tick(fset(120, s), m(s, 40), *Y, 'vàng lúc đang chạy: kết thúc phiên')
    tick(prep(('start_focus', s, {'total': 120}), ('pause', m(s, 30), {'by': 'user'})), m(s, 40), *Y, 'vàng lúc bạn tự dừng: kết thúc')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 120}), ('start_fun', m(s, 30), {}))
    tick(st, m(s, 35), *Y, 'vào vàng lúc đang giữ phiên (giải trí): chốt phiên giữ, giải trí chạy tiếp')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    tick(st, m(s, 5), *Y, 'vàng, chỉ có giải trí: không đụng')
    # đỏ
    tick(fset(120, s), m(s, 10), *R, 'đỏ lúc đang chạy: UC tạm dừng')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'user'}))
    tick(st, m(s, 10), *R, 'đỏ đè lúc tự dừng: nhớ user_held')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'uc', 'forced': 'giờ ăn'}))
    st['active']['auto'] = 'red'
    tick(st, m(s, 10), *R, 'đỏ lần hai (đã auto=red): không làm gì')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'uc', 'forced': 'giờ ăn'}))
    st['active']['auto'] = 'purple'
    tick(st, m(s, 10), *R, 'tím chuyển sang đỏ: dừng lại theo đỏ')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 120}), ('start_fun', m(s, 30), {}))
    tick(st, m(s, 35), *R, 'đỏ khi đang giải trí (có phiên giữ): kết thúc giải trí, phiên về và dừng theo đỏ')
    st = prep(('credit_deadline', s, {}), ('start_focus', s, {'total': 120}), ('pause', m(s, 20), {'by': 'user'}),
              ('start_fun', m(s, 30), {}))
    tick(st, m(s, 35), *R, 'đỏ khi đang giải trí, phiên giữ đang tự dừng: user_held')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    tick(st, m(s, 7, 30), *R, 'đỏ khi chỉ giải trí: kết thúc, trừ phút đã dùng (làm tròn lên)')
    # tím
    tick(fset(120, s), m(s, 10), *P, 'tím lúc đang chạy: UC tạm dừng')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'user'}))
    tick(st, m(s, 10), *P, 'tím lúc bạn tự dừng: không đụng')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'uc'}))
    st['active']['auto'] = 'purple'
    tick(st, m(s, 10), *P, 'tím lần hai: không làm gì')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    tick(st, m(s, 3), *P, 'tím khi giải trí: không đụng')
    # hết tím / hết đỏ
    for col in (W, B):
        st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'uc', 'forced': 'giờ ăn'}))
        st['active']['auto'] = 'purple'
        tick(st, m(s, 30), *col, f'hết tím ({col[0]}): tự tiếp tục')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'uc', 'forced': 'giờ thể dục'}))
    st['active']['auto'] = 'red'
    tick(st, m(s, 30), *W, 'hết đỏ: tự tiếp tục')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'uc', 'forced': 'giờ thể dục'}))
    st['active'].update(auto='red', user_held=True)
    tick(st, m(s, 30), *W, 'hết đỏ, trước đó bạn tự dừng: về "bạn tự dừng", chặn lại')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 26), {'by': 'uc', 'forced': 'giờ ăn'}))
    st['active']['auto'] = 'purple'
    tick(st, m(s, 27), *W, 'hết tím, tiếp đúng lúc quãng nghỉ')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'uc', 'forced': 'giờ học'}))
    tick(st, m(s, 30), *W, 'UC dừng kiểu cũ (không auto): giữ gỡ chặn')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 5), {'by': 'user'}))
    tick(st, m(s, 30), *W, 'trắng, bạn tự dừng: gia hạn chặn')
    tick(fset(120, s), m(s, 10), *B, 'xanh biển lúc đang chạy: chạy tiếp')
    # đổi pha + view bên trong
    tick(fset(120, s), m(s, 0), *W, 'mới bắt đầu: ghi phase_seen, không báo')
    st = fset(120, s)
    st['active']['phase_seen'] = 'focus0'
    tick(st, m(s, 25), *W, 'vào quãng nghỉ: gỡ chặn + báo (và cộng khối 1)')
    st = fset(120, s)
    st['active']['phase_seen'] = 'break1'
    tick(st, m(s, 30), *W, 'vào khối 2: chặn lại + báo')
    st = fset(120, s)
    st['active']['phase_seen'] = 'focus0'
    tick(st, m(s, 25), *P, 'vào nghỉ cùng lúc tím: báo nghỉ rồi tạm dừng')
    tick(fset(30, s), m(s, 30), *W, 'hết giờ trong view: chốt, sang focus_day.tick')
    tick(fset(120, T(16, 21, 0)), T(17, 0, 5), *Y, 'qua 00:00: day_cut chốt trước')
    st = prep(('credit_deadline', T(16, 20), {}), ('start_focus', T(16, 21), {'total': 180}), ('start_fun', T(16, 23, 50), {}))
    tick(st, T(17, 0, 2), *Y, 'giải trí + phiên giữ qua 00:00')
    # ngẫu nhiên
    cols = [W, B, Y, R, P, ('red', 'đang đi bộ (iCTSV, từ 17:20)'), ('purple', 'giờ đi học (08:45–09:00)')]
    for i in range(30):
        st, t = gw.rstate(rng, T(rng.randint(16, 20), rng.randint(7, 15), rng.randint(0, 59)))
        if st['active'] and rng.random() < 0.3:
            st['active']['auto'] = rng.choice(['red', 'purple'])
        if st['active'] and st['active']['type'] == 'focus' and rng.random() < 0.4:
            st['active']['phase_seen'] = rng.choice(['focus0', 'break1', 'focus2'])
        tick(st, gw.rnow(rng, t), *rng.choice(cols), f'ngẫu nhiên {i}')


def g_phase(rng):
    s = T(16, 8)
    phase(gw.wallet.empty(), s, 'không có phiên')
    st = prep(('credit_deadline', s, {}), ('start_fun', s, {}))
    phase(st, m(s, 3), 'đang giải trí')
    for total in (5, 25, 30, 60, 480):
        for off in (0, 1, 24, 25, 29, 30, 54, 55, 60, 480):
            if off > total:
                continue
            for seen in (None, 'focus0', 'break1'):
                st = fset(total, s)
                if seen:
                    st['active']['phase_seen'] = seen
                phase(st, m(s, off), f'tổng {total}, phút {off}, phase_seen={seen}')
    st = prep(('start_focus', s, {'total': 120}), ('pause', m(s, 26), {}))
    st['active']['phase_seen'] = 'focus0'
    phase(st, m(s, 40), 'đang dừng trong quãng nghỉ (gọi thẳng)')
    for i in range(12):
        st, t = gw.rstate(rng, T(rng.randint(16, 20), rng.randint(7, 15)))
        if st['active'] and st['active']['type'] == 'focus' and rng.random() < 0.5:
            st['active']['phase_seen'] = rng.choice(['focus0', 'break1', 'focus2', 'break3'])
        phase(st, gw.rnow(rng, t), f'ngẫu nhiên {i}')


def generate(tmp):
    wallet._signal = lambda *a, **k: None   # chốt A2; ngay dưới thay bằng bản ghi nhận trong bộ nhớ
    wallet._signal = gw._sig
    wallet.FILE = tmp / 'wallet.json'
    wallet.SIGNAL_CFG = tmp / 'focus_signal.json'
    wallet.uuid = gw.U
    focus_rules.STATE = tmp / 'focus_rules.json'
    focus_rules.EXAM_OFF = tmp / 'exam_focus_off.json'
    focus_rules.color_now = lambda post, now: (COLOR['color'], COLOR['why'])
    ROWS.clear()
    rng = random.Random(20261117)
    g_tick(rng)
    g_phase(rng)
    _write_state(None)
    return list(ROWS)
