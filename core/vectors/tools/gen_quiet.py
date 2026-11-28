# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho quiet_hours.* (bản cũ). Chạy qua gen_vectors.py, không chạy trực tiếp.

Mã hoá đầu vào: {"d": giá trị, "type": "str" | "date" | "datetime"}; datetime ghi ISO có múi giờ.
Hàm thuần, không đọc tệp nào -> không cần thế đường dẫn. messenger_open luôn được truyền now (không để rơi về giờ thật).
"""
import datetime as dt
import random

import quiet_hours as q

TZ7 = dt.timezone(dt.timedelta(hours=7))
UTC = dt.timezone.utc
FNS_D = ("night_start", "night_end", "no_gray", "spans", "view")
FNS_NOW = ("is_night", "label", "messenger_open")

# ca biên ngày: đầu/cuối mỗi đợt và hai bên
EDGE_DAYS = ["2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10", "2026-11-26",
             "2026-11-27", "2026-11-28", "2026-01-01", "2025-12-31", "2026-12-31"]
EDGE_HM = ["00:00", "04:59", "05:00", "05:59", "06:00", "21:29", "21:30", "21:59", "22:00", "23:59", "12:00"]


def _dec(v):
    if v["type"] == "str": return v["d"]
    if v["type"] == "date": return dt.date.fromisoformat(v["d"])
    return dt.datetime.fromisoformat(v["d"])


def _jsonable(x):
    if isinstance(x, tuple): return [_jsonable(i) for i in x]
    if isinstance(x, list): return [_jsonable(i) for i in x]
    if isinstance(x, dict): return {k: _jsonable(v) for k, v in x.items()}
    return x


def _row(fn, inp, now, out, note):
    return {"fn": fn, "in": inp, "state_in": None, "now": now, "out": _jsonable(out), "state_out": None, "note": note}


def generate(tmp):
    rng = random.Random(20261113)
    rows = []

    # --- hàm theo ngày ---
    day_inputs = []
    for d in EDGE_DAYS:
        day_inputs.append(({"d": d, "type": "str"}, "biên: " + d))
    for d in ("2026-11-09", "2026-11-26", "2026-11-27"):
        day_inputs.append(({"d": d, "type": "date"}, "kiểu date: " + d))
    # datetime có múi giờ khác: 2026-11-08T17:00Z = 09/11 00:00 GMT+7 (đổi ngày khi quy về GMT+7)
    for s in ("2026-11-08T17:00:00+00:00", "2026-11-08T16:59:00+00:00", "2026-11-27T16:59:00+00:00",
              "2026-11-27T17:00:00+00:00", "2026-11-09T21:30:00+07:00", "2026-11-26T23:59:00+07:00"):
        day_inputs.append(({"d": s, "type": "datetime"}, "datetime có múi giờ: " + s))
    # chuỗi dài hơn 10 ký tự: bản cũ cắt [:10]
    day_inputs.append(({"d": "2026-11-09T23:00:00", "type": "str"}, "chuỗi ISO dài, cắt 10 ký tự"))
    base = dt.date(2026, 10, 1)
    while len(day_inputs) < 34:
        d = base + dt.timedelta(days=rng.randrange(0, 92))
        day_inputs.append(({"d": d.isoformat(), "type": "str"}, "ngẫu nhiên"))
    for fn in FNS_D:
        f = getattr(q, fn)
        for inp, note in day_inputs:
            rows.append(_row(fn, inp, None, f(_dec(inp)), note))

    # --- hàm theo thời điểm ---
    now_inputs = []
    for d in EDGE_DAYS:
        for hm in EDGE_HM:
            now_inputs.append((f"{d}T{hm}:00+07:00", f"biên: {d} {hm}"))
    for s in ("2026-11-09T14:30:00+00:00", "2026-11-09T14:29:59+00:00", "2026-11-26T22:00:00+00:00",
              "2026-11-27T21:59:00+00:00", "2026-11-09T21:29:59+07:00", "2026-11-10T04:59:59+07:00"):
        now_inputs.append((s, "múi giờ khác / giây lẻ"))
    for _ in range(30):
        t = dt.datetime(2026, 10, 25, tzinfo=TZ7) + dt.timedelta(minutes=rng.randrange(0, 50 * 1440))
        now_inputs.append((t.isoformat(), "ngẫu nhiên"))
    for fn in FNS_NOW:
        f = getattr(q, fn)
        for s, note in now_inputs:
            rows.append(_row(fn, {"now": s}, s, f(dt.datetime.fromisoformat(s)), note))
    # messenger_open cũng nhận ngày (chuỗi)
    for d in EDGE_DAYS:
        rows.append(_row("messenger_open", {"now": d, "type": "str"}, None, q.messenger_open(d), "đối số là chuỗi ngày"))
    return rows
