# -*- coding: utf-8 -*-
"""(chủ 07/11) Luật uc_stopfocus nằm ở máy chủ connector (uc-cloud, JavaScript): chạy bộ thử của nó bằng node. Máy không có node thì bỏ qua."""
import shutil, subprocess
from pathlib import Path

import pytest

F = Path(__file__).resolve().parent.parent / 'uc_mcp' / 'cloud' / 'functions' / 'test-stopfocus.js'


@pytest.mark.skipif(not F.exists() or not shutil.which('node'), reason='không có node')
def test_luat_stopfocus_tren_may_chu():
    r = subprocess.run(['node', str(F)], capture_output=True, text=True, encoding='utf-8', timeout=60, cwd=F.parent)
    assert r.returncode == 0, r.stdout + r.stderr
