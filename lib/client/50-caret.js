// ── 光标复位与接受 ──
// placeCaretVerified / flushCaretFix / afterPairCheck / ensureCaretAt / acceptCurrent。片段源：build-client。

    var suppressInput = 0   // 我们自己插入文本后会派发 input；别让它回来又开一次弹层（连按即滚雪球）
    var caretEpoch = 0      // 每次按键 +1；延后的光标复位只认最后一次
 /* IME 合成中不触发补全（拼音字母不是输入内容；composition 期间不出建议）。 */
    var composing = false
 /* 光标复位要跨帧校验：Lexical 重渲染会冲掉写入；每次写都读回确认，caretEpoch 变了就放手。 */
    var caretFix = null
    var caretObserver = null, caretObserverTarget = null
    function ensureCaretObserver(ed) {
      if (typeof MutationObserver === 'undefined') return
      try {
        if (caretObserver && caretObserverTarget === ed) return
        if (caretObserver) caretObserver.disconnect()
        caretObserver = new MutationObserver(function () { flushCaretFix() })
        caretObserver.observe(ed, { childList: true, subtree: true, characterData: true })
        caretObserverTarget = ed
      } catch (e) { caretObserver = null }
    }
    function flushCaretFix() {
      var f = caretFix
      if (!f) return
      if (f.epoch !== caretEpoch) { caretFix = null; return }     // 期间有按键/输入法接管：放手
      if (f.tries === undefined) f.tries = 0
      var now
      try { now = textOf(f.ed) } catch (e) { return }
      if (now !== f.expect) {
        if (now.length < f.expect.length) return                  // 自己的插入还没落地，等下一次 mutation
        caretFix = null; return                                   // 文本被别人改过：不猜，放手
      }
      var at = -1
      try {
        if (caretPos(f.ed) !== f.target) setCaret(f.ed, f.target)
        at = caretPos(f.ed)
      } catch (e) { at = -1 }
 /* 连续两拍都读到目标位置且文本没变才算落地。 */
      if (at === f.target && f.lastText === now) f.stable = (f.stable || 0) + 1
      else f.stable = 0
      f.lastText = now
      if (f.stable >= 2) {
        caretFix = null
        if (typeof f.then === 'function') { try { f.then() } catch (e) {} }   // 落地后的复核
        return
      }
      if (++f.tries < 10) soon(flushCaretFix)
      else caretFix = null
    }
 /** 配对后按落地文本复核：本该只插一个的多余闭符撤掉；文本对得上则不动。 */
    function afterPairCheck(ed, open, close, atOpen) {
      return function () {
        try {
          var t = textOf(ed)
          if (t.slice(atOpen, atOpen + 2) !== open + close) return   // 已经不是我们插的那一对了
          var b = t.slice(0, atOpen), n = t.charAt(atOpen + 2)
          if (!isUnbalancedBefore(b, open, close) && shouldPair(b, n, open)) return
          suppressInput++
          deleteAt(ed, atOpen + 1)                                   // 撤掉闭符 → 只剩一个开符
          placeCaretVerified(ed, atOpen + 1, t.slice(0, atOpen + 1) + t.slice(atOpen + 2))
          ensureCaretAt(ed, atOpen + 1)
        } catch (e) {}
      }
    }
 /** 插文本：优先合成 paste（Lexical 当原子编辑），不行再 execCommand。 */
    function insertAtomic(ed, text) {
      var handled = false
      try {
        var dt = new DataTransfer()
        dt.setData('text/plain', text)
        var evPaste = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
        handled = ed.dispatchEvent(evPaste) === false
      } catch (e) { handled = false }
      if (!handled) insertText(ed, text)
    }

 /** 用粘贴替换 [start, end)（原子编辑，落点稳）。 */
    function replaceSelectionAtomic(ed, start, end, text) {
      try {
        if (!setSelectionRange(ed, start, end)) return false
        insertAtomic(ed, text)
        return true
      } catch (e) { return false }
    }

 /** 实际光标在纯文本里的偏移；读不到 -1。 */
    function caretOffsetNow(ed) {
      try {
        if (isText(ed)) return ed.selectionStart
        var sel = window.getSelection()
        if (!sel || !sel.rangeCount) return -1
        var r = sel.getRangeAt(0)
        if (!r.collapsed) return -1
        var pre = document.createRange()
        pre.selectNodeContents(ed)
        pre.setEnd(r.startContainer, r.startOffset)
        return textLenOf(pre.cloneContents())
      } catch (e) { return -1 }
    }

 /** 按实际偏移把光标钉到 target，再按梯子复验。 */
    function ensureCaretAt(ed, target, tries) {
      var left = tries === undefined ? 3 : tries
      var step = function (n) {
        if (target < 0) return
        if (caretOffsetNow(ed) === target) return
        try { setSelectionRange(ed, target, target) } catch (e) {}
 // 让 Lexical 把模型选区同步过来
        try { document.dispatchEvent(new Event('selectionchange')) } catch (e2) {}
        if (n > 0) soon(function () { step(n - 1) })
      }
      step(left)
    }

 /** 等 `expect` 这段文本落地后再把光标放到 target；`then` 为落地后的复核。 */
    function placeCaretVerified(ed, target, expect, then) {
      if (target < 0) return
      var epoch = ++caretEpoch
      if (isText(ed)) {
        try { ed.selectionStart = ed.selectionEnd = target } catch (e) {}
        if (typeof then === 'function') { try { then() } catch (e) {} }
        return
      }
      caretFix = { ed: ed, target: target, expect: String(expect === undefined ? '' : expect), epoch: epoch, then: then }
      ensureCaretObserver(ed)
      flushCaretFix()                                   // 文本已经在位的情况（跳闭符那条路没有文本变化）
      soon(function () {                                  // 兜底：万一等不到 mutation
        if (caretFix && caretFix.epoch === caretEpoch) flushCaretFix()
      })
    }
 /** 片段占位符待跳表；其它按键/失焦清空。 */
    var snippetStops = null, snippetSpans = null, snippetEpoch = 0
 // 片段落地时的文本长度（Tab 跳格按长度差位移）
    var snippetBaseLen = 0

 /* 把光标前 [start, 光标) 换成 text 并核对；文本不对就撤销，原文留着（接受要么正确，要么没发生）。 */
    function spliceDraft(ed, start, text) {
      var before = textOf(ed)
      var caret = caretPos(ed)
      var end = caret >= 0 ? caret : before.length
      if (start < 0 || start > end) start = end
      var expected = before.slice(0, start) + text + before.slice(end)
      var multi = String(text).indexOf('\n') >= 0
      suppressInput++
      if (isText(ed)) {
        try { ed.selectionStart = start; ed.selectionEnd = end } catch (e) {}
        insertRich(ed, text)
        return textOf(ed) === expected
      }
      try {
        setSelectionRange(ed, start, end)
        insertRich(ed, text)          // 多行走 paste 通道，单行走 execCommand
        if (textOf(ed) === expected) return true
 // 宿主落字异步：等一拍再核对，真没落才回滚
        soon(function () {
          try { if (textOf(ed) !== expected) document.execCommand('undo') } catch (e2) {}
        })
        return true
      } catch (e) { return false }
    }

    function acceptCurrent() {
      var it = popup.items[popup.index]
      var ed = lastComposer
      if (!it || !ed) { closePopup(); return }
      if (it.lang) habitBump(it.lang, 2)     // 接受过哪套词表的候选，就算在用哪门语言
      noteAccepted(it.value)                  // 排序里的「近期使用」靠这一笔记账，不记就等于没有
      rememberWord(it.value)                   // 习惯学习：跨会话记住「这个词我用过」
      noteAccepted(it.label)
 // token 在接受这一拍现算（lastToken 是弹层触发时的旧快照）
      var tok = tokenBefore(textBeforeCaret(ed)) || lastToken || ''
      var caret0 = caretPos(ed)
      var start0 = (caret0 >= 0 && tok) ? Math.max(0, caret0 - tok.length) : caret0
      var payload = String(it.kind === 'file' ? String(it.value).replace(/\\/g, '/') : it.value)
      var stops = []
      if (it.kind === 'snippet') {
        var ex = expandSnippet(payload)
        var spans = ex.spans || []
        payload = ex.text
        stops = ex.stops
      }
      snippetStops = null
      snippetSpans = null
 // 没落成就留原文与弹层；片段走合成 Backspace + 粘贴，落字异步按阶梯核对
      if (it.kind === 'snippet' && !isText(ed)) {
        var tokLen = String(tok || '').length
        suppressInput += tokLen + 1
        for (var bi = 0; bi < tokLen; bi++) backspaceOnce(ed)
        var stopsWant = stops.slice()
        var spansWant = spans.slice()
 // 落字异步：阶梯补发、阶梯核对，单拍读不到不算失败
        var pasteSent = false
        ;[0, 16, 48, 110, 220, 420].forEach(function (ms) {
          setTimeout(function () {
            try {
              if (textOf(ed).slice(start0, start0 + payload.length) === payload) return   // 已经落好
              if (start0 >= 0 && caretPos(ed) !== start0) setSelectionRange(ed, start0, start0)
              if (!pasteSent && ms >= 220) { pasteSent = true; insertRich(ed, payload) }
            } catch (e4) {}
          }, ms)
        })
        ;[320, 520, 760, 1000].forEach(function (ms) {
        setTimeout(function () {
          try {
            if (textOf(ed).slice(start0, start0 + payload.length) !== payload) return
            closePopup()
            if (stopsWant.length) {
              snippetBaseLen = textOf(ed).length
              snippetStops = stopsWant.map(function (s) { return start0 + s })
              snippetSpans = (spansWant || []).map(function (sp) { return [start0 + sp[0], start0 + sp[1]] })
              snippetEpoch = caretEpoch
              var sp0 = snippetSpans && snippetSpans[0]
 // 有默认值就选中它；placeCaretVerified 会收成一点，只在无区间时兜底
              if (sp0) {
                try { setSelectionRange(ed, sp0[0], sp0[1]) } catch (e5) {}
                soon(function () { try { setSelectionRange(ed, sp0[0], sp0[1]) } catch (e9) {} })
              } else {
                placeCaretVerified(ed, snippetStops[0], textOf(ed))
              }
            }
          } catch (e6) {}
        }, ms)
        })
        return
      }
      if (!spliceDraft(ed, start0, payload)) return
      closePopup()
      if (stops.length && start0 >= 0) {
 // 落点基准是替换区间起点
        snippetBaseLen = textOf(ed).length
        snippetStops = stops.map(function (s) { return start0 + s })
        snippetSpans = (spans || []).map(function (sp) { return [start0 + sp[0], start0 + sp[1]] })
        snippetEpoch = caretEpoch
 // 先同步落一次，再 placeCaretVerified 兜底
        var spb = snippetSpans && snippetSpans[0]
        try { if (spb) setSelectionRange(ed, spb[0], spb[1]); else setSelectionRange(ed, snippetStops[0], snippetStops[0]) } catch (e) {}
 // 有占位符区间时不能调 placeCaretVerified（会抹掉选区）
        if (spb) {
          soon(function () { try { setSelectionRange(ed, spb[0], spb[1]) } catch (e8) {} })
        } else {
          placeCaretVerified(ed, snippetStops[0])
        }
 // 再补一拍：Lexical 落地后会把光标甩到末尾
        var stop0 = snippetStops[0]
        soon(function () {
          if (!snippetStops || snippetStops[0] !== stop0) return
 // 这一拍也要保住选中区间
          var sp1 = snippetSpans && snippetSpans[0]
          try { if (sp1) setSelectionRange(ed, sp1[0], sp1[1]); else setSelectionRange(ed, stop0, stop0) } catch (e) {}
        })
      }
    }

    var lastComposer = null, lastToken = '', lastSelText = ''

 /* 语言习惯：记录用过的语言，没写围栏时按习惯上词表。 */
    var HABIT_KEY = 'dsh-composer-ease:lang-habit'
    function habitRead() { try { return JSON.parse(window.localStorage.getItem(HABIT_KEY) || '{}') || {} } catch (e) { return {} } }
    function habitBump(lang, weight) {
      if (!lang) return
      try {
        var h = habitRead(); h[lang] = (h[lang] || 0) + (weight || 1)
        window.localStorage.setItem(HABIT_KEY, JSON.stringify(h))
      } catch (e) {}
    }
    function habitTop() {
      var h = habitRead(), best = '', n = 0
      for (var k in h) { if (h[k] > n) { best = k; n = h[k] } }
      return best
    }

 /* 调试开关：localStorage['dsh-composer-ease:debug']='1' 后刷新即开。 */
    var DBG = (function () {
      try { return window.localStorage.getItem('dsh-composer-ease:debug') === '1' } catch (e) { return false }
    })()
    function dbg(kind, o) {
      if (!DBG) return
      try {
        var ed = o && o.ed
        var t = ed ? textOf(ed) : ''
        var sel = ed ? [caretOffset(ed), selectedText(ed)] : ['-', '-']
        console.log('[cpe] ' + kind, JSON.stringify({
          key: o.key, data: o.data, itype: o.itype, composing: !!o.composing,
          before: o.before, sel: sel[1], caret: sel[0], text: t,
          action: o.action, prevented: !!o.prevented
        }))
      } catch (e) {}
    }

