// ── 原生落字收尾 ──
// flushBeforeFix：字符落地后按 pendingFix 补/删/换算，幂等重试。片段源：build-client 拼回 lib/client.js。

        var pendingFix = null

 /** 原生字符落地后收尾；幂等：input 事件可能来也可能不来。 */
    function flushBeforeFix() {
      var p = pendingFix
      if (!p) return
      pendingFix = null
      try {
        var ed = p.ed, now = textOf(ed)
        dbg('flush', { ed: ed, action: p.action, before: now })
        if (p.action === 'surround') {
          var ladder = [0, 16, 48, 110, 220], k = 0
          var tick = function () {
            try {
              var nw = textOf(ed)
              if (nw.slice(p.off, p.off + 2) === p.open + p.open) { suppressInput++; deleteAt(ed, p.off); nw = textOf(ed) }
              var afterClose = p.off + 1 + p.selTxt.length + 1
 // 光标落在闭符之前（引号内续写）
              if (nw.charAt(afterClose - 1) === p.close) { setCaret(ed, afterClose - 1); placeCaretVerified(ed, afterClose - 1, nw); return }
            } catch (e) {}
            if (++k < ladder.length) { try { setTimeout(tick, ladder[k]) } catch (e) {} }
          }
          tick()
          return
        }
        if (p.action === 'convertClose') {
 // 全角闭符换半角：删掉原字符，插半角，光标跟后
          var ladderX = [0, 16, 48, 110, 220, 360], kx = 0
          var tickX = function () {
            try {
              var cur = textOf(ed)
              if (cur.charAt(p.off) === p.open) {
                setCaret(ed, p.off + 1)
                suppressInput += 2         // 一次删除 + 一次插入，各派发一个 input（多算会漏到下一键）
                backspaceOnce(ed)          // 删除只认合成 Backspace（execCommand('delete') 在这条路上不落地）
                setCaret(ed, p.off)
                insertText(ed, p.close)
                placeCaretVerified(ed, p.off + 1, cur.slice(0, p.off) + p.close + cur.slice(p.off + 1))
                ensureCaretAt(ed, p.off + 1)
                return
              }
            } catch (e) {}
            if (++kx < ladderX.length) { try { setTimeout(tickX, ladderX[kx]) } catch (e) {} }
          }
          tickX()
          return
        }
        if (p.action === 'convert') {
          var ladderC = [0, 16, 48, 110, 220, 360], kc = 0
          var pairTxt = p.open + p.close
          var tickC = function () {
            try {
              var cur = textOf(ed)
              if (FULL_TO_HALF_OPEN[cur.charAt(p.off)]) {
 // 不做「先删再插」（宿主吃掉 insertText 就丢字）；按实时选区原位替换，失败就还原。
                var fwChar = cur.charAt(p.off)
                if (replaceLiveCharBeforeCaret(ed, fwChar, pairTxt)) {
                  placeCaretVerified(ed, p.off + 1, textOf(ed))
                  ensureCaretAt(ed, p.off + 1)
                  return
                }
              }
            } catch (e) {}
            if (++kc < ladderC.length) { try { setTimeout(tickC, ladderC[kc]) } catch (e) {} }
          }
          tickC()
          return
        }
        if (p.action === 'mirror') {
          if (now.charAt(p.off) !== p.close) return                 // 原生没落字：不猜位置
          if (now.charAt(p.off - 1) === p.open) return               // 前面已经有开符
          suppressInput++
          setCaret(ed, p.off)
          insertText(ed, p.open)
          placeCaretVerified(ed, p.off + 1, now.slice(0, p.off) + p.open + now.slice(p.off))
          ensureCaretAt(ed, p.off + 1)
          return
        }
        if (p.action === 'skip') {
          if (now.length === p.len) { placeCaretVerified(ed, Math.min(p.off + 1, now.length), now); return }
          if (now.charAt(p.off) !== p.open) return
          suppressInput++
          deleteAt(ed, p.off)
          var afterDel = textOf(ed)
          placeCaretVerified(ed, Math.min(p.off + 1, afterDel.length), afterDel)
          return
        }
        if (now.charAt(p.off) !== p.open) return
        if (now.charAt(p.off + 1) === p.close) { placeCaretVerified(ed, p.off + 1, now); return }
        suppressInput++
        setCaret(ed, p.off + 1)
        insertText(ed, p.close)
        try { setSelectionRange(ed, p.off + 1, p.off + 1) } catch (e) {}
        placeCaretVerified(ed, p.off + 1, now.slice(0, p.off + 1) + p.close + now.slice(p.off + 1),
          afterPairCheck(ed, p.open, p.close, p.off))
        ensureCaretAt(ed, p.off + 1)
      } catch (e) {}
    }
