# -*- coding: utf-8 -*-
"""Sinh bộ ví dụ đối chiếu với bản cũ (phiếu P1.1, đặc tả A2).

Cách chạy (chỉ trong 06:00-21:25 GMT+7, luật 3 của AUTORUN-M1.md):
    python -B gen_vectors.py            # chạy mọi gen_<tệp>.py, mỗi cái một tiến trình
    python -B gen_vectors.py wallet nap # chỉ vài tệp

Mỗi luật một module `gen_<tệp>.py` cạnh file này, có:
    def generate(tmp: pathlib.Path) -> list[dict]
trả về danh sách dòng {"fn","in","state_in","now","out","state_out","note"}.
Kết quả ghi ra `core/vectors/<tệp>.jsonl` (sort_keys, LF) nên chạy hai lần phải ra
tệp giống hệt. Riêng `tree` do `gen_tree.mjs` (Node) sinh, file này chỉ gọi.

AN TOÀN (A2, bắt buộc) - áp trong tiến trình con bằng audit hook, không gỡ được:
  - cấm mọi truy cập `school/` của bản cũ (đọc lẫn ghi);
  - cấm ghi / xoá / đổi tên / tạo thư mục ở bất kỳ đâu trong bản cũ;
  - cấm mạng (socket), cấm tiến trình con (adb...), cấm import các module nguy hiểm;
  - không sinh __pycache__ trong bản cũ (sys.dont_write_bytecode + python -B).
Giới hạn: hook chỉ chặn những gì Python báo qua audit event; không thay cho việc
tự đọc mã bản cũ trước khi gọi. Module gen_* vẫn phải tự trỏ FILE/CHOICE/WAKE/OUT...
vào `tmp` và gán `wallet._signal = lambda *a, **k: None` trước khi gọi hàm ví.
"""
import sys

sys.dont_write_bytecode = True

import hashlib
import importlib
import json
import os
import shutil
import subprocess
from pathlib import Path

OLD = Path(r"D:\Tools\university-copilot")
TOOLS = Path(__file__).resolve().parent
VECTORS = TOOLS.parent
TMP_ROOT = VECTORS.parent.parent / ".tmp" / "vec"  # D:\Tools\uc\.tmp\vec (ngoài git)
KEYS = ("fn", "in", "state_in", "now", "out", "state_out", "note")
FORBIDDEN = {"copilot_app", "school_fetch", "phone_lock", "mssv_store"}
MIN_PER_FN = 30

_OLD = os.path.normcase(str(OLD))
_SCHOOL = os.path.normcase(str(OLD / "school"))
_WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND


def _norm(p):
    try:
        return os.path.normcase(os.path.abspath(os.fsdecode(p)))
    except Exception:
        return ""


def _under(p, root):
    return p == root or p.startswith(root + os.sep)


def _guard(event, args):
    if event == "open":
        path, mode, flags = (list(args) + [None, None, None])[:3]
        if isinstance(path, int):
            return
        p = _norm(path)
        if _under(p, _SCHOOL):
            raise PermissionError("gen_vectors: cấm đụng school/ của bản cũ: " + p)
        if _under(p, _OLD):
            w = (isinstance(mode, str) and any(c in mode for c in "wax+")) or (
                isinstance(flags, int) and flags & _WRITE_FLAGS
            )
            if w:
                raise PermissionError("gen_vectors: cấm ghi vào bản cũ: " + p)
    elif event in ("os.remove", "os.rename", "os.mkdir", "os.rmdir", "os.truncate",
                   "os.chmod", "os.utime", "os.link", "os.symlink", "shutil.copyfile",
                   "shutil.move", "shutil.rmtree", "os.listdir", "os.scandir"):
        for a in args[:2]:
            if isinstance(a, (str, bytes, os.PathLike)):
                p = _norm(a)
                if _under(p, _SCHOOL):
                    raise PermissionError("gen_vectors: cấm đụng school/: " + p)
                if _under(p, _OLD) and event not in ("os.listdir", "os.scandir"):
                    raise PermissionError("gen_vectors: cấm sửa bản cũ: " + p)
    elif event.startswith("socket.") and event not in ("socket.__new__",):
        raise PermissionError("gen_vectors: cấm mạng (" + event + ")")
    elif event in ("subprocess.Popen", "os.system", "os.exec", "os.spawn",
                   "os.startfile", "os.posix_spawn"):
        raise PermissionError("gen_vectors: cấm tiến trình con (" + event + ")")
    elif event == "import":
        name = str(args[0]).split(".")[0]
        if name in FORBIDDEN:
            raise ImportError("gen_vectors: cấm import " + name)


def _write(stem, rows):
    per_fn = {}
    lines = []
    for i, r in enumerate(rows):
        if not isinstance(r, dict) or "fn" not in r:
            raise SystemExit(f"{stem}: dòng {i} thiếu 'fn'")
        row = {k: r.get(k) for k in KEYS}
        per_fn[row["fn"]] = per_fn.get(row["fn"], 0) + 1
        lines.append(json.dumps(row, ensure_ascii=False, sort_keys=True, allow_nan=False))
    data = ("\n".join(lines) + "\n").encode("utf-8")
    (VECTORS / f"{stem}.jsonl").write_bytes(data)
    thin = {f: n for f, n in sorted(per_fn.items()) if n < MIN_PER_FN}
    print(f"{stem}.jsonl sha256={hashlib.sha256(data).hexdigest()} rows={len(rows)} fns={len(per_fn)}"
          + (f" DUOI_{MIN_PER_FN}={thin}" if thin else ""))


def _one(stem):
    """Tiến trình con: bật chốt an toàn rồi mới đụng tới bản cũ."""
    tmp = TMP_ROOT / stem
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True, exist_ok=True)
    os.environ["TMP"] = os.environ["TEMP"] = str(tmp)  # ổ C chỉ cho hệ điều hành
    sys.addaudithook(_guard)
    sys.path.insert(0, str(OLD))
    sys.path.insert(0, str(TOOLS))
    mod = importlib.import_module(f"gen_{stem}")
    rows = mod.generate(tmp)
    _write(stem, rows)


def main(argv):
    if len(argv) == 2 and argv[0] == "--one":
        return _one(argv[1])
    stems = argv or sorted(p.stem[4:] for p in TOOLS.glob("gen_*.py") if p.stem != "gen_vectors")
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONHASHSEED="0", PYTHONUTF8="1")
    bad = []
    for stem in stems:
        if stem == "tree":
            continue
        rc = subprocess.run([sys.executable, "-B", str(Path(__file__).resolve()), "--one", stem],
                            env=env, cwd=str(TOOLS)).returncode
        if rc:
            bad.append(stem)
            print(f"{stem}: LỖI (mã {rc})")
    tree = TOOLS / "gen_tree.mjs"
    if tree.exists() and (not argv or "tree" in argv):
        # gen_tree.mjs tự ghi core/vectors/tree.jsonl và in dòng sha256 cùng dạng.
        rc = subprocess.run(["node", str(tree)], cwd=str(TOOLS)).returncode
        if rc:
            bad.append("tree")
            print(f"tree: LỖI (mã {rc})")
    if bad:
        raise SystemExit("hỏng: " + ", ".join(bad))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1:])
