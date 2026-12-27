// ── 键位层 ──
// onKeyDown（配对、跳过闭符、空对删除、方向键选候选）与删除动作。片段源：build-client 拼回 lib/client.js。

    function onKeyDown(ev) {
 // 抑制计数只对本拍有效；跨键残留会静默跳过配对
      suppressInput = 0
 // 历史搜索浮层开着时先交它处理
      if (histSearch.open && onHistSearchKey(ev)) return
      var ed = composerOf(ev.target)
      if (!ed) { if (popup.open) closePopup(); return }
      lastComposer = ed
      if (composing) return    // IME 合成期间不接管任何键
 /* 读状态前先落地上一键挂起的光标复位（幂等），否则下一键会读到旧光标。 */
      flushCaretFix()
      if (window.__dceSyntheticBackspace && ev.key === 'Backspace') return
      caretEpoch++            // 新按键作废上一键挂起的光标复位
      var k = { key: ev.key, code: ev.code, ctrl: ev.ctrlKey || ev.metaKey, shift: ev.shiftKey,
                __popupOpen: popup.open, __collapsedFalse: !!(ev.target && ev.target === ed && selectedText(ed)),
                __nextIsCloser: !selectedText(ed) && caretChar(ed, +1) === ev.key }
      dbg('keydown', { ed: ed, key: ev.key, before: textBeforeCaret(ed), composing: composing })
 // 记下这一键的选区（IME/全角这条路 keydown 拿不到字符）
      lastSelText = selectedText(ed)
 // 回车 = 发送：先收掉弹层与灰字
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        try { rememberPrompt(textOf(ed)) } catch (eP) {}
 /* 无条件 closePopup：在途响应回来也不能把浮层画回已清空的输入框。 */
        closePopup()
        return
      }
 // Ctrl+R：打开历史搜索浮层（别的插件接管时让路）
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && (ev.key === 'r' || ev.key === 'R') && !ev.repeat) {
        if (histSearchRivalPresent()) { if (popup.open) closePopup(); return }
        ev.preventDefault()
        try { ev.stopImmediatePropagation() } catch (eH1) {}
        try { ev.stopPropagation() } catch (eH2) {}
        if (popup.open) closePopup()
        hideGhost()
        histSearchOpen(ed)
        return
      }
 // 片段占位符优先于补全接受：Tab 跳下一个占位符；非 Tab 或文本变短即作废。
      if (snippetStops && snippetStops.length && textOf(ed).length < (snippetBaseLen || 0)) {
        snippetStops = null
        snippetSpans = null
      }
      if (snippetStops && snippetStops.length) {
        if (ev.key === 'Tab' && !ev.shiftKey) {
          ev.preventDefault()
          var nowAt = caretPos(ed)
 // 占位符被改过字：落点按长度差整体位移
          var nowLen = textOf(ed).length
          var shiftNow = nowLen - (snippetBaseLen || nowLen)
          if (shiftNow) {
            for (var sk = 0; sk < snippetStops.length; sk++) snippetStops[sk] += shiftNow
            snippetBaseLen = nowLen
          }
 // 起点按当前选区结尾算（第一格本身是选中的）
          var selLenNow = 0
          try { selLenNow = String(selectedText(ed) || '').length } catch (eS) {}
          var nowFrom = selLenNow ? nowAt + selLenNow : nowAt
          var nxt = -1
          for (var si = 0; si < snippetStops.length; si++) {
            if (snippetStops[si] > nowFrom) { nxt = snippetStops[si]; break }
          }
          if (nxt >= 0) {
 // 落点有占位符默认值就选中它（Tab 到时直接替换）；绕开 placeCaretVerified。
            var spq = null
            if (snippetSpans) {
              for (var sq = 0; sq < snippetSpans.length; sq++) {
                var cand = snippetSpans[sq]
                if (cand && cand[1] === nxt && cand[0] < cand[1]) { spq = cand; break }
              }
            }
            if (spq) {
              try { setSelectionRange(ed, spq[0], spq[1]) } catch (eB) {}
              soon(function () { try { setSelectionRange(ed, spq[0], spq[1]) } catch (eC) {} })
            } else {
              placeCaretVerified(ed, nxt, textOf(ed))
            }
          }
          else { snippetStops = null; snippetSpans = null }
          return
        }
 // 只有 Esc / Enter 结束片段占位符编辑；普通打字保留
        if (ev.key === 'Escape' || ev.key === 'Enter') snippetStops = null
      }
 // 方向键 / Home / End 只挪光标：收弹层并把键交回编辑器
      if (popup.open && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'Home' || ev.key === 'End')) {
        closePopup()
      }
 // 提交字符：候选声明了 commitChars → 先接受再落字符
      if (popup.open && ev.key && ev.key.length === 1) {
        var curItem = popup.items[popup.index]
        var cc = curItem && curItem.commitChars
        if (cc && String(cc).indexOf(ev.key) >= 0) acceptCurrent()
      }
 // 历史召回：弹层没开时 ↑/↓ 翻历史 prompt
      if (!popup.open && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && !ev.shiftKey && !ev.ctrlKey && !ev.altKey) {
        var prefNow = String(textOf(ed) || '')
        var pick = ev.key === 'ArrowUp' ? histOlder(prefNow) : histNewer(prefNow)
        if (pick != null) {
          ev.preventDefault()
          suppressInput++
          try { setSelectionRange(ed, 0, textOf(ed).length) } catch (eH) {}
          insertRich(ed, pick)
          try { setSelectionRange(ed, pick.length, pick.length) } catch (eH2) {}
          return
        }
      }
 // 上下键选候选先于 keyAction（后者对箭头返回空）
      if (popup.open && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
        ev.preventDefault()
        popup.index = (popup.index + (ev.key === 'ArrowDown' ? 1 : -1) + popup.items.length) % popup.items.length
 // 必须 force：签名不含 index，非 force 会早退 → 高亮不动
        renderPopup(ed, true)
        showGhost(ed)          // 行内预览跟选中项走
        return
      }
 // 没弹层时 Tab 接受行内灰字
      if (!popup.open && ev.key === 'Tab' && !ev.shiftKey && typeof ghostPick !== 'undefined' && ghostPick) {
        ev.preventDefault()
        var tokG = tokenBefore(textBeforeCaret(ed))
        var valG = String(ghostPick.value || '')
        selectBack(ed, String(tokG || '').length)
        suppressInput++
        insertText(ed, valG)
        hideGhost()
        autoGhostText = ''
        return
      }
      var act = keyAction(k)
      if (!act) return
      if (act === 'dismiss') {
        if (popup.open) { ev.preventDefault(); closePopup() }
        else if (ghostPick) { ev.preventDefault(); hideGhost(); autoGhostText = '' }
        return
      }
      if (act === 'accept' && popup.open) { ev.preventDefault(); acceptCurrent(); return }
      if (act === 'complete') {
        ev.preventDefault()
 // 有选区时拿选区当前缀，Ctrl+Space 才有候选
        var selForComplete = selectedText(ed)
        lastToken = selForComplete || tokenBefore(textBeforeCaret(ed))
        fetchCandidates(lastToken, ed)
        return
      }
 // 不排除 Shift：{ " 与全角（ 都要 Shift 才打得出
      if (act === 'pairopen' && ev.repeat) {
 // 自动重复（ev.repeat）只插一个字符
        ev.preventDefault()
        insertText(ed, ev.key)
        return
      }
      if (act === 'pairopen' && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
 // 反选优先：同引号、范围未变 → 取消框选
        if (tryUnwrap(ed, ev.key)) { ev.preventDefault(); return }
        var before = textBeforeCaret(ed)
        var selTxt = selectedText(ed)
 // 决策走 decideType（全角换算在这一层），下面只按 open/close 落地
        var d0 = decideType(ev.key, { before: before, after: caretChar(ed, +1), selection: selTxt, fwHalf: fwHalf() })
        if (ev.key === '(') setTimeout(function () { try { maybeSignature(ed) } catch (e) {} }, 40)
        var open = d0.open, close = d0.close
 // 有选区时按实际按下的符号包裹（不跟全角换半角开关）
        if (selTxt && PAIRS[ev.key]) { open = ev.key; close = PAIRS[ev.key] }
 // SURROUND_ONLY 符：无选区按字面插
        if (SURROUND_ONLY[ev.key] && !selTxt) {
          ev.preventDefault()
          var atAngle = caretPos(ed)
          insertText(ed, ev.key)
          if (atAngle >= 0) { try { setSelectionRange(ed, atAngle + 1, atAngle + 1) } catch (e) {} }
          return
        }
        fwKeyHandled = !!FW_TO_ASCII[ev.key]
 // 有选区却读不出文本（chip/mention）→ 什么都不做，免得吃掉选区
        if (!selTxt && k.__collapsedFalse) { ev.preventDefault(); return }
 // warn 模式：已框好（"你好"）再打同引号什么都不做
        if (quoteMode() !== 'auto' && isQuoteChar(open) && alreadyClosedBefore(before, open, close)) {
          ev.preventDefault(); return
        }
 // 空对里再打同引号 → 跳过；按文本形状判（整段是空对 或 光标夹中间）
        if (close === open && isQuoteChar(open) && quoteMode() === 'auto') {
 // 仅 auto 模式：连打竞态下光标停在对后时也跳过；warn 模式逐个字面插
          var tv = textOf(ed), pv = caretPos(ed)
          var onlyPair = tv === open + close
          var straddle = pv > 0 && pv < tv.length && tv.charAt(pv - 1) === open && tv.charAt(pv) === close
          if (onlyPair || straddle) {
            ev.preventDefault()
            placeCaretVerified(ed, tv.length, tv)     // 光标移到闭符之后
            return
          }
        }
        ev.preventDefault()
        if (selTxt) {
 // stopPropagation 拦住 Lexical：capture 阶段已插过，否则它会再插一遍。
          try { ev.stopImmediatePropagation && ev.stopImmediatePropagation() } catch (e0) {}
          try { ev.stopPropagation() } catch (e0b) {}
 // 前面已有未闭合开符 → 这是补闭合，不是再框一层（对称引号才这样）
          if (close === open && isUnbalancedBefore(before, open, close)) {
            var selEnd = caretOffset(ed) + selTxt.length
            if (isText(ed)) { ed.selectionStart = ed.selectionEnd = ed.selectionEnd } else setSelectionRange(ed, selEnd, selEnd)
            insertText(ed, open)
          } else wrapSelection(ed, open, selTxt, close)
        }   // 环绕选区（选区还原到内层）
        else if (caretChar(ed, +1) === close) {
 // 右边已是这一对 → 跳过（避免套一对）
          var skipTo = caretPos(ed)
          if (skipTo >= 0) placeCaretVerified(ed, skipTo + 1, textOf(ed))   // 不插字，文本不变
 // 光标在已闭合闭符之后：交给 shouldPair 决定（auto 再开一对）
        } else if (before.slice(-1) === open
                   && isUnbalancedBefore(before, open, close)
                   && textOf(ed).length > before.length) {
 // 光标紧贴未闭合开符、后面还有正文 → 在光标处字面插入，闭合与否交给 lintQuotes 标红
          var atHere = caretPos(ed)
          insertText(ed, open)
          if (atHere >= 0) { try { setSelectionRange(ed, atHere + 1, atHere + 1) } catch (e) {} }
        } else if (close === open && before.slice(-1) === open && quoteCount(before) % 2 === 1) {
 // 前面是未闭合开符：「补闭合」只插一个；那对已闭合则走 shouldPair 开新对
          insertText(ed, open)
        } else if (isUnbalancedBefore(before, open, close)) {
 // 更前面有未闭合开符 → 这一下是闭合它，只插一个字符
          insertText(ed, open)
        } else if (shouldPair(before, caretChar(ed, +1), open)) {
          var basePair = textOf(ed), atPair = caretPos(ed)
          insertAtomic(ed, open + close)      // 原子插入：避免 Lexical 异步重写选区导致的竞态
 // 同步落一次光标：异步观察者赶不上下一次按键
          if (atPair >= 0) { try { setSelectionRange(ed, atPair + 1, atPair + 1) } catch (e) {} }
 // 开符在 atPair 位，光标放它后一格（两符之间）；等文本落地再写
          placeCaretVerified(ed, atPair + 1,
            atPair < 0 ? undefined : basePair.slice(0, atPair) + open + close + basePair.slice(atPair),
            atPair < 0 ? null : afterPairCheck(ed, open, close, atPair))
          if (atPair >= 0) ensureCaretAt(ed, atPair + 1)   // 编辑器挪走光标时纠回来
        } else {
          var atLiteral = caretPos(ed)
          insertText(ed, open)
 // 字面插入后宿主可能把 caret 留在插字前 → 下一键被「跳过闭符」吃掉
          if (atLiteral >= 0) { try { setSelectionRange(ed, atLiteral + 1, atLiteral + 1) } catch (e) {} }
        }
        return
      }
      if (act === 'pairclose') {
        var expect = CLOSERS[ev.key]
        if (!selectedText(ed) && caretChar(ed, +1) === ev.key && PAIRS[expect] === ev.key) {
 // 后面就是应得的闭合符 → 跳过不插
          ev.preventDefault()
          var atClose = caretPos(ed)
          if (atClose >= 0) placeCaretVerified(ed, atClose + 1, textOf(ed))   // 不插字，文本不变
          return
        }
 // 引号不该跳过时必须字面插入；括号交给浏览器默认
        if (isQuoteChar(ev.key)) {
          var bh = textBeforeCaret(ed)
          if (alreadyClosedBefore(bh, CLOSERS[ev.key], ev.key)) return   // 已框好：不再堆一个
          ev.preventDefault()
          var atLit = caretPos(ed)
          insertText(ed, ev.key)
          if (atLit >= 0) { try { setSelectionRange(ed, atLit + 1, atLit + 1) } catch (e) {} }
        }
        return
        return
      }
      if (act === 'pairbackspace' && !selectedText(ed)) {
        var prev = caretChar(ed, -1), next = caretChar(ed, +1)
        if (PAIRS[prev] === next) { // 光标夹在空对里 → 一次删两侧
          ev.preventDefault()
 // 空对删两侧：两次删除各派发一次 input，全角那侧可能被自动补闭符补回 → 先压住补对
          suppressInput += 2
          deleteForward(ed)
          deleteBackward(ed)
        }
      }
    }
    function deleteForward(ed) {
      try {
        if (isText(ed)) {
          var s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
          var i = ed.selectionStart
          s.call(ed, ed.value.slice(0, i) + ed.value.slice(i + 1))
          ed.dispatchEvent(new Event('input', { bubbles: true }))
          return
        }
        var off = caretOffset(ed)
        if (off < 0) return
        setSelectionRange(ed, off, off + 1)   // 不用 sel.modify（Lexical 不认）
        document.execCommand('delete')
      } catch (e) {}
    }
    function deleteBackward(ed) {
      try {
        if (isText(ed)) {
          var s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
          var i = ed.selectionStart
          if (i <= 0) return
          s.call(ed, ed.value.slice(0, i - 1) + ed.value.slice(i))
          ed.selectionStart = ed.selectionEnd = i - 1
          ed.dispatchEvent(new Event('input', { bubbles: true }))
          return
        }
        var off = caretOffset(ed)
        if (off <= 0) return
        setSelectionRange(ed, off - 1, off)   // 同上
        document.execCommand('delete')
      } catch (e) {}
    }
