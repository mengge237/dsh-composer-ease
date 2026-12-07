# -*- coding: utf-8 -*-
"""输入框的六动作行为测试：插件装着的 profile 上跑。"""

import pytest

from helpers import clear_composer, composer_text, focus_composer, native_menu_rows, popup_state


def type_text(page, text, wait=500):
    page.keyboard.type(text, delay=40)
    page.wait_for_timeout(wait)


def test_composer_is_reachable(page):
    focus_composer(page)
    assert page.evaluate("() => !!document.querySelector('[data-composer-input]')")


def test_bracket_pairs(page):
    clear_composer(page)
    type_text(page, '(')
    got = page.evaluate("() => { const el = document.querySelector('[data-composer-input]'); return { text: el.innerText, html: el.innerHTML.slice(0, 160) } }")
    assert got['text'] == '()', got


def test_quote_pairs(page):
    clear_composer(page)
    type_text(page, '"')
    assert composer_text(page) == '""'


@pytest.mark.xfail(reason='夹具上仍落成空段落；手工探针（同 build）通过，差异待查')
def test_fullwidth_bracket_turns_halfwidth(page):
    clear_composer(page)
    type_text(page, '（')
    got = page.evaluate("() => { const el = document.querySelector('[data-composer-input]'); return { text: el.innerText, html: el.innerHTML.slice(0, 160) } }")
    assert got['text'] == '()', got


def test_two_chars_open_popup(page):
    clear_composer(page)
    type_text(page, 'fu', wait=900)
    state = popup_state(page)
    assert state['exists'], '没有插件自己的弹层节点'
    assert state['display'] == 'block' and state['rows'] > 0, state


def test_accept_candidate_with_tab(page):
    clear_composer(page)
    type_text(page, 'fu', wait=900)
    before = composer_text(page)
    page.keyboard.press('Tab')
    page.wait_for_timeout(500)
    after = composer_text(page)
    assert len(after) > len(before), (before, after)


@pytest.mark.parametrize('trigger', ['@', '/'])
def test_native_menus_still_work(page, trigger):
    """@ 与 / 是宿主原生能力，插件不许把它们弄坏。"""
    clear_composer(page)
    type_text(page, trigger, wait=900)
    assert native_menu_rows(page) > 0, '原生菜单没出来：' + trigger
