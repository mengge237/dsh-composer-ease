// ── 模块：全角引号的成对（唯一写入者）──────────────────
// 之前 keydown / beforeinput / onInput 三条路都在插字符，互相抢位，多行后会拼成 `”“`。
// 现在只留这一条：宿主落字之后，按实时 Selection 判断，最多插一次闭符，插完只校验一次。

    function liveCharBeforeCaret(ed) {
      if (isText(ed)) { try { var vp = ed.selectionStart; return vp > 0 ? String(ed.value.charAt(vp - 1)) : '' } catch (e0) { return '' } }
      try {
        var sel = window.getSelection()
        if (!sel || !sel.rangeCount) return ''
        var r = sel.getRangeAt(0)
        if (!r.collapsed) return ''
        var n = r.startContainer, o = r.startOffset
        if (n && n.nodeType === 3 && o > 0) return String(n.nodeValue.charAt(o - 1))
      } catch (e1) {}
      return ''
    }

    function liveCharAfterCaret(ed) {
      if (isText(ed)) { try { return String(ed.value.charAt(ed.selectionStart)) } catch (e0) { return '' } }
      try {
        var sel = window.getSelection()
        if (!sel || !sel.rangeCount) return ''
        var r = sel.getRangeAt(0)
        if (!r.collapsed) return ''
        var n = r.startContainer, o = r.startOffset
        if (n && n.nodeType === 3) return String(n.nodeValue.charAt(o))
      } catch (e1) {}
      return ''
    }

 /** 宿主刚落下一个全角开符时补闭符：判据全取实时字符，插一次就收手。 */
    function pairQuoteAfterHost(ed, open) {
      var close = PAIRS[open]
      if (!close) return false
      if (typeof quoteMode === 'function' && quoteMode() !== 'auto') return false
      var ladder = [0, 16, 48, 96, 160, 240]
      var k = 0
      var stepQ = function () {
        try {
          if (liveCharBeforeCaret(ed) === open && liveCharAfterCaret(ed) !== close) {
            suppressInput++
            try {
              var done = false
              try { done = document.execCommand && document.execCommand('insertText', false, close) } catch (e2) { done = false }
              if (!done) insertText(ed, close)
            } finally { suppressInput-- }
            return
          }
        } catch (e3) {}
        if (++k < ladder.length) { try { setTimeout(step, ladder[k]) } catch (e4) {} }
      }
      stepQ()
      return true
    }
