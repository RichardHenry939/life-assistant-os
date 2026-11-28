# -*- coding: utf-8 -*-
"""Thay alerts.py của UC cũ, chỉ phần bộ khoá gọi (notify). Đi tắt: ghi vào tệp nhật ký, chưa đẩy lên điện thoại;
khi UC mới có kênh thông báo thì nối notify vào đó."""
import datetime as dt, json
import ket_noi


def notify(title, body='', level=None):
    try:
        f = ket_noi.rieng('thong-bao.log'); f.parent.mkdir(parents=True, exist_ok=True)
        with f.open('a', encoding='utf-8') as o:
            o.write(json.dumps({'at': dt.datetime.now(ket_noi.TZ).isoformat(timespec='seconds'), 'title': title, 'body': body, 'level': level}, ensure_ascii=False) + '\n')
    except Exception: pass
