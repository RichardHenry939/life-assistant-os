# -*- coding: utf-8 -*-
"""(chủ 07/11) Giải trí chỉ pause phiên; ngày tập trung; lệnh uc_stopfocus. MSSV trong test là giá trị giả, không đọc kho thật."""
import datetime as dt, json

import pytest

import exam_focus as E
import focus_day as D
import focus_rules as F
import phone_lock as P
import wallet as W

m = lambda k: dt.timedelta(minutes=k)
at = lambda h, mi=0, day=7: dt.datetime(2026, 11, day, h, mi, tzinfo=W.TZ)
SUBJ = 'Ôn thi: Giải tích I (08/11)'


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(W, 'FILE', tmp_path / 'wallet.json')
    sigf, cfg = tmp_path / 'sig.json', tmp_path / 'cfg.json'
    cfg.write_text(json.dumps({'path': str(sigf)}), encoding='utf-8')
    monkeypatch.setattr(W, 'SIGNAL_CFG', cfg)
    monkeypatch.setattr(F, 'EXAM_OFF', tmp_path / 'off.json')
    monkeypatch.setattr(D, 'FILE', tmp_path / 'fd.json')
    monkeypatch.setattr(D, 'STOP_LOG', tmp_path / 'stop.log')
    monkeypatch.setattr(D, 'STOP_DONE', tmp_path / 'stop_done.json')
    monkeypatch.setattr(D, 'XK', tmp_path / 'xk.json')
    color = {'v': ('white', '')}
    monkeypatch.setattr(F, 'color_now', lambda post, now: color['v'])
    busy = {'v': []}
    monkeypatch.setattr(D, 'busy', lambda post, today, now=None: busy['v'])
    monkeypatch.setattr(E, 'subject', lambda today, evs=None: SUBJ if today in ('2026-11-06', '2026-11-07') else None)
    monkeypatch.setattr(E, 'exam_today', lambda today, evs=None: today == '2026-11-08')
    sent = []
    class X: pass
    x = X(); x.color, x.busy, x.sent, x.notify = color, busy, sent, (lambda t, b: sent.append(t))
    x.sig = lambda: json.loads(sigf.read_text(encoding='utf-8'))
    return x


def rich(bal=100):
    st = W.empty(); W._add(st, 'focus', bal, at(6)); return st


# ---------- A. giải trí chỉ pause ----------

def test_giai_tri_giu_phien_go_chan_het_giai_tri_tu_tiep(env):
    st = rich(); W.start_focus(st, 100, 'x', at(8))
    W.start_fun(st, at(8, 10))
    assert st['active']['type'] == 'fun' and st['held']['type'] == 'focus' and st['sessions'] == []
    assert env.sig()['focus'] is False
    W.end_fun(st, at(8, 20))
    a = st['active']
    assert a['type'] == 'focus' and st['held'] is None and not a['paused_at'] and env.sig()['focus'] is True
    assert W.progress(st, at(8, 20))['elapsed_s'] == 600   # 10 phút giải trí không tính vào tập trung
    assert W.balance(st) == 90


def test_het_tran_20_phut_tu_tiep_phien(env):
    st = rich(); W.start_focus(st, 100, 'x', at(8)); W.start_fun(st, at(8, 10))
    v = W.view(st, at(8, 31))
    assert v['active']['type'] == 'focus' and not v['active']['paused'] and W.balance(st) == 80


def test_fun_gate_chan_thi_phien_khong_bi_dung(env):
    st = rich(); W.start_fun(st, at(7)); W.end_fun(st, at(7, 20))
    W.start_focus(st, 100, 'x', at(8))
    with pytest.raises(ValueError): W.start_fun(st, at(8, 10))
    assert st['active']['type'] == 'focus' and not st['active']['paused_at'] and st['held'] is None


def test_vi_rong_thi_phien_khong_bi_dung(env):
    st = W.empty(); W.start_focus(st, 100, 'x', at(8))
    with pytest.raises(ValueError): W.start_fun(st, at(8, 10))
    assert st['held'] is None and st['active']['type'] == 'focus'


def test_ban_tu_dung_roi_giai_tri_het_giai_tri_van_giu_dung_va_chan(env):
    st = rich(); W.start_focus(st, 100, 'x', at(8)); W.pause(st, at(8, 5))
    W.start_fun(st, at(8, 10)); assert env.sig()['focus'] is False
    W.end_fun(st, at(8, 20))
    assert W.by_user(st['active']) and env.sig()['focus'] is True


def test_giai_tri_khong_to_xanh_dong_ho_va_van_tinh_phut_cu(env):
    st = rich(); W.start_focus(st, 100, 'x', at(8)); W.start_fun(st, at(8, 10))
    sp = W.spans_today(st, at(8, 15))
    assert sp == [[W._iso(at(8)), W._iso(at(8, 10))]]
    assert W.focus_by_day(st, at(8, 15))['2026-11-07'] == 10


def test_khoa_dien_thoai_mo_luc_giai_tri_khoa_lai_khi_het(env, monkeypatch):
    st = rich(); W.start_focus(st, 100, 'x', at(8)); W.start_fun(st, at(8, 10)); W.save(st)
    assert P._focus_on() is False
    now = dt.datetime.now(W.TZ)
    st = W.load(); st['active']['start'] = W._iso(now - m(1)); st['held']['start'] = W._iso(now - m(10)); st['held']['paused_at'] = W._iso(now - m(1))
    W.end_fun(st, now); W.save(st)
    assert P._focus_on() is True


def test_auto_khong_bat_phien_moi_trong_luc_giai_tri(env):
    st = rich(); W.start_focus(st, 100, 'x', at(8)); W.start_fun(st, at(8, 10)); W.save(st)
    assert F.tick(None, env.notify, at(8, 11)) is None
    st = W.load(); assert st['active']['type'] == 'fun' and st['held']['subject'] == 'x'
    assert not D.load()   # cũng không kích hoạt ngày tập trung lúc đang giải trí


def test_gio_ngu_chot_phien_dang_giu_khong_treo_giai_tri_van_chay(env):
    st = rich(); W.start_focus(st, 100, 'x', at(12, 30)); W.start_fun(st, at(12, 55)); W.save(st)
    env.color['v'] = ('yellow', 'giờ ngủ trưa (13:00–15:00)')
    assert F.tick(None, env.notify, at(13))[0] == 'held_end'
    st = W.load()
    assert st['held'] is None and st['active']['type'] == 'fun' and st['sessions'][0]['cut'] == 'giờ ngủ'
    assert st['sessions'][0]['focus_min'] == 25 and st['sessions'][0]['pauses']   # khoảng giải trí không tô xanh


def test_day_cut_chot_phien_dang_giu_luc_0h(env):
    st = rich(); W.start_focus(st, 100, 'x', at(23, 30)); W.start_fun(st, at(23, 50))
    W.view(st, dt.datetime(2026, 11, 8, 0, 5, tzinfo=W.TZ))
    assert st['active'] is None and st['held'] is None and st['sessions'][0]['end'] == W._iso(dt.datetime(2026, 11, 8, 0, 0, tzinfo=W.TZ))


def test_giai_tri_cat_0h_khi_phien_giu_cung_ngay(env):
    st = rich(); W.start_focus(st, 100, 'x', at(23, 30)); W.start_fun(st, at(23, 45))
    W.view(st, at(23, 50))
    assert st['active']['type'] == 'fun' and st['held']   # chưa qua ngày thì không đụng


def test_file_co_phien_giu_khong_giai_tri_tu_ve(env):
    st = rich(); W.start_focus(st, 100, 'x', at(8)); W.start_fun(st, at(8, 10)); st['active'] = None
    W.view(st, at(8, 12))
    assert st['active']['type'] == 'focus' and st['held'] is None


def test_khung_do_lay_giai_tri_phien_giu_dung_theo_do_het_do_tu_tiep(env):
    st = rich(); W.start_focus(st, 100, 'x', at(17)); W.start_fun(st, at(17, 5)); W.save(st)
    env.color['v'] = ('red', 'giờ thể dục')
    assert F.tick(None, env.notify, at(17, 10))[0] == 'fun_end'
    a = W.load()['active']
    assert a['type'] == 'focus' and a['paused_at'] and a['auto'] == 'red' and env.sig()['focus'] is False
    env.color['v'] = ('white', '')
    assert F.tick(None, env.notify, at(17, 40)) == ('resume', 'red')


# ---------- A. lỗi "bấm Tạm dừng một lúc thì điện thoại tự mở" ----------

def test_ban_tu_dung_khoa_giu_qua_nhieu_luot_va_tin_hieu_con_han(env):
    st = W.empty(); W.start_focus(st, 50, 'x', at(9)); W.pause(st, at(9, 5)); W.save(st)
    for k in (10, 30, 120, 400):
        t = at(9) + m(k)
        F.tick(None, env.notify, t)
        assert W.by_user(W.load()['active']) and W._t(env.sig()['until']) > t and env.sig()['focus'] is True
    assert P._focus_on() is True


def test_het_khung_do_ve_lai_ban_tu_dung_khong_tu_tiep_khong_mo(env):
    st = W.empty(); W.start_focus(st, 50, 'x', at(17)); W.pause(st, at(17, 5)); W.save(st)
    env.color['v'] = ('red', 'giờ thể dục')
    F.tick(None, env.notify, at(17, 10))
    assert P._focus_on() is False   # đỏ: gỡ hết chặn (luật chủ chốt 03/11)
    env.color['v'] = ('white', '')
    assert F.tick(None, env.notify, at(17, 40)) == ('hold', 'red')
    assert W.by_user(W.load()['active']) and env.sig()['focus'] is True and P._focus_on() is True


def test_dns_dien_thoai_chan_app_youtube_luc_tap_trung_khong_can_adb():
    import phone_dns as Q
    assert Q.blocked('rr1---sn-x.googlevideo.com', 'focus') and Q.blocked('youtubei.googleapis.com', 'focus')
    assert not Q.blocked('rr1---sn-x.googlevideo.com', 'default')   # quãng nghỉ / giải trí vẫn mở
    assert not Q.blocked('edge-mqtt.facebook.com', 'focus')         # Messenger vẫn chừa ban ngày


def test_tiep_tuc_dung_quang_nghi_khong_chan(env):
    st = W.empty(); W.start_focus(st, 55, 'x', at(8)); W.pause(st, at(8, 26)); W.resume(st, at(8, 27))
    assert env.sig()['focus'] is False


# ---------- B. lịch ----------

def test_lich_khong_cat():
    assert D.subtract(D.STUDY, []) == [['07:30', '11:30'], ['14:30', '17:30'], ['20:00', '21:30']]


def test_lich_cat_theo_gio_an_ngu_hoc():
    cuts = [['06:30', '08:00'], ['13:00', '15:00'], ['09:00', '10:00'], ['19:00', '20:00'], ['17:00', '17:20']]
    assert D.subtract(D.STUDY, cuts) == [['08:00', '09:00'], ['10:00', '11:30'], ['15:00', '17:00'], ['17:20', '17:30'], ['20:00', '21:30']]
    assert D.subtract(D.FUN, cuts) == [['17:30', '19:00'], ['21:30', '22:00']]


def test_lich_khong_co_hoc_dem_va_khoi_co_nghi():
    assert all(b <= '21:30' for _, b in D.STUDY) and all(b <= '22:00' for _, b in D.FUN)
    kinds = W.plan(240)
    assert ('break', 5) in kinds and max(v for k, v in kinds if k == 'focus') == 25


def test_d1_tu_kich_hoat_ke_ca_co_lich_va_mo_phien_trong_khung(env):
    env.busy['v'] = [['09:00', '10:00']]
    r = F.tick(None, env.notify, at(8))
    assert r == ('auto_start', SUBJ) and D.load()['source'] == 'auto' and D.load()['study'][0] == ['07:30', '09:00']
    a = W.load()['active']
    assert a['day'] == '2026-11-07' and a['total'] == 60 and a['type'] == 'focus'
    assert 'UC · đã bật Ngày tập trung' in env.sent
    assert F.tick(None, env.notify, at(8, 1)) is None   # không bật chồng


def test_d1_ngoai_khung_chi_kich_hoat_khong_mo_phien(env):
    assert F.tick(None, env.notify, at(12, 30)) is None
    assert D.load()['date'] == '2026-11-07' and W.load().get('active') is None


def test_d0_08_11_khong_tu_bat_va_ngay_thuong_khong_tu_bat(env):
    for day in (8, 9):
        assert F.tick(None, env.notify, at(8, 0, day)) is None
        assert not D.load() and W.load().get('active') is None


def test_d0_du_la_d1_cua_mon_khac_cung_khong_bat(env, monkeypatch):
    monkeypatch.setattr(E, 'subject', lambda today, evs=None: SUBJ)
    assert F.tick(None, env.notify, at(8, 0, 8)) is None and not D.load()


def test_d0_du_lieu_that_cua_exam_focus():
    import importlib
    mod = importlib.reload(E)
    evs = [{'start': '2026-11-08T08:10:00+07:00', 'notes': 'MI1111 · GK', 'title': 'Thi GK: Giải tích I'}]
    assert mod.subject('2026-11-08', evs) is None and mod.exam_today('2026-11-08', evs) is True
    assert mod.subject('2026-11-07', evs) and mod.exam_today('2026-11-07', evs) is False


def test_tat_tu_bat_bang_file_off(env):
    F.EXAM_OFF.write_text(json.dumps({'date': '2026-11-07'}), encoding='utf-8')
    assert F.tick(None, env.notify, at(8)) is None and not D.load()


def test_ngoai_gio_khong_tu_bat(env):
    assert F.tick(None, env.notify, at(5, 59)) is None and F.tick(None, env.notify, at(22)) is None and not D.load()


@pytest.mark.parametrize('c', ['blue', 'purple', 'red', 'yellow'])
def test_mau_khac_trang_thi_khong_mo_phien(env, c):
    env.color['v'] = (c, 'x')
    assert F.tick(None, env.notify, at(8)) is None and W.load().get('active') is None


def test_het_khung_chot_phien_roi_khung_sau_tu_mo(env):
    F.tick(None, env.notify, at(11))              # phiên 30 phút tới 11:30
    assert W.load()['active']['total'] == 30
    F.tick(None, env.notify, at(11, 30))
    st = W.load(); assert st['active'] is None and len(st['sessions']) == 1
    assert F.tick(None, env.notify, at(12, 30)) is None
    assert F.tick(None, env.notify, at(14, 31))[0] == 'auto_start' and W.load()['active']['total'] == 179


def test_lich_doi_cat_ngang_thi_chot(env):
    F.tick(None, env.notify, at(8))
    env.busy['v'] = [['09:00', '10:00']]
    F.tick(None, env.notify, at(9, 1))
    st = W.load()
    assert st['active'] is None and st['sessions'][0]['cut'] == 'hết khung ngày tập trung' and st['sessions'][0]['day'] == '2026-11-07'
    assert W.balance(st) == 10   # 2 khối đã trọn trước 9:01


def test_phut_tinh_vi_va_dong_ho_nhu_thuong(env):
    F.tick(None, env.notify, at(8))
    st = W.load(); W.view(st, at(8, 26))
    assert W.balance(st) == 5 and W.spans_today(st, at(8, 26))[0][0] == W._iso(at(8))


def test_ngay_tap_trung_giai_tri_giu_phien_het_khung_thi_chot_phien_giu(env):
    F.tick(None, env.notify, at(11))
    st = W.load(); W._add(st, 'focus', 30, at(11, 1)); W.start_fun(st, at(11, 20)); W.save(st)
    F.tick(None, env.notify, at(11, 30))
    st = W.load()
    assert st['held'] is None and st['active']['type'] == 'fun' and st['sessions'][-1]['cut'] == 'hết khung ngày tập trung'


def test_view_khac_ngay_la_tat(env):
    D.activate(None, at(8), 'auto', SUBJ)
    assert D.view(at(8))['on'] and D.view(at(8, 0, 8))['on'] is False


# ---------- B. bấm tay ----------

@pytest.fixture
def free(env, monkeypatch):
    import mssv_store, nap
    monkeypatch.setattr(mssv_store, 'load', lambda: '20999999')   # giá trị giả
    monkeypatch.setattr(nap, 'events', lambda post: [])
    return env


NOW = at(9, 0, 10)   # 10/11: không thi
OK_DATE = '10/11/26'


def test_bam_tay_du_dieu_kien(free):
    r = D.manual_start(None, OK_DATE, '20999999', '20999999', NOW)
    assert r['ok'] and D.load()['source'] == 'manual'


@pytest.mark.parametrize('d, m1, m2', [
    ('10/11/2026', '20999999', '20999999'), ('11/11/26', '20999999', '20999999'), ('', '20999999', '20999999'),
    (OK_DATE, '20999998', '20999998'), (OK_DATE, '20999999', '20999998'), (OK_DATE, '', ''),
])
def test_bam_tay_sai_xac_nhan(free, d, m1, m2):
    assert D.manual_start(None, d, m1, m2, NOW)['ok'] is False and not D.load()


def test_loi_khong_lo_mssv(free):
    r = D.manual_start(None, OK_DATE, '1', '1', NOW)
    assert '20999999' not in json.dumps(r, ensure_ascii=False)


def test_chua_luu_mssv(free, monkeypatch):
    import mssv_store
    monkeypatch.setattr(mssv_store, 'load', lambda: None)
    assert D.manual_start(None, OK_DATE, '20999999', '20999999', NOW)['ok'] is False


@pytest.mark.parametrize('ev', [
    {'kind': 'Class', 'title': 'IT1108', 'start': '2026-11-10T08:00:00+07:00', 'end': '2026-11-10T10:00:00+07:00'},
    {'kind': 'Class', 'title': 'MIL1210', 'start': '2026-11-10T13:00:00+07:00', 'end': '2026-11-10T15:00:00+07:00'},
    {'kind': 'Exam', 'title': 'Thi', 'start': '2026-11-10T14:00:00+07:00', 'end': '2026-11-10T15:00:00+07:00'},
])
def test_khong_bam_duoc_khi_co_lich(free, monkeypatch, ev):
    import nap
    monkeypatch.setattr(nap, 'events', lambda post: [ev])
    ok, why = D.eligible(None, NOW)
    assert ok is False and why
    assert D.manual_start(None, OK_DATE, '20999999', '20999999', NOW)['ok'] is False


def test_buoi_nghi_khong_tinh_la_co_lich(free, monkeypatch):
    import nap
    monkeypatch.setattr(nap, 'events', lambda post: [{'kind': 'Class', 'title': 'IT1108 NGHỈ', 'start': '2026-11-10T08:00:00+07:00', 'end': '2026-11-10T10:00:00+07:00'}])
    assert D.eligible(None, NOW)[0] is True


def test_khong_bam_duoc_khi_co_ngoai_khoa_da_dang_ky(free):
    D.XK.write_text(json.dumps({'items': [{'loai': 'Đã đăng ký', 'name': 'Hội thao', 'start': '2026-11-10T08:00:00+07:00', 'end': '2026-11-10T09:00:00+07:00'}]}), encoding='utf-8')
    assert D.eligible(None, NOW)[0] is False


def test_ngoai_khoa_nhieu_ngay_bat_dau_truoc_khong_chan(free):
    D.XK.write_text(json.dumps({'items': [{'loai': 'Đã đăng ký', 'name': 'Dài', 'start': '2026-09-28T00:00:00+07:00', 'end': '2026-11-30T00:00:00+07:00'}]}), encoding='utf-8')
    assert D.eligible(None, NOW)[0] is True


def test_doc_lich_loi_thi_khong_cho_bam(free, monkeypatch):
    import nap
    def boom(post): raise RuntimeError('x')
    monkeypatch.setattr(nap, 'events', boom)
    assert D.eligible(None, NOW)[0] is False


def test_khong_bam_ngoai_gio_va_het_khung(free):
    assert D.eligible(None, at(5, 0, 10))[0] is False
    assert D.eligible(None, at(21, 40, 10))[0] is False


def test_khong_bam_lai_khi_dang_bat_hoac_da_dung(free):
    assert D.manual_start(None, OK_DATE, '20999999', '20999999', NOW)['ok']
    assert D.eligible(None, NOW)[0] is False
    d = D.load(); d['off'] = {'at': 'x'}; D.save(d)
    assert D.eligible(None, NOW)[1].startswith('Hôm nay ngày tập trung đã dừng')


# ---------- C. lệnh dừng về máy ----------

def cmd(i='c1', t=None, loai='benh', ngay='2026-11-07'):
    return {'id': i, 'at': (t or at(9)).isoformat(), 'loai': loai, 'ly_do': 'sốt 39 độ', 'ngay': ngay}


def test_dung_phien_thuong_chot_khoi_go_chan_ghi_nhat_ky(env):
    st = W.empty(); W.start_focus(st, 100, 'x', at(8)); W.save(st)
    r = D.apply_stop(cmd(), at(9))
    st = W.load()
    assert r['ok'] and st['active'] is None and st['sessions'][0]['blocks'] == 2 and W.balance(st) == 10
    assert env.sig()['focus'] is False and st['sessions'][0]['cut'] == 'uc_stopfocus: benh'
    assert json.loads(D.STOP_LOG.read_text(encoding='utf-8').splitlines()[-1])['id'] == 'c1'


def test_dung_ngay_tap_trung_tat_phan_con_lai(env):
    F.tick(None, env.notify, at(8))
    r = D.apply_stop(cmd(), at(9))
    assert r['tat_ngay'] and D.view(at(9))['on'] is False and D.view(at(9))['off']['loai'] == 'benh'
    assert F.tick(None, env.notify, at(14, 40)) is None and W.load()['active'] is None   # không tự mở lại khung sau


def test_lenh_chi_chay_mot_lan(env):
    st = W.empty(); W.start_focus(st, 100, 'x', at(8)); W.save(st)
    D.apply_stop(cmd(), at(9))
    st = W.load(); W.start_focus(st, 100, 'y', at(9, 1)); W.save(st)
    assert D.apply_stop(cmd(), at(9, 11))['bo_qua'] and W.load()['active']['subject'] == 'y'


def test_lenh_cu_khong_dung_phien_mo_sau_do(env):
    st = W.empty(); W.start_focus(st, 100, 'y', at(10)); W.save(st)
    D.apply_stop(cmd(t=at(9)), at(10, 5))
    assert W.load()['active']['subject'] == 'y'


def test_dung_khi_dang_giu_phien_trong_giai_tri(env):
    st = rich(); W.start_focus(st, 100, 'x', at(8)); W.start_fun(st, at(8, 30)); W.save(st)
    D.apply_stop(cmd(), at(8, 40))
    st = W.load(); assert st['held'] is None and st['active']['type'] == 'fun'
    W.end_fun(st, at(8, 45)); assert st['active'] is None


def test_lenh_truoc_khi_tu_bat_khong_de_tu_bat_lai(env):
    D.apply_stop(cmd(t=at(6, 40)), at(6, 45))
    assert F.tick(None, env.notify, at(8)) is None and D.view(at(8))['on'] is False


def test_lenh_thieu_truong_bi_tu_choi(env):
    assert D.apply_stop({'id': ''}, at(9))['ok'] is False
