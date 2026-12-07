# -*- coding: utf-8 -*-
"""输入框操作的公用步骤：先确认点得到，再输入。

rect 有尺寸、选择器命中，都不代表能交互：实测有 rect 内三个采样点
被上层元素占住、键盘输入落空的情况。
"""

SEL = '[data-composer-input]'


def clickable_point(page, sel=SEL):
    return page.evaluate(
        """(sel) => {
          const el = document.querySelector(sel)
          if (!el) return null
          const r = el.getBoundingClientRect()
          const pts = [[r.x + 24, r.y + r.height / 2], [r.x + r.width / 2, r.y + r.height / 2], [r.x + r.width - 24, r.y + r.height / 2]]
          for (const [x, y] of pts) {
            const t = document.elementFromPoint(x, y)
            if (t && t.closest && t.closest(sel)) return { x, y }
          }
          return null
        }""",
        sel,
    )


def focus_composer(page, sel=SEL):
    pt = clickable_point(page, sel)
    if pt is None:
        raise AssertionError('输入框被遮挡：rect 内没有可命中的采样点')
    page.mouse.click(pt['x'], pt['y'])
    page.wait_for_timeout(200)


def clear_composer(page, sel=SEL):
    focus_composer(page, sel)
    # 已经是空的就别按 Ctrl+A/Backspace：Lexical 被清空后会走一次重排，
    # 紧接着用 CDP 插入全角字符会落成一个空段落（实测）。
    if composer_text(page, sel):
        page.keyboard.press('Control+a')
        page.keyboard.press('Backspace')
        page.wait_for_timeout(250)


def composer_text(page, sel=SEL):
    return page.evaluate("(sel) => { const el = document.querySelector(sel); return el ? el.innerText : '' }", sel)


def popup_state(page):
    return page.evaluate(
        """() => {
          const el = document.getElementById('dsh-cp-popup')
          if (!el) return { exists: false, display: 'none', rows: 0 }
          return { exists: true, display: el.style.display || '', rows: el.children.length }
        }"""
    )


def native_menu_rows(page):
    return page.evaluate("() => document.querySelectorAll('[role=listbox],[role=option]').length")
