// ── 表与文本工具 ──
// 成对符号表、决策纯函数与 contenteditable 原语。片段源：由 build-client 拼回 lib/client.js。

    var ROUTE_WORDS = '/dsh-composer-ease/words'
    var ROUTE_SYMBOLS = '/dsh-composer-ease/symbols'
 // 全角/中文成对符；IME 合成走 input 事件。
    var PAIRS = { '(': ')', '[': ']', '{': '}', '`': '`', '"': '"', "'": "'",
                  '（': '）', '【': '】', '「': '」', '『': '』', '《': '》', '〈': '〉', '“': '”', '‘': '’' }
    var CLOSERS = { ')': '(', ']': '[', '}': '{', '`': '`', '"': '"', "'": "'",
                    '）': '（', '】': '【', '」': '「', '』': '『', '》': '《', '〉': '〈', '”': '“', '’': '‘' }

 // ── 纯逻辑（selftest 直接喂）───────────────────────────────────────────
 /** 成对家族符号集：前一个字符在集合内时不补对。 */
    var PAIRED_CHAR = /[()[\]{}（）【】「」『』《》〈〉“”‘’"'`]$/

 /** 光标前是否还有未闭合的 open：引号按家族奇偶，其余按开闭计数。 */
 /* 引号家族：全/半角共用奇偶判据；括号不混算。 */
    var QUOTE_FAMILY = '"\u201c\u201d\u201e\u201f\uff02\u0027\u2018\u2019\u201a\u201b\uff07'
    function isQuoteChar(ch) { return !!ch && QUOTE_FAMILY.indexOf(ch) >= 0 }
    function quoteCount(text) {
      var q = String(text || ''), n = 0
      for (var i = 0; i < q.length; i++) if (QUOTE_FAMILY.indexOf(q[i]) >= 0) n++
      return n
    }

 /** 未闭合引号的下标（奇数位那个）；撇号不算。 */
    function unmatchedQuoteIndex(text) {
      var s = String(text || ''), n = 0, last = -1
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i)
        if (!isQuoteChar(c)) continue
        if (c === '\u0027' || c === '\u2019') {
          var pv = s.charAt(i - 1), nx = s.charAt(i + 1)
          if (/[A-Za-z0-9]/.test(pv) && /[A-Za-z0-9]/.test(nx)) continue
        }
        n++
        last = i
      }
      return n % 2 === 1 ? last : -1
    }

    function isUnbalancedBefore(text, open, close) {
      var s = String(text || '')
 // 引号按家族奇偶判
      if (isQuoteChar(open) || isQuoteChar(close)) return quoteCount(s) % 2 === 1
      var o = 0, c = 0
      for (var i = 0; i < s.length; i++) {
        if (s[i] === open) o++
        else if (close !== open && s[i] === close) c++
      }
      return close === open ? (o % 2 === 1) : (o > c)
    }
 /** 光标前是否已有非空成对块（"x"）；空对不算。 */
    function alreadyClosedBefore(before, open, close) {
      var s = String(before || '')
      if (s.length < 3) return false                        // 至少 开+内容+闭
      if (s.charAt(s.length - 1) !== close) return false
      if (s.charAt(s.length - 2) === open) return false     // 空对放行
      return isUnbalancedBefore(s.slice(0, -1), open, close)
    }
 /** 是否补闭符：上一字符在家族里、右边是字母/汉字 → 不补。 */
 /** 唯一决策入口：{ action: wrap|skip|convert|pair|insert, open, close }。 */
    function decideType(ch, ctx) {
      var c = ctx || {}
      var before = String(c.before || '')
      var after = String(c.after || '')
      var open = ch, close = PAIRS[ch] || SURROUND_ONLY[ch] || ''
 // 全角→半角先算（框选也认这个开关）
      var half = !!(c.fwHalf && FW_TO_ASCII[ch])
      if (half) { open = FW_TO_ASCII[ch]; close = PAIRS[open] || '' }
 // 输入法给的是闭符时按对还原
      if (!close && CLOSERS[ch]) { open = CLOSERS[ch]; close = ch }
      if (c.selection) return { action: 'wrap', open: open, close: close }
      if (SURROUND_ONLY[ch]) return { action: 'insert', open: open, close: '' }   // 没有选区时按字面
      if (half) return { action: 'convert', open: open, close: close }
 // 后面已是同类闭符 → 跳过
      var afterSame = after === close || (isQuoteChar(ch) && isQuoteChar(after))
      if (afterSame && close) return { action: 'skip', open: open, close: close }
      if (close && alreadyClosedBefore(before, open, close)) return { action: 'insert', open: open, close: close }
      if (close === open && before.slice(-1) === open) return { action: 'insert', open: open, close: close }
      if (close && isUnbalancedBefore(before, open, close)) return { action: 'insert', open: open, close: close }
      if (shouldPair(before, after, ch)) return { action: 'pair', open: open, close: close }
      return { action: 'insert', open: open, close: close }
    }


 /** 上屏闭符是否镜像成对（前面悬同族开符=闭合，不镜像）。 */
    function shouldMirrorCloser(before, ch) {
      if (PAIRS[ch] || !CLOSERS[ch]) return false
      return !isUnbalancedBefore(String(before || ''), CLOSERS[ch], ch)
    }

    function shouldPair(before, after, ch) {
 // 引号：严格配对开→补对；严格配对关→右边有文字或前面悬未闭引号时不补。
      if (isQuoteChar(ch)) {
 // warn 模式只插当前字符，由 lintQuotes 标红
        if (quoteMode() !== 'auto') return false
        if (pairStrict()) return true
        if (/[A-Za-z0-9_\u4e00-\u9fff]/.test(String(after || ''))) return false
 // 自对称引号按奇偶：前一字符是引号且奇数未闭 → 不补对
        var lastCh = String(before || '').slice(-1)
        if (isQuoteChar(lastCh) && quoteCount(String(before || '')) % 2 === 1) return false
        if (!isQuoteChar(lastCh) && PAIRED_CHAR.test(lastCh)) return false
        return true
      }
      if (/[A-Za-z0-9_\u4e00-\u9fff]/.test(String(after || ''))) return false
      var last = before.slice(-1)
 // 不跟在非对称开符后（`(` 后不再补对）；闭符之后照常补对
      if (PAIRS[last] && PAIRS[last] !== last) return false
 // 连打同一对称符只插一个
      if (last === ch && PAIRS[ch] === ch) return false
      if (isQuoteChar(last) && quoteCount(before) % 2 === 1) return false
 // 词/数字后照样补对
      return true
    }
 /** caret 前的当前 token。 */
 /** 展开片段占位符 ${n:默认值}，返回 { text, stops, spans }；stops 按编号升序。 */
    function expandSnippet(v) {
      var src = String(v || '')
      var re = /\$\{(\d+)(?::([^}]*))?\}/g
      var out = '', stops = [], m, last = 0
      while ((m = re.exec(src))) {
        out += src.slice(last, m.index)
        var from = out.length
        out += m[2] || ''
        stops.push({ n: Number(m[1]), at: out.length, from: from, to: out.length })
        last = re.lastIndex
      }
      out += src.slice(last)
      stops.sort(function (a, b) { return a.n - b.n })
 // spans：占位符默认值区间（Tab 跳到时选中替换）
      return {
        text: out,
        stops: stops.map(function (s) { return s.at }),
        spans: stops.map(function (s) { return [s.from, s.to] })
      }
    }

    function tokenBefore(text) {
      var m = String(text || '').match(/([A-Za-z0-9_./@:,-]*)$/)
      return m ? m[1] : ''
    }
 /** 键位动作决策表。 */
    function keyAction(k) {
      if (k.ctrl && k.code === 'Space') return 'complete'
      if (k.key === 'Escape') return 'dismiss'
 // 回车只发送，不能成为接受键
      if (k.__popupOpen && k.key === 'Tab') return 'accept'
      if (k.key === 'Backspace' && !k.__collapsedFalse) return 'pairbackspace'
 // 光标后仍是同一引号 → 跳过
 // 有选区：开符/成对符一律框选（先于「越过闭符」判）
      if (k.__collapsedFalse && Object.prototype.hasOwnProperty.call(PAIRS, k.key)) return 'pairopen'
      if (k.__collapsedFalse && SURROUND_ONLY[k.key]) return 'pairopen'   // 选中 + < 也能框住
      if (k.__nextIsCloser && Object.prototype.hasOwnProperty.call(CLOSERS, k.key)) return 'pairclose'
      if (Object.prototype.hasOwnProperty.call(PAIRS, k.key)) return 'pairopen'
      if (Object.prototype.hasOwnProperty.call(CLOSERS, k.key)) return 'pairclose'
      return null
    }

 // ── DOM 层 ──────────────────────────────────────────────────────────────
    function composerOf(el) {
      if (!el || el === document.body) return null
      var c = el.closest ? el.closest('[data-composer-input], textarea, [contenteditable="true"], [contenteditable=""]') : null
      return c
    }
    function isText(ed) {
      return ed && (ed.tagName === 'TEXTAREA' || ed.tagName === 'INPUT')
    }
 /* 捕获阶段先于 Lexical；插入后改选区要延后一拍，否则被它的重渲染覆盖。 */
    function soon(fn) { try { setTimeout(fn, 0) } catch (e) { fn() } }

 // 全角→半角映射（模块级，beforeinput 与 input 共用）
    var FW_TO_ASCII = { '（': '(', '【': '[' }
 // 闭符同样换算，否则全/半角来回交替
    var FW_CLOSE_ASCII = { '）': ')', '】': ']' }
 // 只用于框选（< 不进 PAIRS）
    var SURROUND_ONLY = { '<': '>', '«': '»' }
    var FULL_TO_HALF_OPEN = { '（': 1, '【': 1 }   // 只换括号
 // keydown 已换算过的一下，beforeinput 不再重复
    var fwKeyHandled = false

 /** 删光标前一个字符（Lexical 只认按键路径的删除）。 */
    function backspaceOnce(ed) {
      try {
        window.__dceSyntheticBackspace = true
        var ev = new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, which: 8, bubbles: true, cancelable: true })
        ed.dispatchEvent(ev)
        window.__dceSyntheticBackspace = false
        return true
      } catch (e) { window.__dceSyntheticBackspace = false; return false }
    }

    function insertText(ed, text) {
      if (isText(ed)) {
        var s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
        var start = ed.selectionStart, end = ed.selectionEnd
        s.call(ed, ed.value.slice(0, start) + text + ed.value.slice(end))
        ed.selectionStart = ed.selectionEnd = start + text.length
        ed.dispatchEvent(new Event('input', { bubbles: true }))
      } else {
        ed.focus()
        document.execCommand('insertText', false, text)
      }
    }
 /** 通用插文本入口：多行走合成 paste，宿主没接就退回 execCommand。 */
    function insertRich(ed, text) {
      var s = String(text == null ? '' : text)
      if (isText(ed)) return insertText(ed, s)   // 真 Lexical 上 execCommand 会被吃掉
      try {
        var dt = new DataTransfer()
        dt.setData('text/plain', s)
        var evP = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
        if (ed.dispatchEvent(evP) === false) return
      } catch (e) {}
      insertText(ed, s)
    }

    function selectedText(ed) {
      if (isText(ed)) return ed.value.slice(ed.selectionStart, ed.selectionEnd)
      var sel = window.getSelection()
      return sel && !sel.isCollapsed ? sel.toString() : ''
    }

 /* 不用 sel.modify（Lexical 不认）；把文本摊平成字符偏移、用显式 Range 定位。 */
    function flatText(ed) {
      try {
        var w = document.createTreeWalker(ed, 4 /* SHOW_TEXT */, null)
        var out = '', node
        while ((node = w.nextNode())) out += node.nodeValue || ''
        return out
      } catch (e) { return '' }
    }
 /** 文本节点字符数（同 flatText 口径）。 */
 /** 把 composer 的 [start, end) 设成选区。 */
 /** 把光标前 count 个字符替换成 text（两字符时光标落在两字符之间）。 */
    function replaceBeforeCaret(ed, count, text) {
      if (isText(ed)) {
        var pos = ed.selectionStart
        if (pos < count) return false
        var set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
        set.call(ed, ed.value.slice(0, pos - count) + text + ed.value.slice(pos))
        ed.selectionStart = ed.selectionEnd = pos - count + Math.max(1, text.length - 1)
        ed.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      }
      var at = caretPos(ed)
      var before = textOf(ed)
      if (at < count || !setSelectionRange(ed, at - count, at)) return false
      insertText(ed, text)
 // 宿主可能吃掉这次 insertText → 按整段文本复核，没落地就返回 false
      var want = before.slice(0, at - count) + text + before.slice(at)
      if (textOf(ed) !== want) {
        if (setSelectionRange(ed, at, at)) { /* 复原光标，让调用方继续走老路 */ }
        return false
      }
      placeCaretVerified(ed, at - count + Math.max(1, text.length - 1), want)
      return true
    }

    function setSelectionRange(ed, start, end) {
      try {
 // 文本域走自己的 API
        if (isText(ed)) {
          ed.selectionStart = start
          ed.selectionEnd = end
          notifySelection()
          return true
        }
        var sel = window.getSelection()
        if (!sel) return false
        var chars = flatChars(ed)
        var a = chars.length ? pointAtOffset(chars, start) : null
        var b = chars.length ? pointAtOffset(chars, end) : null
        if ((!a || !b) && document.createTreeWalker) {
          var walker = document.createTreeWalker(ed, 4, null)
          var acc = 0, node, startNode = null, startOff = 0, endNode = null, endOff = 0
          while ((node = walker.nextNode())) {
            var len = (node.nodeValue || '').length
            if (startNode === null && acc + len >= start) { startNode = node; startOff = Math.max(0, start - acc) }
            if (acc + len >= end) { endNode = node; endOff = Math.max(0, end - acc); break }
            acc += len
          }
          if (startNode && endNode) { a = { node: startNode, off: startOff }; b = { node: endNode, off: endOff } }
        }
        var r = document.createRange()
        if (a && b) { r.setStart(a.node, a.off); r.setEnd(b.node, b.off) }
        else { r.selectNodeContents(ed); r.collapse(false) }
        sel.removeAllRanges(); sel.addRange(r)
        notifySelection()
        return true
      } catch (e) { return false }
    }

 /** 派发 selectionchange，让 Lexical 把模型光标同步到 DOM。 */
    function notifySelection() {
      try {
        if (typeof document !== 'undefined' && document.dispatchEvent) document.dispatchEvent(new Event('selectionchange'))
      } catch (e) {}
    }

    function caretChar(ed, dir) {
      try {
        if (isText(ed)) {
          var i = ed.selectionStart
          return dir > 0 ? ed.value[i] || '' : ed.value[i - 1] || ''
        }
        var off = caretOffset(ed)
        if (off < 0) return ''
        var t = flatText(ed)
        return dir > 0 ? (t[off] || '') : (t[off - 1] || '')
      } catch (e) { return '' }
    }
    function selectBack(ed, n) { // 把 caret 前 n 个字符变成选区（补全替换 token）
      try {
        if (isText(ed)) { ed.selectionStart = Math.max(0, ed.selectionStart - n); return }
        var off = caretOffset(ed)
        if (off >= 0) setSelectionRange(ed, Math.max(0, off - n), off)
      } catch (e) {}
    }
  /** 环绕选区：用一对符号框住选区，光标落在闭符之后；插入走合成 paste。 */
 /* 上一次框选的范围：用于「再打一次同一引号 = 取消框选」。 */