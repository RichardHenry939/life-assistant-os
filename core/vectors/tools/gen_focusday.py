# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho focus_day.subtract / plan / enforce / eligible (bản cũ). Chạy qua gen_vectors.py.

Thế:
  - focus_day.FILE, XK, STOP_LOG, STOP_DONE -> tmp (state_in ghi lại nội dung focus_day.json và extracurricular.json).
  - focus_day.busy -> hàm giả trả đúng in["busy"] (bản cũ đọc nap.events/Notion, focus_rules.meals_today, walk.view).
  - nap.events -> hàm giả trả state_in["events"] (eligible).
  - exam_focus._exams -> lọc DEPTS của bản cũ trên state_in["exams"] thay cho exam_watch.exams() (PDF/FAMI).
  - wallet.FILE, wallet.SIGNAL_CFG -> tmp; wallet._signal -> không làm gì; wallet.uuid -> bộ đếm tất định
    (bản cũ dùng uuid4 cho id dòng sổ cái -> không tất định).
enforce: in = {"st": trạng thái ví}, state_in = {"focus_day": ...}; out = kết quả, state_out = {"st": ví sau khi gọi}.
"""
import datetime as dt
import json
import random

import exam_focus
import focus_day as fd
import nap
import wallet

TZ7 = dt.timezone(dt.timedelta(hours=7))


class _U:
    def __init__(self): self.n = 0

    def uuid4(self):
        self.n += 1
        return type("U", (), {"hex": f"{self.n:032x}"})()


def _hm(m): return f"{m // 60:02d}:{m % 60:02d}"


def _iso(day, hm): return f"{day}T{hm}:00+07:00"


def generate(tmp):
    rng = random.Random(7112026)
    fd.FILE = tmp / "focus_day.json"; fd.XK = tmp / "extracurricular.json"
    fd.STOP_LOG = tmp / "stopfocus.log"; fd.STOP_DONE = tmp / "stopfocus_done.json"
    wallet.FILE = tmp / "wallet.json"; wallet.SIGNAL_CFG = tmp / "focus_signal.json"
    wallet._signal = lambda *a, **k: None
    U = _U(); wallet.uuid = U
    ctx = {"busy": [], "events": [], "exams": []}
    fd.busy = lambda post, today, now=None: [list(x) for x in ctx["busy"]]
    nap.events = lambda post: list(ctx["events"])
    _orig_exams = exam_focus._exams
    exam_focus._exams = lambda evs=None: _orig_exams(ctx["exams"] if evs is None else evs)
    rows = []

    def put(p, v):
        if v is None:
            if p.exists(): p.unlink()
        else: p.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")

    def add(fn, inp, st_in, now, call, note, st_out=None):
        try: out = call()
        except (PermissionError, ImportError): raise
        except Exception as e: out = {"raises": type(e).__name__, "msg": str(e)}
        if isinstance(out, tuple): out = list(out)
        rows.append({"fn": fn, "in": inp, "state_in": st_in, "now": now, "out": out,
                     "state_out": st_out() if st_out else None, "note": note})

    # ---------- subtract (thuần) ----------
    W = [list(x) for x in fd.STUDY]
    sub = [
        (W, [], "không cắt"),
        ([["07:30", "11:30"]], [["07:30", "11:26"]], "biên: đoạn lẻ 4 phút bị bỏ"),
        ([["07:30", "11:30"]], [["07:30", "11:25"]], "biên: đoạn lẻ 5 phút giữ"),
        ([["07:30", "11:30"]], [["07:34", "11:30"]], "đoạn lẻ đầu 4 phút"),
        ([["07:30", "11:30"]], [["07:35", "11:30"]], "đoạn lẻ đầu 5 phút"),
        ([["07:30", "11:30"]], [["09:00", "09:30"]], "cắt giữa"),
        ([["07:30", "11:30"]], [["06:00", "12:00"]], "cắt trùm"),
        ([["07:30", "11:30"]], [["11:30", "12:00"]], "chạm mép phải"),
        ([["07:30", "11:30"]], [["07:00", "07:30"]], "chạm mép trái"),
        (W, [["00:00", "06:00"], ["21:30", "24:00"]], "đêm đợt quân sự cắt 21:30"),
        (W, [["00:00", "06:00"], ["22:00", "24:00"]], "đêm thường"),
        ([list(x) for x in fd.FUN], [["21:30", "24:00"]], "giải trí 21:30–22:00 mất khi khoá 21:30"),
        (W, [["12:00", "13:00"], ["13:00", "15:00"], ["19:00", "20:00"]], "ăn + ngủ trưa"),
        (W, [["09:00", "10:00"], ["09:30", "10:30"]], "hai đoạn cắt chồng nhau"),
        ([["08:00", "08:04"]], [], "khung gốc đã ngắn hơn 5 phút"),
        ([], [["08:00", "09:00"]], "không có khung"),
    ]
    for wins, cuts, note in sub:
        add("subtract", {"wins": wins, "cuts": cuts}, None, None, lambda: fd.subtract(wins, cuts), note)
    while sum(1 for r in rows if r["fn"] == "subtract") < 40:
        cuts = []
        for _ in range(rng.randint(1, 5)):
            a = rng.randrange(6 * 60, 23 * 60); b = a + rng.randint(1, 120)
            cuts.append([_hm(a), _hm(min(b, 1440))])
        add("subtract", {"wins": W, "cuts": cuts}, None, None, lambda c=cuts: fd.subtract(W, c), "ngẫu nhiên")

    # ---------- plan (busy giả; đêm theo quiet_hours) ----------
    pl_days = ["2026-11-08", "2026-11-09", "2026-11-10", "2026-11-26", "2026-11-27", "2026-11-28", "2026-12-02", "2026-10-30"]
    base_busy = [["12:00", "13:00"], ["13:00", "15:00"], ["19:00", "20:00"]]
    for d in pl_days:
        for busy, note in (([], "busy rỗng"), (base_busy, "ăn + ngủ trưa")):
            ctx["busy"] = busy
            add("plan", {"today": d, "busy": busy}, None, None, lambda d=d: fd.plan(None, d),
                note + (" · ngày đợt quân sự" if "2026-11-09" <= d <= "2026-11-26" else ""))
    while sum(1 for r in rows if r["fn"] == "plan") < 36:
        d = (dt.date(2026, 11, 1) + dt.timedelta(days=rng.randrange(40))).isoformat()
        busy = []
        for _ in range(rng.randint(1, 4)):
            a = rng.randrange(6 * 60, 22 * 60, 5); busy.append([_hm(a), _hm(min(a + rng.choice([4, 5, 30, 45, 90, 120]), 1440))])
        ctx["busy"] = busy
        add("plan", {"today": d, "busy": busy}, None, None, lambda d=d: fd.plan(None, d), "ngẫu nhiên")

    # ---------- enforce ----------
    D = "2026-11-18"
    day_on = {"date": D, "source": "manual", "off": None, "study": [["07:30", "11:30"], ["15:00", "17:30"]], "fun": [["17:30", "19:00"]]}
    day_off = dict(day_on, off={"at": _iso(D, "09:00"), "loai": "benh"})

    def act(start, total=240, day=D, paused=None, by=None):
        a = {"type": "focus", "id": "a1", "start": _iso(D if day in (None, D) else day, start), "total": total, "subject": "Ngày tập trung",
             "paused_at": paused and _iso(D, paused), "paused_s": 0}
        if day: a["day"] = day
        if by: a["paused_by"] = by
        return a

    def W0(active=None, held=None): return {"ledger": [], "sessions": [], "active": active, "held": held}
    fun = {"type": "fun", "id": "f1", "start": _iso(D, "11:00"), "cap": 20}
    enf = [
        (W0(), day_on, "10:00", "không có phiên"),
        (W0(act("07:30")), day_on, "10:00", "trong khung học: giữ"),
        (W0(act("07:30")), day_on, "11:30", "biên: đúng giờ hết khung (nửa mở) -> chốt"),
        (W0(act("07:30")), day_on, "11:29", "phút cuối khung"),
        (W0(act("07:30")), day_on, "12:00", "ngoài khung -> chốt"),
        (W0(act("07:30")), day_off, "10:00", "ngày đã tắt -> chốt"),
        (W0(act("07:30")), None, "10:00", "không có tệp ngày tập trung -> chốt"),
        (W0(act("07:30", day="2026-11-17")), day_on, "10:00", "phiên của hôm qua -> chốt"),
        (W0(act("07:30", day=None)), day_on, "12:00", "phiên thường (không 'day') không đụng"),
        (W0(act("07:30", paused="09:00", by="uc")), day_on, "12:00", "phiên đang UC dừng, ngoài khung"),
        (W0(act("07:30", paused="10:30", by="user")), day_on, "11:45", "phiên bạn tự dừng, ngoài khung"),
        (W0(fun, act("07:30", paused="11:00", by="fun")), day_on, "11:10", "giữ trong lúc giải trí, còn khung: giữ"),
        (W0(fun, act("07:30", paused="11:00", by="fun")), day_on, "11:35", "giữ trong lúc giải trí, hết khung -> chốt held"),
        (W0(None, act("07:30", paused="11:00", by="fun")), day_off, "10:00", "held + ngày tắt"),
        (W0(act("15:00", total=150)), day_on, "17:30", "khung chiều hết đúng giờ"),
        (W0(act("07:30", total=25)), day_on, "08:00", "phiên ngắn đã xong trong khung: giữ (để wallet tự chốt)"),
        (W0(dict(act("07:30"), credited=2)), day_on, "12:00", "đã cộng 2 khối trước (credited)"),
    ]
    for _ in range(18):
        start = rng.randrange(7 * 60 + 30, 11 * 60, 5)
        nowm = start + rng.randrange(1, 300)
        a = act(_hm(start), total=rng.choice([60, 120, 240]))
        dstate = rng.choice([day_on, day_on, day_off, None])
        enf.append((W0(a), dstate, _hm(min(nowm, 23 * 60 + 59)), "ngẫu nhiên"))
    for st, dstate, hm, note in enf:
        U.n = 0
        put(fd.FILE, dstate)
        st_live = json.loads(json.dumps(st))
        now = dt.datetime.fromisoformat(_iso(D, hm))
        add("enforce", {"st": st}, {"focus_day": dstate}, now.isoformat(), lambda: fd.enforce(st_live, now), note,
            st_out=lambda: {"st": st_live})

    # ---------- eligible ----------
    E = "2026-12-02"  # ngày thường, ngoài đợt quân sự
    xk_reg = {"items": [{"loai": "Đã đăng ký", "name": "Hiến máu", "start": _iso(E, "08:00"), "end": _iso(E, "10:00")}]}
    xk_other = {"items": [{"loai": "Đã đăng ký", "name": "Hôm khác", "start": _iso("2026-12-03", "08:00"), "end": ""},
                          {"loai": "Gợi ý", "name": "Chưa đăng ký", "start": _iso(E, "08:00"), "end": ""}]}
    xk_mail = {"items": [{"loai": "Sự kiện (mail/Teams)", "status": "Đã đăng ký", "name": "Họp lớp", "start": _iso(E, "19:00"), "end": ""}]}
    cls = {"kind": "Class", "start": _iso(E, "09:00"), "end": _iso(E, "11:00"), "title": "IT1108"}
    exam_it = {"start": _iso(E, "08:00"), "notes": "IT1108 · D9", "title": "Thi: Lập trình"}
    exam_pe = {"start": _iso(E, "08:00"), "notes": "PE1010 · SVĐ", "title": "Thi: Thể dục"}
    el = [
        (E, "08:00", None, None, [], [], "ngày trống hẳn: được"),
        (E, "05:59", None, None, [], [], "biên: trước giờ thức 06:00"),
        (E, "06:00", None, None, [], [], "biên: đúng 06:00"),
        ("2026-11-12", "05:00", None, None, [], [], "biên: đợt quân sự thức 05:00"),
        ("2026-11-12", "04:59", None, None, [], [], "đợt quân sự trước 05:00"),
        ("2026-11-12", "21:29", None, None, [], [], "biên: đợt quân sự, 21:29 còn bật"),
        ("2026-11-12", "21:30", None, None, [], [], "biên: đợt quân sự, 21:30 hết giờ bật"),
        (E, "21:29", None, None, [], [], "21:29 ngày thường: còn khung học 20:00–21:30"),
        (E, "21:30", None, None, [], [], "21:30 ngày thường: hết khung học"),
        (E, "21:59", None, None, [], [], "21:59 ngày thường"),
        (E, "08:00", {"date": E, "off": None, "study": []}, None, [], [], "đang là ngày tập trung"),
        (E, "08:00", {"date": E, "off": {"loai": "benh"}, "study": []}, None, [], [], "đã dừng hôm nay"),
        (E, "08:00", {"date": "2026-12-01", "off": None, "study": []}, None, [], [], "tệp của hôm qua: bỏ qua"),
        (E, "08:00", None, None, [cls], [], "có buổi học"),
        (E, "08:00", None, None, [dict(cls, title="NGHỈ IT1108")], [], "buổi học NGHỈ không tính"),
        (E, "08:00", None, None, [dict(cls, kind="Task")], [], "loại khác không tính"),
        (E, "08:00", None, xk_reg, [], [], "ngoại khoá đã đăng ký"),
        (E, "08:00", None, xk_other, [], [], "ngoại khoá hôm khác / chưa đăng ký"),
        (E, "08:00", None, xk_mail, [], [], "sự kiện mail đã đăng ký"),
        (E, "08:00", None, None, [], [exam_it], "có thi IT hôm nay"),
        (E, "08:00", None, None, [], [exam_pe], "thi PE không tính"),
        (E, "08:00", None, None, [], [dict(exam_it, start=_iso("2026-12-03", "08:00"))], "thi ngày mai (D-1) không chặn bấm tay"),
    ]
    while len(el) < 40:
        d = (dt.date(2026, 11, 1) + dt.timedelta(days=rng.randrange(40))).isoformat()
        hm = _hm(rng.randrange(4 * 60, 23 * 60, 7))
        evs = [dict(cls, start=_iso(d, "09:00"), end=_iso(d, "11:00"))] if rng.random() < 0.3 else []
        exams = [dict(exam_it, start=_iso(d, "08:00"))] if rng.random() < 0.2 else []
        el.append((d, hm, None, None, evs, exams, "ngẫu nhiên"))
    for d, hm, fdv, xk, evs, exams, note in el:
        put(fd.FILE, fdv); put(fd.XK, xk)
        ctx["events"], ctx["exams"] = evs, exams
        now = dt.datetime.fromisoformat(_iso(d, hm))
        add("eligible", {}, {"focus_day": fdv, "extracurricular": xk, "events": evs, "exams": exams}, now.isoformat(),
            lambda: fd.eligible(None, now), note)
    put(fd.FILE, None); put(fd.XK, None)
    return rows
