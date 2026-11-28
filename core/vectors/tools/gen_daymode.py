# -*- coding: utf-8 -*-
"""Ví dụ đối chiếu cho daymode.mode_of / set_mode / today_view (bản cũ). Chạy qua gen_vectors.py:
    python -B gen_vectors.py daymode      (chỉ trong 06:00-21:25 GMT+7)

Câu 55 (= 26), chủ chốt 22/11: được đọc RIÊNG `daymode.py` của bản cũ (không đọc tệp nào khác, không đụng school/).
`daymode.py` không có hằng đường dẫn tệp: mọi dữ liệu nằm ở Notion qua `academic`. Vì vậy thế (bắt buộc):
  - Module `academic` (Notion, P, rt, title, TZ) -> bản GIẢ đặt vào sys.modules TRƯỚC khi import daymode:
    `academic.py` thật KHÔNG được nạp (không đọc khoá / tệp, không mạng). Notion giả = bộ nhớ, đọc/ghi theo
    đúng dạng thuộc tính Notion mà daymode.py dùng (date/select/number/rich_text/title/checkbox).
  - `wallet` -> module giả (focus_by_day = {}); `daymode._week_async` -> không làm gì (bản cũ dựng đánh giá tuần
    bằng `weekly` ở luồng nền: Notion); `_cache["week"]` cố định; `daymode._today` -> ngày của ví dụ.
  - Không có thư mục tạm nào cần dùng (không ghi tệp). Chốt an toàn của gen_vectors.py vẫn bật.
Đi tắt / giới hạn (ghi KHAC-BIET):
  - Kết quả phụ thuộc Notion giả của tệp này (lọc ngày on_or_after / on_or_before / equals), không phải Notion thật.
  - Chỉ dựng dòng `day_modes` HỢP LỆ theo lõi (mỗi ngày một dòng; Camp có giờ nguyên 1-14; Rest / Bình thường
    không giờ); Camp Hours ở Control luôn 6 hoặc trống; giờ đầu vào là số nguyên, None hoặc "" (không số lẻ 1.5,
    không chuỗi "7") — các nhánh bản cũ khác lõi đó ghi ở KHAC-BIET, không sinh ví dụ.
state_in = {"today": "YYYY-MM-DD", "modes": [{"date","mode","hours","note"}], "control": bool}.
"""
import datetime as dt
import json
import random
import sys
import types

DOW_SEED = 2611

# ---------------- academic giả (KHÔNG nạp academic.py thật) ----------------
TZ7 = dt.timezone(dt.timedelta(hours=7))
MODES_ID = "00000000-0000-4000-8000-000000000001"
CONTROL_ID = "00000000-0000-4000-8000-000000000002"
DAILY_ID = "00000000-0000-4000-8000-000000000003"


def _plain(v):
    """Thuộc tính dạng Notion -> giá trị thường (như P() của bản cũ trả)."""
    if not isinstance(v, dict): return v
    if "date" in v: return (v["date"] or {}).get("start")
    if "select" in v: return (v["select"] or {}).get("name")
    if "number" in v: return v["number"]
    if "checkbox" in v: return v["checkbox"]
    if "rich_text" in v: return v["rich_text"]
    if "title" in v: return v["title"]
    raise ValueError("thuộc tính lạ: " + json.dumps(v, ensure_ascii=False))


class DB:
    """Notion giả trong bộ nhớ: {db_id: [row]}; row = {"id", "last_edited_time", "props": {tên: giá trị thường}}."""
    def __init__(self):
        self.tables = {MODES_ID: [], CONTROL_ID: [], DAILY_ID: []}
        self.n = 0
        self.tick = 0

    def _stamp(self):
        self.tick += 1
        return f"2026-01-01T00:00:{self.tick:02d}.000Z" if self.tick < 60 else f"2026-01-01T00:{self.tick // 60:02d}:{self.tick % 60:02d}.000Z"

    def add(self, db, props):
        self.n += 1
        row = {"id": f"r{self.n}", "last_edited_time": self._stamp(), "props": dict(props)}
        self.tables[db].append(row)
        return row


def _match(row, flt):
    if not flt: return True
    if "and" in flt: return all(_match(row, f) for f in flt["and"])
    v = (row["props"].get(flt["property"]) or "")[:10]
    cond = flt["date"]
    if "on_or_after" in cond and not (v and v >= cond["on_or_after"]): return False
    if "on_or_before" in cond and not (v and v <= cond["on_or_before"]): return False
    if "equals" in cond and v != cond["equals"]: return False
    return True


class FakeNotion:
    db = None   # DB của ví dụ đang chạy

    def __init__(self, post=None):
        self.d = FakeNotion.db

    def query(self, db, flt=None):
        return [r for r in self.d.tables[db] if _match(r, flt)]

    def patch(self, rid, props):
        for rows in self.d.tables.values():
            for r in rows:
                if r["id"] == rid:
                    r["props"].update({k: _plain(v) for k, v in props.items()})
                    r["last_edited_time"] = self.d._stamp()
                    return r
        raise KeyError(rid)

    def create(self, db, props):
        return self.d.add(db, {k: _plain(v) for k, v in props.items()})


academic = types.ModuleType("academic")
academic.Notion = FakeNotion
academic.P = lambda r, name: r["props"].get(name)
academic.rt = lambda v: {"rich_text": v}
academic.title = lambda s: {"title": s}
academic.TZ = TZ7

wallet_fake = types.ModuleType("wallet")
wallet_fake.focus_by_day = lambda: {}

sys.modules["academic"] = academic   # trước import daymode: academic.py thật không bao giờ được nạp
sys.modules["wallet"] = wallet_fake
import daymode  # noqa: E402  (bản cũ, chỉ đọc)

assert daymode.Notion is FakeNotion, "daymode phải dùng Notion giả"
daymode._week_async = lambda post, today: None
WEEK = {"per_day": {}, "camp_day": None}


def _set_env(st):
    db = DB()
    for m in st["modes"]:
        d = dt.date.fromisoformat(m["date"])
        db.add(MODES_ID, {"Ngày": f"{daymode.DOW_FULL[d.weekday()]} {d:%d/%m/%Y}", "Date": m["date"], "Chế độ": m["mode"],
                          "Giờ": m["hours"], "Nguồn": "Bạn", "Ghi chú": m.get("note", "")})
    if st.get("control"):
        db.add(CONTROL_ID, {"Camp Hours": 6, "Camp Mode": False, "Rest Mode": False, "Chế độ hôm nay": ""})
    FakeNotion.db = db
    today = dt.date.fromisoformat(st["today"])
    daymode._today = lambda: today
    daymode._cache.update(at=0, week=dict(WEEK), busy=False)
    return db


def _modes_after(db):
    out = []
    for r in db.tables[MODES_ID]:
        p = r["props"]
        out.append({"date": (p.get("Date") or "")[:10], "mode": p.get("Chế độ"), "hours": p.get("Giờ"), "note": p.get("Ghi chú") or ""})
    return sorted(out, key=lambda x: x["date"])


def _d(base, n): return (dt.date.fromisoformat(base) + dt.timedelta(days=n)).isoformat()


def _rand_modes(rng, today, span=(-10, 20), k=(0, 6)):
    days = sorted(rng.sample(range(span[0], span[1]), rng.randint(*k)))
    out = []
    for n in days:
        mode = rng.choice(["Camp", "Rest", "Bình thường", "Camp"])
        out.append({"date": _d(today, n), "mode": mode, "hours": rng.choice([1, 3, 6, 8, 14]) if mode == "Camp" else None,
                    "note": rng.choice(["", "thư viện", "ôn thi"])})
    return out


def generate(tmp):
    rng = random.Random(DOW_SEED)
    rows = []

    def add(fn, inp, st, call, note, after=False):
        db = _set_env(st)
        try: out = call()
        except (PermissionError, ImportError): raise   # chốt an toàn: không được nuốt
        except Exception as e: out = {"raises": type(e).__name__}
        rows.append({"fn": fn, "in": inp, "state_in": st, "now": None, "out": out,
                     "state_out": {"modes": _modes_after(db)} if after else None, "note": note})

    T = "2026-11-18"   # thứ Tư
    base = [{"date": "2026-11-16", "mode": "Camp", "hours": 8, "note": "thư viện"},
            {"date": "2026-11-18", "mode": "Rest", "hours": None, "note": ""},
            {"date": "2026-11-20", "mode": "Camp", "hours": 1, "note": ""},
            {"date": "2026-11-21", "mode": "Camp", "hours": 14, "note": ""},
            {"date": "2026-11-22", "mode": "Bình thường", "hours": None, "note": "đổi lại"},
            {"date": "2026-11-29", "mode": "Camp", "hours": 6, "note": ""}]
    S = {"today": T, "modes": base, "control": True}

    # ---- mode_of: đọc chế độ của một ngày
    mo = [("2026-11-17", "không có dòng = Bình thường"), ("2026-11-16", "Camp 8 giờ"), ("2026-11-18", "Rest"),
          ("2026-11-20", "Camp 1 giờ (biên dưới)"), ("2026-11-21", "Camp 14 giờ (biên trên)"),
          ("2026-11-22", "có dòng Bình thường (đặt lại)"), ("2026-11-29", "Camp 6 giờ"), ("2026-12-31", "ngày xa, không dòng")]
    for day, note in mo:
        add("mode_of", {"day": day}, S, lambda: daymode.mode_of(FakeNotion(), dt.date.fromisoformat(day)), note)
    add("mode_of", {"day": T}, {"today": T, "modes": [], "control": True}, lambda: daymode.mode_of(FakeNotion(), dt.date.fromisoformat(T)),
        "không có dòng nào")
    while sum(1 for r in rows if r["fn"] == "mode_of") < 36:
        st = {"today": T, "modes": _rand_modes(rng, T), "control": True}
        day = _d(T, rng.randrange(-10, 20))
        add("mode_of", {"day": day}, st, lambda: daymode.mode_of(FakeNotion(), dt.date.fromisoformat(day)), "ngẫu nhiên")

    # ---- set_mode: đặt chế độ (kiểm + ghi)
    def sm(day, mode, hours, note, st=None, n=""):
        st = st or {"today": T, "modes": [], "control": True}
        inp = {"day": day, "mode": mode, "hours": hours, "note": n}
        add("set_mode", inp, st, lambda: daymode.set_mode(None, day, mode, hours, n), note, after=True)

    sm(T, "Camp", 1, "Camp 1 giờ (biên dưới)")
    sm(T, "Camp", 6, "Camp 6 giờ")
    sm(T, "Camp", 14, "Camp 14 giờ (biên trên)")
    sm(T, "Camp", 0, "Camp 0 giờ: lỗi")
    sm(T, "Camp", 15, "Camp 15 giờ: lỗi")
    sm(T, "Camp", 0.5, "Camp 0.5 giờ: lỗi (dưới 1)")
    sm(T, "Camp", 14.5, "Camp 14.5 giờ: lỗi (trên 14)")
    sm(T, "Camp", None, "Camp không ghi giờ: mặc định 6 (Control trống giờ)", {"today": T, "modes": [], "control": False})
    sm(T, "Camp", None, "Camp không ghi giờ: mặc định Camp Hours của Control = 6")
    sm(T, "Camp", "", "Camp giờ để trống ('') = không ghi giờ")
    sm(_d(T, -7), "Rest", None, "đặt ngày −7: được")
    sm(_d(T, -8), "Rest", None, "đặt ngày −8: lỗi")
    sm(_d(T, -7), "Camp", 3, "Camp ngày −7: được")
    sm(_d(T, -8), "Camp", 3, "Camp ngày −8: lỗi")
    sm(T, "Rest", 5, "Rest bỏ số giờ")
    sm(T, "Rest", None, "Rest không giờ")
    sm(_d(T, 3), "Rest", 9, "Rest ngày mai kia, bỏ giờ")
    sm(T, "Bình thường", None, "Bình thường, chưa có dòng: không tạo dòng")
    sm(T, "Bình thường", 4, "Bình thường có số giờ: bỏ giờ, không tạo dòng")
    sm("2026-11-16", "Bình thường", None, "Bình thường đè lên Camp đã có: dòng thành Bình thường", S)
    sm("2026-11-18", "Camp", 7, "Camp đè lên Rest đã có", S)
    sm("2026-11-20", "Rest", None, "Rest đè lên Camp 1 giờ", S)
    sm("2026-11-25", "Camp", 2, "ngày chưa có dòng, đã có dòng ngày khác", S, "ôn thi")
    sm(T, "camp", 6, "chế độ viết thường: lỗi")
    sm(T, "Nghỉ", None, "chế độ lạ: lỗi")
    sm(_d(T, -8), "Nghỉ", None, "chế độ lạ + ngày −8: lỗi")
    sm(_d(T, 40), "Camp", 10, "ngày xa phía trước")
    sm(T + "T09:00:00+07:00", "Rest", None, "ngày kèm giờ: cắt 10 ký tự")
    while sum(1 for r in rows if r["fn"] == "set_mode") < 40:
        st = {"today": T, "modes": _rand_modes(rng, T), "control": True}
        mode = rng.choice(["Camp", "Rest", "Bình thường", "Camp", "Camp"])
        hours = rng.choice([None, 1, 2, 6, 9, 14, 0, 15]) if mode == "Camp" else rng.choice([None, 3])
        sm(_d(T, rng.randrange(-9, 15)), mode, hours, "ngẫu nhiên", st)

    # ---- today_view: chế độ hôm nay + dải 14 ngày (từ thứ Hai tuần này)
    def tv(st, note):
        add("today_view", {}, st, lambda: daymode.today_view(None), note)

    tv(S, "thứ Tư, hôm nay Rest, có Camp / Bình thường trong tuần")
    tv({"today": T, "modes": [], "control": True}, "không có dòng nào: cả 14 ngày Bình thường")
    tv({"today": T, "modes": [], "control": False}, "không có Control: giờ Camp mặc định 6")
    tv({"today": "2026-11-16", "modes": base, "control": True}, "thứ Hai, hôm nay Camp 8 giờ")
    tv({"today": "2026-11-22", "modes": base, "control": True}, "Chủ nhật, hôm nay có dòng Bình thường")
    tv({"today": "2026-11-21", "modes": base, "control": True}, "thứ Bảy, hôm nay Camp 14 giờ")
    tv({"today": "2026-11-20", "modes": base, "control": True}, "thứ Sáu, hôm nay Camp 1 giờ")
    tv({"today": "2026-11-29", "modes": base, "control": True}, "Chủ nhật tuần sau: dòng tuần trước không còn trong dải")
    tv({"today": "2026-12-01", "modes": [{"date": "2026-11-30", "mode": "Rest", "hours": None, "note": ""},
                                          {"date": "2026-12-13", "mode": "Camp", "hours": 5, "note": ""},
                                          {"date": "2026-12-14", "mode": "Camp", "hours": 5, "note": ""}], "control": True},
       "biên dải: ngày thứ 14 (CN tuần sau) có, ngày thứ 15 không")
    tv({"today": "2026-12-31", "modes": [{"date": "2027-01-01", "mode": "Camp", "hours": 6, "note": ""}], "control": True},
       "qua năm mới")
    while sum(1 for r in rows if r["fn"] == "today_view") < 36:
        today = _d(T, rng.randrange(-30, 60))
        tv({"today": today, "modes": _rand_modes(rng, today, (-12, 20), (0, 8)), "control": rng.random() < 0.8}, "ngẫu nhiên")

    FakeNotion.db = None
    return rows
