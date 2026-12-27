// dsh-composer-ease —— 浏览器半边：键位层 + 补全弹层。
// 宿主模块图里的 bundle，无第三方依赖；交互参照 VS Code（MIT，未复制源码，出处见 THIRD-PARTY.md）。
// 补全：本文词 + 语言词表（lib/words.js）；触发 '/'、'@'、标识符 2 字起自动弹；Tab 接受、Esc 关。
// 注意：本文件由 tools/build-client.mjs 从 lib/client/*.js 生成，**不要直接改**。
// 改片段：lib/client/10-foundation.js、11-offset.js、12-type.js、15-lexical.js、16-signature.js、17-vars.js、20-pairing.js、30-popup.js、40-language.js、41-stepwatch.js、42-turnwatch.js、44-providers.js、45-settings.js、46-habit.js、47-prompts.js、49-history.js、49-histsearch.js、50-caret.js、60-keys.js、70-input.js、72-flush.js、75-ime.js、78-settings-seat.js、80-apply.js

window.__ModuleLoader__.load({
  id: 'dsh-composer-ease',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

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

// ── 文本偏移 ──
// 字符偏移与 DOM 点换算（flatChars/pointAtOffset/offsetOfCaret）。

 /** 摊平成字符点序列：文本节点逐字符；<br> 与块结束记一个 null（换行位）。 */
    function flatChars(ed) {
      var out = []
      function walk(node) {
        if (node.nodeType === 3) {
          var v = node.nodeValue || ''
          for (var i = 0; i < v.length; i++) out.push({ node: node, off: i })
          return
        }
        if (node.nodeType !== 1) return
        if (node.tagName === 'BR') { out.push(null); return }
        var block = /^(P|DIV|LI)$/.test(node.tagName)
        var kids = node.childNodes || []
        for (var k = 0; k < kids.length; k++) walk(kids[k])
        if (block) out.push(null)
      }
      try { walk(ed) } catch (e) { return [] }
      return out
    }
 /** 文本偏移（同 textOf 口径）→ DOM 点；null 换行位不参与计数。 */
    function pointAtOffset(chars, off) {
      var n = -1, i, c
      for (i = 0; i < chars.length; i++) {
        c = chars[i]
        if (!c) continue
        n++
        if (n === off) return { node: c.node, off: c.off }
      }
      for (i = chars.length - 1; i >= 0; i--) {
        c = chars[i]
        if (c) return { node: c.node, off: c.off + 1 }
      }
      return null
    }
 /** 字符点下标 → 文本偏移。 */
    function flatIndexOf(chars, idx) {
      var n = 0
      for (var i = 0; i < idx && i < chars.length; i++) if (chars[i]) n++
      return n
    }
 /** 光标在字符点序列里的下标。 */
    function offsetOfCaret(chars, container, offset) {
      for (var i = 0; i < chars.length; i++) {
        var c = chars[i]
        if (c && c.node === container && c.off === offset) return i
      }
      return -1
    }

    function textLenOf(frag) {
      try {
        var w = document.createTreeWalker(frag, 4 /* SHOW_TEXT */, null)
        var n = 0, node
        while ((node = w.nextNode())) n += (node.nodeValue || '').length
        return n
      } catch (e) { return 0 }
    }
    function caretOffset(ed) {
      try {
        var sel = window.getSelection()
        if (!sel || !sel.rangeCount) return -1
        var r = sel.getRangeAt(0)
        var chars = flatChars(ed)
        if (!chars.length) {
          var preOld = r.cloneRange()
          preOld.selectNodeContents(ed)
          preOld.setEnd(r.endContainer, r.endOffset)
          return preOld.toString().length
        }
        var at = offsetOfCaret(chars, r.endContainer, r.endOffset)
        if (at >= 0) return flatIndexOf(chars, at)
 // 光标在元素边界：找第一个不早于它的字符点
        for (var i = 0; i < chars.length; i++) {
          var c = chars[i]
          if (!c) continue
          try {
            var probe = document.createRange()
            probe.setStart(c.node, c.off)
            probe.collapse(true)
            if (r.compareBoundaryPoints(Range.START_TO_START, probe) <= 0) return flatIndexOf(chars, i)
          } catch (e2) {}
        }
        var total = 0
        for (var j = 0; j < chars.length; j++) if (chars[j]) total++
        return total
      } catch (e) { return -1 }
    }
 /** 摆光标（文本域写 selectionStart，contenteditable 走 Range）。 */
    function setCaret(ed, off) {
      if (off < 0) return
      if (isText(ed)) { try { ed.selectionStart = ed.selectionEnd = off } catch (e) {} ; return }
      setSelectionRange(ed, off, off)
    }
 /** 光标偏移（文本域与 contenteditable 同口径）。 */
    function caretPos(ed) {
      if (isText(ed)) { try { return ed.selectionStart } catch (e) { return -1 } }
      return caretOffset(ed)
    }

// ── 打字拦截层 ──
// 模式枚举、before 集合、shouldAutoCloseBefore、buildTypeEdits（常量取自 VS Code）。片段源：build-client。

 // 打字拦截层：模式 + before 集合 + 编辑列表
    var AC_MODES = ['always', 'languageDefined', 'beforeWhitespace', 'never']
    var AC_BEFORE_QUOTES = ';:.,=}])> \t'
    var AC_BEFORE_BRACKETS = '\'"`;:.,=}])> \t'
    var AC_BEFORE_WS = ' \t'

 /** 设置 → 模式（非法值按 languageDefined）。 */
    function autoCloseMode(kind) {
      var v = ''
      try { v = String(window.localStorage.getItem('dsh-composer-ease:autoClose' + (kind === 'quote' ? 'Quotes' : 'Brackets')) || '') } catch (e) {}
      return AC_MODES.indexOf(v) >= 0 ? v : 'languageDefined'
    }
    function setAutoCloseMode(kind, mode) {
      try { window.localStorage.setItem('dsh-composer-ease:autoClose' + (kind === 'quote' ? 'Quotes' : 'Brackets'), AC_MODES.indexOf(mode) >= 0 ? mode : 'languageDefined') } catch (e) {}
    }

 /** shouldAutoCloseBefore：前一字符在集合里才补对（kind 决定集合）。 */
    function shouldAutoCloseBefore(prev, mode, kind) {
      var m = AC_MODES.indexOf(mode) >= 0 ? mode : 'languageDefined'
      if (m === 'always') return true
      if (m === 'never') return false
      if (m === 'beforeWhitespace') return AC_BEFORE_WS.indexOf(prev) >= 0
      var set = kind === 'quote' ? AC_BEFORE_QUOTES : AC_BEFORE_BRACKETS
 // 空上下文、中文、字母数字后允许成对
      if (!prev) return true
      if (/[\u4e00-\u9fff]/.test(prev)) return true
      if (/[A-Za-z0-9_]/.test(prev)) return true
      return set.indexOf(prev) >= 0
    }

 /** 打一个字符要做的编辑：[{ range: [from, to], text }]；空数组＝不干预。 */
    function buildTypeEdits(ch, ctx) {
      var c = ctx || {}
      var before = String(c.before || ''), after = String(c.after || '')
      var sel = c.selection || ''
      var off = before.length
      var close = PAIRS[ch] || ''
      var kind = isQuoteChar(ch) ? 'quote' : 'bracket'
      var mode = autoCloseMode(kind)
      var edits = []
 // 有选区：框住
      if (sel) {
        return [{ range: [off, off + sel.length], text: ch + sel + close, caret: off + 1, select: [off + 1, off + 1 + sel.length] }]
      }
 // 全角括号开关：换算半角对子
      if (c.fwHalf && FW_TO_ASCII[ch]) { ch = FW_TO_ASCII[ch]; close = PAIRS[ch] || '' }
 // 右边已是同字符 → 跳过
      if (close && after === close) return [{ range: [off + 1, off + 1], text: '', caret: off + 1 }]
      if (!close) return edits
 // 已闭合/未闭合：只插一个
      if (alreadyClosedBefore(before, ch, close)) return edits
      if (close === ch && before.slice(-1) === ch) return edits
      if (isUnbalancedBefore(before, ch, close)) return edits
      if (!shouldAutoCloseBefore(before.slice(-1), mode, kind)) return edits
      if (/[A-Za-z0-9_\u4e00-\u9fff]/.test(String(after || ''))) return edits   // 右边紧跟文字时不补（参考实现的 beforeWhitespace 精神）
      return [{ range: [off, off], text: ch + close, caret: off + 1 }]
    }

// ── 词法上下文 ──
// 光标前处于普通/行注释/块注释/字符串哪一态。


    function lexicalContext(text) {
      var s = String(text || '')
      var state = 'plain'
      var quote = ''
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i)
        var n = s.charAt(i + 1)
        if (state === 'block') { if (c === '*' && n === '/') { state = 'plain'; i++ } ; continue }
        if (state === 'line') { if (c === '\n') state = 'plain'; continue }
        if (state === 'string') {
          if (c === '\\') { i++; continue }
          if (c === quote) { state = 'plain'; quote = '' }
          continue
        }
        if (c === '/' && n === '/') {
          var ls = s.lastIndexOf('\n', i - 1) + 1
          if (/^\s*$/.test(s.slice(ls, i))) { state = 'line'; i++; continue }
        }
        if (c === '/' && n === '*') { state = 'block'; i++; continue }
        if (c === '#' && (i === 0 || s.charAt(i - 1) === '\n')) { state = 'line'; continue }
        if (c === "'" || c === '"' || c === '`') { state = 'string'; quote = c; continue }
      }
      if (state === 'plain') {
        var lineStart = s.lastIndexOf('\n') + 1
        if (/^\s*(<!--|--)/.test(s.slice(lineStart))) state = 'line'
      }
      return { state: state, quote: quote }
    }
 /* 从日志挑「文件:行」路径，只取 basename，最多 6 个。 */
    var FAIL_FILE_RE = /([A-Za-z0-9_./\\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|java)):(\d+)/g
    function extractFailFiles(text) {
      var s = String(text || '')
      FAIL_FILE_RE.lastIndex = 0
      var out = [], seen = {}
      var m
      while ((m = FAIL_FILE_RE.exec(s)) !== null) {
        var base = m[1].split(/[\\/]/).pop()
        if (!base || seen[base]) continue
        seen[base] = 1
        out.push(base)
        if (out.length >= 6) break
      }
      return out
    }
    function inCommentLine(before) {
      var s = String(before || '')
      var i = s.lastIndexOf('\n')
      return COMMENT_LINE.test(i < 0 ? s : s.slice(i + 1))
    }

 /** 按实时选区替换光标前一个字符；取不到就返回 false。 */
    function replaceLiveCharBeforeCaret(ed, expect, text) {
      if (isText(ed)) return replaceBeforeCaret(ed, 1, text)
      var sel = window.getSelection()
      if (!sel || !sel.rangeCount) return false
      var range = sel.getRangeAt(0)
      if (!range.collapsed) return false
      var node = range.startContainer
      var off = range.startOffset
      if (!node || node.nodeType !== 3 || off < 1) return false
      var removed = String(node.nodeValue.charAt(off - 1))
 // 只替换预期的那一个字符，不是就撒手
      if (expect && removed !== String(expect)) return false
      var pick = document.createRange()
      pick.setStart(node, off - 1)
      pick.setEnd(node, off)
      sel.removeAllRanges()
      sel.addRange(pick)
      suppressInput++
      try { insertText(ed, text) } catch (eR) { } finally { suppressInput-- }
 // 复核：没落地就把删掉的字符还回去
      var sel2 = window.getSelection()
      var landed = ''
      try {
        if (sel2 && sel2.rangeCount) {
          var r2 = sel2.getRangeAt(0)
          var n2 = r2.startContainer
          if (n2 && n2.nodeType === 3 && r2.startOffset > 0) landed = String(n2.nodeValue.charAt(r2.startOffset - 1))
        }
      } catch (eR2) {}
      if (landed !== String(text).charAt(String(text).length - 1)) {
        var back = document.createRange()
        try {
          back.setStart(node, Math.max(0, off - 1))
          back.setEnd(node, Math.max(0, off - 1))
          sel.removeAllRanges()
          sel.addRange(back)
          insertText(ed, removed)
        } catch (eR3) {}
        return false
      }
      return true
    }

// ── 签名提示 ──
// 光标在 foo( 内时按名字查符号表，画「name(参数)」；查不到什么都不做。

    var signatureHint = ''

 /* 括号输入被配对压制，keydown 这条路也补调一次。 */
    function maybeSignature(ed) {
      if (!sigOn()) return
      try { if (window.localStorage.getItem('dsh-composer-ease:debug') === '1') console.log('[sig] enter |' + textBeforeCaret(ed).slice(-16) + '|') } catch (eD) {}
      try {
        var before = textBeforeCaret(ed)
        var callMatch = before.match(/([A-Za-z_$][\w$]*)\s*\(\s*[^()]{0,60}$/)
        if (!callMatch) { if (signatureHint) { signatureHint = ''; hideHint() } return }
        var fnName = callMatch[1]
        if (fnName === signatureHint) return
        signatureHint = fnName
        signatureLookup(fnName).then(function (sig) {
          try { if (window.localStorage.getItem('dsh-composer-ease:debug') === '1') console.log('[sig] lookup ' + fnName + ' => ' + JSON.stringify(sig) + ' stale=' + (signatureHint !== fnName)) } catch (eL) {}
          if (signatureHint !== fnName) return
          if (!sig) { hideHint(); return }
          setTimeout(function () {
            try { if (window.localStorage.getItem('dsh-composer-ease:debug') === '1') console.log('[sig] show? sig=' + sig + ' popup=' + popup.open + ' stale=' + (signatureHint !== fnName)) } catch (eS2) {}
            if (signatureHint !== fnName) return
            var shown = sig.length > 48 ? sig.slice(0, 45).replace(/,\s*$/, '') + '…)' : sig
            showHint(ed, shown)
          }, 220)
        })
      } catch (e) {}
    }

// ── 提示词变量 ──
// `{{` 给出可插入变量，接受后直接落成文本。片段源：build-client 拼回 lib/client.js。

    var CLIP_CACHE = { at: 0, text: '' }
    function readClipboardSoft() {
      try {
        if (!navigator.clipboard || !navigator.clipboard.readText) return Promise.resolve('')
        if (Date.now() - CLIP_CACHE.at < 30000 && CLIP_CACHE.text) return Promise.resolve(CLIP_CACHE.text)
        return navigator.clipboard.readText().then(function (t) {
          CLIP_CACHE = { at: Date.now(), text: String(t || '').slice(0, 400) }
          return CLIP_CACHE.text
        }).catch(function () { return '' })
      } catch (e) { return Promise.resolve('') }
    }

 /** 用给定上下文展开变量（纯函数）。 */
    function expandVariables(text, ctx) {
      var c = ctx || {}
      return String(text || '')
        .replace(/\{\{\s*date\s*\}\}/g, c.date || '')
        .replace(/\{\{\s*selection\s*\}\}/g, c.selection || '')
        .replace(/\{\{\s*clipboard\s*\}\}/g, c.clipboard || '')
    }

 /** `{{` 之后的变量候选（值是展开后的文本）。 */
    function variableCandidates(ed, tail) {
      var t = String(tail == null ? '' : tail)
      var at = t.lastIndexOf(';')
      if (at < 0) return Promise.resolve(null)
      var typed = t.slice(at + 1).toLowerCase()
      var sel = ''
      try { sel = selectedText(ed) || '' } catch (e) {}
      var today = new Date()
      var dateStr = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0')
      return readClipboardSoft().then(function (clip) {
        var defs = [
          { key: 'selection', label: '选中的文本', value: sel },
          { key: 'clipboard', label: '剪贴板', value: clip },
          { key: 'date', label: '今天日期', value: dateStr }
        ]
        var out = []
        for (var i = 0; i < defs.length; i++) {
          var d = defs[i]
          if (typed && d.key.indexOf(typed) !== 0) continue
          if (!d.value) continue
          out.push({ kind: 'word', value: d.value, label: '{{' + d.key + '}} ' + d.label, detail: d.label, src: 'var', filterText: d.key })
        }
        return out.length ? out : null
      })
    }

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

// ── 补全弹层 ──
// 弹层 DOM、候选渲染、光标定位、类型图标与对话词收集。片段源：build-client 拼回 lib/client.js。

    var popup = { root: null, items: [], index: 0, open: false, sig: '', wm: null }
    function ensurePopup() {
      if (popup.root) return popup.root
 // 复用已有弹层元素：同页装两份插件时不会出现两个框。
      var exist = document.getElementById('dsh-cp-popup')
      if (exist) { popup.root = exist; return exist }
      var d = document.createElement('div')
      d.id = 'dsh-cp-popup'
      d.setAttribute('data-dsh-plugin', 'dsh-composer-ease')
      d.style.cssText = 'position:fixed;z-index:2147480000;display:none;overflow-y:auto;overflow-x:hidden;' +
        'border:1px solid var(--dsw-alias-border-l2,#333);border-radius:8px;' +
        'background:var(--dsw-alias-bg-layer-2,#1e1e1e);color:var(--dsw-alias-label-primary,inherit);' +
        'font:var(--dsw-font-xs,12.5px)/1.6 ui-monospace,Consolas,monospace;box-shadow:0 8px 24px rgba(0,0,0,.35)'
      document.body.appendChild(d)
      popup.root = d
      return d
    }
 /** 光标位置：弹层锚在光标上（只读测量，不动宿主 DOM）。 */
    function caretRect(ed) {
      try {
        if (!isText(ed)) {
          var sel = window.getSelection()
          if (sel && sel.rangeCount) {
            var r = sel.getRangeAt(0).cloneRange()
            var rects = r.getClientRects()
            if (rects && rects.length) return rects[rects.length - 1]
            var b = r.getBoundingClientRect()
            if (b && (b.width || b.height || b.top)) return b
          }
        }
      } catch (e) {}
      return ed.getBoundingClientRect()
    }
    function itemsSignature(items) {
      var out = []
      for (var i = 0; i < items.length; i++) out.push(items[i].kind + ':' + items[i].value)
      return out.join('|')
    }
    function escapeHtml(s) {
      return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] })
    }
 /** 命中字符加粗（位置由服务端 fuzzyScore 给）。 */
    function boldHtml(label, matches) {
      var out = '', at = 0, s = String(label)
      for (var i = 0; i < matches.length; i++) {
        var idx = matches[i]
        if (idx < at || idx >= s.length) continue
        if (idx > at) out += escapeHtml(s.slice(at, idx))
        out += '<b>' + escapeHtml(s[idx]) + '</b>'
        at = idx + 1
      }
      if (at < s.length) out += escapeHtml(s.slice(at))
      return out
    }
 /** 右侧的类型词。 */
    function kindLabel(it) {
      if (it.src === 'context') return '上下文'
      if (it.src === 'composer') return '本文'
      if (it.kind === 'file') return '文件'
      if (it.kind === 'model') return '模型'
      if (it.kind === 'snippet') return '片段'
      var d = String(it.detail || '')
      if (d.indexOf('标签') >= 0) return '元素'
      if (d.indexOf('属性') >= 0) return '属性'
      if (d.indexOf('关键字') >= 0) return '关键字'
      if (d.indexOf('词表') >= 0) return '词表'
      return ''
    }
 /** 类型图标（SVG 小方块 + 首字）。 */
    function kindIcon(it) {
      var label = kindLabel(it)
      var color = it.kind === 'file' ? '#7aa2f7' : (it.src === 'context' ? '#9ece6a' : (it.kind === 'model' ? '#e0af68' : '#9aa5b1'))
      var ch = label ? label.slice(0, 1) : '·'
      return '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">' +
        '<rect x="0.5" y="0.5" width="11" height="11" rx="2.5" fill="none" stroke="' + color + '" stroke-opacity="0.55"/>' +
        '<text x="6" y="8.6" text-anchor="middle" font-size="7" fill="' + color + '">' + escapeHtml(ch) + '</text></svg>'
    }

 /** 只取对话正文区（[data-conversation-scroll] 或 [data-slot="conversation.chat.node"]）；取不到回空。 */
 /* 用 textContent + DOM 变化代数缓存，避免长会话 innerText 开销。 */
    var ctxGen = 0
    var ctxBoxSeen = null
    function ctxBox() {
      try {
        var box = document.querySelector ? document.querySelector('[data-conversation-scroll]') : null
        if (!box) {
          var node = document.querySelector ? document.querySelector('[data-slot="conversation.chat.node"]') : null
          box = node ? (node.parentNode || null) : null
        }
        return box || null
      } catch (e) { return null }
    }
    function watchCtxBox() {
      var box = ctxBox()
      if (!box || box === ctxBoxSeen || typeof MutationObserver === 'undefined') return
      ctxBoxSeen = box
      try {
        var mo = new MutationObserver(function () { ctxGen++ })
        mo.observe(box, { childList: true, subtree: true, characterData: true })
      } catch (e) {}
    }
    function conversationText() {
      try {
        watchCtxBox()
        var box = ctxBox()
        if (!box) return ''
        var txt = String(box.textContent || '')
        if (!txt && box.innerText) txt = String(box.innerText)
        return txt.length > 40 ? txt.slice(-12000) : ''
      } catch (e) { return '' }
    }

 /** 上下文候选：从对话正文挖标识符（只读，2s 缓存）。 */
    var ctxCache = { text: '', words: [], at: 0, gen: -1 }
    function contextWords(ed) {
      try {
        var now = Date.now()
        if (ctxCache.words.length && (ctxCache.gen === ctxGen || now - ctxCache.at < 30000)) return ctxCache.words
 // 只吃正文，不裁剪（按草稿 split 会劈坏子串）
        var text = conversationText()
        var counts = {}, m
 // 汉字词也收（2–8 个连续汉字）；否则中文永远补不出来
        var re = /[A-Za-z_][A-Za-z0-9_]{3,}|[\u4e00-\u9fff]+/g
        var CJK_STOP = { 我们: 1, 你们: 1, 他们: 1, 这个: 1, 那个: 1, 一个: 1, 什么: 1, 怎么: 1,
                         因为: 1, 所以: 1, 然后: 1, 如果: 1, 就是: 1, 可以: 1, 没有: 1, 已经: 1,
                         还是: 1, 但是: 1, 而且: 1, 现在: 1 }
        var STOP = { this: 1, that: 1, with: 1, from: 1, your: 1, have: 1, will: 1, that: 1, there: 1, their: 1, what: 1,
                     when: 1, then: 1, than: 1, they: 1, been: 1, were: 1, void: 1, true: 1, false: 1, null: 1 }
        while ((m = re.exec(text)) !== null) {
          var w = m[0]
          var low = w.toLowerCase()
          if (STOP[low] || CJK_STOP[w]) continue
 // 汉字串跳过：没有分词器；中文候选交给服务端词典
          if (/^[\u4e00-\u9fff]+$/.test(w)) continue
          counts[w] = (counts[w] || 0) + 1
        }
        var words = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1) }).slice(0, 120)
        ctxCache = { text: text.slice(-4000), words: words, at: now, gen: ctxGen }
        return words
      } catch (e) { return [] }
    }

 /** 选中行样式。 */
    var SEL_STYLE = 'background:rgba(86,140,224,.22) !important;box-shadow:inset 2px 0 0 0 #4c8dff;'

 /** 显示折叠：依赖目录只显示 `dsh: <名>`；插入的仍是完整路径。 */
    var HARNESS_LABEL = /(deepseek[-_]harness|dsh-(fixes|kit|shim|020rc2|017)|node_modules|(^|\/)plugins\/)/i
    function foldLabel(it) {
      var v = String(it.value || '')
      if (it.kind !== 'file' || !HARNESS_LABEL.test(v)) return v
      var base = v.slice(v.lastIndexOf('/') + 1)
      return 'dsh: ' + base
    }

 /* 标红画在文字下的逐行覆盖层（不动宿主 DOM）。 */
    var warnLayer = null, warnKey = ''
    function ensureWarnLayer() {
      if (warnLayer && warnLayer.parentNode) return warnLayer
      var exist = document.getElementById('dce-quote-warn-layer')
      if (exist) { warnLayer = exist; return exist }
      var d = document.createElement('div')
      d.id = 'dce-quote-warn-layer'
      d.setAttribute('data-dsh-plugin', 'dsh-composer-ease')
      d.setAttribute('aria-hidden', 'true')
      d.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147479990'
      document.body.appendChild(d)
      warnLayer = d
      return d
    }
    function paintQuoteWarn(ed, idx) {
      try {
        var layer = ensureWarnLayer()
        if (idx === undefined || idx < 0) { if (layer.childNodes.length) layer.innerHTML = ''; warnKey = ''; return }
        var box = composerOf(ed) || ed
 // 只量那一个字符的盒子
        var rect = null
        var chars = flatChars(box)
        var p0 = pointAtOffset(chars, idx)
        var p1 = pointAtOffset(chars, idx + 1)
        if (p0) {
          var r = document.createRange()
          r.setStart(p0.node, p0.off)
          if (p1) r.setEnd(p1.node, p1.off)
          else { r.setEnd(p0.node, Math.min(p0.node.nodeValue.length, p0.off + 1)) }
          var rects = r.getClientRects()
          if (rects && rects.length) rect = rects[0]
        }
        if (!rect) { if (layer.childNodes.length) layer.innerHTML = ''; return }
        var sig = Math.round(rect.left) + ',' + Math.round(rect.bottom) + ',' + Math.round(rect.width)
        if (sig === warnKey) return
        warnKey = sig
        layer.innerHTML = ''
        var wave = document.createElement('div')
        wave.style.cssText = 'position:fixed;left:' + Math.round(rect.left) + 'px;top:' + Math.round(rect.bottom - 3) + 'px;' +
          'width:' + Math.max(6, Math.round(rect.width)) + 'px;height:4px;background-repeat:repeat-x;background-position:left top;' +
          'background-size:8px 4px;background-image:url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'8\' height=\'4\'><path d=\'M0 3 Q2 0 4 3 T8 3\' fill=\'none\' stroke=\'%23e5534b\' stroke-width=\'1.2\'/></svg>")'
        layer.appendChild(wave)
      } catch (e) {}
    }
    function renderPopup(anchor, force) {
      var d = ensurePopup()
      var sig = itemsSignature(popup.items) + '#' + (popup.wm ? popup.wm.text + popup.wm.angle : '')
      if (!force && popup.open && sig === popup.sig) return   // 列表没变就别重画：打字快时不再抖
      popup.sig = sig
      d.innerHTML = ''
 // 语言水印：右下角斜排语言名，纯装饰（不接收点击）。
      if (popup.wm && popup.wm.text) {
        var wm = document.createElement('div')
        wm.setAttribute('data-dsh-cp-wm', '1')
        wm.setAttribute('aria-hidden', 'true')
        wm.style.cssText = 'position:absolute;right:6px;bottom:2px;pointer-events:none;user-select:none;' +
          'transform:rotate(-' + popup.wm.angle + 'deg);transform-origin:right bottom;' +
          'font-size:18px;font-weight:700;letter-spacing:.04em;line-height:1;white-space:nowrap;' +
          'opacity:.15;color:var(--dsw-alias-label-primary,currentColor)'
        wm.textContent = popup.wm.text
        d.appendChild(wm)
      }
      popup.items.forEach(function (it, i) {
        var row = document.createElement('div')
        var label = foldLabel(it)
        var m = (it.matches && it.matches.length) ? it.matches : null
 // 行布局：左图标、中标签（命中加粗）、右类型词
        row.innerHTML = '<span style="flex:0 0 auto;line-height:0">' + kindIcon(it) + '</span>' +
          '<span style="flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
          (m ? boldHtml(label, m) : escapeHtml(label.length > 60 ? label.slice(0, 57) + '…' : label)) + '</span>' +
          '<span style="flex:0 0 auto;opacity:.4;font-size:11px;font-weight:400;margin-left:8px">' + escapeHtml(kindLabel(it)) + '</span>'
 // 选中态自给样式（主题 hover 色太淡）
        row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:3px 10px;cursor:pointer;' +
          (i === popup.index ? SEL_STYLE : '')
 // 用被点那一行的下标接受（不用 popup.index）
        row.onmousedown = function (ev) { ev.preventDefault(); popup.index = i; acceptCurrent() }
 // 悬停只换高亮，不重建整层
        row.onmouseenter = function () {
          if (popup.index === i) return
          popup.index = i
          showGhost(anchor)          // 悬停换选中，行内预览同步（与方向键同一口径）
          var kids = d.children
          for (var kk = 0; kk < kids.length; kk++) {
            kids[kk].style.cssText = kids[kk].style.cssText.split(SEL_STYLE).join('') + (kk === i ? SEL_STYLE : '')
          }
        }
        d.appendChild(row)
      })
      if (anchor) {
        var caret = caretRect(anchor)
        var vw = window.innerWidth, vh = window.innerHeight
 // 宽度固定、高度封顶可滚动
        var width = Math.round(Math.min(520, Math.max(300, vw * 0.36)))
        var maxH = Math.round(Math.min(260, Math.max(140, vh * 0.3)))
        d.style.width = width + 'px'
        d.style.maxWidth = 'none'
        d.style.maxHeight = maxH + 'px'
        d.style.left = Math.max(8, Math.min(Math.round(caret.left), vw - width - 8)) + 'px'
        var roomBelow = vh - Math.round(caret.bottom)
        if (roomBelow >= maxH + 24) {          // 下面放得下就放下边（参考实现：优先光标下方）
          d.style.top = Math.round(caret.bottom + 6) + 'px'
          d.style.bottom = 'auto'
        } else {                               // 放不下才翻到上方，并贴住光标那一行
          d.style.bottom = Math.max(8, vh - Math.round(caret.top) + 6) + 'px'
          d.style.top = 'auto'
        }
      }
      d.style.display = 'block'
      popup.open = true
    }
 /* 行内灰字：首位候选比前缀多出的那截，贴在光标后（浮层 div，不插宿主 DOM）。 */
    var ghost = { el: null }
    function ensureGhost() {
      if (ghost.el) return ghost.el
      var existG = document.getElementById('dsh-cp-ghost')
      if (existG) { ghost.el = existG; return existG }
      var d = document.createElement('div')
      d.id = 'dsh-cp-ghost'
      d.setAttribute('data-dsh-plugin', 'dsh-composer-ease')
      d.style.cssText = 'position:fixed;z-index:2147479999;display:none;pointer-events:none;white-space:pre;' +
        'color:var(--dsw-alias-label-secondary,rgba(165,175,190,.8));opacity:.8'
      document.body.appendChild(d)
      ghost.el = d
      return d
    }
    var ghostPick = null            // 免弹层时「Tab 接受哪一个」
    function hideGhost() { if (ghost.el) ghost.el.style.display = 'none'; ghostPick = null }
 /* 签名提示用独立元素，避免与候选预览互相覆盖。 */
    var sigEl = null
    function ensureSigEl() {
      if (sigEl) return sigEl
      var existS = document.getElementById('dsh-cp-sighint')
      if (existS) { sigEl = existS; return existS }
      var d = document.createElement('div')
      d.id = 'dsh-cp-sighint'
      d.setAttribute('data-dsh-plugin', 'dsh-composer-ease')
      d.style.cssText = 'position:fixed;z-index:2147479999;display:none;pointer-events:none;white-space:pre;' +
        'color:var(--dsw-alias-label-secondary,rgba(140,150,165,.95));opacity:.95;font-family:var(--dsw-font-mono,monospace);font-size:12px'
      document.body.appendChild(d)
      sigEl = d
      return d
    }
    var hintShown = false
    function showHint(ed, text) {
      try {
        var d = ensureSigEl()
        var r = caretRect(ed)
        d.textContent = String(text || '')
        d.style.left = Math.round(r.left) + 'px'
        d.style.top = Math.round(r.top) + 'px'
        d.style.display = 'block'
        hintShown = true
      } catch (e) { hideHint() }
    }
    function hideHint() { if (!hintShown) return; hintShown = false; try { if (sigEl) sigEl.style.display = 'none' } catch (e) {} }

    function showGhost(ed, token) {
      if (!popup.open) return hideGhost()
      try {
 // 灰字跟着选中项走
        var it = popup.items[popup.index] || popup.items[0]
        var v = it ? String(it.value || '') : ''
 // token 缺省时从光标处现取
        var t = String(token == null ? tokenBefore(textBeforeCaret(ed)) : token)
        if (!t || !v || v.slice(0, t.length).toLowerCase() !== t.toLowerCase()) return hideGhost()
        var rest = v.slice(t.length)
        if (!rest || rest.length > 48) return hideGhost()
        var d = ensureGhost()
        var r = caretRect(ed)
        d.textContent = rest
        try { d.style.font = window.getComputedStyle(ed).font } catch (e) {}
        d.style.left = Math.round(r.left) + 'px'
        d.style.top = Math.round(r.top) + 'px'
        d.style.display = 'block'
      } catch (e) { hideGhost() }
    }

 /* 弹层代数：closePopup 时 +1；响应回来代数对不上就丢弃。 */
    var popupEpoch = 0
    function closePopup() { popupEpoch++; if (popup.root) popup.root.style.display = 'none'; popup.open = false; popup.items = []; popup.sig = ''; lastSelText = ''; if (!hintShown) hideGhost() }
    var lastPrefix = null, inflight = 0

 /** 草稿里已有的单词（按出现次数排，长度 ≥3）。 */

// ── 语言判定与候选拉取 ──
// docWords、语言投票/水印、fetchCandidates。片段源：build-client 拼回 lib/client.js。

    function docWords(text, token) {
      var t = String(token || '').toLowerCase()
      if (!t) return []
      var counts = {}, m
 // 英文标识符 + 连续汉字词（2–8 字）都收
      var re = /[A-Za-z_][A-Za-z0-9_]{2,}|[\u4e00-\u9fff]+/g
      var CJKONLY = /^[\u4e00-\u9fff]+$/
      while ((m = re.exec(String(text || ''))) !== null) {
        var w = m[0]
        if (w.toLowerCase() === t) continue
 // 汉字不在客户端切片：中文候选交给服务端词典
        if (CJKONLY.test(w)) continue
        counts[w] = (counts[w] || 0) + 1
      }
      return Object.keys(counts)
        .filter(function (w) { return w.toLowerCase().indexOf(t) === 0 })
        .sort(function (a, b) { return counts[b] - counts[a] || a.length - b.length || (a < b ? -1 : 1) })
        .slice(0, 5)
        .map(function (w) {
          var pos = []
          for (var i = 0; i < t.length; i++) pos.push(i)   // 前缀命中：把已打的那几个字符加粗
          return { kind: 'word', value: w, detail: '本文', src: 'composer', matches: pos }
        })
    }

 /** 草稿最近一个围栏标记当语言提示；没有就由服务端上公共词表。 */
    function langHint(text) {
      var m = String(text || '').match(/```([A-Za-z0-9+#._-]{1,12})/g)
      return m && m.length ? m[m.length - 1].slice(3) : ''
    }

    function composerText(ed) {
      try { return isText(ed) ? ed.value : String((composerOf(ed) || ed).innerText || '') } catch (e) { return '' }
    }

 /** 语言投票：返回语言、票数与命中明细；票数 <2 判不定。 */
    var LANG_RULES = [
      ['python', /\b(def|import|from|elif|lambda|None|True|False|self)\b/g, 1],
      ['python', /\.py\b|\bpip\b|\bpytest\b|\bvenv\b/g, 2],
      ['javascript', /\b(const|let|var|function|=>|async|await|module\.exports|require)\b/g, 1],
      ['javascript', /\.(js|mjs|ts|tsx|json)\b|\bnpm\b|\bnode\b/g, 2],
      ['html', /<\/?[a-z][a-z0-9-]*\b|\bclass=|\bid=|<\/div>|\b<!doctype\b/gi, 2],
      ['css', /\b(color|display|margin|padding|font-size|background)\s*:|\{[^}]*:[^}]*\}/g, 1],
      ['java', /\b(public|private|protected|void|static|implements|extends|new|String)\b|@Override|System\.out|String\[\]/g, 1]
    ]
    function inferLangVote(text) {
      var t = String(text || '')
      if (!t) return { lang: '', top: 0, hits: {} }
      var score = {}, hits = {}
      for (var i = 0; i < LANG_RULES.length; i++) {
        var m = t.match(LANG_RULES[i][1])
        if (!m) continue
        score[LANG_RULES[i][0]] = (score[LANG_RULES[i][0]] || 0) + m.length * LANG_RULES[i][2]
        hits[LANG_RULES[i][0]] = (hits[LANG_RULES[i][0]] || 0) + m.length
      }
      var best = '', top = 0, ranking = []
      for (var k in score) {
        if (score[k] > top) { top = score[k]; best = k }
        if (score[k] >= 2) ranking.push({ lang: k, score: score[k] })
      }
      ranking.sort(function (a, b) { return b.score - a.score || (a.lang < b.lang ? -1 : 1) })
      return { lang: top >= 2 ? best : '', top: top, hits: hits, ranking: ranking }
    }

 /** 语言水印：只写语言名，斜角随语言数（≤45°）；没有语言返回 null。 */
    function watermarkFor(langs) {
      var list = (langs || []).filter(Boolean).slice(0, 4)
      if (!list.length) return null
      return { text: list.join(' · '), angle: Math.min(45, 14 + 12 * (list.length - 1)) }
    }

 /** 从上下文文本（草稿 + 对话正文）推语言。 */
    function inferLang(text) { return inferLangVote(text).lang }

    function fetchCandidates(prefix, ed) {
      var draft = composerText(ed)
      var prefixList = [String(prefix || '')]
      if (/^[\u4e00-\u9fff]+$/.test(prefixList[0])) {
        for (var pl2 = 4; pl2 >= 2; pl2--) if (prefixList[0].length >= pl2) prefixList.push(prefixList[0].slice(-pl2))
      }
 // 内建源来自 builtinSources（已注册为 provider）
      curDraft = draft
      var builtin = builtinSources(prefix, ed)
      var local = builtin.local
      var fenced = langHint(draft)
      if (fenced) habitBump(fenced, 1)
      var ctxWords = contextWords(ed)
 // 投票用对话原文（截尾 4000 字）：词表会丢词频与带标点的指纹。
      var ctxRaw = String(ctxCache.text || '').slice(-4000)
 // 优先级：围栏 → 上下文推断 → 习惯
      var vote = inferLangVote(draft + ' ' + ctxRaw)
      var lang = fenced || vote.lang || habitTop()
 // 水印语言：有围栏只报围栏语言；否则报过线语言按票数最多 4 个。
      var wmLangs = fenced ? [fenced]
        : (vote.ranking && vote.ranking.length ? vote.ranking.map(function (r) { return r.lang })
          : (lang ? [lang] : []))
      popup.wm = watermarkFor(wmLangs)
 // 上下文候选：按 1~4 字后缀各试一次（长的优先）
      var p0 = String(prefix || '')
      var pfxList = [p0]
      if (/^[\u4e00-\u9fff]+$/.test(p0)) {
        for (var pl = 4; pl >= 2; pl--) if (p0.length >= pl) pfxList.push(p0.slice(-pl))
      }
      var ctxItems = builtin.ctx
      // ctx 词只在 prefix >= 3 或中文时领先（短前缀会被草稿词抢走）
      var histTails = historyPrefixTails(String(draft || ''), 3)
      for (var hi = 0; hi < histTails.length; hi++) {
        local.push({ kind: 'word', value: histTails[hi].tail, label: histTails[hi].tail, detail: '历史续写', src: 'history', filterText: histTails[hi].tail })
      }
      var ctxLead = /^[\u4e00-\u9fff]/.test(String(prefix || '')) || String(prefix || '').length >= 3
      var first = ctxLead ? local.concat(ctxItems) : local.slice()
      var cjkPrefix = /^[\u4e00-\u9fff]/.test(String(prefix || ''))
 // 中文等「完整词义」闸；行内建议开着时不抢先弹层
      if (first.length && !cjkPrefix && !inlineOn()) { popup.items = first; popup.index = 0; renderPopup(ed) }
      inflight++
      var seq = inflight
      var ep = popupEpoch        // 发请求时的代数：期间被关掉（回车发送/失焦/碎片闸）就作废这次响应
      try { maybeSignature(ed) } catch (eS) {}
      var draftTail = composerText(ed).slice(-800)
      Promise.all([
        fetch(ROUTE_WORDS + '?prefix=' + encodeURIComponent(prefix || '') + '&lang=' + encodeURIComponent(lang) +
          '&draft=' + encodeURIComponent(draftTail) + '&words=' + (wordsOn() ? '1' : '0')).then(function (r) { return r.json() }),
        fetch(ROUTE_SYMBOLS + '?prefix=' + encodeURIComponent(prefix || '')).then(function (r) { return r.json() }).catch(function () { return null })
      ])
        .then(function (res) {
          var d = res[0], sym = res[1]
          if (seq !== inflight) return // 后发先至的旧响应丢掉（补全弹层最怕错位）
          if (ep !== popupEpoch) return // 迟到的响应不许把已经收起来的浮层/灰字复活
 // 服务端判为碎片 → 整条收起
          if (d && d.wordGate === false && !stepHits && !starterHits && !local.length && !ctxItems.length) { closePopup(); return }
          var items = local.slice(), seen = {}
          local.forEach(function (i) { seen[i.value] = 1 })
 // 合并最终结果同样规则：短前缀下 ctx 词排在服务端候选之后
 var ctxList = ctxLead ? ctxItems : []
 ctxList.forEach(function (c) { if (!seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 if (d && d.ok === true) (d.candidates || []).forEach(function (c) { if (c && !seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 // 工作区符号：函数/类/方法名
          if (sym && sym.ok === true) (sym.symbols || []).forEach(function (c) { if (c && !seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 if (!ctxLead) ctxItems.forEach(function (c) { if (!seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 // 类型开关在合并这一处过滤
          items = items.filter(function (x) { return isKindOn(x.kind) })
          if (/^[\u4e00-\u9fff]$/.test(String(prefix || ''))) items = items.filter(function (x) { return x.src !== 'cjk-lexicon.js' })
 // 字符串里不给代码类候选
          if (inStringNow) items = items.filter(function (x) { return x.kind !== 'file' && x.src !== 'symbol' })
 // 外部 provider 并入；失败/超时只丢它那份
          providerCandidates(prefix).then(function (extra) {
            if (seq !== inflight || ep !== popupEpoch) return
            var merged = items.slice(), seen2 = {}
 // 去重认 value 与 label
            merged.forEach(function (i) { seen2[i.value] = 1; if (i.label) seen2['l:' + i.label] = 1 })
            ;(extra || []).forEach(function (c) {
              if (!c || seen2[c.value] || (c.label && seen2['l:' + c.label])) return
              seen2[c.value] = 1
              if (c.label) seen2['l:' + c.label] = 1
              merged.push(c)
            })
            merged = gracefulFilter(merged, prefix)
            if (!merged.length) { closePopup(); return }
 // 合并后按「近期接受」稳定重排（同分不动）
            for (var mi = 0; mi < merged.length; mi++) merged[mi].use = usageScore(merged[mi].value)
            merged.sort(function (a, b) { return (b.use || 0) - (a.use || 0) })
 // 行内建议：首位是词且前缀够长 → 只贴灰字
            var top = merged[0]
 // 行内模式一律不画弹层
            if (inlineOn() && top && top.src === 'draft' && String(prefix || '').length >= 2) {
              closePopup()
              popup.items = merged.slice(0, 12); popup.index = 0
              popup.open = false
              try { if (popup.root) popup.root.style.display = 'none' } catch (e0) {}
              showInlineGhost(ed, prefix, top)
              return
            }
            popup.items = merged.slice(0, 12); popup.index = 0; renderPopup(ed); showGhost(ed, prefix)
          })
        })
        .catch(function () { if (ep === popupEpoch && !first.length) closePopup() })
    }

// ── 步骤观察 ──
// MutationObserver 看会话区的新块，归类 read/edit/run/search 记成最近步骤（内存 20 条）；拿不到就什么都不做。片段源：build-client。

    var STEP_LOG = []
    var SEEN_TEXT = []   // 最近的短块原文（调试用，上限 40）
    var STEP_LOG_MAX = 20

 /* 只认第一段是已知工具标签的短块 */
    var STEP_LABELS = {
      '读取': 'read', '已读': 'read', 'Read': 'read', 'Read File': 'read',
      '编辑': 'edit', '写入': 'edit', '已编辑': 'edit', 'Edit': 'edit', 'Write': 'edit', 'NotebookEdit': 'edit',
      '查找文件': 'search', '搜索': 'search', '匹配': 'search', 'Grep': 'search', 'Glob': 'search', 'Search': 'search', 'Find': 'search',
      '运行': 'run', '执行': 'run', '命令': 'run', 'Bash': 'run', 'Shell': 'run', 'Run': 'run', 'Terminal': 'run'
    }
    function classifyStep(text) {
      var s = String(text || '').replace(/\s+/g, ' ').trim()
      if (!s || s.length > 60) return ''
      if (/思考|深度求索中|运行中|生成中/.test(s)) return ''
      if (/\d+\s*(分钟|小时|天)前?|刚刚|昨天|前天/.test(s)) return ''
      var head = s.split(/[\s·:：,，]/)[0]
      var kind = STEP_LABELS[head] || ''
      if (!kind) return ''
      return /失败|报错|error|failed|exited with/i.test(s) ? 'fail' : kind
    }

 /** 记一条步骤（同类型连续只留最新）。 */
    function noteStep(kind, label) {
      if (!kind) return
      var last = STEP_LOG[STEP_LOG.length - 1]
      if (last && last.kind === kind && last.label === String(label || '').slice(0, 80)) return
      STEP_LOG.push({ kind: kind, label: String(label || '').slice(0, 80) })
      if (STEP_LOG.length > STEP_LOG_MAX) STEP_LOG.shift()
    }

    function lastStep() { return STEP_LOG.length ? STEP_LOG[STEP_LOG.length - 1] : null }

 /** 上一步之后的固定建议。 */
    function suggestAfterStep(step) {
      if (!step) return []
      if (step.kind === 'edit') return ['跑一遍相关测试并贴读数', '看一下这次的 diff 有没有多余改动']
      if (step.kind === 'run') return ['把失败的命令与输出贴出来', '给最小复现步骤']
      if (step.kind === 'fail') return ['按报错定位到文件与函数', '写一条能复现的最小用例']
      if (step.kind === 'read') return ['在这个文件里做最小改动', '把关键段落摘出来再判断']
      if (step.kind === 'search') return ['读命中文件里最相关的一段', '把命中的位置列出来']
      return []
    }

 /** 观察会话区：只认能归类的短块。 */
    function startStepWatch(doc) {
      if (!doc || typeof MutationObserver === 'undefined') return
      try {
        var mo = new MutationObserver(function (records) {
          for (var i = 0; i < records.length; i++) {
            var added = records[i].addedNodes || []
            for (var k = 0; k < added.length; k++) {
              var el = added[k]
              if (!el || el.nodeType !== 1) continue
              var id = el.id || ''
              if (id === 'dsh-cp-popup' || id === 'dsh-cp-ghost' || id === 'dsh-cp-sighint') continue
              if (el.closest && el.closest('nav,aside,[role="navigation"],[data-dsh-sidebar]')) continue
              var txt = (el.innerText || el.textContent || '').trim()
              if (!txt || txt.length > 200) continue
              if (SEEN_TEXT.length > 39) SEEN_TEXT.shift()
              SEEN_TEXT.push(txt.slice(0, 40))
              var kind = classifyStep(txt)
              if (kind) noteStep(kind, txt)
            }
          }
        })
        mo.observe(doc.body, { childList: true, subtree: true })
      } catch (e) {}
    }

// ── 回合结束后的下一句预测 ──
// 观测 data-chat-running / data-streaming / data-sending：回合完且草稿空时贴灰字，Tab 接受。片段源：build-client。

    var autoGhostText = ''
    var turnWatch = { started: false, busy: false, timer: null }

 /** 候选顺序：历史同类指令的下一句，其次上一步之后的建议。 */
    function turnSuggestions() {
      var out = []
      try { var n = nextStepCandidates(''); if (n) out = out.concat(n) } catch (e) {}
      try { var s2 = suggestAfterStep(lastStep()); if (s2 && s2.length) out = out.concat(s2) } catch (e2) {}
      var seen = {}, uniq = []
      for (var i = 0; i < out.length; i++) {
        var t = String(out[i] || '').trim()
        if (!t || seen[t]) continue
        seen[t] = 1
        uniq.push(t)
      }
      return uniq
    }

 /** 行内灰字：整句建议，Tab 接受。 */
    function showAutoGhost(ed, text) {
      var s = String(text || '')
      if (!s) return
      if (s.length > 120) s = s.slice(0, 120)
      autoGhostText = s
      var d = ensureGhost()
      var r = caretRect(ed)
      d.textContent = s
      try { d.style.font = window.getComputedStyle(ed).font } catch (e) {}
      d.style.left = Math.round(r.left) + 'px'
      d.style.top = Math.round(r.top) + 'px'
      d.style.display = 'block'
      ghostPick = { value: s }
    }

    function hideAutoGhost() {
      if (!autoGhostText) return
      autoGhostText = ''
      if (!popup.open) hideGhost()
    }

 /** 回合刚结束且输入框空着才给。 */
    function afterTurnGhost() {
      try {
        if (histSearch.open || popup.open) return
        var ed = lastComposer || composerOf(document.activeElement)
        if (!ed) return
        if (String(textOf(ed) || '').trim()) return
        var list = turnSuggestions()
        if (!list.length) return
        showAutoGhost(ed, list[0])
      } catch (e) {}
    }

    function turnIsBusy(doc) {
      try {
        if (!doc || !doc.querySelector) return false
        if (doc.querySelector('[data-chat-running]')) return true
        if (doc.querySelector('[data-streaming]')) return true
        if (doc.querySelector('[data-sending]')) return true
        return false
      } catch (e) { return false }
    }

    function turnScan(doc) {
      var busy = turnIsBusy(doc)
      if (busy) {
        turnWatch.busy = true
        hideAutoGhost()
        if (turnWatch.timer) { clearTimeout(turnWatch.timer); turnWatch.timer = null }
        return
      }
      if (!turnWatch.busy) return
      turnWatch.busy = false
      if (turnWatch.timer) clearTimeout(turnWatch.timer)
      turnWatch.timer = setTimeout(function () {
        turnWatch.timer = null
        afterTurnGhost()
      }, 600)
    }

    function startTurnWatch(doc) {
      if (!doc || typeof MutationObserver === 'undefined' || turnWatch.started) return
      turnWatch.started = true
      try {
        var mo = new MutationObserver(function () { turnScan(doc) })
        mo.observe(doc.body || doc.documentElement, {
          childList: true, subtree: true, attributes: true, attributeFilter: ['data-chat-running', 'data-streaming', 'data-sending']
        })
      } catch (e) {}
    }

// ── 候选来源注册（provider 契约） ──
// registerProvider({id, priority, triggerChars, provide})；排序 priority 小的先。片段源：build-client 拼回 lib/client.js。

    var PROVIDERS = []
 // 服务端候选最近一次结果（按前缀）
    var serverCache = {}
    function rememberServerItems(prefix, items) { try { serverCache[String(prefix || '')] = Array.isArray(items) ? items.slice() : [] } catch (e) {} }
    function serverCacheView(prefix) { try { return (serverCache[String(prefix || '')] || []).slice() } catch (e) { return [] } }

 /** 注册候选来源，返回 disposer。 */
    function registerProvider(spec) {
      var noop = function () {}
      if (!spec || !spec.id || typeof spec.provide !== 'function') return noop
      var row = {
        id: String(spec.id),
        priority: typeof spec.priority === 'number' ? spec.priority : 100,
        triggerChars: Array.isArray(spec.triggerChars) ? spec.triggerChars.slice() : null,
        provide: spec.provide,
      }
      PROVIDERS.push(row)
      PROVIDERS.sort(function (a, b) { return a.priority - b.priority })
      return function () {
        var i = PROVIDERS.indexOf(row)
        if (i >= 0) PROVIDERS.splice(i, 1)
      }
    }

 /** 把 provider 返回值规整成候选（字段不全的丢掉）。 */
 /* 打分：前缀质量 × 来源权重 × 近期使用衰减。 */
 /* 上下文预测：草稿里「上一个词 → 下一个词」的搭配（只读草稿，不联网）。 */
    function predictNextWord(text, prev, limit) {
      var pv = String(prev || '').replace(/[.*+?^${}()|[\]\\]/g, '\\    var USAGE = {}')
      if (!pv) return []
      var re = new RegExp(pv + '[\\s，。、,.;:：\u3000]+([A-Za-z_][A-Za-z0-9_]{1,}|[\u4e00-\u9fff]{2,6})', 'g')
      var counts = {}, m, src = String(text || '')
      while ((m = re.exec(src)) !== null) {
        var w = m[1]
        if (w === prev) continue
        counts[w] = (counts[w] || 0) + 1
      }
      return Object.keys(counts)
        .sort(function (a, b) { return counts[b] - counts[a] || a.length - b.length })
        .slice(0, limit || 3)
    }
    var USAGE = {}                     // value 到最近一次被接受的时间（ms）
    var USAGE_HALF = 10 * 60 * 1000    // 半衰期十分钟
 /* 缓存封顶：超过上限丢最旧的一半。 */
    function trimMap(map, max) {
      var keys = Object.keys(map)
      if (keys.length <= max) return map
      keys.sort(function (a, b) { return (map[a] && map[a].at ? map[a].at : 0) - (map[b] && map[b].at ? map[b].at : 0) })
      for (var i = 0; i < keys.length - max; i++) delete map[keys[i]]
      return map
    }
    function noteAccepted(value) { if (value) USAGE[String(value)] = Date.now() }
    function usageScore(value) {
      var at = USAGE[String(value || '')]
      if (!at) return 0
      var age = Date.now() - at
      if (age < 0) return 1
      return Math.pow(0.5, age / USAGE_HALF)
    }
    function isWordStart(text, at) {
      if (at <= 0) return true
      return /[^A-Za-z0-9_$]/.test(text.charAt(at - 1))
    }
 /** 前缀质量：1 前缀命中、0.7 词首、0.45 词中、0.2 长前缀仅词中、0 未命中。 */
    function matchQuality(prefix, text) {
      var p = String(prefix || '')
      var s = String(text || '')
      if (!p) return 0.5
      var at = s.indexOf(p)
      var relaxed = p.length >= 4            // 长前缀只在词首算命中，词中的降到最低档
      if (at < 0) {
        var lower = s.toLowerCase(), pl = p.toLowerCase(), lat = lower.indexOf(pl)
        if (lat < 0) return 0
        if (isWordStart(s, lat)) return 0.7
        return relaxed ? 0.2 : 0.45
      }
      if (at === 0) return 1
      if (isWordStart(s, at)) return 0.7
      return relaxed ? 0.2 : 0.45
    }
    function sourceWeight(priority) {
      var pr = typeof priority === 'number' ? priority : 100
      return 1 / (1 + pr / 50)
    }
 /** 两段放宽（filterGraceful）：先前缀与词首，都没有才放回词中命中；非词类来源不收紧。 */
    function gracefulFilter(items, prefix) {
      var strict = 0, wordStart = 0, relaxed = 0, i
      for (i = 0; i < items.length; i++) {
        var it = items[i]
        if (it.kind && it.kind !== 'word') continue
        var q = matchQuality(prefix, it.filterText || it.value || it.label)
        it.matchQ = q
        if (q >= 0.95) strict++
        else if (q >= 0.65) wordStart++
        else if (q > 0) relaxed++
      }
      if (!relaxed) return items
      if (!strict && !wordStart) return items
      var out = []
      for (i = 0; i < items.length; i++) {
        var k = items[i]
        if (k.kind && k.kind !== 'word') { out.push(k); continue }
        if ((k.matchQ || 0) >= 0.65) out.push(k)
      }
      return out
    }
 // 失败日志里出现过的文件（最多每 3s 读一次）
    var FAIL_CACHE = { at: 0, files: [] }
    function failFileBoost(item) {
      var now = Date.now()
      if (now - FAIL_CACHE.at > 3000) {
        var body = ''
        try { body = String((document.body && document.body.innerText) || '').slice(-4000) } catch (e) {}
        FAIL_CACHE = { at: now, files: extractFailFiles(body) }
      }
      if (!FAIL_CACHE.files.length) return 0
      var d = String(item.detail || item.value || '')
      for (var i = 0; i < FAIL_CACHE.files.length; i++) { if (d.indexOf(FAIL_CACHE.files[i]) >= 0) return 0.05 }
      return 0
    }
    function setFailFiles(list) { FAIL_CACHE = { at: Date.now(), files: (list || []).slice(0, 6) } }
    var curDraft = ''
 /* 场景判定：看草稿末尾 400 字形状（围栏/符号/中文占比）。 */
    function setScenarioDraft(text) { curDraft = String(text || '') }
    function scenarioOf(text) {
      var s = String(text || '').slice(-400)
      if (!s) return 'plain'
      if (/```|function |=>|const |let |def |import |class /.test(s)) return 'code'
      var cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length
      var latin = (s.match(/[A-Za-z]/g) || []).length
      if (cjk >= 4 && cjk > latin / 2) return 'cjk'
      return 'plain'
    }
    function scoreItem(item, prefix) {
      var q = matchQuality(prefix, item.filterText || item.value || item.label)
      if (q <= 0) return 0
      var scen = scenarioOf(curDraft)
      var isCjkWord = /[\u4e00-\u9fff]/.test(String(item.value || ''))
      var scenBonus = scen === 'code' ? (isCjkWord ? -0.06 : 0.04) : (scen === 'cjk' ? (isCjkWord ? 0.05 : -0.03) : 0)
      var predictBonus = item.src === 'predict' ? 0.06 : 0
 // 步骤感知：改完文件时文件与符号优先
      var st = lastStep()
      var stepBonus = 0
 // 各类步骤后偏向：改完→跑，搜完→文件，跑挂→函数
      var STEP_FILE = { edit: 0.06, read: 0.05, search: 0.07, run: 0.01, fail: 0.02 }
      var STEP_SYMBOL = { edit: 0.04, read: 0.01, search: 0.02, run: 0.05, fail: 0.07 }
      if (st && item.kind === 'file') stepBonus = STEP_FILE[st.kind] || 0
      else if (st && item.src === 'symbol') stepBonus = STEP_SYMBOL[st.kind] || 0
      return 0.55 * q + 0.20 * sourceWeight(item.providerPriority) + 0.15 * usageScore(item.value) + 0.10 * (q >= 0.9 ? 1 : 0) + 0.02 * habitBoost(item.value) + scenBonus + predictBonus + stepBonus + failFileBoost(item)
    }
    function normalizeProviderItems(raw, provider) {
      var out = []
      if (!raw || !raw.length) return out
      for (var i = 0; i < raw.length; i++) {
        var it = raw[i]
        if (!it) continue
        var value = String(it.insertText != null ? it.insertText : (it.value != null ? it.value : it.label != null ? it.label : ''))
        if (!value) continue
        out.push({
          kind: it.kind || 'word',
          value: value,
          label: String(it.label != null ? it.label : value),
          detail: String(it.detail || provider.id),
          sortText: String(it.sortText != null ? it.sortText : value),
          filterText: it.filterText == null ? null : String(it.filterText),
          commitChars: it.commitChars || null,
          src: 'provider:' + provider.id,
          providerPriority: provider.priority,
        })
      }
      return out
    }

 /** 问所有 provider 要候选（失败/超时只丢它那份；triggerChar 非空时按它筛）。 */
 /* 签名提示：按名字查符号表（结果缓存 60 秒）。 */
    var SYM_CACHE = {}
 /* 组装「name(参数)」签名串。 */
    function signatureLookup(name) {
      return symbolLookup(name).then(function (sym) {
        if (!sym || !sym.detail) return ''
        var params = String(sym.detail).replace(/^[^(]*\(/, '').replace(/\s*·.*$/, '').replace(/\)\s*$/, '')
        return String(name) + '(' + params + ')'
      })
    }
    function symbolLookup(name) {
      var k = String(name || '')
      if (!k) return Promise.resolve(null)
      var hit = SYM_CACHE[k]
      if (hit && Date.now() - hit.at < 60000) return Promise.resolve(hit.item)
      return fetch(ROUTE_SYMBOLS + '?prefix=' + encodeURIComponent(k))
        .then(function (r) { return r.json() })
        .then(function (d) {
          var list = (d && d.symbols) || []
          var found = null
          for (var i = 0; i < list.length; i++) { if (String(list[i].value) === k) { found = list[i]; break } }
          SYM_CACHE[k] = { at: Date.now(), item: found }
          trimMap(SYM_CACHE, 200)
          return found
        })
        .catch(function () { return null })
    }
    function providerCandidates(prefix, triggerChar, ed) {
      var p = String(prefix || '')
      var tc = triggerChar ? String(triggerChar) : p.charAt(0)
      var jobs = []
      for (var i = 0; i < PROVIDERS.length; i++) {
        var prov = PROVIDERS[i]
        if (triggerChar) {
          if (!prov.triggerChars || prov.triggerChars.indexOf(tc) < 0) continue
        } else if (prov.triggerChars && prov.triggerChars.indexOf(tc) < 0) continue
        jobs.push((function (pv) {
          try {
            return Promise.resolve(pv.provide({ prefix: p, triggerChar: triggerChar || '', ed: ed }))
              .then(function (list) { return normalizeProviderItems(list, pv) })
              .catch(function () { return [] })
          } catch (e) { return Promise.resolve([]) }
        })(prov))
      }
      if (!jobs.length) return Promise.resolve([])
      return Promise.all(jobs).then(function (lists) {
        var all = []
        for (var k = 0; k < lists.length; k++) all = all.concat(lists[k])
        for (var s = 0; s < all.length; s++) all[s].score = scoreItem(all[s], p)
        all.sort(function (a, b) {
          return (b.score - a.score) || (a.sortText < b.sortText ? -1 : a.sortText > b.sortText ? 1 : 0) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
        })
        return all
      })
    }


 /* 内建源：本地词与上下文词（与管线同一段实现）。 */
    function builtinSources(prefix, ed) {
      var p = String(prefix || '')
      var list = [p]
      if (/^[\u4e00-\u9fff]+$/.test(p)) {
        for (var pl = 4; pl >= 2; pl--) if (p.length >= pl) list.push(p.slice(-pl))
      }
      var draft = ed ? composerText(ed) : ''
      var local = [], seenDraft = {}
 // 空前缀（Ctrl+Space）：按出现次数给草稿里的标识符
      if (!p) {
        var counts = {}, mm, reId = /[A-Za-z_][A-Za-z0-9_]{2,}|[一-鿿]{2,8}/g
        while ((mm = reId.exec(draft)) !== null) counts[mm[0]] = (counts[mm[0]] || 0) + 1
        var tops = Object.keys(counts).sort(function (a, b) {
          return counts[b] - counts[a] || a.length - b.length || (a < b ? -1 : 1)
        }).slice(0, 6)
        for (var ti = 0; ti < tops.length; ti++) {
          seenDraft[tops[ti].toLowerCase()] = 1
          local.push({ kind: 'word', value: tops[ti], detail: '本文', src: 'draft' })
        }
        var beforeNow = ed ? textBeforeCaret(ed) : ''
        var prevWord = (String(beforeNow || '').match(/([A-Za-z_][A-Za-z0-9_]{1,}|[\u4e00-\u9fff]{2,6})[\s]*$/) || [])[1] || ''
        var guesses = predictNextWord(draft, prevWord, 3)
 // 上一个词是更长词的开头时给出续写
        if (prevWord) {
          var conts = []
          for (var ci = 0; ci < tops.length; ci++) {
            var cw = String(tops[ci] || '')
            if (cw.length > prevWord.length && cw.indexOf(prevWord) === 0) conts.push(cw)
          }
          guesses = conts.concat(guesses)
        }
        for (var gi = guesses.length - 1; gi >= 0; gi--) {
          if (guesses[gi] === prevWord) continue   // 续写/预测词即使也在草稿词里，也要排到最前
          local.unshift({ kind: 'word', value: guesses[gi], detail: '预测', src: 'predict' })
        }
        var uniqSeen = {}
        local = local.filter(function (it) { var k = String(it.value); if (uniqSeen[k]) return false; uniqSeen[k] = 1; return true })
        var nextSteps = nextStepCandidates('')
        if (nextSteps) {
          for (var ns = nextSteps.length - 1; ns >= 0; ns--) local.unshift({ kind: 'word', value: nextSteps[ns], detail: '下一步', src: 'nextstep' })
        }
        var afterStep = suggestAfterStep(lastStep())
        if (afterStep.length) {
          for (var as = afterStep.length - 1; as >= 0; as--) local.unshift({ kind: 'word', value: afterStep[as], detail: '按步骤', src: 'stepfeed' })
        }
        if (local.length) return { local: local, ctx: [] }
      }
      for (var di = 0; di < list.length; di++) {
        var batch = docWords(draft, list[di])
        for (var bi = 0; bi < batch.length; bi++) {
          var key = String(batch[bi].value || '').toLowerCase()
          if (seenDraft[key]) continue
          seenDraft[key] = 1
          local.push(batch[bi])
        }
        if (local.length >= 6) break
      }
      var ctx = []
      if (ed && typeof contextWords === 'function') {
        var words = contextWords(ed) || []
        for (var wi = 0; wi < words.length && ctx.length < 5; wi++) {
          var w = String(words[wi] || '')
          var lw = w.toLowerCase()
          if (!lw || seenDraft[lw]) continue
          for (var qi = 0; qi < list.length; qi++) {
            var q = String(list[qi]).toLowerCase()
            if (!q || lw === q || lw.indexOf(q) !== 0) continue
            seenDraft[lw] = 1
            var pos = []
            for (var k = 0; k < q.length; k++) pos.push(k)
            ctx.push({ kind: 'word', value: w, detail: '上下文', src: 'context', matches: pos })
            break
          }
        }
      }
      return { local: local, ctx: ctx }
    }

 /** 把内建源登记成 provider。 */
    function registerBuiltinProviders() {
      var d1 = registerProvider({
        id: 'builtin-context', priority: 5,
        provide: function (c) { return builtinSources(c && c.prefix, c && c.ed).ctx },
      })
      var d2 = registerProvider({
        id: 'builtin-local', priority: 12,
        provide: function (c) { return builtinSources(c && c.prefix, c && c.ed).local },
      })
      // 服务端那一路作为 provider 暴露缓存视图（不自行发请求）
      var d3 = registerProvider({ id: 'builtin-server', priority: 80, provide: function (c) { return serverCacheView(String((c && c.prefix) || '')) } })
      return function () { d1(); d2(); d3() }
    }

 /** 交出注册口：优先 cordis 服务，退 window。 */
    function exposeProviderApi(ctx) {
      var api = {
        version: 1,
        register: registerProvider,
        list: function () { return PROVIDERS.map(function (x) { return { id: x.id, priority: x.priority, triggerChars: x.triggerChars } }) },
        steps: function () { return STEP_LOG.slice() },
        raw: function () { return SEEN_TEXT.slice() },
        failFiles: function () { try { return extractFailFiles(String(document.body.innerText || '').slice(-4000)) } catch (e) { return [] } },
      }
      try { if (ctx && typeof ctx.provide === 'function') ctx.provide('composerEase', api) } catch (e) {}
      try { if (typeof window !== 'undefined') window.__DSH_COMPOSER_EASE__ = api } catch (e) {}
      return api
    }

// ── 设置项 ──
// 存哪儿 / 怎么读 / 预设怎么切（不碰事件）。片段源：build-client 拼回 lib/client.js。

    var PAIR_STRICT_KEY = 'dsh-composer-ease:pairStrict'
 /** 浏览器语言（只读 navigator）。 */
    function navigatorLanguage() {
      try {
        var l = window.navigator && window.navigator.languages
        if (l && l.length) return String(l[0] || '')
        return String((window.navigator && window.navigator.language) || '')
      } catch (e) { return '' }
    }

    function pairStrict() {
      try { return window.localStorage.getItem(PAIR_STRICT_KEY) === '1' } catch (e) { return false }
    }
    function setPairStrict(on) {
      try { window.localStorage.setItem(PAIR_STRICT_KEY, on ? '1' : '0') } catch (e) {}
    }

 /* 引号模式：'warn' = 不补闭引号、未闭合标红（默认）；'auto' = 补一对。 */
 /* 候选类型开关（kind）：存关掉的种类，默认全开；合并处统一过滤。 */
    var KIND_KEY = 'dsh-composer-ease:kinds-off'
    var ALL_KINDS = [['word', '词'], ['file', '文件'], ['model', '模型'], ['snippet', '片段']]
    function kindsOff() {
      try { var a = JSON.parse(window.localStorage.getItem(KIND_KEY) || '[]'); return Array.isArray(a) ? a : [] } catch (e) { return [] }
    }
    function isKindOn(k) { return kindsOff().indexOf(k) < 0 }
    function toggleKind(k) {
      var off = kindsOff(), i = off.indexOf(k)
      if (i >= 0) off.splice(i, 1); else off.push(k)
      try { window.localStorage.setItem(KIND_KEY, JSON.stringify(off)) } catch (e) {}
    }

 /* 候选类型预设：一行循环切换；底层仍是 kinds-off。 */
    var KIND_PRESETS = [
      { label: '全部', off: [] },
      { label: '无文件', off: ['file'] },
      { label: '只有词', off: ['file', 'snippet', 'model'] },
      { label: '全关', off: ['word', 'file', 'model', 'snippet'] },
    ]
    function kindPresetIndex() {
      var off = kindsOff().slice().sort().join(',')
      for (var i = 0; i < KIND_PRESETS.length; i++) {
        if (KIND_PRESETS[i].off.slice().sort().join(',') === off) return i
      }
      return -1          // 手工组合：不属于任何预设
    }
    function kindPresetLabel() {
      var i = kindPresetIndex()
      return i >= 0 ? KIND_PRESETS[i].label : '自定义'
    }
    function kindPresetDesc() {
      var i = kindPresetIndex()
      if (i < 0) return '自定义组合（' + ALL_KINDS.filter(function (k) { return isKindOn(k[0]) }).map(function (k) { return k[1] }).join('+') + '）'
      return i === 0 ? '词 + 文件 + 模型 + 片段 全开'
        : i === 1 ? '词 + 模型 + 片段（文件路径不进候选）'
        : i === 2 ? '只留词（词典 / 关键字 / 本机词）'
        : '四类全关（等于关掉补全）'
    }
    function kindPresetNextLabel() {
      var i = kindPresetIndex()
      return KIND_PRESETS[(i + 1) % KIND_PRESETS.length].label
    }
    function cycleKindPreset() {
      var next = KIND_PRESETS[(kindPresetIndex() + 1) % KIND_PRESETS.length]
      try { window.localStorage.setItem(KIND_KEY, JSON.stringify(next.off)) } catch (e) {}
    }

    var QUOTE_MODE_KEY = 'dsh-composer-ease:quoteMode'
 // 全角括号换半角（默认开）：中文输入法合成的 （ 落成 ASCII 括号
    var FW_HALF_KEY = 'dsh-composer-ease:fullwidthHalf'
 // 词典兜底：关掉后只用本文/上下文取词
    var SHOW_WORDS_KEY = 'dsh-composer-ease:showWords'
 // 行内建议（免弹层）
    var INLINE_KEY = 'dsh-composer-ease:inlineSuggest'
 // 默认关：行内建议会改手感，由用户显式打开
    function inlineOn() {
      try { return window.localStorage.getItem(INLINE_KEY) === '1' } catch (e) { return false }
    }
    function setInlineOn(on) {
      try { window.localStorage.setItem(INLINE_KEY, on ? '1' : '0') } catch (e) {}
    }

    var SIG_KEY = 'dsh-composer-ease:sigHint'
    var VARS_KEY = 'dsh-composer-ease:vars'
 /** 签名提示：默认关，设置里显式打开。 */
    function sigOn() {
      try { return window.localStorage.getItem(SIG_KEY) === '1' } catch (e) { return false }
    }
    function setSigOn(on) {
      try { window.localStorage.setItem(SIG_KEY, on ? '1' : '0') } catch (e) {}
    }
 /** 提示词变量（; 触发）：默认关。 */
    function varsOn() {
      try { return window.localStorage.getItem(VARS_KEY) === '1' } catch (e) { return false }
    }
    function setVarsOn(on) {
      try { window.localStorage.setItem(VARS_KEY, on ? '1' : '0') } catch (e) {}
    }
    function wordsOn() {
      try { return window.localStorage.getItem(SHOW_WORDS_KEY) !== '0' } catch (e) { return true }
    }
    function setWordsOn(on) {
      try { window.localStorage.setItem(SHOW_WORDS_KEY, on ? '1' : '0') } catch (e) {}
    }
 // 默认开：中文态合成的 （ 换成半角 ()
    function fwHalf() {
      try { return window.localStorage.getItem(FW_HALF_KEY) !== '0' } catch (e) { return true }
    }
    function setFwHalf(on) {
      try { window.localStorage.setItem(FW_HALF_KEY, on ? '1' : '0') } catch (e) {}
    }
 // 默认 auto：单独打引号补一对
    function quoteMode() {
      try { return window.localStorage.getItem(QUOTE_MODE_KEY) === 'warn' ? 'warn' : 'auto' } catch (e) { return 'auto' }
    }
    function setQuoteMode(m) {
      try { window.localStorage.setItem(QUOTE_MODE_KEY, m === 'auto' ? 'auto' : 'warn') } catch (e) {}
    }
 // ── 设置版本：换默认值时清掉该格，旧默认值不粘在用户身上。 ──
    var SCHEMA_KEY = 'dsh-composer-ease:schema'
    var SCHEMA_NOW = '2'
    function settingsKeys() { return [PAIR_STRICT_KEY, KIND_KEY, QUOTE_MODE_KEY, FW_HALF_KEY] }
    function migrateSettings() {
      try {
        if (window.localStorage.getItem(SCHEMA_KEY) === SCHEMA_NOW) return
        window.localStorage.removeItem(QUOTE_MODE_KEY)
        window.localStorage.setItem(SCHEMA_KEY, SCHEMA_NOW)
      } catch (e) {}
    }
    function resetSettings() {
      try {
        for (var i = 0; i < settingsKeys().length; i++) window.localStorage.removeItem(settingsKeys()[i])
        window.localStorage.setItem(SCHEMA_KEY, SCHEMA_NOW)
      } catch (e) {}
    }

 /* ── / 菜单三行设置：按 query 过滤；错拼兜底靠宿主命令表（rescueRows）。 ── */
    function looseScore(query, text) {
      var q = String(query || '').toLowerCase(), t = String(text || '').toLowerCase()
      if (!q) return 0
      if (!t) return -1
      if (t.indexOf(q) === 0) return 1000 - Math.min(999, t.length - q.length)   // 前缀命中
      var at = t.indexOf(q)
      if (at > 0) return 800 - Math.min(799, at)                                  // 中段连续命中
      var ti = 0, hit = 0
      for (var qi = 0; qi < q.length; qi++) {
        var ch = q.charAt(qi)
        while (ti < t.length && t.charAt(ti) !== ch) ti++
        if (ti >= t.length) return -1                                             // 子序列也断：不命中
        ti++; hit++
      }
      return 400 + hit
    }
 /** 错拼容忍：跳过 ≤2 个查询字符与 ≤2 个目标字符才给分，正常命中返回 -1。 */
    function typoScore(query, text) {
      var q = String(query || '').toLowerCase(), t = String(text || '').toLowerCase()
      if (!q || !t || looseScore(q, t) >= 0) return -1
      var qi = 0, ti = 0, skipQ = 0, skipT = 0, hit = 0
      while (qi < q.length) {
        if (ti >= t.length) { skipQ += q.length - qi; break }
        if (q.charAt(qi) === t.charAt(ti)) { qi++; ti++; hit++; continue }
        var ahead = t.indexOf(q.charAt(qi), ti)
        if (ahead >= 0 && ahead - ti <= 2 && skipT + (ahead - ti) <= 2) { skipT += ahead - ti; ti = ahead; continue }
        skipQ++; qi++
        if (skipQ > 2) return -1
      }
      return hit >= 3 ? hit : -1
    }
 /** 三条设置行（/ 菜单里一行一条、点一下切一档）。 */
 /* / 菜单只留一行严格配对；设置类入口在设置页。 */
    function slashRows() {
      var all = settingsRows()
      for (var i = 0; i < all.length; i++) if (all[i] && all[i].name === '严格配对') return [all[i]]
      return []
    }

    function settingsRows() {
      var on = pairStrict()
      var qm = quoteMode()
      return [
        {
          name: '引号模式',
          label: qm === 'auto' ? '引号模式：自动补对' : '引号模式：标红提示',
          description: qm === 'auto'
            ? '当前：自动补对（打一个引号补一对；严格配对关时右侧有文字则只插一个）'
            : '当前：标红提示（默认；引号未闭合时输入框标红，不替你补）',
          hint: qm === 'auto' ? '点击改为标红提示' : '点击改为自动补对',
        },
        { name: '候选类型',
          label: '候选类型：' + kindPresetLabel(),
          description: '当前：' + kindPresetDesc(),
          hint: '点击切到：' + kindPresetNextLabel() },
        {
          name: '全角括号',
          label: '全角括号：' + (fwHalf() ? '打成半角 ()' : '保持全角（）'),
          description: fwHalf()
            ? '当前：输入法打 （ 得到半角 ()（写正文想要中文标点就关掉这一项）'
            : '当前：保持输入法给的字符（中文正文里 （） 是正确标点）',
          hint: fwHalf() ? '点击改为保持全角' : '点击改为打成半角 ()',
        },
        {
          name: '重置插件设置',
          label: '重置插件设置',
          description: '把本插件存下的选择（引号模式 / 候选类型 / 严格配对）清回默认',
          hint: '点击立即重置',
        },
        {
          name: '行内建议',
          label: '行内建议：' + (inlineOn() ? '开' : '关'),
          description: inlineOn()
            ? '当前：开（上下文取到的词直接贴灰字，Tab 接受；这一档已知边角：菜单可能到下一键才彻底收干净）'
            : '当前：关（一律弹菜单；打开后只对「本文里写过的词」生效）',
          hint: inlineOn() ? '点击关掉行内建议' : '点击打开行内建议',
        },
        {
          name: '词典兜底',
          label: '词典兜底：' + (wordsOn() ? '开' : '关'),
          description: wordsOn()
            ? '当前：开（本文里没有可补的词时，才回落到词典/语言词表）'
            : '当前：关（只用本文草稿取词；词典与语言词表不参与）',
          hint: wordsOn() ? '点击关掉词典兜底' : '点击打开词典兜底',
        },
        {
          name: '签名提示',
          label: '签名提示：' + (sigOn() ? '开' : '关'),
          description: sigOn()
            ? '当前：开（打 ( 时在候选栏显示该函数的签名；0.1.93 起）'
            : '当前：关（默认关 ---- 输入框主要用来下指令，签名提示更像代码编辑器的东西）',
          hint: sigOn() ? '点击关掉签名提示' : '点击打开签名提示',
        },
        {
          name: '提示词变量',
          label: '提示词变量：' + (varsOn() ? '开' : '关'),
          description: varsOn()
            ? '当前：开（打 ; 出现「剪贴板 / 今天日期 / 选中文本」三项，接受后落成真实文本）'
            : '当前：关（默认关 ---- 触发符太隐蔽，需要时再打开）',
          hint: varsOn() ? '点击关掉提示词变量' : '点击打开提示词变量',
        },
        {
          name: '严格配对',
          label: '严格配对',
          description: on ? '当前：开（引号必须前后成对，混全角半角也算一对）' : '当前：关（默认，遇到已有引号就不再补对）',
          hint: on ? '点击关闭' : '点击开启',
        },
      ]
    }
 /** 取不到宿主命令表时的兜底：三条内置命令。 */
    var BUILTIN_COMMANDS = [['compact', '压缩上下文'], ['goal', '目标'], ['feedback', '反馈']]
 /** 错拼兜底行：按「跳字」判据补一行。 */
    function rescueRows(query, host, leading) {
      var q = String(query || '')
      if (!q) return []
      var matched = {}
      var seen = host && host.matched ? host.matched : []
      for (var i = 0; i < seen.length; i++) if (seen[i] && seen[i].name) matched[seen[i].name] = 1
      var pool = (host && host.all && host.all.length) ? host.all : BUILTIN_COMMANDS.map(function (c) {
        return { name: c[0], label: c[1] }
      })
      var out = []
      for (var j = 0; j < pool.length; j++) {
        var r = pool[j]
        if (!r || !r.name || matched[r.name]) continue       // 宿主已经排出来的行不再重复
 // 与宿主同一位置判据：带 hint 的命令只在行首列
        if (!leading && r.hint) continue
        var score = Math.max(typoScore(q, r.name), typoScore(q, r.label || ''))
        if (score < 0) continue
        out.push({
          name: r.name,
          label: '/' + r.name + (r.label ? '　' + r.label : ''),
          description: String(r.description || ''),
          hint: '错拼兜底',
          rescue: r.name,
        })
        if (out.length >= 3) break
      }
      return out
    }

// ── 习惯学习 ──
// rememberWord / habitBoost：按次数记接受过的候选（localStorage，跨会话）。片段源：build-client。

    var HABIT_KEY = 'dsh-composer-ease:habit'
    var habitMap = {}
    var habitLoaded = false
    var habitSaveTimer = null

    function loadHabit() {
      if (habitLoaded) return
      habitLoaded = true
      try {
        var raw = window.localStorage.getItem(HABIT_KEY)
        var j = raw ? JSON.parse(raw) : null
        if (j && typeof j === 'object') {
          for (var k in j) if (Object.prototype.hasOwnProperty.call(j, k)) habitMap[k] = Number(j[k]) || 0
        }
      } catch (e) {}
    }

    function saveHabitSoon() {
      if (habitSaveTimer) return
      try {
        habitSaveTimer = setTimeout(function () {
          habitSaveTimer = null
          try { window.localStorage.setItem(HABIT_KEY, JSON.stringify(habitMap)) } catch (e) {}
        }, 400)
      } catch (e) {}
    }

 /** 记一次被接受（≤24 字）。 */
    function rememberWord(value) {
      var k = String(value == null ? '' : value)
      if (!k || k.length > 24) return
      loadHabit()
      habitMap[k] = (habitMap[k] || 0) + 1
      saveHabitSoon()
    }

 /** 习惯分 0~1（对数，6 次封顶）。 */
    function habitBoost(value) {
      loadHabit()
      var n = habitMap[String(value == null ? '' : value)] || 0
      if (!n) return 0
      return Math.min(1, Math.log(1 + n) / Math.log(6))
    }

// ── 提示词库（本地） ──
// 存的指令在 `/` 菜单里按名取用；同名覆盖，不联网。片段源：build-client。

    var PROMPT_KEY = 'dsh-composer-ease:prompts'
    var PROMPT_MAX = 60
    var promptList = null
 // 最近一段正常草稿（打开 `/` 菜单时输入框只剩命令串）
    var lastPromptDraft = ''

    function promptLoad() {
      if (promptList) return promptList
      promptList = []
      try {
        var raw = window.localStorage.getItem(PROMPT_KEY)
        var j = raw ? JSON.parse(raw) : null
        if (j && j.length) {
          promptList = j.filter(function (x) { return x && typeof x.name === 'string' && typeof x.text === 'string' })
        }
      } catch (e) {}
      return promptList
    }

    function promptSave() {
      try { window.localStorage.setItem(PROMPT_KEY, JSON.stringify(promptList.slice(0, PROMPT_MAX))) } catch (e) {}
    }

 /** 名字取正文首行、空白压平、最长 24 字。 */
    function promptNameOf(text) {
      var t = String(text || '').replace(/\s+/g, ' ').trim()
      return t ? t.slice(0, 24) : ''
    }

 /** 存一条提示词（同名覆盖，超上限丢最旧）。 */
    function promptRemember(text) {
      var raw = String(text || '').trim()
      if (!raw) return ''
      var name = promptNameOf(raw)
      var list = promptLoad()
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === name) { list.splice(i, 1); break }
      }
      list.unshift({ name: name, text: raw, at: Date.now() })
      if (list.length > PROMPT_MAX) list.length = PROMPT_MAX
      promptSave()
      return name
    }

    function promptFind(name) {
      var list = promptLoad()
      for (var i = 0; i < list.length; i++) if (list[i].name === String(name)) return list[i].text
      return ''
    }

    function promptDelete(name) {
      var list = promptLoad()
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === String(name)) { list.splice(i, 1); promptSave(); return true }
      }
      return false
    }

 /** `/` 菜单的提示词行 + 「保存当前草稿」。 */
    function promptRows(q) {
      var query = String(q || '').trim().toLowerCase()
      var list = promptLoad(), out = []
      for (var i = 0; i < list.length; i++) {
        var it = list[i]
        if (query && ('提示词：' + it.name + ' ' + it.text).toLowerCase().indexOf(query) < 0) continue
        out.push({
          name: '提示词：' + it.name,
          label: it.name,
          description: String(it.text).replace(/\s+/g, ' ').slice(0, 90),
          hint: '点击插入草稿',
        })
      }
      if (!query || '保存草稿为提示词'.indexOf(query) >= 0) {
        out.push({
          name: '保存草稿为提示词',
          label: '保存当前草稿为提示词',
          description: '把输入框里的内容存进提示词库（同名覆盖）',
          hint: '点击即存',
        })
      }
      return out
    }
 /** 记下草稿（命令行与空串不算）。 */
    function notePromptDraft(text) {
      var t = String(text || '')
      if (!t.trim() || t.charAt(0) === '/' || t.length > 4000) return
      lastPromptDraft = t
    }

    function promptFromDraft() {
      var cur = ''
      try { cur = lastComposer ? String(textOf(lastComposer) || '') : '' } catch (e) {}
      if (cur.trim() && cur.charAt(0) !== '/') return cur
      return String(lastPromptDraft || '')
    }

 /** 保存当前草稿为提示词。 */
    function promptRememberDraft() {
      var d = promptFromDraft()
      if (d && d.trim()) promptRemember(d)
    }

// ── 历史召回 ──
// ↑/↓ 翻发送过的 prompt，带前缀过滤（localStorage，50 条）。片段源：build-client。

    var HIST_KEY = 'dsh-composer-ease:prompt-history'
    var HIST_MAX = 50
    var histList = null
    var histCursor = -1
    var histTyped = ''

    function histLoad() {
      if (histList) return histList
      histList = []
      try {
        var raw = window.localStorage.getItem(HIST_KEY)
        var j = raw ? JSON.parse(raw) : null
        if (j && j.length) histList = j.filter(function (x) { return x && typeof x.t === 'string' })
      } catch (e) {}
      return histList
    }

    function histSave() {
      try { window.localStorage.setItem(HIST_KEY, JSON.stringify(histList.slice(0, HIST_MAX))) } catch (e) {}
    }

 /** 记下发出的 prompt（空白/过长/重复跳过）。 */
    function rememberPrompt(text) {
      var t = String(text || '').trim()
      if (!t || t.length > 20000) return
      var list = histLoad()
      if (list.length && list[0].t === t) return
      list.unshift({ t: t, at: Date.now() })
      if (list.length > HIST_MAX) list.length = HIST_MAX
      histSave()
    }

 /** 前缀过滤后的候选（新→旧）。 */
    function histMatches(prefix) {
      var p = String(prefix || '')
      return histLoad().filter(function (x) { return !p || x.t.indexOf(p) === 0 })
    }

 /** ↑ 到更早的一条（最旧则不动）。 */
    function histOlder(prefix) {
 // 沿开始翻之前的前缀过滤
      var pfx = histCursor >= 0 ? histTyped : String(prefix || '')
      var list = histMatches(pfx)
      if (!list.length) return null
      if (histCursor < 0) { histTyped = pfx; histCursor = 0 }
      else if (histCursor < list.length - 1) histCursor++
      return list[histCursor].t
    }

 /** ↓ 到更新的一条；越过最新还原前缀。 */
    function histNewer(prefix) {
      var pfx = histCursor >= 0 ? histTyped : String(prefix || '')
      var list = histMatches(pfx)
      if (!list.length || histCursor < 0) return null
      if (histCursor > 0) { histCursor--; return list[histCursor].t }
      histCursor = -1
      return histTyped
    }

    function histReset() { histCursor = -1 }


 /** 历史里「以同开头」的指令后面那条（下一步）。 */
    function nextStepCandidates(draft) {
      if (String(draft || '').trim()) return null
      var list = histLoad()
      if (list.length < 2) return null
      var key = String(list[0].t || '').slice(0, 6)
      if (!key) return null
      var out = []
      for (var i = 1; i < list.length; i++) {
        if (String(list[i].t || '').slice(0, 6) !== key) continue
        var nxt = String(list[i - 1].t || '')
        if (nxt && out.indexOf(nxt) < 0) out.push(nxt)
      }
      return out.length ? out.slice(0, 3) : null
    }

 /** 开头短语补全：补上历史指令剩下的半句（≥4 字才介入）。 */
    function historyPrefixTails(draft, max) {
      var d = String(draft || '').trim()
      if (d.length < 4) return []
      var out = []
      var seen = {}
      var list = histLoad()
      for (var i = list.length - 1; i >= 0 && out.length < (max || 3); i--) {
        var t = String(list[i].t || '')
        if (t.length <= d.length || t.indexOf(d) !== 0) continue
        var tail = t.slice(d.length)
        if (!tail || seen[tail]) continue
        seen[tail] = 1
        out.push({ tail: tail, full: t })
      }
      return out
    }

// ── 历史反向搜索（Ctrl+R） ──
// 浮层输入即过滤历史，↑/↓ 或 Ctrl+R 翻匹配，Enter/Tab 填回，Esc 取消。片段源：build-client。

    var histSearch = { open: false, root: null, head: null, input: null, list: null, items: [], index: 0, ed: null, q: '' }

 /** 命中的历史条目（子串匹配，新→旧）。 */
    function histSearchItems(q) {
      var s = String(q || '').toLowerCase()
      var src = histLoad(), out = []
      for (var i = 0; i < src.length; i++) {
        var t = String(src[i].t || '')
        if (s && t.toLowerCase().indexOf(s) < 0) continue
        out.push({ t: t, at: src[i].at || 0 })
      }
      return out.slice(0, 50)
    }

 /** 别的历史插件接管时让路。 */
    function histSearchRivalPresent() {
      try {
        if (document.getElementById && document.getElementById('__dsh-composer-history-search-style__')) return true
        var styles = document.querySelectorAll ? document.querySelectorAll('style') : []
        for (var i = 0; i < styles.length; i++) {
          var tx = String(styles[i].textContent || '')
          if (tx.indexOf('__dsh-composer-history-search__') >= 0 || tx.indexOf('dsh-ph-') >= 0) return true
        }
        if (document.querySelector && document.querySelector('[class*="__dsh-composer-history-search__"]')) return true
      } catch (e) {}
      return false
    }

    function ensureHistSearch() {
      if (histSearch.root && histSearch.root.parentNode) return histSearch.root
      var d = document.createElement('div')
      d.id = 'dsh-cp-histsearch'
      d.setAttribute('data-dsh-plugin', 'dsh-composer-ease')
      d.style.cssText = 'position:fixed;z-index:2147480100;display:none;box-sizing:border-box;min-width:340px;max-width:640px;' +
        'border:1px solid var(--dsw-alias-border-l2,#333);border-radius:8px;padding:8px 10px;' +
        'background:var(--dsw-alias-bg-layer-2,#1e1e1e);color:var(--dsw-alias-label-primary,inherit);' +
        'font:var(--dsw-font-xs,12.5px)/1.6 ui-monospace,Consolas,monospace;box-shadow:0 8px 24px rgba(0,0,0,.35)'
      var head = document.createElement('div')
      head.style.cssText = 'opacity:.65;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
      var inp = document.createElement('input')
      inp.type = 'text'
      inp.setAttribute('data-dce-hs-input', '1')
      inp.setAttribute('placeholder', '搜索历史…')
      inp.style.cssText = 'width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#3a3a3a);' +
        'border-radius:6px;background:transparent;color:inherit;font:inherit;padding:4px 6px;outline:none'
      var list = document.createElement('div')
      list.style.cssText = 'margin-top:6px;overflow-y:auto;max-height:220px'
      d.appendChild(head); d.appendChild(inp); d.appendChild(list)
      inp.addEventListener('input', function () {
        histSearch.q = String(inp.value || '')
        histSearch.index = 0
        histSearchPaint()
      })
      histSearch.root = d; histSearch.head = head; histSearch.input = inp; histSearch.list = list
      try { document.body.appendChild(d) } catch (e) {}
      return d
    }

    function histSearchPaint() {
      if (!histSearch.root) return
      histSearch.items = histSearchItems(histSearch.q)
      if (histSearch.index >= histSearch.items.length) histSearch.index = Math.max(0, histSearch.items.length - 1)
      try {
        var mark = histSearch.q ? '“' + histSearch.q + '”' : '（输入筛选）'
        var tally = histSearch.items.length ? (histSearch.index + 1) + '/' + histSearch.items.length : '0 条'
        histSearch.head.textContent = '反向搜索 ' + mark + '  ' + tally + '  · Enter 填入 · Esc 取消 · Ctrl+R 下一条'
      } catch (e) {}
      try {
        histSearch.list.innerHTML = ''
        if (!histSearch.items.length) {
          var empty = document.createElement('div')
          empty.textContent = '没有匹配的历史'
          empty.style.cssText = 'opacity:.5;padding:2px 4px'
          histSearch.list.appendChild(empty)
          return
        }
        histSearch.items.forEach(function (it, i) {
          var row = document.createElement('div')
          row.style.cssText = 'padding:3px 6px;border-radius:4px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' +
            (i === histSearch.index ? 'background:rgba(86,140,224,.22);box-shadow:inset 2px 0 0 0 #4c8dff;' : '')
          row.textContent = it.t.length > 160 ? it.t.slice(0, 157) + '…' : it.t
          row.onmousedown = function (ev) { ev.preventDefault(); histSearch.index = i; histSearchAccept() }
          histSearch.list.appendChild(row)
        })
      } catch (e2) {}
    }

    function histSearchOpen(ed) {
      histSearch.ed = ed || lastComposer
      histSearch.q = ''
      histSearch.index = 0
      histSearch.open = true
      ensureHistSearch()
      try { histSearch.input.value = '' } catch (e0) {}
      try {
        var box = composerOf(histSearch.ed) || histSearch.ed
        var r = box && box.getBoundingClientRect ? box.getBoundingClientRect() : null
        var vw = (typeof window !== 'undefined' && window.innerWidth) || 1024
        var vh = (typeof window !== 'undefined' && window.innerHeight) || 768
        var w = Math.min(520, Math.max(300, Math.round(vw * 0.36)))
        histSearch.root.style.width = w + 'px'
        if (r) {
          histSearch.root.style.left = Math.max(8, Math.min(Math.round(r.left), vw - w - 8)) + 'px'
          histSearch.root.style.bottom = Math.max(8, Math.round(vh - r.top + 6)) + 'px'
          histSearch.root.style.top = 'auto'
        }
      } catch (e1) {}
      histSearch.root.style.display = 'block'
      histSearchPaint()
      try { histSearch.input.focus() } catch (e2) {}
    }

    function histSearchClose(refocus) {
      histSearch.open = false
      if (histSearch.root) { try { histSearch.root.style.display = 'none' } catch (e) {} }
      if (refocus !== false && histSearch.ed && histSearch.ed.focus) {
        try { histSearch.ed.focus() } catch (e2) {}
      }
    }

    function histSearchStep(d) {
      if (!histSearch.items.length) return
      histSearch.index = (histSearch.index + d + histSearch.items.length) % histSearch.items.length
      histSearchPaint()
    }

    function histSearchAccept() {
      var it = histSearch.items[histSearch.index]
      if (!it) { histSearchClose(true); return }
      var ed = histSearch.ed || lastComposer
      histSearchClose(true)
      if (!ed) return
      suppressInput++
      try { setSelectionRange(ed, 0, textOf(ed).length) } catch (e) {}
      insertRich(ed, it.t)
      try { setSelectionRange(ed, it.t.length, it.t.length) } catch (e2) {}
    }

 /** 浮层开着时的键；返回 true 表示已消化。 */
    function onHistSearchKey(ev) {
      var k = ev.key
      if (k === 'Escape') { ev.preventDefault(); histSearchClose(true); return true }
      if (k === 'Enter' || k === 'Tab') { ev.preventDefault(); histSearchAccept(); return true }
      if (k === 'ArrowDown' || (ev.ctrlKey && (k === 'r' || k === 'R'))) {
        ev.preventDefault(); histSearchStep(1); return true
      }
      if (k === 'ArrowUp') { ev.preventDefault(); histSearchStep(-1); return true }
 // 焦点回到编辑器：收掉浮层，把键交回
      if (ev.target !== histSearch.input) { histSearchClose(true); return false }
      return true
    }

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

// ── 输入事件层 ──
// beforeinput/input：补闭符、收尾、未闭合引号标红、触发源。片段源：build-client 拼回 lib/client.js。

    function textBeforeCaret(ed) {
      try {
        if (isText(ed)) return ed.value.slice(0, ed.selectionStart)
        var sel = window.getSelection(); if (!sel.rangeCount) return ''
        var r = sel.getRangeAt(0).cloneRange()
        var root = composerOf(ed) || document.body
        r.selectNodeContents(root); r.setEnd(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset)
        return r.toString()
      } catch (e) { return '' }
    }

 /* 模块层声明：apply() 里的变量在模块层读不到（ReferenceError 被吞 → 标红永不出现）。 */
    var quoteLintTimer = null

 /** 未闭合引号计数：词中撇号（' ’）不算。 */
    function unclosedQuoteCount(text) {
      var s = String(text || ''), n = 0
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i)
        if (!isQuoteChar(c)) continue
        if (c === '\u0027' || c === '\u2019') {
          var pv = s.charAt(i - 1), nx = s.charAt(i + 1)
          if (/[A-Za-z0-9]/.test(pv) && /[A-Za-z0-9]/.test(nx)) continue
        }
        n++
      }
      return n
    }
    function lintQuotes(ed) {
      if (!ed) return
      var box = composerOf && composerOf(ed) || ed
      if (!box || !box.setAttribute) return
      var t = ''
      try { t = textOf(ed) || '' } catch (e) { t = '' }
      var bad = unclosedQuoteCount(t) % 2 === 1
      paintQuoteWarn(ed, bad ? unmatchedQuoteIndex(t) : -1)   // 只画在那个没闭合的引号底下
      try {
        if (bad) {
          box.setAttribute('data-dce-quote-warn', '1')
 // 只留波浪线，不挂文字
          box.setAttribute('data-dce-quote-hint', '')
        } else {
 // 置 '0' 而非删除：CSS 只认 =1
          box.setAttribute('data-dce-quote-warn', '0')
          box.setAttribute('data-dce-quote-hint', '')
          if (box.removeAttribute) box.removeAttribute('title')
        }
      } catch (e) {}
    }

    function scheduleQuoteLint(target) {
      if (quoteLintTimer) clearTimeout(quoteLintTimer)
      quoteLintTimer = setTimeout(function () { try { lintQuotes(target) } catch (e) {} }, 120)
    }
 /* 行首注释（// # <!-- --）不提示；字符串里照旧补。 */
    var COMMENT_LINE = /^\s*(\/\/|#|<!--|--)/
 /* 词法上下文：注释里不提示；字符串里只留词/历史类候选。 */
    var inStringNow = false
    function onInput(ev) {
      try { scheduleQuoteLint(ev && ev.target) } catch (e0) {}   // 引号未闭合标红（不阻断输入）
 // 三种触发：'/' 与 '@'（交给宿主）、标识符 2 字起自动弹
      var ed = composerOf(ev.target)
      if (!ed) return
      if (suppressInput > 0) { suppressInput--; return }   // 这是接受候选时自己插的，别再弹
      if (autoGhostText) hideAutoGhost()
      try { notePromptDraft(textOf(ed)) } catch (ePD) {}
    dbg('input', { ed: ed, data: ev && ev.data, itype: ev && ev.inputType,
                   composing: composing || (ev && ev.isComposing), before: textBeforeCaret(ed) })
      if (composing || (ev && ev.isComposing)) { if (popup.open) closePopup(); return }   // IME 合成中不补全
 // 粘贴/拖入：收掉残留弹层与灰字，不为粘贴内容补全
      var itype = ev && ev.inputType ? String(ev.inputType) : ''
      if (itype.indexOf('Paste') >= 0 || itype.indexOf('Drop') >= 0) { closePopup(); return }
      lastSelText = ''
 // 全角/中文成对符：IME 合成可能无 keydown，走 beforeinput
      var b0 = textBeforeCaret(ed)
      var prev = b0.slice(-1)
      var want = PAIRS[prev]
 // `“文字` 末尾再打 `“` 是闭合，不再补 `”`
 // 全角括号开关：把合成的 （/【 换成半角对子
 // FW_TO_ASCII 在 10-foundation 模块级，此处不要用 var 遮蔽
      var keyJustHandled = fwKeyHandled
      fwKeyHandled = false
      if (fwHalf() && FW_TO_ASCII[prev] && !keyJustHandled) {
        var asciiOpen = FW_TO_ASCII[prev]
        var asciiClose = PAIRS[asciiOpen] || ''
        if (replaceLiveCharBeforeCaret(ed, prev, asciiOpen + asciiClose)) return
      }
 // 闭符走同一原语：原位换成半角（删+再插在 Lexical 上不落地）
      if (fwHalf() && FW_CLOSE_ASCII[prev] && !keyJustHandled) {
        var ac = FW_CLOSE_ASCII[prev]
        var atClose = textBeforeCaret(ed).length - 1
 // 光标后已有半角闭符 → 越过：抹掉刚落下的全角那个
        var nextClose = textOf(ed).charAt(atClose + 1)
        if (nextClose === ac) { if (replaceLiveCharBeforeCaret(ed, prev, '')) return }
        else if (replaceLiveCharBeforeCaret(ed, prev, ac)) return
      }
      if (want && prev.charCodeAt(0) > 127 && !keyJustHandled && caretChar(ed, +1) !== want
          && !isUnbalancedBefore(b0.slice(0, -1), prev, want)
          && shouldPair(b0.slice(0, -1), caretChar(ed, +1), prev)) {
        suppressInput++
        try {
          if (replaceBeforeCaret(ed, 1, prev + want)) {
            var pairText = textOf(ed)
            setCaret(ed, b0.length)
            placeCaretVerified(ed, b0.length, pairText)
            ensureCaretAt(ed, b0.length)
            return
          }
        } finally { suppressInput-- }
      }
      var before = textBeforeCaret(ed)
      lastComposer = ed

      maybeSignature(ed)

      var lex = lexicalContext(before)
      inStringNow = (lex.state === 'string')
      if (lex.state === 'line' || lex.state === 'block') { if (popup.open) closePopup(); hideHint(); return }
 // 字符触发（. ( :）：有 provider 认领才查，否则不提示
      if (varsOn() && /;\w*$/.test(before)) {
        variableCandidates(ed, before).then(function (vars) {
          if (!vars) { if (popup.open) closePopup(); return }
          popup.items = vars.slice(0, 6); popup.index = 0; renderPopup(ed); hideGhost()
        }).catch(function () {})
        return
      }
      if (/[.(:]$/.test(before)) {
        var tch = before.charAt(before.length - 1)
        providerCandidates('', tch).then(function (items) {
          if (!items || !items.length) { if (popup.open) closePopup(); return }
          popup.items = items.slice(0, 12); popup.index = 0; renderPopup(ed); hideGhost()
        }).catch(function () {})
        return
      }
      var m = before.match(/(^|\s)([/@])([A-Za-z0-9_.\\/:,-]*)$/)
      if (m) {
 // '/' 与 '@' 归宿主触发菜单，插件不插手
        if (popup.open) closePopup()
        return
      }
      var w = before.match(/([A-Za-z_][A-Za-z0-9_]{1,}|[\u4e00-\u9fff]{1,})$/)
      if (w) {
        var tok = w[1]
 // 汉字无空格分词：取最后 4 个字当前缀
        if (/^[\u4e00-\u9fff]+$/.test(tok)) {
 // 中文至少 2 字才提示
          if (tok.length < 2) { if (popup.open) closePopup(); return }
          if (tok.length > 4) tok = tok.slice(-4)
        }
        lastToken = tok
        fetchCandidates(lastToken, ed)
        return
      }
      if (popup.open) closePopup()
    }
 /* 框选 + 打符号：半角走 keydown；全角/IME 走 beforeinput（判定在 beforeinput，落地等原生插完再收尾，不拦默认）。 */
    function textOf(ed) { return isText(ed) ? String(ed.value || '') : flatText(ed) }
 /** 删绝对偏移处的那个字符。 */
    function deleteAt(ed, off) {
      try {
        if (isText(ed)) {
          var next = ed.value.slice(0, off) + ed.value.slice(off + 1)
          var desc = null
          try {
            desc = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
          } catch (e0) { desc = null }
          if (desc && desc.set) desc.set.call(ed, next)   // 受控组件只认原型 setter
          else ed.value = next                            // 没有描述符的环境直接赋值
          ed.selectionStart = ed.selectionEnd = off
          ed.dispatchEvent(new Event('input', { bubbles: true }))
          return
        }
        setSelectionRange(ed, off, off + 1)
        document.execCommand('delete')
      } catch (e) {}
    }
    function onBeforeInput(ev) {
      try {
        var ed = composerOf(ev.target)
        if (!ed) return
 // 合成期间不插手（否则一个 “ 会变 “”“）
        if (composing || (ev && ev.isComposing) || /^insertComposition/.test(String(ev && ev.inputType || ''))) return
        flushCaretFix()          // 同上：先让上一键挂起的光标复位落地，再读状态
        if (suppressInput > 0) return
        var data = ev && typeof ev.data === 'string' ? ev.data : ''
    dbg('beforeinput', { ed: ed, data: data, itype: ev && ev.inputType, before: textBeforeCaret(ed), composing: composing })
        if (data.length !== 1 || composing) return
 // 空框首字：Lexical 不派发 input；全角闭符换算/越过在这里补一次
        if (fwHalf() && FW_CLOSE_ASCII[data] && textOf(ed) === '') {
          ev.preventDefault()
          var acEmpty = FW_CLOSE_ASCII[data]
 // 不抢先插：宿主可能已落了一个，等一拍再补差
          setTimeout(function () {
            try {
              var cur = textOf(ed)
              if (cur === '') { suppressInput++; try { insertAtomic(ed, acEmpty) } finally { suppressInput-- } }
              else if (cur === data) { suppressInput++; try { replaceBeforeCaret(ed, 1, acEmpty) } finally { suppressInput-- } }
            } catch (e) {}
          }, 140)
          return
        }
 // 上屏的是闭符且光标后已有闭符 → 越过（闭符不在 PAIRS，要排在前）
        var nextChSkip = caretChar(ed, +1)
 // 全角闭符按半角同族判越过
        var skipTwin = (fwHalf() && FW_CLOSE_ASCII[data]) ? FW_CLOSE_ASCII[data] : data
        if (CLOSERS[data] && (nextChSkip === data || nextChSkip === skipTwin || (isQuoteChar(data) && isQuoteChar(nextChSkip)))) {
 // preventDefault 拦不住 → 插完再删
          ev.preventDefault()
          pendingFix = { ed: ed, open: data, close: data, off: caretPos(ed), len: textOf(ed).length, action: 'skip' }
          soon(flushBeforeFix)
          return
        }
        if (!PAIRS[data] && !CLOSERS[data] && !SURROUND_ONLY[data]) return
 // < 等只在有选区时框；无选区交给原生按字面插
        if (SURROUND_ONLY[data] && !selectedText(ed)) return
        var open = data, close = PAIRS[open] || SURROUND_ONLY[open]
 // IME 对同一键交替给 “ 和 ”：上屏成闭符时按对框
        if (!close && CLOSERS[data]) { open = CLOSERS[data]; close = data }
        var selTxt = selectedText(ed)
        if (selTxt) {
 // 框选也认全角括号开关（换算只在这层做一次，别与 decideType 重复）。
          ev.preventDefault()      // 文本域认这次取消；真 Lexical 不认（2026-10-20 探针：照样把选区替成那一个字符）
 // 断掉传播：宿主监听在根节点上，不拦会再替一次选区
          try { ev.stopImmediatePropagation && ev.stopImmediatePropagation() } catch (e1) {}
          try { ev.stopPropagation() } catch (e2) {}
          var bfSel = textBeforeCaret(ed)
          var selEnd = bfSel.length + selTxt.length
          if (close === open && isUnbalancedBefore(bfSel, open, close)) {
 // 前面已有未闭合同引号 → 补闭合，不是再框一层
            setCaret(ed, selEnd)
            insertText(ed, open)
            return
          }
          if (isText(ed)) { wrapSelection(ed, open, selTxt, close); return }
 // Lexical 会把选区替成开符 → 框完后删掉多出来的那个
          pendingFix = { ed: ed, open: open, close: close, off: bfSel.length - selTxt.length, selTxt: selTxt, action: 'surround' }
          wrapSelection(ed, open, selTxt, close)
          soon(flushBeforeFix)
          return
        }
        var before = textBeforeCaret(ed)
        var off = before.length
        var next = caretChar(ed, +1)
 // 决策同 keydown：decideType 给 open/close，这里只落地
        var keyHandled = fwKeyHandled
        fwKeyHandled = false
 // 闭符落在该开对的位置 → 落定后把开符补在前面；前面悬同族开符时按闭合字面落（不镜像）。
        var mirror = shouldMirrorCloser(before, data)
        var d = decideType(mirror ? CLOSERS[data] : open, { before: before, after: next, selection: '', fwHalf: fwHalf() && !keyHandled })
        if (mirror) {
          if (d.action !== 'pair') return       // 其余情形按字面落地
          pendingFix = { ed: ed, open: CLOSERS[data], close: data, off: off, len: before.length, action: 'mirror' }
          soon(flushBeforeFix)
          return
        }
        if (d.action === 'insert') return      // 让原生插一个，零干预
        pendingFix = { ed: ed, open: d.open, close: d.close, off: off, len: before.length, action: d.action }
        soon(flushBeforeFix)
      } catch (e) {}
    }

 /* 点击弹层外收起（点弹层内是接受，由行自己处理）。 */
    function onPressOut(ev) {
      if (!popup.open) return
      var t = ev && ev.target
      if (popup.root && t && popup.root.contains && popup.root.contains(t)) return
      closePopup()
    }

    function onBlurOut(ev) {
      var ed = composerOf(ev.relatedTarget)
      if (!ed && popup.open) closePopup()
    }

 /* ── 宿主输入触发源：只给 candidates / onPick，弹层与触发字符归宿主。 ── */
 // 严格配对开关：localStorage，默认 false，由 '/' 菜单切换。
 // 借宿主命令表：与「指令」组同拍落地 + 错拼补行；取不到就立即返回。
    function hostCommands(ctx, session, req) {
      var cu = null
      try { cu = ctx && typeof ctx.get === 'function' ? ctx.get('commandUi') : null } catch (e) { cu = null }
      if (!cu || typeof cu.candidates !== 'function') return Promise.resolve(null)
      var full = { query: '', position: (req && req.position) || 'leading', signal: req && req.signal }
      try {
        return Promise.resolve(cu.candidates(session, req)).then(function (matched) {
          return Promise.resolve(cu.candidates(session, full)).then(function (all) {
            return { matched: matched || [], all: all || [] }
          })
        }).catch(function () { return null })
      } catch (e) { return Promise.resolve(null) }
    }
    function buildTriggerSources(ctx) {
      var slashSource = {
        trigger: '/',
        name: '便捷输入框',            // 与宿主的「指令」组并列；同 trigger 下 name 重复会抛
 // 宿主按 order 升序排：指令=1、技能=2；开关组放最上面 → order 0
        order: 0,
        showGroupTitle: true,
        candidates: function (session, req) {
          var q = String((req && req.query) || '').trim()
 // 也按 query 过滤：宿主那组消失时本组不要独留
          var rows = slashRows().filter(function (r) {
            if (!q) return true
            return looseScore(q, r.name) >= 0 || looseScore(q, r.label || '') >= 0
          })
          var prompts = promptRows(q)
          return hostCommands(ctx, session, req).then(function (host) {
            var leading = !req || req.position !== 'inline'
            return rows.concat(prompts, rescueRows(q, host, leading))
          })
        },
        onPick: function (pick) {
          var cand = (pick && pick.candidate) || {}
 // 错拼兜底行：补成真命令名再交给宿主
          if (cand.rescue) return { text: '/' + String(cand.rescue) + ' ' }
          if (String(pick.candidate.name) === '引号模式') setQuoteMode(quoteMode() === 'auto' ? 'warn' : 'auto')
          if (String(pick.candidate.name) === '重置插件设置') resetSettings()
          if (String(pick.candidate.name) === '全角括号') setFwHalf(!fwHalf())
          if (String(pick.candidate.name) === '严格配对') setPairStrict(!pairStrict())
          var pickName = String(pick.candidate.name)
          if (pickName === '候选类型') cycleKindPreset()
          if (pickName === '保存草稿为提示词') {
            promptRememberDraft()
            return { text: '' }
          }
          if (pickName.indexOf('提示词：') === 0) return { text: promptFind(pickName.slice(4)) }
          return { text: '' }        // 清掉输入框里的 '/'，不插入任何文字
        },
      }
      return [slashSource]
    }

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

// ── 输入法合成层 ──
// compositionstart/compositionend：记下会被浏览器吃掉的选区，上屏后按快照还原。片段源：build-client 拼回 lib/client.js。

    var imeSnap = null
    function onCompositionStart(ev) {
      var ed = composerOf(ev.target)
      if (!ed) return
      composing = true
      caretEpoch++            // 输入法接管：作废我们自己挂起的光标复位，别跟它抢
      closePopup()            // 连灰字一起收起来（hideGhost 在 closePopup 里）
 // 选区马上就没了：现在记下起点与内层
      var selTxt = selectedText(ed)
      imeSnap = selTxt ? { ed: ed, start: Math.max(0, textBeforeCaret(ed).length - selTxt.length), inner: selTxt } : null
    }
    function onCompositionEnd(ev) {
      var ed = composerOf(ev.target)
      if (!ed) return
      composing = false
      var snap = imeSnap
      imeSnap = null
      if (snap && snap.ed === ed) { try { repairImeSurround(snap) } catch (e) {} }
 // 上屏后按新内容重新判一次（中文词补全走这条路）
      try { onInput({ target: ev.target }) } catch (e) {}
    }

// ── 设置页座位 ──
// 开关搬到设置页（settings.general.item），不占高频触发位。片段源：build-client 拼回 lib/client.js。

 /* 执行一行设置（与 / 菜单同一份实现）。 */
    function runSettingRow(name) {
      if (name === '引号模式') setQuoteMode(quoteMode() === 'auto' ? 'warn' : 'auto')
      else if (name === '候选类型') cycleKindPreset()
      else if (name === '全角括号') setFwHalf(!fwHalf())
      else if (name === '严格配对') setPairStrict(!pairStrict())
      else if (name === '词典兜底') setWordsOn(!wordsOn())
      else if (name === '行内建议') setInlineOn(!inlineOn())
      else if (name === '重置插件设置') resetSettings()
    }

 /** 注册设置页那一行；拿不到 slots 服务返回 false。 */
    function mountSettingsSeat(ctx) {
      var mark = function (v) { try { window.__DSE_SETTINGS_SEAT__ = v } catch (e) {} }
      try {
        if (!ctx || typeof ctx.inject !== 'function') { mark('no-inject'); return false }
        ctx.inject(['slots'], function (scope) {
          try {
            var slots = scope && scope.slots
            if (!slots || typeof slots.inject !== 'function') { mark('no-slots'); return }
            slots.inject('settings.general.item', function () {
              return slots.register({ name: 'settings.general.item', id: 'composer-ease', order: 60 }, SettingsSeatRow)
            })
            mark('ok')
          } catch (e) { mark('reg-err:' + (e && e.message)) }
        })
        return true
      } catch (e) { mark('err:' + (e && e.message)); return false }
    }

 /** 一行设置：五个开关平铺（宿主 React）；点一下就地刷新。 */
    function SettingsSeatRow() {
      var R = (typeof React !== 'undefined' && React) || (typeof window !== 'undefined' && window.React)
      if (!R || !R.createElement) return null
      var st = R.useState(0)
      var bump = st[1]
      var rows = settingsRows().filter(function (r) { return r && r.name })
      return R.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' } },
        R.createElement('span', { style: { fontWeight: 600 } }, '便捷输入框'),
        rows.map(function (r, i) {
          return R.createElement('button', {
            key: r.name,
            type: 'button',
            title: r.description || '',
            onClick: function () { try { runSettingRow(r.name) } catch (e) {} bump(function (n) { return n + 1 }) },
            style: { padding: '4px 10px', borderRadius: '999px', border: '1px solid #d0d0d0', background: '#fff', cursor: 'pointer', font: 'inherit' }
          }, r.label || r.name, i >= 0 ? '' : '')
        })
      )
    }

// ── 装载与卸载 ──
// apply：单例守卫、输入触发源注册、事件监听与卸载。片段源：build-client 拼回 lib/client.js。

    function apply(ctx) {
 // 先跑设置迁移（旧默认值不该粘住）
      migrateSettings()
 // 单例：重复装载会让一次按键被两套监听各处理一遍
      if (typeof window !== 'undefined' && window.__DSH_COMPOSER_PRO_APPLIED__) {
        try { console.warn('[dsh-composer-ease] already applied, skip duplicate mount') } catch (e) {}
        return function () {}
      }
      if (typeof window !== 'undefined') window.__DSH_COMPOSER_PRO_APPLIED__ = true
      try {
        var strays = document.querySelectorAll('#dsh-cp-popup, #dsh-cp-ghost')
        for (var si = 0; si < strays.length; si++) strays[si].parentNode && strays[si].parentNode.removeChild(strays[si])
      } catch (e) {}
 /* 宿主输入触发源：ctx.inject([...], scope => …)；dsh.client.inject 与 exports.inject 都要声明 inputTriggers。 */
      try {
        if (!(typeof window !== 'undefined' && window.__DSE_BUILTIN_PROVIDERS__)) {
          registerBuiltinProviders()
          try { window.__DSE_BUILTIN_PROVIDERS__ = 1 } catch (e1) {}
        }
      } catch (e) {}
      try { exposeProviderApi(ctx) } catch (e) {}
      var seatOk = false
      try { seatOk = mountSettingsSeat(ctx) } catch (e) {}
      try { window.__DSE_SETTINGS_SEAT_OK__ = seatOk } catch (e0) {}
      var unwatchTriggers = []
      try { if (typeof window !== 'undefined') window.__DSE_TRIGGER_SOURCES__ = 0 } catch (e) {}
      var mountSources = function (svc) {
        if (!svc || typeof svc.registerSource !== 'function') return
        buildTriggerSources(ctx).forEach(function (src) {
          try {
            var off = svc.registerSource(src)
            unwatchTriggers.push(off)
            try { window.__DSE_TRIGGER_SOURCES__ = (window.__DSE_TRIGGER_SOURCES__ || 0) + 1 } catch (e) {}
          } catch (e) {
            try { console.warn('[dsh-composer-ease] registerSource 失败:', src.name, e && e.message) } catch (e2) {}
          }
        })
      }
      try {
        if (ctx && typeof ctx.inject === 'function') {
          ctx.inject(['inputTriggers'], function (scope) { mountSources(scope && scope.inputTriggers) })
        } else {
          mountSources((ctx && typeof ctx.get === 'function') ? ctx.get('inputTriggers') : null)
        }
      } catch (e) {
        try { console.warn('[dsh-composer-ease] 触发源注册异常:', e && e.message) } catch (e2) {}
      }
      var d = document
 // 挂 window capture（要早于宿主在编辑器根节点上的监听）
      var win = (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') ? window : null
      var keyHost = win || d
      keyHost.addEventListener('keydown', onKeyDown, true)
      keyHost.addEventListener('beforeinput', onBeforeInput, true)
 // ── 引号未闭合标红（不阻断输入）──
      if (document.getElementById && !document.getElementById('dce-quote-style')) {
        var st = document.createElement('style')
        st.id = 'dce-quote-style'
 // 波浪线由 paintQuoteWarn() 画在文字底边（覆盖层）；不再挂 ::after 文字提示。
        st.textContent = '[data-dce-quote-warn="1"]{background:none!important}'
        try { document.head && document.head.appendChild(st) } catch (e) {}
      }
      d.addEventListener('input', onInput, true)
      d.addEventListener('mousedown', onPressOut, true)   // 鼠标一点就收，与方向键同口径
      d.addEventListener('focusout', onBlurOut, true)
      d.addEventListener('compositionstart', onCompositionStart, true)
      d.addEventListener('compositionend', onCompositionEnd, true)
      return function () {
        keyHost.removeEventListener('keydown', onKeyDown, true)
        keyHost.removeEventListener('beforeinput', onBeforeInput, true)
        d.removeEventListener('input', onInput, true)
        d.removeEventListener('mousedown', onPressOut, true)
        d.removeEventListener('focusout', onBlurOut, true)
        d.removeEventListener('compositionstart', onCompositionStart, true)
        d.removeEventListener('compositionend', onCompositionEnd, true)
        for (var ui = 0; ui < unwatchTriggers.length; ui++) { try { unwatchTriggers[ui]() } catch (e) {} }
        if (typeof window !== 'undefined') { window.__DSH_COMPOSER_PRO_APPLIED__ = false; window.__DSE_TRIGGER_SOURCES__ = 0 }
        closePopup()
      }
    }

    exports.apply = apply
    exports.__providerList__ = function () { return PROVIDERS.map(function (x) { return x.id }) }
    exports.inject = ['inputTriggers']   // 宿主输入触发服务：不声明则 scope 里拿不到（官方用法同）
    startStepWatch(document)
    startTurnWatch(document)
 // 预热上下文词：首次扫描放空闲时
    try { setTimeout(function () { try { contextWords(lastComposer || null) } catch (eW) {} }, 600) } catch (eS) {}
    try { setTimeout(function () { try { fetch(ROUTE_WORDS + '?prefix=a&words=1'); fetch(ROUTE_SYMBOLS + '?prefix=a') } catch (eF) {} }, 300) } catch (eS2) {}

exports.__helpers__ = { expandVariables: expandVariables, variableCandidates: variableCandidates, signatureLookup: signatureLookup, extractFailFiles: extractFailFiles, setFailFiles: setFailFiles, lexicalContext: lexicalContext, classifyStep: classifyStep, noteStep: noteStep, lastStep: lastStep, suggestAfterStep: suggestAfterStep, nextStepCandidates: nextStepCandidates, scenarioOf: scenarioOf, setScenarioDraft: setScenarioDraft, historyPrefixTails: historyPrefixTails, rememberPrompt: rememberPrompt, histOlder: histOlder, histNewer: histNewer, histReset: histReset, rememberWord: rememberWord, habitBoost: habitBoost, shouldMirrorCloser: shouldMirrorCloser, builtinSources: builtinSources, gracefulFilter: gracefulFilter, scoreItem: scoreItem, matchQuality: matchQuality, usageScore: usageScore, noteAccepted: noteAccepted, decideType: decideType, buildTypeEdits: buildTypeEdits, autoCloseMode: autoCloseMode, setAutoCloseMode: setAutoCloseMode, shouldAutoCloseBefore: shouldAutoCloseBefore, AC_MODES: AC_MODES, AC_BEFORE_QUOTES: AC_BEFORE_QUOTES, AC_BEFORE_BRACKETS: AC_BEFORE_BRACKETS, pairStrict: pairStrict, setPairStrict: setPairStrict, migrateSettings: migrateSettings, resetSettings: resetSettings, fwHalf: fwHalf, setFwHalf: setFwHalf, repairWrapDup: repairWrapDup, unclosedQuoteCount: unclosedQuoteCount, expandSnippet: expandSnippet, isKindOn: isKindOn, toggleKind: toggleKind, kindPresetLabel: kindPresetLabel, cycleKindPreset: cycleKindPreset, quoteMode: quoteMode, setQuoteMode: setQuoteMode, lintQuotes: lintQuotes, quoteCount: quoteCount, buildTriggerSources: buildTriggerSources, settingsRows: settingsRows, looseScore: looseScore, typoScore: typoScore, rescueRows: rescueRows, inCommentLine: inCommentLine, PAIRS: PAIRS, PAIRED_CHAR: PAIRED_CHAR, CLOSERS: CLOSERS, shouldPair: shouldPair, tokenBefore: tokenBefore, keyAction: keyAction, docWords: docWords, langHint: langHint, inferLang: inferLang, inferLangVote: inferLangVote, watermarkFor: watermarkFor, conversationText: conversationText, contextWords: contextWords, contextReset: function () { ctxCache.at = 0; ctxCache.words = [] }, caretChar: caretChar, caretOffset: caretOffset, flatText: flatText,
  registerProvider: registerProvider, providerCandidates: providerCandidates, exposeProviderApi: exposeProviderApi, rememberServerItems: rememberServerItems, serverCacheView: serverCacheView,
  __providerList__: function () { return PROVIDERS.map(function (x) { return x.id }) }, wordsOn: wordsOn, setWordsOn: setWordsOn, histSearchItems: histSearchItems, histSearchRivalPresent: histSearchRivalPresent, turnSuggestions: turnSuggestions, turnIsBusy: turnIsBusy, promptRows: promptRows, promptRemember: promptRemember, promptDelete: promptDelete, promptFind: promptFind, promptRememberDraft: promptRememberDraft }

    return module.exports
  },
})
