# -*- coding: utf-8 -*-
"""六动作探测：结果落成 JSON，供「装插件 / 摘插件」两次运行做对照。

跑法：
    DSH_PLUGIN=on  python -m pytest test_probe.py -q
    python tools/toggle_plugin.py off   # 摘插件并重启宿主
    DSH_PLUGIN=off python -m pytest test_probe.py -q
    python tools/toggle_plugin.py on    # 恢复并重启宿主
    python compare.py
"""

import json
import os
from pathlib import Path

import pytest

from helpers import clear_composer, composer_text, native_menu_rows, popup_state

HERE = Path(__file__).resolve().parent
STATE = os.environ.get('DSH_PLUGIN', 'unknown')
OUT = HERE / 'results' / (STATE + '.json')


def ime_insert(page, text):
    cdp = page.context.new_cdp_session(page)
    cdp.send('Input.insertText', {'text': text})
    page.wait_for_timeout(500)


def observe(page, action):
    clear_composer(page)
    if action == '(' or action == '"':
        page.keyboard.type(action, delay=40)
        page.wait_for_timeout(500)
    elif action == '（':
        ime_insert(page, action)
    else:
        page.keyboard.type(action, delay=60)
        page.wait_for_timeout(1000)
    return {
        'action': action,
        'text': composer_text(page),
        'plugin_popup': popup_state(page),
        'native_menu_rows': native_menu_rows(page),
    }


@pytest.mark.parametrize('action', ['(', '"', '（', 'fun', '@', '/'])
def test_probe(page, action):
    row = observe(page, action)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    data = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {}
    data[action] = row
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
