# -*- coding: utf-8 -*-
"""把 on/off 两次探测结果并成一张对照表。"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
RES = HERE / 'results'


def load(name):
    f = RES / (name + '.json')
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}


def cell(row):
    if not row:
        return '-'
    text = (row.get('text') or '').replace(chr(10), '\\n')
    popup = row.get('plugin_popup') or {}
    menu = row.get('native_menu_rows') or 0
    bits = ['text=' + repr(text) if text else '(空)']
    if popup.get('display') == 'block':
        bits.append('插件弹层 %d 行' % popup.get('rows', 0))
    if menu:
        bits.append('原生菜单 %d 行' % menu)
    return ' / '.join(bits)


def main():
    on, off = load('on'), load('off')
    print('| 输入 | 摘掉插件 | 装着插件 |')
    print('|---|---|---|')
    for a in ['(', '\"', '（', 'fun', '@', '/']:
        print('| %s | %s | %s |' % (a, cell(off.get(a)), cell(on.get(a))))


if __name__ == '__main__':
    main()
