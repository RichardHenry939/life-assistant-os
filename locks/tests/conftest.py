# -*- coding: utf-8 -*-
# Trỏ bộ khoá vào thư mục tạm TRƯỚC khi import: test không được đọc / ghi data/locks thật, không gọi adb thật.
import os, sys, tempfile
from pathlib import Path

GOC = Path(__file__).resolve().parents[2]
_tmp = GOC / '.tmp' / 'test-locks'; _tmp.mkdir(parents=True, exist_ok=True)
os.environ['UC_LOCKS_DIR'] = tempfile.mkdtemp(prefix='locks-', dir=_tmp)
os.environ['UC_LOCKS_ADB'] = str(_tmp / 'khong-co-adb.exe')
sys.path.insert(0, str(GOC / 'locks'))
os.environ['UC_SETTINGS_DIR'] = tempfile.mkdtemp(prefix='settings-', dir=_tmp)   # không đọc Cài đặt thật của chủ
