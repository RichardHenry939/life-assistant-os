# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho late.online / offline_classes / prep_spans (bản cũ). Chạy qua gen_vectors.py.

Ba hàm thuần (prep_spans chỉ gọi quiet_hours.night_end). Không gọi plan / check / target (đọc school/late.json,
ui/assets/hust-plan.json, ghi tệp). late.STATE vẫn được trỏ vào tmp cho chắc.
Giờ trong lịch giả luôn có +07:00: bản cũ dùng astimezone() nên giờ không múi sẽ theo múi của máy chạy (không tất định giữa máy).
"""
import random

import late


def _c(day, hm, **kw):
    d = {"kind": "Class", "start": f"{day}T{hm}:00+07:00", "title": kw.pop("title", "Lớp"), "id": kw.pop("id", "x")}
    d.update(kw)
    return d


def _hm(m): return f"{m // 60:02d}:{m % 60:02d}"


def generate(tmp):
    rng = random.Random(51105)
    late.STATE = tmp / "late.json"
    rows = []

    def add(fn, inp, out, note):
        rows.append({"fn": fn, "in": inp, "state_in": None, "now": None, "out": out, "state_out": None, "note": note})

    # ---------- online ----------
    on_cases = [
        ({"attend": "online", "title": "x", "location": "D3-401"}, "attend online thắng phòng"),
        ({"attend": "truc_tiep", "title": "Lớp online", "location": "Teams"}, "attend trực tiếp thắng chữ"),
        ({"attend": None, "title": "Học Online", "location": ""}, "chữ Online trong tiêu đề (hoa thường)"),
        ({"title": "Lớp", "location": "MS Teams"}, "Teams trong phòng"),
        ({"title": "Lớp", "location": "Phòng 103, tầng 1, toà nhà B1 và MS Teams"}, "phòng có cả toà và Teams"),
        ({"title": "Lớp", "location": "TEAMS"}, "TEAMS viết hoa"),
        ({"title": "Lớp", "location": "D3-401"}, "phòng thường"),
        ({"title": "Lớp", "location": None}, "không có phòng"),
        ({}, "rỗng"),
        ({"title": "onlineX", "location": ""}, "chữ online dính liền"),
        ({"attend": "khac", "title": "Lớp", "location": "online"}, "attend lạ -> theo chữ"),
        ({"title": None, "location": "Online"}, "tiêu đề None"),
        ({"title": "Ôn line", "location": ""}, "không phải online"),
        ({"title": 123, "location": 456}, "kiểu số"),
    ]
    words = ["Lớp", "online", "Online", "Teams", "D3-401", "B1", "TC-201", "", "Học bù"]
    while len(on_cases) < 36:
        c = {"title": " ".join(rng.choice(words) for _ in range(2)), "location": rng.choice(words)}
        if rng.random() < 0.3: c["attend"] = rng.choice(["online", "truc_tiep", None])
        on_cases.append((c, "ngẫu nhiên"))
    for c, note in on_cases:
        add("online", {"c": c}, late.online(c), note)

    # ---------- offline_classes / prep_spans ----------
    D = "2026-12-02"      # ngày thường: thức 06:00
    M = "2026-11-12"      # đợt quân sự: thức 05:00
    sets = [
        ([], D, "không có buổi"),
        ([_c(D, "06:45", id="a")], D, "biên: buổi đầu 06:45 (ngày thường, tím từ 06:00)"),
        ([_c(M, "06:45", id="a")], M, "biên: buổi đầu 06:45 (đợt quân sự, tím từ 05:00)"),
        ([_c(D, "06:00", id="a")], D, "buổi đầu đúng 06:00"),
        ([_c(D, "05:30", id="a")], D, "buổi đầu trước giờ thức"),
        ([_c(D, "07:59", id="a")], D, "buổi đầu 07:59 (< 08:00)"),
        ([_c(D, "08:00", id="a")], D, "buổi đầu đúng 08:00: chỉ 15 phút"),
        ([_c(D, "06:45", id="a"), _c(D, "08:25", id="b")], D, "biên: hai buổi liền nhau"),
        ([_c(D, "08:25", id="b"), _c(D, "06:45", id="a")], D, "hai buổi liền nhau, đầu vào không theo thứ tự"),
        ([_c(D, "09:00", id="a"), _c(D, "09:10", id="b")], D, "hai buổi cách 10 phút: tím chồng nhau"),
        ([_c(D, "07:00", id="a"), _c(D, "07:30", id="b")], D, "buổi thứ hai cũng trước 08:00: chỉ buổi đầu mở rộng"),
        ([_c(D, "06:45", id="a", attend="online"), _c(D, "07:30", id="b")], D, "buổi đầu online: buổi trực tiếp đầu tiên mới mở rộng"),
        ([_c(D, "06:45", id="a", title="NGHỈ Lớp")], D, "buổi NGHỈ"),
        ([dict(_c(D, "06:45"), kind="Exam")], D, "thi không phải Class"),
        ([_c("2026-12-03", "06:45")], D, "buổi hôm khác"),
        ([{"kind": "Class", "start": D, "title": "Không giờ"}], D, "không có giờ"),
        ([_c(D, "00:10", id="a")], D, "buổi 00:10: tím sang hôm trước"),
        ([_c(D, "13:00", id="a", location="Teams")], D, "buổi online theo phòng"),
        ([{"kind": "Class", "start": "2026-12-01T23:30:00+00:00", "title": "UTC", "id": "u"}], D, "giờ UTC 23:30 (=06:30 GMT+7 ngày 02/12): bản cũ lọc theo chuỗi [:10] nên bỏ, xem khac-biet/late.md"),
    ]
    while len(sets) < 40:
        day = rng.choice([D, M, "2026-11-27", "2026-11-09"])
        cs = []
        for i in range(rng.randint(1, 4)):
            m = rng.randrange(6 * 60, 20 * 60, 5)
            c = _c(day, _hm(m), id=f"r{i}")
            if rng.random() < 0.25: c["attend"] = "online"
            cs.append(c)
        sets.append((cs, day, "ngẫu nhiên"))
    for evs, day, note in sets:
        add("offline_classes", {"events": evs, "day": day}, late.offline_classes(evs, day), note)
        add("prep_spans", {"events": evs, "day": day}, late.prep_spans(evs, day), note)
    return rows
