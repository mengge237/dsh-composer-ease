// ── 配对与框选 ──
// wrapSelection / repairWrapDup / tryUnwrap / surroundSelection：框选、反选与清理。片段源：build-client 拼回 lib/client.js。

    var lastWrap = null

 /* 框选期间抑制补全（中间那次 input 会触发弹层）。 */
    function wrapSelection(ed, open, selTxt, close) {
      var from = textBeforeCaret(ed).length
      var baseLen = textOf(ed).length
      var prevSuppress = suppressInput
      suppressInput = prevSuppress + 1
      closePopup()
 // 选区刚建立时宿主模型未落定：推后一拍再粘贴。
      var doWrap = function () {
        try {
        surroundSelection(ed, open, selTxt, close)
      } finally {
        suppressInput = prevSuppress          // 只压住自己这一次插入，不泄漏给下一键
        var start = from + open.length
        lastWrap = { ed: ed, open: open, close: close, start: start,
                     end: start + String(selTxt || '').length, inner: String(selTxt || '') }
 // 落地后按真文本多拍复核（Lexical 会按自己的键再插一遍）；命中一次即收。
        var wantLen = baseLen + open.length + close.length
 // execCommand 兜底可能丢一侧：落定后复核，缺哪侧补哪侧。
        ;[0, 16, 48, 120, 240].forEach(function (ms) {
          setTimeout(function () { repairWrapDup(ed, open, String(selTxt || ''), close, wantLen) }, ms)
        })
        ;[0, 16, 48, 120, 240, 400, 900].forEach(function (ms) {
          setTimeout(function () { normalizeWrap(ed, open, String(selTxt || ''), close) }, ms)
        })
 // 光标停在闭符之前（内层末尾）；宿主会把它甩到闭符之后，多拍纠正。
        ;[0, 16, 48, 120, 240, 400].forEach(function (ms) {
          setTimeout(function () { assertWrapCaret(ed, open, String(selTxt || ''), close) }, ms)
        })
      }
      }
      if (isText(ed)) doWrap(); else soon(doWrap)
    }

 /* 反选：框完再打同引号 → 去掉两侧并重选内层；文本被改过就不认。 */

 /** 光标钉在闭符之前；文本对不上就放手。 */
    function assertWrapCaret(ed, open, inner, close) {
      try {
        var t = textOf(ed)
        var at = t.indexOf(open + inner + close)
        if (at < 0) return
        var target = at + String(open).length + String(inner).length
        if (caretOffsetNow(ed) === target) return
        setSelectionRange(ed, target, target)
        try { document.dispatchEvent(new Event('selectionchange')) } catch (e) {}
      } catch (e) {}
    }

 /** 包裹后删掉多余开符（按真文本复核；多余开符可能落在文首）。 */
    function repairWrapDup(ed, open, inner, close, wantLen) {
      try {
        var t = textOf(ed)
 // 长度不变 → 没有多余开符，不动手
        if (typeof wantLen === 'number' && t.length <= wantLen) return
        var want = open + inner + close
        var at = t.indexOf(want)
        if (at < 0) return
        for (var i = 0; i < t.length; i++) {
          if (t.charAt(i) !== open) continue
          if (i >= at && i < at + open.length) continue     // 正确那个开符
          deleteAt(ed, i)                                   // 落在地上的多余开符
          t = textOf(ed)
          at = t.indexOf(want)
          break
        }
        if (at >= 0) {
          var endAt = at + want.length
          if (t.charAt(endAt - 1) === close) { setCaret(ed, endAt - 1); placeCaretVerified(ed, endAt - 1, t) }
          lastWrap && (lastWrap.start = at + open.length)
        }
      } catch (e) {}
    }

 /* 形状不对时整段重写（Ctrl+A + 粘贴）：只认 open+inner+close；只在原选区尾部时动手。 */
    function normalizeWrap(ed, open, inner, close) {
      try {
        var sel = String(inner || '')
        var want = open + sel + close
        var t = textOf(ed)
        if (t === want) return
        var leftover = t.indexOf(want) === 0 ? t.slice(want.length)
          : (t.indexOf(open + sel) === 0 ? t.slice(open.length + sel.length)
          : (t.length > want.length && t.slice(-want.length) === want ? t.slice(0, t.length - want.length) : null))
        if (leftover === null) return
        if (leftover && !(sel.length >= leftover.length && sel.slice(-leftover.length) === leftover)) return
        try {
          ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', ctrlKey: true, bubbles: true, cancelable: true }))
        } catch (e0) {}
        var dt = new DataTransfer()
        dt.setData('text/plain', want)
        ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
        setCaret(ed, want.length - close.length)
      } catch (e) {}
    }
    function tryUnwrap(ed, open) {
      if (!lastWrap || lastWrap.ed !== ed || lastWrap.open !== open) return false
      if (open !== lastWrap.close) return false
      var w = lastWrap
      var text = textOf(ed)
      var start = w.start
      var exact = text.slice(w.start - 1, w.start) === open
        && text.slice(w.end, w.end + 1) === w.close
        && text.slice(w.start, w.end) === w.inner
      if (!exact) {
 // 位置对不上时在全文里找「开符+内层+闭符」
        var at = text.indexOf(open + w.inner + w.close)
        if (at < 0) { lastWrap = null; return false }
        start = at + open.length
      }
      lastWrap = null
      var innerEnd = start + w.inner.length
 // 一次替换：选中整个框再写回内层
      if (isText(ed)) {
        ed.selectionStart = start - 1
        ed.selectionEnd = innerEnd + 1
      } else {
        setSelectionRange(ed, start - 1, innerEnd + 1)
      }
      insertText(ed, w.inner)
      if (isText(ed)) {
        ed.selectionStart = start - 1
        ed.selectionEnd = start - 1 + w.inner.length
      } else {
        soon(function () { setSelectionRange(ed, start - 1, start - 1 + w.inner.length) })
      }
      return true
    }

 /** 多行包裹第二步：缺闭符就补一个；已齐或找不到就什么都不做。 */
    function finishMultilineWrap(ed, open, inner, close) {
      try {
        var t = textOf(ed)
        var want = open + inner + close
        if (t.indexOf(want) >= 0) return
        var head = open + inner
        var at = t.indexOf(head)
        if (at < 0) return
        var pos = at + head.length
        if (t.charAt(pos) === close) return
        setSelectionRange(ed, pos, pos)
        suppressInput++
        insertText(ed, close)
        placeCaretVerified(ed, pos + close.length, t.slice(0, pos) + close + t.slice(pos))
      } catch (e) {}
    }
    function surroundSelection(ed, open, selTxt, close) {
      try {
        if (!isText(ed)) {
          var sel = window.getSelection()
          if (!sel || !sel.rangeCount) return
          var inner = String(selTxt || sel.toString() || '')
          var text = open + inner + close
 // 多行选区：先 80ms 贴「开符+内容」，再 400ms 核对补闭符（同拍整段会丢末尾引号）。
          if (String(inner).indexOf('\n') >= 0) {
            setTimeout(function () {
              try {
                var selNow = window.getSelection()
                if (!selNow || !selNow.rangeCount || !String(selNow)) return
                var dtM = new DataTransfer()
                dtM.setData('text/plain', open + String(inner))
                ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dtM, bubbles: true, cancelable: true }))
                setTimeout(function () { finishMultilineWrap(ed, open, String(inner), close) }, 400)
              } catch (eM) {}
            }, 80)
            return
          }
          var tailLen = 0
          try {
            var r0 = sel.getRangeAt(0)
            var afterR = document.createRange()
            afterR.selectNodeContents(ed)
            afterR.setStart(r0.endContainer, r0.endOffset)
            tailLen = textLenOf(afterR.cloneContents())
          } catch (e5) { tailLen = 0 }
          var handled = false
          try {
            var dt = new DataTransfer()
            dt.setData('text/plain', text)
            var evPaste = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
            handled = ed.dispatchEvent(evPaste) === false     // false = 被 preventDefault = 编辑器接下了
          } catch (e3) {}
          dbg('wrap-paste', { ed: ed, sel: inner, handled: handled })
 // execCommand 兜底含空格会静默失败，落没落由 wrapSelection 复核
          if (!handled) insertText(ed, text)
          soon(function () {                                  // 等 Lexical 落定，再把光标放到闭符之后
            try {
              var at = flatText(ed).length - tailLen
              if (at >= 0) setSelectionRange(ed, at, at)
            } catch (e4) {}
          })
          return
        }
        insertText(ed, open + selTxt + close)
        var endAt = ed.selectionStart                        // 文本插入完成后 caret 在整段之后
        ed.selectionStart = ed.selectionEnd = endAt          // 就在这里：闭符之后
      } catch (e) {}
    }

 /* IME compositionstart 会把选区替成上屏字符 → 记下起点+内层，上屏后重建 open+内层+close。 */
    function repairImeSurround(snap) {
      try {
        var ed = snap.ed, t = textOf(ed)
        var ch = t.charAt(snap.start)
        if (!ch || (!PAIRS[ch] && !CLOSERS[ch])) return false
        var open = ch, close = PAIRS[ch]
        if (!close) { open = CLOSERS[ch]; close = ch }      // 上屏成闭符时按这一对还原
        var want = open + snap.inner + close
        if (t.slice(snap.start, snap.start + want.length) === want) return false   // 已经框好
        var target = t.slice(0, snap.start) + want + t.slice(snap.start + 1)
        var bare = function (s) { return String(s || '').replace(/​/g, '') }
        var stripped = bare(t.slice(0, snap.start) + t.slice(snap.start + 1))
        dbg('ime-surround', { ed: ed, before: t, action: JSON.stringify({ start: snap.start, want: want }) })
 // 先合成 Backspace 删上屏字符，再在空位粘完整框法
        suppressInput += 2
        deleteAt(ed, snap.start)
        soon(function () {
          try {
            if (bare(textOf(ed)) !== stripped) return                 // 删除没落地：交给下一次重判
            if (!setSelectionRange(ed, snap.start, snap.start)) return
            suppressInput++
            insertRich(ed, want)
            ;[0, 16, 48, 120, 240].forEach(function (ms) {
              setTimeout(function () {
                try {
                  var cur = textOf(ed)
                  if (cur === target) { placeCaretVerified(ed, snap.start + want.length, target); return }
                  if (cur.slice(snap.start + 1) === target.slice(snap.start)) {   // 多余开符在框前
                    suppressInput++; deleteAt(ed, snap.start)
                  } else if (cur.slice(snap.start) === want && cur.charAt(snap.start + want.length) === open) {
                    suppressInput++; deleteAt(ed, snap.start + want.length)       // 多余开符在框后
                  }
                  if (textOf(ed) === target) placeCaretVerified(ed, snap.start + want.length, target)
                } catch (e) {}
              }, ms)
            })
          } catch (e) {}
        })
        return true
      } catch (e) { return false }
    }

 // 弹层：fixed div，数据来自 words 路由
