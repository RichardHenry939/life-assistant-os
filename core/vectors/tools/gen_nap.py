# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho nap.options / window / spans / can_wake / wake_min (bản cũ). Chạy qua gen_vectors.py.

Thế (bắt buộc theo A2):
  - nap.CHOICE, nap.WAKE, nap.OUT -> tệp trong tmp; mỗi ví dụ ghi lại đúng state_in (choice / woke) rồi mới gọi.
  - nap._camp -> hàm giả đọc state_in["camp"] (bản cũ đọc cache focus_rules -> import focus_rules, có Notion).
  - Không gọi events / write / choose / wake (cần Notion, ghi tệp tín hiệu).
state_in = {"choice": {"date","start","end"} | null, "wake": {"date","at"} | null, "camp": bool}.
Lịch giả: sự kiện {"kind","start","end","title"} giờ GMT+7.
"""
import json
import random

import nap

TODAY = "2026-11-18"


def _ev(kind, a, b, title, day=TODAY, end_day=None):
    return {"kind": kind, "start": f"{day}T{a}:00+07:00", "end": f"{end_day or day}T{b}:00+07:00", "title": title}


def _cls(a, b, t="Lớp"): return _ev("Class", a, b, t)


def _hm(m): return f"{m // 60:02d}:{m % 60:02d}"


def _j(x):
    if isinstance(x, (list, tuple)): return [_j(i) for i in x]
    return x


class Env:
    def __init__(self, tmp):
        self.tmp = tmp
        nap.CHOICE = tmp / "nap_choice.json"
        nap.WAKE = tmp / "nap_wake.json"
        nap.OUT = tmp / "nap.json"
        self.camp = False
        nap._camp = lambda today: self.camp

    def set(self, st):
        for p, v in ((nap.CHOICE, st.get("choice")), (nap.WAKE, st.get("wake"))):
            if v is None:
                if p.exists(): p.unlink()
            else:
                p.write_text(json.dumps(v), encoding="utf-8")
        self.camp = bool(st.get("camp"))


def _cases(rng):
    """Danh sách (evs, state, note): ca biên A2 trước, sau đó ngẫu nhiên."""
    S0 = {"choice": None, "wake": None, "camp": False}
    out = [
        ([], S0, "không có buổi nào"),
        ([_cls("13:00", "13:45", "Chen 13:00–13:45")], S0, "biên: buổi chen 13:00–13:45"),
        ([_cls("12:30", "15:30", "Chen 12:30–15:30")], S0, "biên: chen 12:30–15:30"),
        ([_cls("14:00", "15:00", "Chen giữa")], S0, "biên: hai phía đều trống (có 2 khung để chọn)"),
        ([_cls("06:45", "10:05", "MI1111"), _cls("12:00", "18:00", "Chiều")], S0, "biên: buổi tan 10:05, nới lưới 15 phút"),
        ([_cls("06:45", "10:05", "MI1111"), _cls("13:00", "14:00", "Chen")], S0, "biên: buổi tan 10:05 + chen 13–14"),
        ([_cls("14:00", "15:00", "Chen giữa")], {"choice": {"date": TODAY, "start": "11:45", "end": "13:45"}, "wake": None, "camp": False},
         "biên: đã chọn khung"),
        ([_cls("14:00", "15:00", "Chen giữa")], {"choice": {"date": "2026-11-17", "start": "11:45", "end": "13:45"}, "wake": None, "camp": False},
         "khung đã chọn của hôm khác: bỏ qua"),
        ([], {"choice": None, "wake": {"date": TODAY, "at": "14:40"}, "camp": False}, "biên: đã dậy 14:40"),
        ([], {"choice": None, "wake": {"date": TODAY, "at": "13:00"}, "camp": False}, "đã dậy đúng giờ bắt đầu"),
        ([], {"choice": None, "wake": {"date": "2026-11-17", "at": "14:40"}, "camp": False}, "đã dậy hôm khác: bỏ qua"),
        ([_cls("12:30", "15:30")], {"choice": None, "wake": {"date": TODAY, "at": "11:00"}, "camp": False}, "dời khung + đã dậy"),
        ([_cls("12:30", "15:30"), _cls("10:00", "11:00")], {"choice": None, "wake": {"date": TODAY, "at": "16:45"}, "camp": False},
         "biên: khung dời một phía (15:30–17:30) + đã dậy 16:45"),
        ([_cls("08:00", "18:00", "Cả ngày")], S0, "kín 08–18: không dời được"),
        ([_cls("12:30", "15:30"), _cls("10:00", "11:00")], S0, "chen + buổi sáng chặn phía trước"),
        ([_cls("12:30", "15:30"), _cls("10:00", "11:00")], {"choice": None, "wake": None, "camp": True}, "như trên, ngày Camp (bữa tối 17:30)"),
        ([_cls("12:30", "16:30"), _cls("09:30", "11:00")], {"choice": None, "wake": None, "camp": True}, "Camp: bữa tối 17:30–18:30 chặn"),
        ([_cls("12:30", "16:30"), _cls("09:30", "11:00")], S0, "ngày thường: bữa tối 19:00 không chặn"),
        ([_ev("Exam", "13:30", "15:00", "Thi")], S0, "thi chen vào"),
        ([_ev("Task", "13:00", "15:00", "Việc")], S0, "loại khác Class/Exam không tính"),
        ([_cls("13:00", "15:00", "NGHỈ - Lớp")], S0, "tiêu đề có NGHỈ không tính"),
        ([_ev("Class", "13:00", "15:00", "Hôm khác", day="2026-11-17", end_day="2026-11-17")], S0, "buổi hôm khác"),
        ([_ev("Class", "14:30", "01:00", "Qua nửa đêm", end_day="2026-11-19")], S0, "kết thúc sang ngày sau -> 24:00"),
        ([{"kind": "Class", "start": TODAY, "end": TODAY, "title": "Cả ngày không giờ"}], S0, "không có giờ (không 'T')"),
        ([_cls("15:00", "16:00")], S0, "chạm mép 15:00: không chen"),
        ([_cls("12:00", "13:00")], S0, "chạm mép 13:00: không chen"),
        ([_cls("12:59", "13:01")], S0, "chen 2 phút lẻ"),
    ]
    while len(out) < 60:
        evs = []
        for _ in range(rng.randint(1, 3)):
            a = rng.randrange(6 * 60, 19 * 60, 5)
            b = min(a + rng.choice([45, 60, 90, 105, 120, 150, 180, 200]), 23 * 60 + 55)
            evs.append(_cls(_hm(a), _hm(b), f"L{len(evs)}"))
        st = {"choice": None, "wake": None, "camp": rng.random() < 0.3}
        r = rng.random()
        if r < 0.15: st["wake"] = {"date": TODAY, "at": _hm(rng.randrange(13 * 60, 17 * 60, 5))}
        elif r < 0.25: st["choice"] = {"date": TODAY, "start": "10:45", "end": "12:45"}
        out.append((sorted(evs, key=lambda e: e["start"]), st, "ngẫu nhiên"))
    return out


def generate(tmp):
    rng = random.Random(1813)
    env = Env(tmp)
    rows = []

    def add(fn, inp, st, call, note):
        try: out = call()
        except (PermissionError, ImportError): raise   # chốt an toàn: không được nuốt
        except Exception as e: out = {"raises": type(e).__name__}   # bản cũ ném lỗi: ghi lại, xem khac-biet/nap.md
        rows.append({"fn": fn, "in": inp, "state_in": st, "now": None, "out": _j(out), "state_out": None, "note": note})

    for evs, st, note in _cases(rng):
        env.set(st)
        # options/window: camp truyền thẳng (None = lấy từ _camp giả) — luân phiên để có cả hai đường
        camp_arg = None if len(rows) % 2 == 0 else st["camp"]
        add("options", {"evs": evs, "today": TODAY, "camp": camp_arg}, st, lambda: nap.options(evs, TODAY, camp_arg), note)
        add("window", {"evs": evs, "today": TODAY, "camp": camp_arg}, st, lambda: nap.window(evs, TODAY, camp_arg), note)
        add("spans", {"evs": evs, "today": TODAY, "base": None}, st, lambda: nap.spans(evs, TODAY), note)
        add("spans", {"evs": evs, "today": TODAY, "base": [list(p) for p in nap.yellow(TODAY)]}, st,
            lambda: nap.spans(evs, TODAY, nap.yellow(TODAY)), note + " · base = cả ngày vàng")
        add("wake_min", {"evs": evs, "today": TODAY}, st, lambda: nap.wake_min(evs, TODAY), note)

    # can_wake: thuần
    cw = [
        ([["13:00", "15:00"]], "14:30", None, "biên: đúng mốc 14:30 mặc định"),
        ([["13:00", "15:00"]], "14:29", None, "trước mốc 1 phút"),
        ([["13:00", "15:00"]], "15:00", None, "đúng giờ hết khung (nửa mở)"),
        ([["13:00", "15:00"]], "14:59", None, "phút cuối khung"),
        ([["13:00", "14:00"], ["14:15", "15:00"]], "14:05", None, "khe giữa hai đoạn"),
        ([], "14:30", None, "không còn phần vàng"),
        ([["10:00", "12:00"]], "11:30", "11:30", "khung dời, earliest đúng giờ"),
        ([["10:00", "12:00"]], "11:30", None, "khung dời nhưng earliest mặc định 14:30"),
        ([["15:00", "17:00"]], "16:00", "16:30", "chưa tới earliest"),
        ([["15:00", "17:00"]], "16:45", "16:30", "đã qua earliest"),
    ]
    for free, hm, early, note in cw:
        add("can_wake", {"nap_free": free, "hm": hm, "earliest": early}, None, lambda: nap.can_wake(free, hm, early), note)
    while sum(1 for r in rows if r["fn"] == "can_wake") < 40:
        a = rng.randrange(8 * 60, 17 * 60, 5); b = a + rng.choice([30, 60, 90, 120])
        free = [[_hm(a), _hm(b)]]
        hm = _hm(rng.randrange(a - 30, b + 30))
        early = rng.choice([None, _hm(a + 90)])
        add("can_wake", {"nap_free": free, "hm": hm, "earliest": early}, None, lambda: nap.can_wake(free, hm, early), "ngẫu nhiên")

    # ---- P1.S nhóm 2, câu 35 (22/11/2026): ví dụ cho bốn giả định (a)–(d) của lõi `nap.ts`. Thêm ở CUỐI tệp để
    # các dòng cũ giữ nguyên vị trí (dòng vá nhóm 1 vẫn đúng số dòng); không dùng rng.
    S0 = {"choice": None, "wake": None, "camp": False}
    extra = [
        # (a) "gần 13:00 nhất" hoà: khung 10:00–12:00 và 16:00–18:00 cùng cách 180 phút; hai khung sát buổi chen bị chặn.
        ([_cls("12:15", "12:30", "Chặn trước"), _cls("13:00", "13:30", "Chen"), _cls("15:15", "15:59", "Chặn sau")], S0,
         "câu 35 (a): hoà khoảng cách tới 13:00 (10:00 và 16:00)"),
        # (b) nhánh lấn < 15 phút: khung 16:00–18:00 bị hai buổi TRÙNG nhau 16:00–16:10 phủ: hợp 10 phút, cộng 20 phút.
        ([_cls("08:00", "11:50", "Sáng"), _cls("13:00", "14:00", "Chen"), _cls("14:00", "15:50", "Chen 2"),
          _cls("16:00", "16:10", "Trùng A"), _cls("16:00", "16:10", "Trùng B")], S0,
         "câu 35 (b): phút lấn tính theo hợp các buổi (10) hay cộng dồn (20)"),
        # (b2) nhánh lấn: chỉ khung chồng giờ ăn (10:15–12:15, lấn 5 phút) là dưới 15 phút -> giờ ăn có được chồng không.
        ([_cls("08:00", "10:20", "Sáng"), _cls("12:20", "12:30", "Chặn trước"), _cls("13:00", "14:00", "Chen"),
          _cls("14:00", "18:00", "Chiều")], S0,
         "câu 35 (b): nhánh lấn có được chồng giờ ăn không"),
        # (c) khung đã chọn đúng hôm nay nhưng KHÔNG có buổi chen 13–15h.
        ([], {"choice": {"date": TODAY, "start": "10:45", "end": "12:45"}, "wake": None, "camp": False},
         "câu 35 (c): đã chọn khung nhưng hôm nay không có buổi chen"),
        ([_cls("08:00", "09:00", "Sáng")], {"choice": {"date": TODAY, "start": "10:45", "end": "12:45"}, "wake": None, "camp": False},
         "câu 35 (c): đã chọn khung, có buổi nhưng không chen 13–15h"),
    ]
    for evs, st, note in extra:
        env.set(st)
        add("options", {"evs": evs, "today": TODAY, "camp": None}, st, lambda: nap.options(evs, TODAY, None), note)
        add("window", {"evs": evs, "today": TODAY, "camp": None}, st, lambda: nap.window(evs, TODAY, None), note)
        add("spans", {"evs": evs, "today": TODAY, "base": None}, st, lambda: nap.spans(evs, TODAY), note)
        add("wake_min", {"evs": evs, "today": TODAY}, st, lambda: nap.wake_min(evs, TODAY), note)
    # (d) `base` khác kiểu "đêm + 13–15": đoạn chạm / vắt qua 13:00–15:00, đoạn kề nhau.
    bases = [
        ([["00:00", "05:00"], ["12:00", "13:30"], ["14:30", "16:00"], ["21:30", "24:00"]], "câu 35 (d): base vắt qua hai mép 13–15"),
        ([["00:00", "05:00"], ["05:00", "06:00"], ["13:00", "15:00"]], "câu 35 (d): base có hai đoạn kề nhau"),
        ([["00:00", "05:00"], ["21:30", "24:00"]], "câu 35 (d): base không có 13–15"),
        ([["11:00", "16:00"]], "câu 35 (d): base phủ trùm 13–15"),
    ]
    for evs, bnote in (([], ""), ([_cls("12:30", "15:30", "Chen 12:30–15:30")], " · có buổi chen (khung dời)")):
        env.set(S0)
        for base, note in bases:
            add("spans", {"evs": evs, "today": TODAY, "base": base}, S0,
                lambda: nap.spans(evs, TODAY, [tuple(p) for p in base]), note + bnote)
    env.set({"choice": None, "wake": None, "camp": False})
    return rows
