# -*- coding: utf-8 -*-
"""Lớp chặn web điện thoại + hàng chờ lượt đi nằm bên uc-cloud (JavaScript): chạy bộ thử bằng node, và so biChan với phone_dns.blocked từng tên.
Máy không có node / uc-cloud thì bỏ qua."""
import json, shutil, subprocess
from pathlib import Path

import pytest

import phone_dns as D

F = Path(r'D:\Tools\uc-cloud\functions')
skip = pytest.mark.skipif(not (F / 'phonedns.js').exists() or not shutil.which('node'), reason='không có uc-cloud hoặc node')


def _node(*a):
    r = subprocess.run(['node', *a], capture_output=True, text=True, encoding='utf-8', timeout=60, cwd=F)
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


@skip
@pytest.mark.parametrize('name', ['test-phonedns.js', pytest.param('test-walkq.js', marks=pytest.mark.xfail(reason='hỏng sẵn bên uc-cloud, không thuộc bộ khoá')), 'test-nhac.js', 'test-focusq.js', 'test-stopfocus.js'])
def test_bo_thu_tren_may_chu(name):
    _node(str(F / name))


@skip
def test_gio_dem_tren_may_dung_quiet_hours_tung_ngay():
    """Lịch 14 ngày chỉ có nap/focus, đêm do cheDo tự tính -> phải khớp quiet_hours từng ngày, qua cả biên 09/11 và 27/11."""
    import datetime as dt, quiet_hours as Q
    tz = dt.timezone(dt.timedelta(hours=7))
    days = [dt.date(2026, 11, 7) + dt.timedelta(days=k) for k in range(30)]
    moc = [dt.datetime(d.year, d.month, d.day, h, m, tzinfo=tz) for d in days for h, m in ((4, 59), (5, 0), (5, 59), (6, 0), (21, 29), (21, 30), (21, 59), (22, 0))]
    js = "const {cheDo}=require('./phonedns');console.log(JSON.stringify(JSON.parse(process.argv[1]).map(t=>cheDo({days:{}},t)==='night')))"
    out = json.loads(_node('-e', js, json.dumps([int(t.timestamp() * 1000) for t in moc])))
    assert [(t.isoformat(), x) for t, x in zip(moc, out)] == [(t.isoformat(), Q.is_night(t)) for t in moc]


@skip
def test_gop_lich_giu_du_14_ngay():
    js = ("const {gopLich}=require('./phonedns');const days={};for(let i=9;i<23;i++)days['2026-11-'+String(i).padStart(2,'0')]={khung:[]};"
          "const r=gopLich({days:{'2026-11-07':{khung:[]},'2026-11-08':{khung:[]}}},{at:'A',days},'2026-11-09');console.log(JSON.stringify(Object.keys(r.days).sort()))")
    out = json.loads(_node('-e', js))
    assert out[0] == '2026-11-08' and out[-1] == '2026-11-22' and len(out) == 15


@skip
def test_bieu_quyet_giong_het_phone_dns():
    goc = set(D.BLOCK) | set(D.BLOCK_ALL) | set(D.NAP_ALL) | set(D.NIGHT_ALL) | set(D.ZONES)
    them = ['h.facebook.com', 'graph.facebook.com', 'gateway.facebook.com', 'edge-mqtt.facebook.com', 'b-graph.facebook.com', 'chat-e2ee-mini.facebook.com',
            'www.messenger.com', 'edge-chat.messenger.com', 'r3.googlevideo.com', 'i.ytimg.com', 'google.com', 'zalo.me', 'linkedin.com']
    names = sorted(goc | set(them) | {'a.' + n for n in goc})
    modes = ['default', 'nap', 'focus', 'night', 'class']
    js = "const {biChan}=require('./phonedns');const [n,m]=JSON.parse(process.argv[1]);console.log(JSON.stringify(n.map(x=>m.map(y=>biChan(x,y)))))"
    out = json.loads(_node('-e', js, json.dumps([names, modes])))
    for n, row in zip(names, out):
        assert row == [D.blocked(n, m) for m in modes], n
