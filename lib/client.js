// dsh-composer-ease —— 浏览器半边：键位层 + 补全弹层。
// 形态：宿主模块图里的一个 bundle（照 dsh-skill-meter / dsh-model-priority 的头尾抄结构），
// 不 require 任何第三方包（动态包里也只拿得到宿主 react，本件用不到）。
// 行为参照 参考实现（MIT）：自动配对、环绕选区、输入闭合符跳过、删除空对、Ctrl+Space 补全。
// **未复制 参考实现 源码**，只对齐交互；出处见 README 的「来源」节。
// 补全两类（加第 2 类）：
// 1) 本文词（参考实现的 word based suggestions 口径）：草稿里出现过的标识符，本地即时算，不等网络；
// 2) 语言词表：HTML 标签 / JS·Python·Java 关键字 / CSS 属性名，服务端 lib/words.js 供，
// 数据借自 monaco-editor、codemirror、MDN BCD（均为宽松许可，源地址与 commit 见 words.js 头部与 THIRD-PARTY.md）。
// 触发：'/' 与 '@'，以及**打满两个标识符字符就自动弹**（参考实现 手感）；Tab/Enter 接受、Esc 关、上下选。
// 注意：本文件由 tools/build-client.mjs 从 lib/client/*.js 生成，**不要直接改**。
// 改片段：lib/client/10-foundation.js、11-offset.js、12-type.js、15-lexical.js、16-signature.js、17-vars.js、20-pairing.js、30-popup.js、40-language.js、41-stepwatch.js、42-turnwatch.js、44-providers.js、45-settings.js、46-habit.js、47-prompts.js、49-history.js、49-histsearch.js、50-caret.js、60-keys.js、70-input.js、72-flush.js、75-ime.js、78-settings-seat.js、80-apply.js

window.__ModuleLoader__.load({
  id: 'dsh-composer-ease',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

// ── 模块：表与文本工具 ────────────────────────────────
// 成对符号表（PAIRS/CLOSERS/家族/奇偶判据）、shouldPair、以及 contenteditable 的取文/摆光标/插字原语。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var ROUTE_WORDS = '/dsh-composer-ease/words'
    var ROUTE_SYMBOLS = '/dsh-composer-ease/symbols'
 // 加全角/中文成对符：实测「输入（ 只出（」——中文输入法下原来完全没有配对。
 // 全角走 input 事件那条补配对（IME 合成的字符不一定有对应的 keydown）。
    var PAIRS = { '(': ')', '[': ']', '{': '}', '`': '`', '"': '"', "'": "'",
                  '（': '）', '【': '】', '「': '」', '『': '』', '《': '》', '〈': '〉', '“': '”', '‘': '’' }
    var CLOSERS = { ')': '(', ']': '[', '}': '{', '`': '`', '"': '"', "'": "'",
                    '）': '（', '】': '【', '」': '「', '』': '『', '》': '《', '〉': '〈', '”': '“', '’': '‘' }

 // ── 纯逻辑（selftest 直接喂）───────────────────────────────────────────
 /** **成对家族**：所有成对符号的开符与闭符（半角 + 中文标点）。
 * 三条反馈同一类：①有前引号再打引号出两个 ②中文模式打引号变多个
 * ③括号也一样（`(` 后面再打 `(` 会变 `(()`）——所以守卫要从「引号」扩到整个家族：
 * 光标前一个字符是家族里的任意成员时，只插一个字符、不补对。 */
    var PAIRED_CHAR = /[()[\]{}（）【】「」『』《》〈〉“”‘’"'`]$/

 /** 光标前这段文字里，`open` 是否处在一个**没闭合**的状态。
 * 一次反馈就是这个漏的：
 * 原来只看前一个字符（`PAIRED_CHAR`），当前面是「好」这种正文时看不到更早那个开符，
 * 于是又补一对，得到 `"你好""`。对称引号按奇偶判，非对称按开符多于闭符判。 */
 /* 引号家族（根因）：全角 “ 与半角 " 在判定里必须算同一个"引号位"，
 * 否则中文输入法下混着打就永远被判成"没有开符"，于是一路补对、各处冒出多个引号。
 * 规则只有一条：**引号永远成对，家族内合计字符数为奇 = 还有未闭合的引号**。
 * 括号不进家族：`（` 与 `(` 语义不同，混用不算一对。 */
    var QUOTE_FAMILY = '"\u201c\u201d\u201e\u201f\uff02\u0027\u2018\u2019\u201a\u201b\uff07'
    function isQuoteChar(ch) { return !!ch && QUOTE_FAMILY.indexOf(ch) >= 0 }
    function quoteCount(text) {
      var q = String(text || ''), n = 0
      for (var i = 0; i < q.length; i++) if (QUOTE_FAMILY.indexOf(q[i]) >= 0) n++
      return n
    }

 /** 没闭合的那个引号在全文里的下标（撇号不算，与 unclosedQuoteCount 同口径）。
 * 标红要画在**这个字符**底下，而不是整行：一行里只有一个引号真的有问题。 */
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
 // 引号按家族奇偶判：`“你好` 与 `"你好` 同为未闭合，混着打也算一对
      if (isQuoteChar(open) || isQuoteChar(close)) return quoteCount(s) % 2 === 1
      var o = 0, c = 0
      for (var i = 0; i < s.length; i++) {
        if (s[i] === open) o++
        else if (close !== open && s[i] === close) c++
      }
      return close === open ? (o % 2 === 1) : (o > c)
    }
 /** 光标前那一段的最后是不是「一个**非空**成对符号的闭符」——即这块内容已经被框好了。
 * 用来挡「框完再打一次闭符，于是多堆一个」：`"你好"` 再打 `"` 不该变成 `"你好""`。
 * **空对（`""`、`()`）不算**：连打引号/括号是「写 ``` 围栏」那类正常用法，见行为矩阵里的连按用例。 */
    function alreadyClosedBefore(before, open, close) {
      var s = String(before || '')
      if (s.length < 3) return false                        // 至少要「开符 + 一个字符 + 闭符」
 // 只认「同字符」的已闭合（`"abc"` 后再打 " 才跳过）。
 // 混宽一律不吞 —— 那是的一次反馈。
      if (s.charAt(s.length - 1) !== close) return false
      if (s.charAt(s.length - 2) === open) return false     // 空对：放行（连按引号仍要能打出来）
      return isUnbalancedBefore(s.slice(0, -1), open, close)
    }
 /** 该不该补闭符：上一个字符是成对家族成员→不配；右边紧跟字母/数字/汉字→不配；其余补。 */
 /** 唯一决策入口：纯函数，返回 { action: wrap|skip|convert|pair|insert, open, close }。 */
    function decideType(ch, ctx) {
      var c = ctx || {}
      var before = String(c.before || '')
      var after = String(c.after || '')
      var open = ch, close = PAIRS[ch] || SURROUND_ONLY[ch] || ''
 // 全角→半角先算：框选那条路也要认这个开关（原来先返回 wrap，于是框选得到 （abc））
      var half = !!(c.fwHalf && FW_TO_ASCII[ch])
      if (half) { open = FW_TO_ASCII[ch]; close = PAIRS[open] || '' }
 // 上屏的是闭符（输入法交替给 “ 和 ”）：按这一对还原，后面「越过已有引号」才判得出来
      if (!close && CLOSERS[ch]) { open = CLOSERS[ch]; close = ch }
      if (c.selection) return { action: 'wrap', open: open, close: close }
      if (SURROUND_ONLY[ch]) return { action: 'insert', open: open, close: '' }   // 没有选区时按字面
      if (half) return { action: 'convert', open: open, close: close }
 // 引号族内互相认作同一个闭符：已经写成 "hi" 时再打 “ 或 ‘ 是越过，不是再插一个
      var afterSame = after === close || (isQuoteChar(ch) && isQuoteChar(after))
      if (afterSame && close) return { action: 'skip', open: open, close: close }
      if (close && alreadyClosedBefore(before, open, close)) return { action: 'insert', open: open, close: close }
      if (close === open && before.slice(-1) === open) return { action: 'insert', open: open, close: close }
      if (close && isUnbalancedBefore(before, open, close)) return { action: 'insert', open: open, close: close }
      if (shouldPair(before, after, ch)) return { action: 'pair', open: open, close: close }
      return { action: 'insert', open: open, close: close }
    }


 /** 上屏的是闭符时要不要「镜像成一整对」：前面悬着同族开符时这是闭合，按字面插。 */
    function shouldMirrorCloser(before, ch) {
      if (PAIRS[ch] || !CLOSERS[ch]) return false
      return !isUnbalancedBefore(String(before || ''), CLOSERS[ch], ch)
    }

    function shouldPair(before, after, ch) {
 // 引号（恢复「打一个引号得一对」）：
 // 严格配对开 → 老行为，一律补对；
 // 严格配对关（默认）→ 也补对，但按 参考实现 `editor.autoClosingQuotes` 的
 // `beforeWhitespace` 口径收窄：**右边紧跟文字时不补**（保护「在一段已有文字前打前引号」，
 // 实测发现的多一个引号就是这条），左边已是成对符号时也不补。
 // 历史：曾一律只插一个，原因是配对后光标靠 DOM Range 复位，
 // 快速连打会多冒一个引号；现在走的是括号那条 `insertAtomic + placeCaretVerified`
 // 的复核链（文本护栏 + 跨帧校验），所以放回来。
      if (isQuoteChar(ch)) {
 // warn 模式（默认）：不自动补闭引号 —— 闭符落到句子末尾、以及"打完一个引号多一个"的
 // 两类投诉都源于自动补对；这里改为只插当前字符，由 lintQuotes 标红提示。
        if (quoteMode() !== 'auto') return false
        if (pairStrict()) return true
        if (/[A-Za-z0-9_\u4e00-\u9fff]/.test(String(after || ''))) return false
 // 引号是自对称的，前一个引号到底是开符还是闭符只能看**奇偶**：奇数 = 还悬着一个开符，
 // 这一下不该再补对；偶数 = 前面那对已经闭合，新打的引号应当开一对新的（反馈：其他引号都闭合
 // 的情况下，新打引号不出对）。
        var lastCh = String(before || '').slice(-1)
        if (isQuoteChar(lastCh) && quoteCount(String(before || '')) % 2 === 1) return false
        if (!isQuoteChar(lastCh) && PAIRED_CHAR.test(lastCh)) return false
        return true
      }
      if (/[A-Za-z0-9_\u4e00-\u9fff]/.test(String(after || ''))) return false
      var last = before.slice(-1)
 // 只挡「紧跟一个非对称开符」这一种：`(` 后面再打 `(` 不该在里面再套一对。
 // 跟在闭符后面（`(abc)` 末尾打 `[`）照常补对 —— 旧规则用 PAIRED_CHAR 一刀切，
 // 于是框住之后在末尾打任何成对符号都只出一个。
      if (PAIRS[last] && PAIRS[last] !== last) return false
 // 连打同一个对称符（围栏 ```、引号）时只插一个，不叠成对
      if (last === ch && PAIRS[ch] === ch) return false
      if (isQuoteChar(last) && quoteCount(before) % 2 === 1) return false
 // 与 参考实现的 `editor.autoClosingBrackets: languageDefined` 对齐：词/数字后面照样补对
 // （`abc` 后打 `(` 得 `abc()`）。旧规则在标识符后面不补，用户看到的就是「括号不配对」。
      return true
    }
 /** 取 caret 前的当前 token（补全用）：文件/标识符字符集，遇空白或换行截断。 */
 /** 展开片段占位符：`${n:默认值}` → 默认值（或空），同时算出每个落点的**偏移**。
 * 返回 { text, stops }；stops 按占位符编号升序（与出现顺序无关），供 Tab 依次跳。 */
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
 // spans 是每个占位符默认值的区间：Tab 跳到这一格时要**选中**它，接着打字才是替换而不是追加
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
 /** 键位决策表：返回动作名，selftest 与真实监听共用判据。 */
    function keyAction(k) {
      if (k.ctrl && k.code === 'Space') return 'complete'
      if (k.key === 'Escape') return 'dismiss'
 // （实测发现的）：聊天框里**回车必须发送**，不能被补全弹层吃掉。
 // 原来 Enter 也算接受，弹层开着时连按回车就把候选一遍遍插进正文（打出
 // "i临时目录/attrib-index.dif临时目录/attrib-index.dif…" 那种滚雪球）。接受只留 Tab。
      if (k.__popupOpen && k.key === 'Tab') return 'accept'
      if (k.key === 'Backspace' && !k.__collapsedFalse) return 'pairbackspace'
 // 对称引号（" ' `）右边已经是同一个字符：走「跳过」而不是再补一对（否则就是多出来的那一对）
 // 有选区时：开符与成对符号一律走框选。引号同时登记在 PAIRS 与 CLOSERS 里，
 // 不能先被「越过闭符」那条抢走（选区首字符是引号时会把框选判成越过）。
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
 /* 插件的 keydown 监听在**捕获阶段**，跑在 Lexical 自己的键位处理之前；插入后立刻改光标/选区
 * 会被 Lexical 随后的渲染覆盖（实测扫出来的）。contenteditable 这条路一律往后推一拍再改选区。 */
    function soon(fn) { try { setTimeout(fn, 0) } catch (e) { fn() } }

 // 全角 → 半角映射（模块级：beforeinput 与 input 两条路都要用，放在某个处理器里会 ReferenceError）
    var FW_TO_ASCII = { '（': '(', '【': '[' }
 // 全角闭符同样换算：开符换成半角后，闭符还留全角就会「全角半角来回交替」
    var FW_CLOSE_ASCII = { '）': ')', '】': ']' }
 // 只用于「框住选区」的成对符（不进 PAIRS：< 平时是比较符号，不能自动补对）
    var SURROUND_ONLY = { '<': '>', '«': '»' }
    var FULL_TO_HALF_OPEN = { '（': 1, '【': 1 }   // 需要换算的全角开符   // 只换括号：引号族保持输入法给的字符
 // keydown 已经自己换过的那一下，beforeinput 不要再换一遍（否则 （ 变成 （() ）
    var fwKeyHandled = false

 /** 删光标前一个字符：Lexical 只认按键路径的删除。 */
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
 /** 插文本的**通用入口**：多行走合成 paste（实测：片段是多行的，
 * `execCommand('insertText')` 在真 Lexical 上会被吃掉 —— 连点选片段都插不进去）。
 * 宿主接下 paste（返回 false = preventDefault 过）就不再兜底；否则退回 execCommand。 */
    function insertRich(ed, text) {
      var s = String(text == null ? '' : text)
      if (isText(ed)) return insertText(ed, s)   // 真 Lexical 上 execCommand 连单行都会被吃掉，改走粘贴通道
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

 /* 实测扫出来的坑：Lexical 不认 `sel.modify(...)` —— 在真 composer 上
 * 配对后的光标、跳闭合、删空对、环绕选区还原、Tab 替换 token 全都没生效（值对了、位置全错）。
 * 改成把 composer 文本摊平成一个字符偏移，用显式 Range 定位/选区。文本节点之外的东西
 * （br、mention 之类）按 0 长处理：真 composer 里就是纯文本，够用。 */
    function flatText(ed) {
      try {
        var w = document.createTreeWalker(ed, 4 /* SHOW_TEXT */, null)
        var out = '', node
        while ((node = w.nextNode())) out += node.nodeValue || ''
        return out
      } catch (e) { return '' }
    }
 /** 数一个文档片段里文本节点的字符数（与 flatText 同口径：只数文本节点，不含块边界）。 */
 /** 把选区设成 composer 内的 [start, end) 字符区间；失败返回 false。 */
 /** 把光标前 count 个字符替换成 text（text 两字符时，光标落在两字符之间）。
 * 输入法把 ( 合成 （ 之后要换成 ()，text-input 与 contenteditable 两条路都得能走。 */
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
 // 宿主可能吃掉这次 insertText（实测 Lexical 对 2 字符串会静默不落字）：
 // 按整段文本复核，没落地就交回给原来的配对路径，别让开关变成「点了没反应」。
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
 // 文本域走它自己的 API：TreeWalker 只对内容可编辑框有意义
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

 /** 通知宿主「选区变了」：Lexical 只在 selectionchange 时把自己的模型光标同步到 DOM。
 * 不派发这次事件，模型光标会停在旧位置 —— 紧接着的粘贴就落到对子外面（实测："" 里粘 hello 得 hello""）。 */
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
    function selectBack(ed, n) { // 把 caret 前 n 个字符变成选区（补全替换 token 用）
      try {
        if (isText(ed)) { ed.selectionStart = Math.max(0, ed.selectionStart - n); return }
        var off = caretOffset(ed)
        if (off >= 0) setSelectionRange(ed, Math.max(0, off - n), off)
      } catch (e) {}
    }
  /** 环绕选区：把选中内容用一对符号框起来，光标落在闭符之后（框完继续打字接在闭符后面）。
   * 插入只能走 **paste 通道**（合成 ClipboardEvent）—— `insertText` 拼好的多行文本会被 Lexical 吃掉，
   * 连续两次 execCommand 也会被它的重渲染清成最后一个字符。没被接管时才退回 execCommand。 */
 /* 上一次框选的范围：用于「再打一次同一个引号 = 取消这次框选」（）。 */

// ── 模块：文本偏移 ──────────────────────────────────
// innerText 口径的字符位置与 DOM 点之间的换算（Range.toString 不数换行，差一位就会把光标放回上一行）。

 /** 内容摊平成「字符点」序列：文本节点逐字符、<br> 与块结束各算一个换行。
  * 为什么需要：Range.toString() 不数换行，光标偏移会比 innerText 少一行，
  * 于是按 innerText 长度下发的光标会落回上一行，换行后打的符号就写进了旧句。 */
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
 /** 把「只数文本节点」的偏移（与 textOf/flatText 同口径）换成 DOM 点；
  * <br> 与块边界在 flatChars 里是 null，只用于定位显示行，不参与偏移计数。 */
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
 /** 字符点序列里的下标 → 「只数文本节点」的偏移（与 pointAtOffset 互逆）。 */
    function flatIndexOf(chars, idx) {
      var n = 0
      for (var i = 0; i < idx && i < chars.length; i++) if (chars[i]) n++
      return n
    }
 /** 当前光标在「字符点」序列里的下标（与 innerText 同口径）。 */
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
 // 光标落在元素边界上（例如行首、行尾）：按 DOM 位置比较找第一个不早于它的字符点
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
 /** 摆光标：文本域直接写 selectionStart，contenteditable 才需要 Range（setSelectionRange 只认 Selection）。 */
    function setCaret(ed, off) {
      if (off < 0) return
      if (isText(ed)) { try { ed.selectionStart = ed.selectionEnd = off } catch (e) {} ; return }
      setSelectionRange(ed, off, off)
    }
 /** 当前光标偏移，文本域与 contenteditable 同一个口径（caretOffset 只认 Selection）。 */
    function caretPos(ed) {
      if (isText(ed)) { try { return ed.selectionStart } catch (e) { return -1 } }
      return caretOffset(ed)
    }

// ── 模块：参考实现 打字拦截层 ────────────────────────────────
// 模式枚举、before 集合、shouldAutoCloseBefore 与 buildTypeEdits（常量逐字取自 参考实现 产物）。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

// 参考实现 打字拦截层（模式 + before 集合 + 编辑列表），常量取自其产物
    var AC_MODES = ['always', 'languageDefined', 'beforeWhitespace', 'never']
    var AC_BEFORE_QUOTES = ';:.,=}])> \t'
    var AC_BEFORE_BRACKETS = '\'"`;:.,=}])> \t'
    var AC_BEFORE_WS = ' \t'

 /** 设置 → 模式（认不得的值按 languageDefined 处理，与 参考实现的默认值一致）。 */
    function autoCloseMode(kind) {
      var v = ''
      try { v = String(window.localStorage.getItem('dsh-composer-ease:autoClose' + (kind === 'quote' ? 'Quotes' : 'Brackets')) || '') } catch (e) {}
      return AC_MODES.indexOf(v) >= 0 ? v : 'languageDefined'
    }
    function setAutoCloseMode(kind, mode) {
      try { window.localStorage.setItem('dsh-composer-ease:autoClose' + (kind === 'quote' ? 'Quotes' : 'Brackets'), AC_MODES.indexOf(mode) >= 0 ? mode : 'languageDefined') } catch (e) {}
    }

 /** 参考实现的 shouldAutoCloseBefore：只有前一个字符落在集合里才补对。kind 决定用哪张集合。 */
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

 /** 打一个字符要做的编辑（参考实现的 typeWithInterceptors 子集）：
 *  返回 [{ range: [from, to], text }]，按 from 升序；空数组＝不干预，交原生插入。 */
    function buildTypeEdits(ch, ctx) {
      var c = ctx || {}
      var before = String(c.before || ''), after = String(c.after || '')
      var sel = c.selection || ''
      var off = before.length
      var close = PAIRS[ch] || ''
      var kind = isQuoteChar(ch) ? 'quote' : 'bracket'
      var mode = autoCloseMode(kind)
      var edits = []
 // 有选区：框住（surround）
      if (sel) {
        return [{ range: [off, off + sel.length], text: ch + sel + close, caret: off + 1, select: [off + 1, off + 1 + sel.length] }]
      }
 // 全角括号开关：换算成半角对子
      if (c.fwHalf && FW_TO_ASCII[ch]) { ch = FW_TO_ASCII[ch]; close = PAIRS[ch] || '' }
 // 右边已经是同一个闭符：跳过去（overtype）
      if (close && after === close) return [{ range: [off + 1, off + 1], text: '', caret: off + 1 }]
      if (!close) return edits
 // 已闭合 / 未闭合：只插一个
      if (alreadyClosedBefore(before, ch, close)) return edits
      if (close === ch && before.slice(-1) === ch) return edits
      if (isUnbalancedBefore(before, ch, close)) return edits
      if (!shouldAutoCloseBefore(before.slice(-1), mode, kind)) return edits
      if (/[A-Za-z0-9_\u4e00-\u9fff]/.test(String(after || ''))) return edits   // 右边紧跟文字时不补（参考实现的 beforeWhitespace 精神）
      return [{ range: [off, off], text: ch + close, caret: off + 1 }]
    }

// ── 模块：词法上下文（纯逻辑）────────────────────────
// 判断光标前处于普通/行注释/块注释/字符串哪一态；供输入处理决定要不要提示。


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
 /* 从一段输出里挑出「文件:行」的路径（失败的日志里常见）。只取 basename，最多 6 个。 */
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

 /** 按实时选区替换光标前的一个字符：不读 innerText、不算偏移。
 *  取不到实时字符就返回 false（调用方保持原样），宁可少改一次也不要把内容弄丢。*/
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
 // 只替换「预期的那一个字符」：读到的不是它就说明这次时机不对，撒手别动（否则会把别人的字删掉）
      if (expect && removed !== String(expect)) return false
      var pick = document.createRange()
      pick.setStart(node, off - 1)
      pick.setEnd(node, off)
      sel.removeAllRanges()
      sel.addRange(pick)
      suppressInput++
      try { insertText(ed, text) } catch (eR) { } finally { suppressInput-- }
      // 复核：插入没落地就把刚删的那个字符还回去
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

// ── 模块：签名提示 ──────────────────────────────────
// 光标在 foo( 里时按名字查符号表，把「name(参数)」画在光标处；查不到就什么都不做。

    var signatureHint = ''

 /* 括号的输入事件被配对压制，所以 keydown 那条路也补调一次。 */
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

// ── 模块：提示词变量 ──────────────────────────────────
// 打 {{ 时给出可插入的变量，接受后直接落成真实文本（不留下 {{...}} 占位）。
// 对齐成熟项目的做法（Open WebUI / LibreChat 的 prompt variables）：变量在发送前展开成值。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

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

 /** 用给定上下文展开变量：纯函数，便于离线断言。 */
    function expandVariables(text, ctx) {
      var c = ctx || {}
      return String(text || '')
        .replace(/\{\{\s*date\s*\}\}/g, c.date || '')
        .replace(/\{\{\s*selection\s*\}\}/g, c.selection || '')
        .replace(/\{\{\s*clipboard\s*\}\}/g, c.clipboard || '')
    }

 /** `{{` 之后给变量候选：值直接是展开后的文本，接受即可用。 */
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

// ── 模块：配对与框选 ────────────────────────────────
// wrapSelection / repairWrapDup / tryUnwrap / surroundSelection：把选区框起来、以及框完的反选与清理。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var lastWrap = null

 /* 框选只是"一个动作"：期间不许弹补全。
 * 实测原因：Lexical 不认 preventDefault，会先把选区替成那一个字符，插件随后用 paste 补全；
 * 这中间的 input 事件足以让自动补全弹出来 —— 也就是说的"暴露第一个字然后进行提醒"。 */
    function wrapSelection(ed, open, selTxt, close) {
      var from = textBeforeCaret(ed).length
      var baseLen = textOf(ed).length
      var prevSuppress = suppressInput
      suppressInput = prevSuppress + 1
      closePopup()
 // 选区刚建立时宿主模型还没落定，同拍粘贴只会替掉一部分（实测 5/100 留残余）。
 // 推后一拍再粘，让模型先把选区记稳。
      var doWrap = function () {
        try {
        surroundSelection(ed, open, selTxt, close)
      } finally {
        suppressInput = prevSuppress          // 只压住自己这一次插入，不泄漏给下一键
        var start = from + open.length
        lastWrap = { ed: ed, open: open, close: close, start: start,
                     end: start + String(selTxt || '').length, inner: String(selTxt || '') }
 // 落地后按真文本复核（实测：全角 “ 包裹会多出一个开符 ——
 // Lexical 不认 preventDefault，粘贴之外它又按自己的键插了一遍；
 // 于是 Ctrl+Z 撤掉的是那个多余引号，而不是把原文还回来）。
 // 多拍复核：Lexical 那次"按自己的键再插一遍"落在插件第一次复核之后（实测），
 // 所以按 0/16/48/120/240ms 各看一次，命中一次就收（修复是幂等的）。
        var wantLen = baseLen + open.length + close.length
 // 多行/带空格的包裹走 execCommand 兜底时会被吃掉一部分（实测：围栏里选中整段再框，
 // 落地的是「开符 + 内容」，闭符没了）。所以落定后复核一次，缺哪一侧就补哪一侧。
        ;[0, 16, 48, 120, 240].forEach(function (ms) {
          setTimeout(function () { repairWrapDup(ed, open, String(selTxt || ''), close, wantLen) }, ms)
        })
        ;[0, 16, 48, 120, 240, 400, 900].forEach(function (ms) {
          setTimeout(function () { normalizeWrap(ed, open, String(selTxt || ''), close) }, ms)
        })
 // 框住之后光标要停在**闭符之前**（句子末尾），否则接着打的字会跑到引号外面。
 // 宿主会在粘贴后把 caret 摆到闭符之后，所以按梯子多拍纠正；文本一变（用户在打字）就自然收手。
        ;[0, 16, 48, 120, 240, 400].forEach(function (ms) {
          setTimeout(function () { assertWrapCaret(ed, open, String(selTxt || ''), close) }, ms)
        })
      }
      }
      if (isText(ed)) doWrap(); else soon(doWrap)
    }

 /* 「反选」：框完再打同一个引号 → 去掉两侧、内层重新选中。文本被别人改过就不认。
 * deleteAt(ed, off) 只删一个字符，从后往前删，开符那一侧的偏移不会被挪动。 */

 /** 框住之后把光标钉在闭符之前（= 内层末尾）。文本对不上就放手，绝不抢用户的光标。 */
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

 /** 包裹后按真文本复核：把「不在 open+内层+close 里」的多余开符删掉。
 * 实测 全角 “ 包裹时 Lexical 会按自己的模型再插一个开符，而且**落在文首**
 * （选中 abcd 的 1-3 → `“a“bc”d`），原来的判断只认紧挨着的 `open+open`，所以漏了。 */
    function repairWrapDup(ed, open, inner, close, wantLen) {
      try {
        var t = textOf(ed)
 // 长度不变量：包裹只在选区两侧各加一个字符。文本没变长就说明没有多余开符，
 // 一旦动手就会删掉正确的那一个（半角中文那例就是这么被删坏的）。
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

 /* 形状归位：合法形状只有 open+inner+close。竞态下会多出尾巴或丢闭符（实测「(abcdef)abcdef」「"abcdeff」）。
  * 模型只认键事件与粘贴（DOM 选区的删除不落地），所以整段重写：合成 Ctrl+A 选中全部，再贴目标串。
  * 只在残余形状是「多余尾巴＝原选区的一部分」时动手，别把用户后打的字一起吃掉。 */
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
 // 位置口径在不同编辑器里不一致（textBeforeCaret 可能按选区起点也可能按末端），
 // 所以对不上时按「开符 + 内层 + 闭符」在全文里找一次；找不到才算被改过。
        var at = text.indexOf(open + w.inner + w.close)
        if (at < 0) { lastWrap = null; return false }
        start = at + open.length
      }
      lastWrap = null
      var innerEnd = start + w.inner.length
 // 一次替换，不留给编辑器中间态：选中 open+inner+close，用 inner 覆盖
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

 /** 多行包裹的第二步：确认「开符 + 内容 + 闭符」齐全，缺闭符就补一个（单字符插入）。
 * 幂等：已经齐了就什么都不做；找不到「开符 + 内容」也放手，不猜位置。 */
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
 // 含换行的选区（两段以上、代码围栏整段）分两步包裹：
 // ① 80ms 后贴「开符 + 内容」—— 同拍贴整段时宿主会把**末尾的引号**吃掉（只丢引号，不丢别的字符）；
 // ② 再等 400ms 核对，缺闭符就用单字符插入补上（那时宿主已落定，单字符插入稳定）。
 // 判据：两段文本两侧引号齐全、每次一致；撤销两拍回到原句（单段仍是一拍）。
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
 // 兜底只在**宿主没接**时走 execCommand；它含空格会静默不落字，落没落由 wrapSelection 复核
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

 /* 输入法上屏把选区吃掉之后的重建：中文输入法打 “ 时先起 composition，
 * 浏览器在 compositionstart 那一刻就把选区换成了上屏字符 —— 句子已经没了。
 * 所以 compositionstart 记下「起点 + 内层」，上屏落定后把那一格换成 open+内层+close。 */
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
 // Lexical 不认「用选区替换」（实测：paste 落在模型光标处、把框法又插一遍）。
 // 所以先删掉上屏字符、再在空位粘完整框法 —— 删除只认合成 Backspace，插入只认 caret 处的 paste。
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

 // 弹层：一个 fixed div，数据来自 words 路由

// ── 模块：补全弹层 ────────────────────────────────
// 弹层 DOM、候选渲染与行样式、光标定位、类型图标、以及本文词（contextWords）的收集。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var popup = { root: null, items: [], index: 0, open: false, sig: '', wm: null }
    function ensurePopup() {
      if (popup.root) return popup.root
 // 同一页面可能被装了两份插件（本地路径 + GitHub 各一份）：复用已有的同一个元素，
 // 否则两套实例各画一个弹层，就成了「一个在输入框左上、一个在光标后」的两个框（实测）。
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
 /** 光标（caret）位置：弹层锚在光标上，而不是输入框左边缘 —— 否则一行长文时弹层会盖住半个视野。
 * 只读地量，不往宿主 DOM 里塞临时节点（那会扰动 Lexical）。 */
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
 /** 命中字符加粗 —— 参考实现的建议列表就是这么标的（位置由服务端 fuzzyScore 给）。 */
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
 /** 列表右侧那个淡淡的类型词（参考实现 也只在右侧挂一个短类型）。 */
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
 /** 类型图标（参考实现的建议框左侧就是图标；小方块 + 首字，纯 SVG，不用图片资源）。 */
    function kindIcon(it) {
      var label = kindLabel(it)
      var color = it.kind === 'file' ? '#7aa2f7' : (it.src === 'context' ? '#9ece6a' : (it.kind === 'model' ? '#e0af68' : '#9aa5b1'))
      var ch = label ? label.slice(0, 1) : '·'
      return '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">' +
        '<rect x="0.5" y="0.5" width="11" height="11" rx="2.5" fill="none" stroke="' + color + '" stroke-opacity="0.55"/>' +
        '<text x="6" y="8.6" text-anchor="middle" font-size="7" fill="' + color + '">' + escapeHtml(ch) + '</text></svg>'
    }

 /** 只取**对话正文区**，不取整页（改）。
 * 宿主给的锚点在 0.2.0-rc.2 的 dsh-client-ui-chat 里实测有两处：
 * `[data-conversation-scroll]` 与 `[data-slot="conversation.chat.node"]`。
 * 为什么不读 document.body：左侧栏与设置面板里的词不是「对话内容」，算进候选既跑题，
 * 又会把弹层自己画出来的候选再喂回池子（自我喂养）。抓不到就回空串 —— 上层自然退回只看草稿，
 * 不抛错、不往宿主 DOM 里写任何东西。 */
 /* 对话正文用 textContent（不触发排版）+ 按 DOM 变化代数复用：长会话里 innerText 的排版成本很高。 */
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

 /** 上下文候选：把**对话正文区**里的标识符挖出来（只读，不动宿主 DOM）。
 * 这是「提示内容跟上下文强关联」的来源：对话里出现过的词，打前缀就能补出来。2 秒缓存。 */
    var ctxCache = { text: '', words: [], at: 0, gen: -1 }
    function contextWords(ed) {
      try {
        var now = Date.now()
        if (ctxCache.words.length && (ctxCache.gen === ctxGen || now - ctxCache.at < 30000)) return ctxCache.words
 // 只吃对话正文（不裁剪：实测用 split(草稿) 抠自己人时，
 // 「inst」是「install_quarantine」的子串，会把上下文里的词劈坏）。自己人的重复交给去重处理。
        var text = conversationText()
        var counts = {}, m
 // 汉字词也收（2~8 个连续汉字算一个词）：「文档」「变量」这类中文词不进池子，
 // 光靠英文标识符就永远补不出来（指出）。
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
 // 汉字串整个跳过：没有分词器时切出来的 n 字块会把整句贴回弹层；中文候选交给服务端词典。
          if (/^[\u4e00-\u9fff]+$/.test(w)) continue
          counts[w] = (counts[w] || 0) + 1
        }
        var words = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1) }).slice(0, 120)
        ctxCache = { text: text.slice(-4000), words: words, at: now, gen: ctxGen }
        return words
      } catch (e) { return [] }
    }

 /** 候选选中行：可见的淡蓝底 + 左侧强调条（参考实现的 activeSelection 观感）。 */
    var SEL_STYLE = 'background:rgba(86,140,224,.22) !important;box-shadow:inset 2px 0 0 0 #4c8dff;'

 /** 显示层折叠（一次反馈）：
 * harness/依赖目录里的文件不展开长路径，只显示 `dsh: <文件名>`；其它类型原样。
 * 只影响**显示**，插进正文的仍是完整路径（it.value）。 */
    var HARNESS_LABEL = /(deepseek[-_]harness|dsh-(fixes|kit|shim|020rc2|017)|node_modules|(^|\/)plugins\/)/i
    function foldLabel(it) {
      var v = String(it.value || '')
      if (it.kind !== 'file' || !HARNESS_LABEL.test(v)) return v
      var base = v.slice(v.lastIndexOf('/') + 1)
      return 'dsh: ' + base
    }

 /* 标红画在**文字底下**（每一行的文字框底边），不是输入框底边：
  * 输入框底边离文字约 27px，看起来像给整个框描一道线，和「这个词有问题」无关。
  * 用固定定位的覆盖层逐行画，不动宿主 DOM（Lexical 会重建节点、也会把行内样式冲掉）。 */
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
 // 只量**那一个字符**的盒子：一行里只有这个引号没闭合，画整行会让人以为整句都错了。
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
 // 语言水印（定的口径）：不再在顶上写「据对话推断 · java」那种句子，
 // 只把**语言词表的语言名**做成底纹压在右下角，斜排、透明；语言越多越斜，封顶 45°。
 // 纯装饰：不吃点击、不进无障碍树，没有语言时整块不渲染。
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
 // 布局照 参考实现：左边类型图标、中间标签（命中字符加粗）、**右边**淡类型词——
 // 类型信息一律在右侧，不会跑到候选名前面去（提的排版问题）。
        row.innerHTML = '<span style="flex:0 0 auto;line-height:0">' + kindIcon(it) + '</span>' +
          '<span style="flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
          (m ? boldHtml(label, m) : escapeHtml(label.length > 60 ? label.slice(0, 57) + '…' : label)) + '</span>' +
          '<span style="flex:0 0 auto;opacity:.4;font-size:11px;font-weight:400;margin-left:8px">' + escapeHtml(kindLabel(it)) + '</span>'
 // 选中态自己给一套看得见的样式：主题的 interactive-bg-hover 实测是 rgba(38,49,72,.06)，
 // 深色背景下等于没有（上下键改了选中也看不出来）。
        row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:3px 10px;cursor:pointer;' +
          (i === popup.index ? SEL_STYLE : '')
 // 用**被点这一行**的下标接受：早先只读 popup.index（靠悬停更新），
 // 没有 hover 时点任何一行都等于接受第一条（报「点击提示框没反应」）。
        row.onmousedown = function (ev) { ev.preventDefault(); popup.index = i; acceptCurrent() }
 // 悬停只换高亮：早先这里调 renderPopup 重建整层，鼠标一进去脚下的节点就被换掉，
 // mousedown 落不到稳定节点 → 「点击提示框没反应」（）。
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
 // 宽度固定一档（不随候选长短抖），高度封顶，超出滚动 —— 参考实现 建议框也是这个路子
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
 /* 行内提示（参考实现的 inline suggestion 手感，原话「可以在前面添加类似 abc 的提示」）：
 * 首位候选比已打的前缀多出来的那截，用灰字贴在光标后面；不往宿主 DOM 里插节点，只浮一个 div。 */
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
 /* 签名提示用独立元素：与候选预览共用会把彼此的文字覆盖掉（实测提示刚画上就被 preview 收掉）。 */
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
 // **跟着选中项走**（一次反馈）。
 // 早先固定取 items[0]，所以上下键改了选中、行内灰字不动 —— 参考实现的 suggest.preview 是随选中变化的。
        var it = popup.items[popup.index] || popup.items[0]
        var v = it ? String(it.value || '') : ''
 // token 缺省时从光标处现取：悬停/方向键这两条路手上没有 prefix 参数。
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

 /* 「弹层代数」：每次 closePopup 就 +1。
 * 一次反馈——
 * 真因是候选请求的 .then 在回车清场**之后**才回来，把浮层与灰字又画了一遍。
 * 发请求那一刻记下代数，响应回来对不上就直接丢弃，别去猜"还能不能画"。 */
    var popupEpoch = 0
    function closePopup() { popupEpoch++; if (popup.root) popup.root.style.display = 'none'; popup.open = false; popup.items = []; popup.sig = ''; lastSelText = ''; if (!hintShown) hideGhost() }
    var lastPrefix = null, inflight = 0

 /** 草稿里已有的单词（参考实现 word based suggestions 的口径：标识符形状、长度≥3、按出现次数排）。 */

// ── 模块：语言判定与候选拉取 ────────────────────────────────
// docWords、语言投票与语言水印、fetchCandidates（本地词先上屏、网络回来再合并）。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    function docWords(text, token) {
      var t = String(token || '').toLowerCase()
      if (!t) return []
      var counts = {}, m
 // 英文标识符 + 连续汉字词（2~8 字）都收；普通长串再补一个 2 字前缀，
 // 这样「文档里的变量」里也能提出「文档」（要的「像提示变量那样」）。
      var re = /[A-Za-z_][A-Za-z0-9_]{2,}|[\u4e00-\u9fff]+/g
      var CJKONLY = /^[\u4e00-\u9fff]+$/
      while ((m = re.exec(String(text || ''))) !== null) {
        var w = m[0]
        if (w.toLowerCase() === t) continue
 // 汉字串不在这里切片：客户端没有分词器，切出来的 n 字块既可能是句子片段，也得靠一个
 // 写死的长度上限兜着。中文候选一律交给服务端的词典（lexiconCandidates），边界由数据定。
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

 /** 草稿里最近一个围栏标记（```js / ```python）当语言提示；没有就交给服务端上公共词表。 */
    function langHint(text) {
      var m = String(text || '').match(/```([A-Za-z0-9+#._-]{1,12})/g)
      return m && m.length ? m[m.length - 1].slice(3) : ''
    }

    function composerText(ed) {
      try { return isText(ed) ? ed.value : String((composerOf(ed) || ed).innerText || '') } catch (e) { return '' }
    }

 /** 语言投票：返回语言 + 票数 + 命中明细。
 * 同一份投票既决定「上哪张词表」，也决定弹层顶上那行出处（
 * 「编程语言要和上下文有关联、并让人看见依据」）。票数低于 2 一律判不定。 */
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

 /** 语言水印（口径）：只写**语言名**，不写「据对话推断」这类句子；
 * 斜角随语言种数增长、封顶 45°（1→14°、2→26°、3→38°、4 及以上→45°）。没有语言就返回 null。 */
    function watermarkFor(langs) {
      var list = (langs || []).filter(Boolean).slice(0, 4)
      if (!list.length) return null
      return { text: list.join(' · '), angle: Math.min(45, 14 + 12 * (list.length - 1)) }
    }

 /** 从**上下文文本**（草稿 + 对话正文）推语言：围栏之外的第二条腿。 */
    function inferLang(text) { return inferLangVote(text).lang }

    function fetchCandidates(prefix, ed) {
      var draft = composerText(ed)
      var prefixList = [String(prefix || '')]
      if (/^[\u4e00-\u9fff]+$/.test(prefixList[0])) {
        for (var pl2 = 4; pl2 >= 2; pl2--) if (prefixList[0].length >= pl2) prefixList.push(prefixList[0].slice(-pl2))
      }
 // 本地词与上下文词都从 builtinSources 来（内建源已注册成 provider，这里是同一段实现）
      curDraft = draft
      var builtin = builtinSources(prefix, ed)
      var local = builtin.local
      var fenced = langHint(draft)
      if (fenced) habitBump(fenced, 1)
      var ctxWords = contextWords(ed)
 // 投票用**对话原文**（不是去重后的词表）：词表是集合，`System.out` / `@Override` 这种
 // 带标点的语言指纹在切词时就被劈掉了，而且词频信息也丢了。原文截尾 4000 字够用。
      var ctxRaw = String(ctxCache.text || '').slice(-4000)
 // 语言优先级：围栏 → 上下文推断（草稿 + 对话正文）→ 习惯
      var vote = inferLangVote(draft + ' ' + ctxRaw)
      var lang = fenced || vote.lang || habitTop()
 // 语言水印（替代原来顶上那行「据对话推断 · java」）：只写语言名，斜排压在右下角。
 // 围栏时只报围栏那一个语言；否则报投票过线的语言，按票数从高到低，最多 4 个。
      var wmLangs = fenced ? [fenced]
        : (vote.ranking && vote.ranking.length ? vote.ranking.map(function (r) { return r.lang })
          : (lang ? [lang] : []))
      popup.wm = watermarkFor(wmLangs)
 // 上下文候选：对话里出现过的标识符按前缀补出来（跟上下文强关联的那一路）
 // 中文没有分词：整段汉字会被当成一个 token，所以按「1~4 字后缀」各试一次（长的优先），
 // 打「文」也能命中草稿里更早出现的「文档」（原话要求）。
      var p0 = String(prefix || '')
      var pfxList = [p0]
      if (/^[\u4e00-\u9fff]+$/.test(p0)) {
        for (var pl = 4; pl >= 2; pl--) if (p0.length >= pl) pfxList.push(p0.slice(-pl))
      }
      var ctxItems = builtin.ctx
      // ctx words lead only for prefix >= 3 (or CJK): a 2-char prefix must not be hijacked
      // by a word that merely appeared in the draft (measured: de led with DeepSeek).
      var histTails = historyPrefixTails(String(draft || ''), 3)
      for (var hi = 0; hi < histTails.length; hi++) {
        local.push({ kind: 'word', value: histTails[hi].tail, label: histTails[hi].tail, detail: '历史续写', src: 'history', filterText: histTails[hi].tail })
      }
      var ctxLead = /^[\u4e00-\u9fff]/.test(String(prefix || '')) || String(prefix || '').length >= 3
      var first = ctxLead ? local.concat(ctxItems) : local.slice()
      var cjkPrefix = /^[\u4e00-\u9fff]/.test(String(prefix || ''))
 // 中文要等服务端的「完整词义」闸：碎片连本地词都不许先上屏（否则会闪一下又不算数）
 // 行内建议开着时不抢先弹层：等合并结果出来再决定是「贴灰字」还是「弹菜单」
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
 // 服务端判定这不是完整词义（碎片）→ 整条收起，连本地/上下文候选都不出
          if (d && d.wordGate === false && !stepHits && !starterHits && !local.length && !ctxItems.length) { closePopup(); return }
          var items = local.slice(), seen = {}
          local.forEach(function (i) { seen[i.value] = 1 })
 // 同一规则作用在 fetch 返回后的最终合并上（首屏那次只是占位）：短前缀下 ctx 词
 // 排在服务端候选**之后**，否则 DeepSeek 这类草稿词还是会顶掉 def/delete。
 var ctxList = ctxLead ? ctxItems : []
 ctxList.forEach(function (c) { if (!seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 if (d && d.ok === true) (d.candidates || []).forEach(function (c) { if (c && !seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 // 工作区符号：函数/类/方法名，写代码时比通用词表更该出现
          if (sym && sym.ok === true) (sym.symbols || []).forEach(function (c) { if (c && !seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 if (!ctxLead) ctxItems.forEach(function (c) { if (!seen[c.value]) { seen[c.value] = 1; items.push(c) } })
 // 类型开关：在**合并这一处**滤掉，后面的索引 / 灰字 / Tab 都跟着同一份列表
          items = items.filter(function (x) { return isKindOn(x.kind) })
          if (/^[\u4e00-\u9fff]$/.test(String(prefix || ''))) items = items.filter(function (x) { return x.src !== 'cjk-lexicon.js' })
 // 字符串里不给代码类候选（文件/符号），词与历史类照旧
          if (inStringNow) items = items.filter(function (x) { return x.kind !== 'file' && x.src !== 'symbol' })
 // 外部 provider（其它插件注册的来源）并进来：失败/超时只丢它那一份
          providerCandidates(prefix).then(function (extra) {
            if (seq !== inflight || ep !== popupEpoch) return
            var merged = items.slice(), seen2 = {}
 // 去重认 value 与 label 两个键：同一句话从两个来源来（例如本地词与词典）不该并排两行
            merged.forEach(function (i) { seen2[i.value] = 1; if (i.label) seen2['l:' + i.label] = 1 })
            ;(extra || []).forEach(function (c) {
              if (!c || seen2[c.value] || (c.label && seen2['l:' + c.label])) return
              seen2[c.value] = 1
              if (c.label) seen2['l:' + c.label] = 1
              merged.push(c)
            })
            merged = gracefulFilter(merged, prefix)
            if (!merged.length) { closePopup(); return }
 // 合并之后再按「近期接受」做一次**稳定**重排：同分不动，只有被接受过的那一项会被提前，
 // 内建源之间原有的先后（例如短前缀不让草稿词顶掉服务端候选）不受影响。
            for (var mi = 0; mi < merged.length; mi++) merged[mi].use = usageScore(merged[mi].value)
            merged.sort(function (a, b) { return (b.use || 0) - (a.use || 0) })
 // 免弹层行内建议：首位是「本文取到的词」且前缀够长时只贴灰字、不弹菜单（Tab 接受）
            var top = merged[0]
 // 这一档只走行内：弹层一律不画（画了就是「一半菜单一半灰字」）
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

// ── 模块：步骤观察（纯前端，不依赖任何宿主包）────────────────
// 做法：用 MutationObserver 看会话区新出现的块，按可见文字/类名归类成 read/edit/run/search，
// 记成一条最近步骤（环形缓冲，最多 20 条，只在内存里、不落盘、不上报）。
// 拿不到就什么都不做——宿主改版时丢的是「按步骤排序」这一层，不报错、不影响补全主干。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var STEP_LOG = []
    var SEEN_TEXT = []   // 最近的短块原文（调试用，上限 40）
    var STEP_LOG_MAX = 20

 /* 工具卡是「标签 + 参数」的短块；只认第一段是已知标签的，用户消息与瞬时状态不认。 */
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

 /** 记一条步骤（同一类型连续重复只留最新一条）。 */
    function noteStep(kind, label) {
      if (!kind) return
      var last = STEP_LOG[STEP_LOG.length - 1]
      if (last && last.kind === kind && last.label === String(label || '').slice(0, 80)) return
      STEP_LOG.push({ kind: kind, label: String(label || '').slice(0, 80) })
      if (STEP_LOG.length > STEP_LOG_MAX) STEP_LOG.shift()
    }

    function lastStep() { return STEP_LOG.length ? STEP_LOG[STEP_LOG.length - 1] : null }

 /** 上一步之后最可能要做的事（按步骤类型给的固定建议，不是模型推断）。 */
    function suggestAfterStep(step) {
      if (!step) return []
      if (step.kind === 'edit') return ['跑一遍相关测试并贴读数', '看一下这次的 diff 有没有多余改动']
      if (step.kind === 'run') return ['把失败的命令与输出贴出来', '给最小复现步骤']
      if (step.kind === 'fail') return ['按报错定位到文件与函数', '写一条能复现的最小用例']
      if (step.kind === 'read') return ['在这个文件里做最小改动', '把关键段落摘出来再判断']
      if (step.kind === 'search') return ['读命中文件里最相关的一段', '把命中的位置列出来']
      return []
    }

 /** 观察会话区：只认「短块 + 能归类」的节点，别把整段回答误当步骤。 */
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

// ── 模块：回合结束后的下一句预测 ─────────────────────
// 观测宿主的运行标记（data-chat-running / data-streaming / data-sending）：跑完且输入框空着时，
// 把「下一步」候选贴成行内灰字，Tab 接受；没有候选、或浮层开着时不打扰。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var autoGhostText = ''
    var turnWatch = { started: false, busy: false, timer: null }

 /** 候选顺序：历史里「跟在同类指令后面的那条」，其次是上一步之后该做的事。 */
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

 /** 行内灰字（免弹层）：贴一句整句建议，Tab 接受。 */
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

 /** 回合刚结束：输入框空着才给灰字，别的浮层开着不打扰。 */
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

// ── 模块：候选来源注册（provider 契约）──────────────────
// 让别的插件往补全里喂候选：registerProvider({id, priority, triggerChars, provide})。
// 排序沿用 参考实现：priority 小的先；同一来源内按 sortText，再按 label。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var PROVIDERS = []
 // 服务端候选的最近一次结果（按前缀）。builtin-server 只读这里，不自己发请求。
    var serverCache = {}
    function rememberServerItems(prefix, items) { try { serverCache[String(prefix || '')] = Array.isArray(items) ? items.slice() : [] } catch (e) {} }
    function serverCacheView(prefix) { try { return (serverCache[String(prefix || '')] || []).slice() } catch (e) { return [] } }

 /** 注册一个候选来源。返回 disposer；形状不对就返回空操作（调用方不必判断）。 */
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

 /** 把一家 provider 的返回值规整成候选（字段不全的丢掉，不抛）。 */
 /* 排序打分：前缀质量 × 来源权重 × 近期使用衰减，替掉「priority 字典序」那种拍脑袋兜底。
  * 各权重是形状参数：前缀命中占大头，来源只做次要修正，最近接受过的项获得时间衰减加成。 */
 /* 上下文预测：草稿里「上一个词 → 下一个词」的搭配，取出现次数最多的几个。
  * 只读草稿与本仓上下文缓存，不联网、不读历史会话内容，也不落盘。 */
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
 /* 小缓存封顶：条目超过上限时按时间丢最旧的一半，避免长会话里无界增长。 */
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
 /** 前缀质量：1 前缀命中（大小写随意）；0.7 词首命中；0.45 词中命中；0.2 长前缀（≥4）只落在词中；0 没命中。
  * 长前缀降档是「只在词首匹配」的软化写法：不硬丢，只让它沉到后面。 */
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
 /** 两段放宽（参考实现的 filterGraceful 口径）：先只看前缀与词首两档，
  * 只有这两档一个都没有时，才把「只落在词中」的那些放回来。词类候选才做这件事，
  * 文件、模型这类来源本来就该按路径/名字模糊命中，不参与收紧。 */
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
 // 失败日志里出现过的文件（每 3 秒最多读一次页面文本）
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
 /* 场景判定：同一个前缀在「写代码」和「写中文指令」下该给的候选不同。
  * 只看草稿末尾 400 字的形状（围栏、代码符号、中文占比），不联网、不落盘。 */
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
 // 步骤感知：刚改完文件时，文件和符号比通用词更该先给（权重压到只影响接近的分数）
      var st = lastStep()
      var stepBonus = 0
 // 各类步骤之后该偏向谁：改完要跑、搜完要用文件、跑挂要找函数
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

 /** 问所有 provider 要候选。任何一家失败/超时都只丢它自己那一份。
  * triggerChar 非空时按它筛（`.` `(` `:` 这类字符触发），否则按前缀首字符筛。 */
 /* 签名提示用：按名字查符号表（服务端已有 /symbols?prefix=），结果按名字缓存 60 秒。 */
    var SYM_CACHE = {}
 /* 组装「name(参数)」签名串；查不到返回空串。 */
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


 /* 内建源：本地词（草稿里出现过的词）与上下文词。以前它们硬写在 fetchCandidates 里，
 * 现在抽成同一份实现并注册成 provider —— 外部调用方看到的内建源与管线用的是同一段代码。 */
    function builtinSources(prefix, ed) {
      var p = String(prefix || '')
      var list = [p]
      if (/^[\u4e00-\u9fff]+$/.test(p)) {
        for (var pl = 4; pl >= 2; pl--) if (p.length >= pl) list.push(p.slice(-pl))
      }
      var draft = ed ? composerText(ed) : ''
      var local = [], seenDraft = {}
 // 空前缀（Ctrl+Space 直接要候选）：按出现次数把草稿里的标识符端上来。
 // docWords 只做「前缀过滤」，空前缀它一律回空，于是这时只剩关键字可选。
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
 // 上一个词本身就是草稿里某个更长词的开头时（数据库 → 数据库管理系统），把它当「续写」给出来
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

 /** 把内建源登记成 provider（外部插件看到的就是这三家 + 他们自己注册的）。 */
    function registerBuiltinProviders() {
      var d1 = registerProvider({
        id: 'builtin-context', priority: 5,
        provide: function (c) { return builtinSources(c && c.prefix, c && c.ed).ctx },
      })
      var d2 = registerProvider({
        id: 'builtin-local', priority: 12,
        provide: function (c) { return builtinSources(c && c.prefix, c && c.ed).local },
      })
      // 服务端那一路也作为 provider 暴露，但走**缓存视图**：管线自己有 seq/epoch 两道防错位闸，
      // provider 不再自行发请求，只把管线最近一次的结果给外部调用方（避免同前缀双请求）。
      var d3 = registerProvider({ id: 'builtin-server', priority: 80, provide: function (c) { return serverCacheView(String((c && c.prefix) || '')) } })
      return function () { d1(); d2(); d3() }
    }

 /** 把注册口交出去：优先 cordis 服务，退 window。返回 api 便于测试。 */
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

// ── 模块：设置项（严格配对 / 引号模式 / 候选类型预设）──────────────────
// 从 70-input.js 拆出来的（加完候选类型预设后那个片段到 411 行，超结构闸的 400 上限）。
// 只放「存哪儿 + 怎么读 + 预设怎么切」，不碰事件处理。

    var PAIR_STRICT_KEY = 'dsh-composer-ease:pairStrict'
 /** 浏览器语言（只读 navigator，不碰系统 API、不需要权限）：用来判断「这个人平时是不是打中文」。 */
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

 /* 引号模式（）：'warn' = 不自动补闭引号，未闭合时标红提示（参考实现的
 * 「标红而不是硬改」口径，默认）；'auto' = 老行为，打一个引号补一对。 */
 /* 候选类型开关（等价 参考实现 `suggest.show*` 一族里插件有的四类）：
 * 存「关掉哪些」，默认全开；过滤在候选合并那一处做，索引/灰字/Tab 都跟着同一份列表。 */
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

 /* 候选类型**预设**：不把四个开关摊成四行（`/` 菜单里太费），一行循环切换。
 * 组合仍是四个 kind 的开关，所以手改 localStorage 的 kinds-off 依然有效。 */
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
 // 全角括号改半角（默认关）：中文输入法会把 ( 合成 （，有人要的就是 ASCII 的 ()。
 // 关＝尊重输入法打出来的字符（中文正文里 （） 才是正确标点）。
    var FW_HALF_KEY = 'dsh-composer-ease:fullwidthHalf'
 // 词典兜底（参考实现 editor.suggest.showWords 的同位开关）：关掉后只用本文/工作区取词
    var SHOW_WORDS_KEY = 'dsh-composer-ease:showWords'
 // 免弹层行内建议（参考实现 editor.inlineSuggest.enabled 的同位开关）
    var INLINE_KEY = 'dsh-composer-ease:inlineSuggest'
 // 默认关：行内建议会改变「弹不弹菜单」的手感，先让用户自己开（菜单里一行「行内建议」）
    function inlineOn() {
      try { return window.localStorage.getItem(INLINE_KEY) === '1' } catch (e) { return false }
    }
    function setInlineOn(on) {
      try { window.localStorage.setItem(INLINE_KEY, on ? '1' : '0') } catch (e) {}
    }

    var SIG_KEY = 'dsh-composer-ease:sigHint'
    var VARS_KEY = 'dsh-composer-ease:vars'
 /** 签名提示：1.0.0 之后新增的「编辑器味」能力，默认关，由设置里显式打开。 */
    function sigOn() {
      try { return window.localStorage.getItem(SIG_KEY) === '1' } catch (e) { return false }
    }
    function setSigOn(on) {
      try { window.localStorage.setItem(SIG_KEY, on ? '1' : '0') } catch (e) {}
    }
 /** 提示词变量（`;` 触发）：同样是新加的实验性交互，默认关。 */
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
 // 默认开：中文态打 ( 出来的 （ 直接换成半角 ()（一次反馈：括号会输出成（））。
 // 想按中文标点写正文的，在 / 菜单关掉即可。
    function fwHalf() {
      try { return window.localStorage.getItem(FW_HALF_KEY) !== '0' } catch (e) { return true }
    }
    function setFwHalf(on) {
      try { window.localStorage.setItem(FW_HALF_KEY, on ? '1' : '0') } catch (e) {}
    }
 // 默认 auto：没有选区、前方也没有未闭合引号时，单独打一个引号就该得到一对。
 // 标红模式退成显式开关（/ 菜单里切），不再默认关掉配对。
    function quoteMode() {
      try { return window.localStorage.getItem(QUOTE_MODE_KEY) === 'warn' ? 'warn' : 'auto' } catch (e) { return 'auto' }
    }
    function setQuoteMode(m) {
      try { window.localStorage.setItem(QUOTE_MODE_KEY, m === 'auto' ? 'auto' : 'warn') } catch (e) {}
    }
 // ── 设置版本：默认值改过之后，旧默认值不能一直粘在用户身上 ──────────────
 // 实测：旧版默认是「标红提示」，那些用户 localStorage 里存着 warn，升级后打引号
 // 仍然不配对，看上去像插件没修好。换默认值时清掉该格，显式选择从这一版重新记。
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

 /* ── / 菜单：三行设置什么时候出、命令名怎么补 ───────────────────────
 * 宿主那侧只用子序列打分（dsh-web-frontend 里的 rankByName）：/comp 出 compact，
 * 但 /compot 这种错拼的子序列会断（整组只剩本插件那三行）。
 * 所以：① 三行也按 query 过滤，别在宿主那组消失后还赖在菜单里；
 * ② 错拼的兜底行由宿主的命令表来补（rescueRows），插件自己不解命令。 */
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
 /** 错拼容忍：正常命中一律不算（返回 -1），只有「跳过 ≤2 个查询字符、≤2 个目标字符」
 * 才给分数。实测 /compot → compact 恰好是跳 1 个查询字符（o）、2 个目标字符（a c）。 */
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
 /** 三条设置行（定的口径：/ 菜单是操作入口不是设置面板，一行一条、点一下切一档）。 */
 /* "/" 菜单只留一行「严格配对」：设置类入口搬到设置页（settings.general.item），
 * 触发位是命令与技能的地盘，不再堆设置行。 */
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
            ? '当前：开（打 ( 时在候选栏显示该函数的签名；这是 1.0.0 之后新增的编辑器型能力）'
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
 /** 取不到宿主命令表时的兜底：本机只有这三条内置命令（dsh-command-compact/goal/feedback）。 */
    var BUILTIN_COMMANDS = [['compact', '压缩上下文'], ['goal', '目标'], ['feedback', '反馈']]
 /** 错拼兜底行：宿主那份排名没排出来的命令，按「跳字」判据补一行（正常拼写不重复出）。 */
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
 // 与宿主同一条位置判据：带输入提示的命令只在行首列（行内打 / 时不列）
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
    function triggerBasename(rel) {
      var t = String(rel || '')
      var i = t.lastIndexOf('/')
      return i >= 0 ? t.slice(i + 1) : t
    }

 /** 直接问一次只读路由，拿原始候选（不做 DOM 渲染，供触发源用）。 */
    function fetchItems(prefix) {
      var url = ROUTE_WORDS + '?prefix=' + encodeURIComponent(prefix || '') + '&words=' + (wordsOn() ? '1' : '0') + '&lang='
      return fetch(url).then(function (r) { return r.json() }).then(function (d) {
        return d ? (Array.isArray(d.candidates) ? d.candidates : (Array.isArray(d.items) ? d.items : [])) : []
      }).catch(function () { return [] })
    }

// ── 模块：习惯学习 ────────────────────────────────────
// rememberWord / habitBoost：把「用户接受过的候选」按次数记下来，跨会话存在 localStorage。
// 只在 apply() 那一刻读一次存储（打分路径里不再碰 localStorage），避免每次排序都摸存储。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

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

 /** 记一次「这个词被接受过」。只记短词（≤24 字），避免把整段文本写进存档。 */
    function rememberWord(value) {
      var k = String(value == null ? '' : value)
      if (!k || k.length > 24) return
      loadHabit()
      habitMap[k] = (habitMap[k] || 0) + 1
      saveHabitSoon()
    }

 /** 习惯分：0~1，按次数做对数压缩（点 6 次封顶），用作同分时的先后。 */
    function habitBoost(value) {
      loadHabit()
      var n = habitMap[String(value == null ? '' : value)] || 0
      if (!n) return 0
      return Math.min(1, Math.log(1 + n) / Math.log(6))
    }

// ── 模块：提示词库（本地）────────────────────────────
// 把常发的那几句指令存在本机，`/` 菜单里按名取用；同名覆盖，不上报、不联网。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var PROMPT_KEY = 'dsh-composer-ease:prompts'
    var PROMPT_MAX = 60
    var promptList = null
 // 最近一段正常草稿：打开 `/` 菜单时输入框里只剩命令串，保存提示词要回到这一段。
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

 /** 名字取正文开头一行，空白压平、最长 24 字；没有正文返回空串。 */
    function promptNameOf(text) {
      var t = String(text || '').replace(/\s+/g, ' ').trim()
      return t ? t.slice(0, 24) : ''
    }

 /** 存一条提示词（同名覆盖，超出上限丢最旧）。返回落库的名字，空文本返回空串。 */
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

 /** `/` 菜单里的提示词行：存过的提示词按查询过滤，另有一条「保存当前草稿」。 */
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
 /** 每次普通输入都记下草稿（命令行与空串不算），供保存提示词时取用。 */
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

 /** 存下这段提示词（无草稿可存就什么都不做）。 */
    function promptRememberDraft() {
      var d = promptFromDraft()
      if (d && d.trim()) promptRemember(d)
    }

// ── 模块：历史召回 ────────────────────────────────────
// 面向「对 agent 下指令」的输入框：↑ 翻上一次发出去的 prompt，↓ 往回翻，带前缀过滤。
// 历史只存在本机 localStorage（最多 50 条、连续重复去重），不上报、不发给服务端。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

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

 /** 记下一条真正发出去的 prompt：空白、过长（>20000 字）、与上一条相同都跳过。 */
    function rememberPrompt(text) {
      var t = String(text || '').trim()
      if (!t || t.length > 20000) return
      var list = histLoad()
      if (list.length && list[0].t === t) return
      list.unshift({ t: t, at: Date.now() })
      if (list.length > HIST_MAX) list.length = HIST_MAX
      histSave()
    }

 /** 前缀过滤后的候选（按时间从新到旧）。prefix 为空时就是全部。 */
    function histMatches(prefix) {
      var p = String(prefix || '')
      return histLoad().filter(function (x) { return !p || x.t.indexOf(p) === 0 })
    }

 /** ↑：回到更早的一条；已经在最旧一条就停住。返回要填进输入框的文本（null = 不动）。 */
    function histOlder(prefix) {
 // 翻第二条起要沿用「开始翻之前」的前缀：此时输入框里已经是被翻出来的历史，拿它当前缀就只剩一条
      var pfx = histCursor >= 0 ? histTyped : String(prefix || '')
      var list = histMatches(pfx)
      if (!list.length) return null
      if (histCursor < 0) { histTyped = pfx; histCursor = 0 }
      else if (histCursor < list.length - 1) histCursor++
      return list[histCursor].t
    }

 /** ↓：回到更新的一条；翻过最新一条就还原成用户这次输入的前缀。 */
    function histNewer(prefix) {
      var pfx = histCursor >= 0 ? histTyped : String(prefix || '')
      var list = histMatches(pfx)
      if (!list.length || histCursor < 0) return null
      if (histCursor > 0) { histCursor--; return list[histCursor].t }
      histCursor = -1
      return histTyped
    }

    function histReset() { histCursor = -1 }


 /** 工作流历史挖「下一步」：找历史上「以同样开头」的指令，取它后面跟的那一条。
 *  只读本机历史，不联网；草稿非空时不介入。 */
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

 /** 开头短语补全：草稿是过去某条指令的开头时，给出**剩下那半句**，接受即续上。
  * 只读本机历史，不外置句式；4 字起才介入（更短会撞出太多无关句）。 */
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

// ── 模块：历史反向搜索（Ctrl+R）──────────────────────
// 输入框上按 Ctrl+R 打开浮层：输入即过滤历史，↑/↓ 或再按一次 Ctrl+R 翻匹配，
// Enter/Tab 把选中那条填回草稿，Esc 取消。别的输入历史插件已接管这个键时让路。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var histSearch = { open: false, root: null, head: null, input: null, list: null, items: [], index: 0, ed: null, q: '' }

 /** 命中的历史条目（子串匹配，空查询给全部；顺序沿用历史的新→旧）。 */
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

 /** 别的输入历史插件把样式/节点标签留在页上时，Ctrl+R 归它们处理。 */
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

 /** 浮层开着时的键：返回 true 表示这次 keydown 由浮层消化。 */
    function onHistSearchKey(ev) {
      var k = ev.key
      if (k === 'Escape') { ev.preventDefault(); histSearchClose(true); return true }
      if (k === 'Enter' || k === 'Tab') { ev.preventDefault(); histSearchAccept(); return true }
      if (k === 'ArrowDown' || (ev.ctrlKey && (k === 'r' || k === 'R'))) {
        ev.preventDefault(); histSearchStep(1); return true
      }
      if (k === 'ArrowUp') { ev.preventDefault(); histSearchStep(-1); return true }
 // 焦点不在浮层的输入框上（用户点回了编辑器）：先把浮层收掉，这一键照旧交给输入框。
      if (ev.target !== histSearch.input) { histSearchClose(true); return false }
      return true
    }

// ── 模块：光标复位与接受 ────────────────────────────────
// placeCaretVerified / flushCaretFix / afterPairCheck / ensureCaretAt：插入后把光标放回该在的位置，以及 acceptCurrent。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var suppressInput = 0   // 我们自己插入文本后会派发 input；别让它回来又开一次弹层（连按即滚雪球）
    var caretEpoch = 0      // 每次按键 +1；延后的光标复位只认最后一次
 /* IME 合成中：拼音还没上屏，这时候的拉丁字母不是「输入内容」，不能触发补全。
 * 实测：打拼音 `ye` 时 JS 关键字 `yield` 被前缀命中，弹层＋灰字 `eld`
 * 盖在输入法候选窗旁边。参考实现 同样在 composition 期间不出建议。 */
    var composing = false
 /* 光标复位要**跨帧校验**：实测（demo 3081）配对后只调一次 `setSelectionRange`
 * 会被 Lexical 随后的一次重渲染冲掉 —— 空框打 `"` 拿到 `""` 但 caret 停在 0（开符之前），
 * 于是接着打字打到引号外面、连按第三下也被当成「跳过闭符」吞掉。
 * 这里按绝对偏移写几次，每次都读回来确认；期间只要又按了键（caretEpoch 变）就立刻放手，
 * 不去跟用户抢光标。文本域是同步的，写一次就返回。 */
  /* 光标复位：时机由 **Lexical 的 DOM 变化**来定，不能猜 —— 插件插入的文本节点在 microtask / rAF /
   * `setTimeout 0` 那一刻都还不存在，约 2ms 后才出现。盲目撒定时器两头出错：等不到那一格会被输入法
   * 上屏抢先（文字落到闭符外面），长尾回调又会在用户打完字后把光标拽回原位。
   * 做法：MutationObserver 等文本落地，再用**文本护栏**（`expect`）判断有没有人插手。 */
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
 /* **要连续两拍都读到目标位置、而且文本没再变**才算落地：
 * Lexical 的重渲染比插件的写入晚一拍（实测 ~2ms），只写一次会被它冲掉 ——
 * 那正是「空框打全角开符，配对后光标停在闭符之后」的实测值来源。 */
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
 /** 配对之后的**结果复核**：按「落地后的真文本」把判据重算一遍。
 * 读到的状态可能是旧的（Lexical 重渲染的空窗），但结果不能跟着旧走 ——
 * 本该「只插一个」的，就把多出来的闭符撤掉。判据在真文本上成立时这个函数什么都不做
 * （这正是正常路径），只在读到旧状态时才纠正。 */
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
 /** 插一段文本：优先用粘贴事件（Lexical 把它当一次原子编辑，落点稳定），不行再 execCommand。
 * 专门给"配对"这种紧跟下一键的场景用。 */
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

 /** 用粘贴替换 [start, end)：粘贴是宿主眼里的**一次原子编辑**，落点由这次编辑本身决定，
  * 比「先删再插」或「插完再抢光标」都稳（实测：后者会被宿主按单字符模型挪走 caret）。 */
    function replaceSelectionAtomic(ed, start, end, text) {
      try {
        if (!setSelectionRange(ed, start, end)) return false
        insertAtomic(ed, text)
        return true
      } catch (e) { return false }
    }

 /** 读**实际**光标在编辑器纯文本里的偏移；读不到回 -1。 */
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

 /** 把光标按**实际偏移**钉到 target：不对就硬设，再按梯子复验几拍。
 * 配对那条路不能只信"预期偏移"——编辑器可能自己挪过光标（全角引号就是这种情况）。 */
    function ensureCaretAt(ed, target, tries) {
      var left = tries === undefined ? 3 : tries
      var step = function (n) {
        if (target < 0) return
        if (caretOffsetNow(ed) === target) return
        try { setSelectionRange(ed, target, target) } catch (e) {}
 // 让编辑器（Lexical）把模型选区也同步过来，否则下一键会按它自己的模型落字
        try { document.dispatchEvent(new Event('selectionchange')) } catch (e2) {}
        if (n > 0) soon(function () { step(n - 1) })
      }
      step(left)
    }

 /** 把光标放到 target，但要等 `expect` 这段文本落地之后才动手。
 * `expect` = 插件自己这一次插入完成后的**整段文本**；文本长度更短＝还没落地（继续等），
 * 内容对不上＝别人（用户/输入法）插手了（放手，绝不抢光标）。
 * `then` = 落地后跑一次的复核。 */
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
 /** 片段占位符的待跳表：接受片段后填上，Tab 依次跳，任何其它按键/失焦清空。 */
    var snippetStops = null, snippetSpans = null, snippetEpoch = 0
 // 片段落地那一刻的文本长度：Tab 跳格时据此算出用户在占位符里改了多少，把后面的落点一起位移
    var snippetBaseLen = 0

 /* 把光标前 [start, 光标) 这一段换成 text，并**核对结果**。
 * 一次反馈：接受后原文被吞掉、候选没进去，只能 Ctrl+Z 找回。
 * 真因是 contenteditable 这条路把「选 token → 插候选」交给 execCommand，而宿主 Lexical
 * 有时不认插件摆的选区（实测：打 文档 再 Tab 得到「文档管理文档」，多一份原文；
 * 另有一次候选一个字都没落进去）。所以：落一次 → 比整段文本 → 不对就 undo 这一笔，
 * 原文原地留着 —— 接受要么正确，要么什么都没发生。 */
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
 // 宿主落字是异步的（粘贴通道）：这一拍读不到不算失败，等一拍核对，真没落才回滚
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
 // token 必须在**接受这一拍**现算：lastToken 是弹层触发时的快照，
 // 打字比弹层快时会过期（实测：打 console.log 只回删了 'log'，前面的 'console.' 留在原地）。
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
 // 没落成就把原文留着、弹层也留着（换一条再来），Tab 不会看起来像没反应
 // 片段：宿主对「选区替换」和「合成粘贴」都不认，但**合成 Backspace 与粘贴各自都能落地**，
 // 所以先用 Backspace 把 token 删掉，再在空位粘整段；落字是异步的，用阶梯核对而不是一拍定成败。
      if (it.kind === 'snippet' && !isText(ed)) {
        var tokLen = String(tok || '').length
        suppressInput += tokLen + 1
        for (var bi = 0; bi < tokLen; bi++) backspaceOnce(ed)
        var stopsWant = stops.slice()
        var spansWant = spans.slice()
 // 落字是异步的：先把光标摆到替换起点，再按阶梯补发；核对也按阶梯做，单拍读不到不算失败（实测约 1/3 会迟一拍）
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
 // 有默认值就选中它（照 参考实现的口径，接着打字是替换）；placeCaretVerified 会把选区收成一点，
 // 所以只在没有区间时才用它兜底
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
 // 落点基准是**替换区间的起点**，不是插入前的光标位置（早先按光标算，光标会落在文本末尾）
        snippetBaseLen = textOf(ed).length
        snippetStops = stops.map(function (s) { return start0 + s })
        snippetSpans = (spans || []).map(function (sp) { return [start0 + sp[0], start0 + sp[1]] })
        snippetEpoch = caretEpoch
 // 先同步落一次（异步观察者赶不上下一拍），再用 placeCaretVerified 兜住编辑器把光标甩到末尾的情况
        var spb = snippetSpans && snippetSpans[0]
        try { if (spb) setSelectionRange(ed, spb[0], spb[1]); else setSelectionRange(ed, snippetStops[0], snippetStops[0]) } catch (e) {}
 // placeCaretVerified 会把光标收成一点，有占位符区间时不能再用它（否则选中的默认值当场被抹掉）
        if (spb) {
          soon(function () { try { setSelectionRange(ed, spb[0], spb[1]) } catch (e8) {} })
        } else {
          placeCaretVerified(ed, snippetStops[0])
        }
 // 再补一拍：Lexical 往往在插入落地后才把光标甩到末尾，placeCaretVerified 的观察者赶不上它
        var stop0 = snippetStops[0]
        soon(function () {
          if (!snippetStops || snippetStops[0] !== stop0) return
 // 补这一拍时也要保住「选中默认值」：只把光标收回去会把上面选好的区间抹掉
          var sp1 = snippetSpans && snippetSpans[0]
          try { if (sp1) setSelectionRange(ed, sp1[0], sp1[1]); else setSelectionRange(ed, stop0, stop0) } catch (e) {}
        })
      }
    }

    var lastComposer = null, lastToken = '', lastSelText = ''

 /* 语言习惯：观察实际在用什么语言（围栏标记、以及接受过哪套词表的候选），
 * 存本地，下一次没写围栏时就按习惯上词表 —— 原话「通过观察用户操作习惯选择使用哪个语言」。 */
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

 /* 调试开关（默认关）：localStorage['dsh-composer-ease:debug']='1' 后刷新页面即开。
 * 存在的唯一理由：一次反馈在本机 Playwright 上复现不出来
 * （造不出真实输入法的 composition 事件），所以把实测上那几个字段原样打出来。 */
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

// ── 模块：键位层 ────────────────────────────────
// onKeyDown（配对、跳过闭符、空对删除、方向键选候选）与两个删除动作。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    function onKeyDown(ev) {
 // 抑制计数只在「自己插字的那一拍」有意义：跨键残留会让下一键的配对/换算被静默跳过
      suppressInput = 0
 // 历史搜索浮层开着时先由它消化按键
      if (histSearch.open && onHistSearchKey(ev)) return
      var ed = composerOf(ev.target)
      if (!ed) { if (popup.open) closePopup(); return }
      lastComposer = ed
      if (composing) return    // IME 合成期间不接管任何键（拼音的字母要原样交给输入法）
 /* 读状态之前，先把**上一键挂起的光标复位**就地落地（幂等：文本不匹配就什么都不做）。
 * 不这么做，下一键读到的就是旧光标位置 —— 空框打 `"` 得 `""` 之后手快再打 `"`，
 * 因为光标还没挪到两符中间，第二下会当成字面插入 → `"""`（一次反馈正是这一拍）。 */
      flushCaretFix()
      if (window.__dceSyntheticBackspace && ev.key === 'Backspace') return
      caretEpoch++            // 新按键作废上一键挂起的光标复位（否则旧回调会把光标拨回去）
      var k = { key: ev.key, code: ev.code, ctrl: ev.ctrlKey || ev.metaKey, shift: ev.shiftKey,
                __popupOpen: popup.open, __collapsedFalse: !!(ev.target && ev.target === ed && selectedText(ed)),
                __nextIsCloser: !selectedText(ed) && caretChar(ed, +1) === ev.key }
      dbg('keydown', { ed: ed, key: ev.key, before: textBeforeCaret(ed), composing: composing })
 // 记下这一键按下时的选区：IME/全角那条路 keydown 拿不到字符，靠 input 事件回头补框选
      lastSelText = selectedText(ed)
 // 回车＝发送：先把弹层与灰字收干净，别让它们挂在被清空的输入框上。
 // （一次反馈——发送就是这条的收尾点）
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        try { rememberPrompt(textOf(ed)) } catch (eP) {}
 /* 无条件 closePopup：即使浮层还没画出来（候选响应还在路上）也要把代数 +1，
          否则回车之后到达的响应照样会把它画出来 —— 2026-10-21 真机 3081 把 /words 延迟 900ms 后复现到的正是这一格。 */
        closePopup()
        return
      }
 // Ctrl+R：打开历史反向搜索浮层。别的输入历史插件已经接管这个键时让路。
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
 // 片段占位符优先于补全接受：接受片段后 Tab 依次跳到下一个占位符（照 参考实现的 snippet 行为）。
 // 非 Tab 的按键清空待跳表 —— 用户一动别的，就不该再跳。
 // 文本比落地时还短，说明用户已经清空/换了内容：这轮片段作废，别让残留把 Tab 吃掉（实测按三次失败一次）
      if (snippetStops && snippetStops.length && textOf(ed).length < (snippetBaseLen || 0)) {
        snippetStops = null
        snippetSpans = null
      }
      if (snippetStops && snippetStops.length) {
        if (ev.key === 'Tab' && !ev.shiftKey) {
          ev.preventDefault()
          var nowAt = caretPos(ed)
 // 用户在占位符里改过字：落点按「当前长度 − 落地时长度」整体位移，否则跳到的位置会偏出改动的字数
          var nowLen = textOf(ed).length
          var shiftNow = nowLen - (snippetBaseLen || nowLen)
          if (shiftNow) {
            for (var sk = 0; sk < snippetStops.length; sk++) snippetStops[sk] += shiftNow
            snippetBaseLen = nowLen
          }
 // 起点按「当前选区结尾」算：刚接受时第一格本身是选中的，按光标起点比会原地不动
          var selLenNow = 0
          try { selLenNow = String(selectedText(ed) || '').length } catch (eS) {}
          var nowFrom = selLenNow ? nowAt + selLenNow : nowAt
          var nxt = -1
          for (var si = 0; si < snippetStops.length; si++) {
            if (snippetStops[si] > nowFrom) { nxt = snippetStops[si]; break }
          }
          if (nxt >= 0) {
 // 落点上如果有占位符默认值，选中它：照着打是替换（参考实现 口径），不是接在后面。
 // 这条要绕开 placeCaretVerified —— 它的重试阶梯会把选区收成一个点。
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
 // 只有「离开这次片段编辑」才算结束：Esc 收、Enter 换行；普通打字要保留，Tab 才有下一格可跳
        if (ev.key === 'Escape' || ev.key === 'Enter') snippetStops = null
      }
 // 左右方向键 / Home / End 是「挪光标改字」，不是要补全：先把弹层收掉，再把键交回编辑器。
 // 只收这一次 —— 继续打字时 onInput 会重新拉候选，所以改完接着打仍然会提示。
      if (popup.open && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'Home' || ev.key === 'End')) {
        closePopup()
      }
 // 提交字符（参考实现的 commitCharacters）：候选自己声明了「按这个字符就代表选我」，先接受再让字符落下
      if (popup.open && ev.key && ev.key.length === 1) {
        var curItem = popup.items[popup.index]
        var cc = curItem && curItem.commitChars
        if (cc && String(cc).indexOf(ev.key) >= 0) acceptCurrent()
      }
 // 历史召回：弹层没开时，↑/↓ 翻之前发出去的 prompt（带当前前缀过滤）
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
 // 弹层优先：上下选必须先于 keyAction —— keyAction 对箭头返回空，放在它后面就永远走不到
 // （的一次反馈）。
      if (popup.open && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
        ev.preventDefault()
        popup.index = (popup.index + (ev.key === 'ArrowDown' ? 1 : -1) + popup.items.length) % popup.items.length
 // 必须 force：renderPopup 的签名只含 items 与语言水印、不含 index，
 // 非 force 时同一个 sig 会早退 →「按了键但高亮不动」（就是这个）。
        renderPopup(ed, true)
        showGhost(ed)          // 行内预览跟着选中项走（参考实现的 suggest.preview 口径）
        return
      }
 // 免弹层行内建议：弹层没开、Tab 就来接受那条灰字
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
 // 有选区时拿选区当前缀：不给的话 Ctrl+Space 在有选区的输入框里毫无反应
        var selForComplete = selectedText(ed)
        lastToken = selForComplete || tokenBefore(textBeforeCaret(ed))
        fetchCandidates(lastToken, ed)
        return
      }
 // （一次反馈）：原来这里排除了 shift，
 // 于是 `{` `"` 这类要按 Shift 才打出来的开符、以及中文输入法 Shift+9 的「（」全都不配对。
 // 配对动作只对开符触发，Shift 不影响判断，放开它。
      if (act === 'pairopen' && ev.repeat) {
 // 按住符号键的自动重复：只插一个字符，不再成对（否则越按越多）
        ev.preventDefault()
        insertText(ed, ev.key)
        return
      }
      if (act === 'pairopen' && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
 // 反选优先：上一次框选范围还在、这次又是同一个引号 → 取消那次框选
        if (tryUnwrap(ed, ev.key)) { ev.preventDefault(); return }
        var before = textBeforeCaret(ed)
        var selTxt = selectedText(ed)
 // 决策走 decideType：全角换算在这一层完成，下面各分支只按 open/close 落地
        var d0 = decideType(ev.key, { before: before, after: caretChar(ed, +1), selection: selTxt, fwHalf: fwHalf() })
        if (ev.key === '(') setTimeout(function () { try { maybeSignature(ed) } catch (e) {} }, 40)
        var open = d0.open, close = d0.close
 // 有选区时按用户真正按下的那个符号包裹（全角进、全角出），不跟着「全角换半角」开关走
        if (selTxt && PAIRS[ev.key]) { open = ev.key; close = PAIRS[ev.key] }
 // < 这类只用于包裹的符：没有选区就按字面插一个，不进配对链
        if (SURROUND_ONLY[ev.key] && !selTxt) {
          ev.preventDefault()
          var atAngle = caretPos(ed)
          insertText(ed, ev.key)
          if (atAngle >= 0) { try { setSelectionRange(ed, atAngle + 1, atAngle + 1) } catch (e) {} }
          return
        }
        fwKeyHandled = !!FW_TO_ASCII[ev.key]
 // 明明有选区却读不出文本（选区落在 chip / mention 这类非文本节点上）：
 // 这时候任何插入都会把选区替掉，等于用引号吃掉选中内容 —— 宁可这一下什么都不做。
        if (!selTxt && k.__collapsedFalse) { ev.preventDefault(); return }
 // warn 模式：`"你好"` 这种已经框好的，再打同一个引号什么都不做（与 auto 的旧契约一致）
        if (quoteMode() !== 'auto' && isQuoteChar(open) && alreadyClosedBefore(before, open, close)) {
          ev.preventDefault(); return
        }
 // 空对里再打同一个引号 → 跳过（实测：快速连打时上一键的光标复位还没落地，
 // 光标可能停在对子后面，于是又补一对变成三个）。按**文本形状**判，不看光标：
 // 整段就是一个空对，或光标正好夹在空对中间，都算「已经在空对里」。
        if (close === open && isQuoteChar(open) && quoteMode() === 'auto') {
 // 仅 auto 模式：连打竞态下光标可能停在对子后面，此时跳过而不是再补一对。
 // warn 模式不自动补对，连按必须逐个字面插入（）。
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
 // 拦住 Lexical：插件的监听是 capture 阶段，stopPropagation 之后它收不到这次按键，
 // 就不会"按自己的模型再插一遍"——实测 实测：不拦时 418ms 贴入 `“abc”`、
 // 423ms 它又插一个 `“`，于是撤销撤掉的是那个多余引号，而不是把原文还回来。
          try { ev.stopImmediatePropagation && ev.stopImmediatePropagation() } catch (e0) {}
          try { ev.stopPropagation() } catch (e0b) {}
 // 已有一个没闭合的开符在前（`"abc` 里选中 abc 再打 `"`）：这是「补闭合」而不是「再框一层」，
 // 否则会变成 `""abc"`。对称引号才这么做；非对称的（“”）按原来的框选走。
          if (close === open && isUnbalancedBefore(before, open, close)) {
            var selEnd = caretOffset(ed) + selTxt.length
            if (isText(ed)) { ed.selectionStart = ed.selectionEnd = ed.selectionEnd } else setSelectionRange(ed, selEnd, selEnd)
            insertText(ed, open)
          } else wrapSelection(ed, open, selTxt, close)
        }   // 环绕选区（2026-10-16 修：选区还原到内层）
        else if (caretChar(ed, +1) === close) {
 // 右边已经是这一对：跳过去，不要套一对（`“”` 中间再打 `“` 会变成一对套一对）
          var skipTo = caretPos(ed)
          if (skipTo >= 0) placeCaretVerified(ed, skipTo + 1, textOf(ed))   // 不插字，文本不变
 // 光标停在一个**已闭合**的闭符之后时不再吞掉这一键（旧实现 preventDefault 了什么都不做）：
 // 反馈是「其他引号都闭合的情况下，新打的引号没有成对」。现在交给 shouldPair 决定，
 // 默认 auto 下就是再开一对；要「不堆一个」请切到标红模式或开严格配对。
        } else if (before.slice(-1) === open
                   && isUnbalancedBefore(before, open, close)
                   && textOf(ed).length > before.length) {
 // 光标紧贴一个未闭合的开符、后面还有正文（`"|你好`）。
 // **旧实现把闭符 setCaret 到全文末尾** —— 这就是
 // 「后引号出现在句子后面、不在我要的位置」。改成一律在光标处字面插入：
 // 用户在哪打就在哪落，闭合与否交给 lintQuotes 标红提示。
          var atHere = caretPos(ed)
          insertText(ed, open)
          if (atHere >= 0) { try { setSelectionRange(ed, atHere + 1, atHere + 1) } catch (e) {} }
        } else if (close === open && before.slice(-1) === open && quoteCount(before) % 2 === 1) {
 // 对称引号（" ' `）前面是**还没闭合**的开符：只插一个（这是补闭合，不是再开一层）。
 // 前面那对已经闭合时走下面 shouldPair，开一对新的。
 // 参考实现的引号规则；不补这条时连按引号会 2→4→6 成串（的一次反馈）。
          insertText(ed, open)
        } else if (isUnbalancedBefore(before, open, close)) {
 // 更前面还有一个没闭合的开符（`"你好` 末尾再打 `"`、`“文字` 末尾再打 `“`）：
 // 这一下是在闭合它，不是再开一层 —— 只插一个字符。
          insertText(ed, open)
        } else if (shouldPair(before, caretChar(ed, +1), open)) {
          var basePair = textOf(ed), atPair = caretPos(ed)
          insertAtomic(ed, open + close)      // 原子插入：避免 Lexical 异步重写选区导致的竞态
 // 先同步落一次光标：异步观察者赶不上下一次按键（实测快速连打会变 4 个引号）
          if (atPair >= 0) { try { setSelectionRange(ed, atPair + 1, atPair + 1) } catch (e) {} }
 // 开符落在 atPair 这一格，光标要落在它后面一格（= 两符之间）。
 // 等文本真的落地才写（见 placeCaretVerified），expect 用来认出「有没有人插手」
          placeCaretVerified(ed, atPair + 1,
            atPair < 0 ? undefined : basePair.slice(0, atPair) + open + close + basePair.slice(atPair),
            atPair < 0 ? null : afterPairCheck(ed, open, close, atPair))
          if (atPair >= 0) ensureCaretAt(ed, atPair + 1)   // 编辑器若把光标挪到对子后面，这里按实际偏移纠回来
        } else {
          var atLiteral = caretPos(ed)
          insertText(ed, open)
 // 光标复位：字面插入后宿主可能把 caret 留在插字之前，导致下一次按键被
 // 「跳过闭符」判据吃掉（实测连按三下只得两个引号）。
          if (atLiteral >= 0) { try { setSelectionRange(ed, atLiteral + 1, atLiteral + 1) } catch (e) {} }
        }
        return
      }
      if (act === 'pairclose') {
        var expect = CLOSERS[ev.key]
        if (!selectedText(ed) && caretChar(ed, +1) === ev.key && PAIRS[expect] === ev.key) {
 // 后面就是应得的闭合符：跳过而不是再插一个（反引号对称，同判据成立）
          ev.preventDefault()
          var atClose = caretPos(ed)
          if (atClose >= 0) placeCaretVerified(ed, atClose + 1, textOf(ed))   // 不插字，文本不变
          return
        }
 // 引号且不该跳过时：必须字面插入，否则这一下被吞掉（实测连按三下只得两个引号）。
 // 括号不在此列 —— 让浏览器默认插入，别抢。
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
        if (PAIRS[prev] === next) { // 光标正好夹在空对里：一次删掉两侧（参考实现 同款）
          ev.preventDefault()
 // 两次删除各派发一次 input；全角/中文标点那半边有「开符后自动补闭符」，
 // 前删后框里只剩一个 `（`，它会立刻补回 `）`，结果就变成只删了一侧
 // （取证：`（）`→`）`、`“”`→`”`，半角不受影响）。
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
        setSelectionRange(ed, off, off + 1)   // 2026-10-16：从 sel.modify 换过来（Lexical 不认后者）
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
        setSelectionRange(ed, off - 1, off)   // 2026-10-16：同上
        document.execCommand('delete')
      } catch (e) {}
    }

// ── 模块：输入事件层 ────────────────────────────────
// beforeinput/input 两条路：补闭符、收尾、引号未闭合标红、触发源定义（buildTriggerSources）。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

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

 /* 引号未闭合提示：**必须在模块层**声明 —— 之前写在 apply() 里，而 scheduleQuoteLint
 * 在模块层引用它们，运行时抛 ReferenceError 被 try 吞掉，红线永远不出现（修）。 */
    var quoteLintTimer = null

 /** 「未闭合引号」计数：**撇号不算**——`let's` / `don't` 里的 ' 与 ’ 被词字符夹着，
 * 那是英文所有格，不是引号（从没打引号也会冒出标红）。 */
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
 // 不再挂文字提示（反馈：不需要显示「引号/反引号未闭合」），只留底下那条波浪线。
          box.setAttribute('data-dce-quote-hint', '')
        } else {
 // 置 '0' 而不是删除：CSS 只认 =1，且假 DOM/宿主里 removeAttribute 不一定生效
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
 /* 注释行里不提示：行首（允许缩进）是 // # <!-- -- 的那一行，补全没有意义。
 * 引号里的内容照旧提示 —— 那一侧是字符串，正是要补的地方。 */
    var COMMENT_LINE = /^\s*(\/\/|#|<!--|--)/
 /* 词法上下文：光标前这段文字处于「普通 / 行注释 / 块注释 / 字符串」哪一态。
  * 注释里不提示；字符串里只留词与历史类候选，代码类（文件、符号）不提示。 */
    var inStringNow = false
    function onInput(ev) {
      try { scheduleQuoteLint(ev && ev.target) } catch (e0) {}   // 引号未闭合标红（不阻断输入）
 // 三种触发：'/' 与 '@'（引用/模型）、打标识符两个字母起自动弹（参考实现 手感）
      var ed = composerOf(ev.target)
      if (!ed) return
      if (suppressInput > 0) { suppressInput--; return }   // 这是接受候选时自己插的，别再弹
      if (autoGhostText) hideAutoGhost()
      try { notePromptDraft(textOf(ed)) } catch (ePD) {}
    dbg('input', { ed: ed, data: ev && ev.data, itype: ev && ev.inputType,
                   composing: composing || (ev && ev.isComposing), before: textBeforeCaret(ed) })
      if (composing || (ev && ev.isComposing)) { if (popup.open) closePopup(); return }   // IME 合成中不补全
 // 粘贴/拖入：先把残留的弹层与灰字收掉，也不为粘贴内容补全（否则灰字会停在旧位置）
      var itype = ev && ev.inputType ? String(ev.inputType) : ''
      if (itype.indexOf('Paste') >= 0 || itype.indexOf('Drop') >= 0) { closePopup(); return }
      lastSelText = ''
 // 全角/中文成对符走这条：IME 合成的字符不一定带对应 keydown，keydown 那条路抓不到。
      var b0 = textBeforeCaret(ed)
      var prev = b0.slice(-1)
      var want = PAIRS[prev]
 // `“文字` 末尾再打 `“` 时，上一行插入的是「闭合」而不是「开启」，
 // 这里若还去补 `”` 就会变成 `“文字“”`（一次反馈）。
 // 全角括号开关：打开时把输入法刚合成的 （/【 换成半角对子（只在写代码时开）。
 // FW_TO_ASCII 在 10-foundation 里（模块级）：这里的 var 会遮蔽它，导致 beforeinput 那条路取不到
      var keyJustHandled = fwKeyHandled
      fwKeyHandled = false
      if (fwHalf() && FW_TO_ASCII[prev] && !keyJustHandled) {
        var asciiOpen = FW_TO_ASCII[prev]
        var asciiClose = PAIRS[asciiOpen] || ''
        if (replaceLiveCharBeforeCaret(ed, prev, asciiOpen + asciiClose)) return
      }
 // 闭符走同一条原语：宿主已经落下那一个全角字符，这里原位换成半角（实测「删+再插」在 Lexical 上不落地）
      if (fwHalf() && FW_CLOSE_ASCII[prev] && !keyJustHandled) {
        var ac = FW_CLOSE_ASCII[prev]
        var atClose = textBeforeCaret(ed).length - 1
 // 光标后已经有一个半角闭符：这次是「越过」，把刚落下的全角那个抹掉，别堆成 （））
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
 // 字符触发（参考实现的 triggerCharacters 同位）：`.` `(` `:` 打完就问一次 provider。
 // 没有 provider 认领这些字符时什么都不做 —— 不假装推导成员，免得噪声。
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
 // '/' 与 '@' 都归宿主触发菜单：'/' 是 dsh-commands，'@' 是官方 reference（文件与文件夹、对话）。
 // 插件不插手，免得两份菜单叠在一起。
        if (popup.open) closePopup()
        return
      }
      var w = before.match(/([A-Za-z_][A-Za-z0-9_]{1,}|[\u4e00-\u9fff]{1,})$/)
      if (w) {
        var tok = w[1]
 // 汉字没有空格分词：整句会被当成一个 token，取最后 4 个字当前缀（够长又不至于永不命中）
        if (/^[\u4e00-\u9fff]+$/.test(tok)) {
 // 中文至少要 2 个字才算「完整词义」，单字不提示（）
          if (tok.length < 2) { if (popup.open) closePopup(); return }
          if (tok.length > 4) tok = tok.slice(-4)
        }
        lastToken = tok
        fetchCandidates(lastToken, ed)
        return
      }
      if (popup.open) closePopup()
    }
 /* 框选 + 打符号（原话「选中然后 shift 加符号框住」）：
 * keydown 那条路对半角好使；**中文输入法/全角没有可用的 keydown**，所以再挂一条 beforeinput。
 * 实测取证（demo 3081 + Playwright）把两条老假设推翻了：
 * ① keydown 里读 DOM **不是**空的 —— 探针实测值 `text='\"你好' caret=3` 都对，影子状态不需要；
 * ② `preventDefault()` **拦不住 Lexical**：它照自己的模型再插一遍，于是「拦 + 自己插」出双份。
 * 现存唯一的真空窗是 `input` 事件：空框里首次插入 Lexical 根本不派发它（探针里只有
 * beforeinput，没有 input），所以「事后靠 onInput 补闭符」在那几场永远不触发。
 * 于是这条路改成：**判定在 beforeinput 做，落地等原生插完再收尾**（不拦默认、不自己插开符）。 */
    function textOf(ed) { return isText(ed) ? String(ed.value || '') : flatText(ed) }
 /** 删掉绝对偏移上的那一个字符（原生多插时用）。 */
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
 // 合成期间不插手：此时插字会打断 composition，浏览器随后把合成串再落一次，
 // 一个 “ 就变成 “”“（实测）。
        if (composing || (ev && ev.isComposing) || /^insertComposition/.test(String(ev && ev.inputType || ''))) return
        flushCaretFix()          // 同上：先让上一键挂起的光标复位落地，再读状态
        if (suppressInput > 0) return
        var data = ev && typeof ev.data === 'string' ? ev.data : ''
    dbg('beforeinput', { ed: ed, data: data, itype: ev && ev.inputType, before: textBeforeCaret(ed), composing: composing })
        if (data.length !== 1 || composing) return
 // 空框第一个汉字：Lexical 不派发 input，起手字提示在这里补一次（等原生插完再读）
 // 全角闭符也换算成半角：光标后已经是半角那个就按「越过」处理
 // 空框里第一个字符：Lexical 不派发 input（实测），收尾那条换算等不到事件，只能在这里直接落半角。
        if (fwHalf() && FW_CLOSE_ASCII[data] && textOf(ed) === '') {
          ev.preventDefault()
          var acEmpty = FW_CLOSE_ASCII[data]
 // 宿主这拍也可能自己落一个（实测拦不住），所以不抢先插：等一拍看它落了什么，再补差
          setTimeout(function () {
            try {
              var cur = textOf(ed)
              if (cur === '') { suppressInput++; try { insertAtomic(ed, acEmpty) } finally { suppressInput-- } }
              else if (cur === data) { suppressInput++; try { replaceBeforeCaret(ed, 1, acEmpty) } finally { suppressInput-- } }
            } catch (e) {}
          }, 140)
          return
        }
 // 上屏的是闭符、光标后又已有一个补出来的闭符：越过它，否则会多一个。
 // 这条要放在「是不是开符」那道判断之前 —— 闭符 ” 不在 PAIRS 里。
        var nextChSkip = caretChar(ed, +1)
 // 全角闭符要按它的半角同族判越过：光标后已经有一个 ")" 时上屏 "）" 属于越过
        var skipTwin = (fwHalf() && FW_CLOSE_ASCII[data]) ? FW_CLOSE_ASCII[data] : data
        if (CLOSERS[data] && (nextChSkip === data || nextChSkip === skipTwin || (isQuoteChar(data) && isQuoteChar(nextChSkip)))) {
 // 取消拦不住这条路（实测：preventDefault 之后照样落一个），所以按「插完再删」收尾
          ev.preventDefault()
          pendingFix = { ed: ed, open: data, close: data, off: caretPos(ed), len: textOf(ed).length, action: 'skip' }
          soon(flushBeforeFix)
          return
        }
        if (!PAIRS[data] && !CLOSERS[data] && !SURROUND_ONLY[data]) return
 // < 这类只在有选区时用来框；没有选区就交给原生按字面插
        if (SURROUND_ONLY[data] && !selectedText(ed)) return
        var open = data, close = PAIRS[open] || SURROUND_ONLY[open]
 // 输入法对同一个键是**交替**给 “ 和 ” 的：上屏成闭符时按这一对框（否则选区被它替掉，句子没了）
        if (!close && CLOSERS[data]) { open = CLOSERS[data]; close = data }
        var selTxt = selectedText(ed)
        if (selTxt) {
 // 框选也认「全角括号」开关（原来这条分支不看它，于是开关开着框出来还是 （abc））。
 // 换算只在这条分支里做：下面 decideType 自己会换，换两遍就把 open 抹成半角、落地对不上。
 // 包裹这一路不打宽度：选中 abc 打 （ 就该得 （abc），打 ( 得 (abc)。换算只留给下面的补对分支。
          ev.preventDefault()      // 文本域认这次取消；真 Lexical 不认（2026-10-20 探针：照样把选区替成那一个字符）
 // 再断掉传播：宿主那份监听在编辑器根节点上，不拦它就会自己把选区替成那一个字符，
 // 于是包裹变成「多一个开符」再由 repairWrapDup 删掉 —— 撤回里就多出「三个引号、两个引号」两拍。
          try { ev.stopImmediatePropagation && ev.stopImmediatePropagation() } catch (e1) {}
          try { ev.stopPropagation() } catch (e2) {}
          var bfSel = textBeforeCaret(ed)
          var selEnd = bfSel.length + selTxt.length
          if (close === open && isUnbalancedBefore(bfSel, open, close)) {
 // 前面已有一个没闭合的同一个引号：这一下是补闭合，不是再框一层
            setCaret(ed, selEnd)
            insertText(ed, open)
            return
          }
          if (isText(ed)) { wrapSelection(ed, open, selTxt, close); return }
 // contenteditable：Lexical 会把选区替成那一个开符，框完就多出一个
 // （实测值：选中 abc 打 “ → `““abc”`）。所以框完之后把多出来的那一个删掉。
          pendingFix = { ed: ed, open: open, close: close, off: bfSel.length - selTxt.length, selTxt: selTxt, action: 'surround' }
          wrapSelection(ed, open, selTxt, close)
          soon(flushBeforeFix)
          return
        }
        var before = textBeforeCaret(ed)
        var off = before.length
        var next = caretChar(ed, +1)
 // 决策与 keydown 同一条：decideType 给出 open/close，这里只负责落地
        var keyHandled = fwKeyHandled
        fwKeyHandled = false
 // 闭符落在「本该开一对」的位置（输入法交替给 ”）：落定后把开符补在它前面
 // 上屏成闭符时按这一对还原（输入法交替给 “ 与 ”），但**前面还悬着同族开符**时
 // 这一下就是闭合，不能镜像成一整对（否则已有 ( 时再上屏 ) 会打出 ()）。
 // 前面悬着同族开符：这一下是闭合，按字面落一个（不镜像成对）。
 // 不拦这次输入 —— 实测宿主对 preventDefault 不认，拦了就会自己再插一遍，落成 "a())"。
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

 /* 鼠标点击收起弹层：方向键 / Home / End 会收，点一下也该收。
 * 点在弹层内部不算——那是「接受这一行」，由行自己的 mousedown 处理。 */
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

 /* ── 宿主输入触发源（照被录用插件的样子做）─────────────────────────────
 * dsh-client-ui-commands / -skill / -reference 都是把内容注册进宿主的输入触发菜单，
 * 位置、上下选、插入与撤销都由宿主负责。插件只提供 candidates 与 onPick，
 * 不再自己画弹层、也不再跟宿主抢触发字符。 */
 /* 「严格配对」开关（普通情况不必那么严，需要时可开）。
 * 存在 localStorage，默认 false；由 '/' 菜单里插件那组的第一条切换。 */
 // 借宿主的命令表做两件事：① 让本组与「指令」组同一拍落地（宿主那组要等命令目录 RPC，
 // 原来立即 resolve，菜单先蹦三行再被顶下去）；② 错拼时按它的表补一行。
 // 取不到（老宿主 / 没这个服务）就照旧立即返回，功能不缺。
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
 // 宿主按 order 升序排：内置「指令」= 1、「技能」= 2。写 20 会被垫到技能下面
 // （的一次反馈）。开关类要放最上面，一打开菜单就看得到。
        order: 0,
        showGroupTitle: true,
        candidates: function (session, req) {
          var q = String((req && req.query) || '').trim()
 // 三行也按 query 过滤：宿主那组因为 query 不命中而消失时，别只剩本插件这组还赖在菜单里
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
 // 错拼兜底行：补成真命令名再交给宿主，插件自己不解命令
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

// ── 模块：原生落字收尾 ────────────────────────────────
// flushBeforeFix：宿主把那个字符插进去之后，按 pendingFix 记的动作补/删/换算，幂等重试。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

        var pendingFix = null

 /** 原生那一个字符落地之后收尾。**幂等**：实测上 `input` 有时来有时不来，
 * onInput 那条补闭符的路和这里会撞在一起 —— 谁先到都只补一次（落地后先读有没有闭符）。 */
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
              // 落在**闭符之前**：框住一句后接着打字属于「在引号内续写」，落到闭符后面就跑到引号外
              if (nw.charAt(afterClose - 1) === p.close) { setCaret(ed, afterClose - 1); placeCaretVerified(ed, afterClose - 1, nw); return }
            } catch (e) {}
            if (++k < ladder.length) { try { setTimeout(tick, ladder[k]) } catch (e) {} }
          }
          tick()
          return
        }
        if (p.action === 'convertClose') {
 // 全角闭符换成半角：删掉落地那个全角字符，再插半角那个，光标停在它之后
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
 // 不再「先删再插」：删掉了但宿主吃掉 insertText 就什么都不剩（空段落就是这样来的）。
 // 改成按实时选区原位替换，插不进去就把原字符还回去，宁可保留全角也不丢字。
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

// ── 模块：输入法合成层 ────────────────────────────────
// compositionstart / compositionend：记下会被浏览器吃掉的选区，上屏之后按快照还原。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    var imeSnap = null
    function onCompositionStart(ev) {
      var ed = composerOf(ev.target)
      if (!ed) return
      composing = true
      caretEpoch++            // 输入法接管：作废我们自己挂起的光标复位，别跟它抢
      closePopup()            // 连灰字一起收起来（hideGhost 在 closePopup 里）
 // 这一拍之后选区就没了：框选要用的起点内层只能现在记（repairImeSurround 用）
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

// ── 模块：设置页座位 ────────────────────────────────
// 五个开关从 "/" 菜单搬到设置页（settings.general.item），不再占高频触发位。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

 /* 执行一行设置（与 "/" 菜单里的动作同一份实现，避免两处各写一遍）。 */
    function runSettingRow(name) {
      if (name === '引号模式') setQuoteMode(quoteMode() === 'auto' ? 'warn' : 'auto')
      else if (name === '候选类型') cycleKindPreset()
      else if (name === '全角括号') setFwHalf(!fwHalf())
      else if (name === '严格配对') setPairStrict(!pairStrict())
      else if (name === '词典兜底') setWordsOn(!wordsOn())
      else if (name === '行内建议') setInlineOn(!inlineOn())
      else if (name === '重置插件设置') resetSettings()
    }

 /** 注册设置页那一行。拿不到 slots 服务就返回 false，调用方据此保留 "/" 里的兜底入口。 */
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

 /** 一行设置：五个开关平铺，用宿主全局的 React 画，不引任何依赖；点一下就地刷新。 */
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

// ── 模块：装载与卸载 ────────────────────────────────
// apply：单例守卫、输入触发源注册、七个事件监听与卸载。
// 本文件是 lib/client.js 的片段，由 tools/build-client.mjs 按序拼回；不要直接改生成物 lib/client.js。

    function apply(ctx) {
 // 先跑设置迁移：旧版默认值（引号=标红提示）不该一直粘住，否则「打引号不配对」会当成没修好
      migrateSettings()
 // 单例：同一页面被重复装载（HMR/重复注册）时，一次按键会被两套监听各处理一遍 → 引号/括号翻倍。
      if (typeof window !== 'undefined' && window.__DSH_COMPOSER_PRO_APPLIED__) {
        try { console.warn('[dsh-composer-ease] already applied, skip duplicate mount') } catch (e) {}
        return function () {}
      }
      if (typeof window !== 'undefined') window.__DSH_COMPOSER_PRO_APPLIED__ = true
      try {
        var strays = document.querySelectorAll('#dsh-cp-popup, #dsh-cp-ghost')
        for (var si = 0; si < strays.length; si++) strays[si].parentNode && strays[si].parentNode.removeChild(strays[si])
      } catch (e) {}
 /* 宿主输入触发源：照官方用法 ctx.inject([...], scope => …) —— 注入后的服务在 scope 上。
 * 前提：package.json 的 dsh.client.inject 与 exports.inject 都要声明 inputTriggers
 *（实测：只在其中一处声明时，apply 里取到的是 undefined）。 */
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
 // 挂 window capture：宿主监听在编辑器根节点上，document 级 capture 早不过它（实测残余 16/20）。
      var win = (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') ? window : null
      var keyHost = win || d
      keyHost.addEventListener('keydown', onKeyDown, true)
      keyHost.addEventListener('beforeinput', onBeforeInput, true)
 // ── 引号未闭合的标红提示（参考实现的 squiggle 口径，不阻断输入）──────────
      if (document.getElementById && !document.getElementById('dce-quote-style')) {
        var st = document.createElement('style')
        st.id = 'dce-quote-style'
 // 波浪线不再画在框底：那条线离文字约 27px，看着像给整个框描边，与「这个词有问题」无关。
 // 现在由 paintQuoteWarn() 用覆盖层逐行画在**文字框底边**上；这里只留行内提示文字。
 // 不再用 ::after 显示文字提示：标红只是一个位置信号，句子内容不该被这句话挤动。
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
 // 预热上下文词：首次扫描放在空闲时做，第一次按键就不用等（实测首键 1.1s → 百毫秒级）
    try { setTimeout(function () { try { contextWords(lastComposer || null) } catch (eW) {} }, 600) } catch (eS) {}
    try { setTimeout(function () { try { fetch(ROUTE_WORDS + '?prefix=a&words=1'); fetch(ROUTE_SYMBOLS + '?prefix=a') } catch (eF) {} }, 300) } catch (eS2) {}

exports.__helpers__ = { expandVariables: expandVariables, variableCandidates: variableCandidates, signatureLookup: signatureLookup, extractFailFiles: extractFailFiles, setFailFiles: setFailFiles, lexicalContext: lexicalContext, classifyStep: classifyStep, noteStep: noteStep, lastStep: lastStep, suggestAfterStep: suggestAfterStep, nextStepCandidates: nextStepCandidates, scenarioOf: scenarioOf, setScenarioDraft: setScenarioDraft, historyPrefixTails: historyPrefixTails, rememberPrompt: rememberPrompt, histOlder: histOlder, histNewer: histNewer, histReset: histReset, rememberWord: rememberWord, habitBoost: habitBoost, shouldMirrorCloser: shouldMirrorCloser, builtinSources: builtinSources, gracefulFilter: gracefulFilter, scoreItem: scoreItem, matchQuality: matchQuality, usageScore: usageScore, noteAccepted: noteAccepted, decideType: decideType, buildTypeEdits: buildTypeEdits, autoCloseMode: autoCloseMode, setAutoCloseMode: setAutoCloseMode, shouldAutoCloseBefore: shouldAutoCloseBefore, AC_MODES: AC_MODES, AC_BEFORE_QUOTES: AC_BEFORE_QUOTES, AC_BEFORE_BRACKETS: AC_BEFORE_BRACKETS, pairStrict: pairStrict, setPairStrict: setPairStrict, migrateSettings: migrateSettings, resetSettings: resetSettings, fwHalf: fwHalf, setFwHalf: setFwHalf, repairWrapDup: repairWrapDup, unclosedQuoteCount: unclosedQuoteCount, expandSnippet: expandSnippet, isKindOn: isKindOn, toggleKind: toggleKind, kindPresetLabel: kindPresetLabel, cycleKindPreset: cycleKindPreset, quoteMode: quoteMode, setQuoteMode: setQuoteMode, lintQuotes: lintQuotes, quoteCount: quoteCount, buildTriggerSources: buildTriggerSources, settingsRows: settingsRows, looseScore: looseScore, typoScore: typoScore, rescueRows: rescueRows, inCommentLine: inCommentLine, PAIRS: PAIRS, PAIRED_CHAR: PAIRED_CHAR, CLOSERS: CLOSERS, shouldPair: shouldPair, tokenBefore: tokenBefore, keyAction: keyAction, docWords: docWords, langHint: langHint, inferLang: inferLang, inferLangVote: inferLangVote, watermarkFor: watermarkFor, conversationText: conversationText, contextWords: contextWords, contextReset: function () { ctxCache.at = 0; ctxCache.words = [] }, caretChar: caretChar, caretOffset: caretOffset, flatText: flatText,
  registerProvider: registerProvider, providerCandidates: providerCandidates, exposeProviderApi: exposeProviderApi, rememberServerItems: rememberServerItems, serverCacheView: serverCacheView,
  __providerList__: function () { return PROVIDERS.map(function (x) { return x.id }) }, wordsOn: wordsOn, setWordsOn: setWordsOn, histSearchItems: histSearchItems, histSearchRivalPresent: histSearchRivalPresent, turnSuggestions: turnSuggestions, turnIsBusy: turnIsBusy, promptRows: promptRows, promptRemember: promptRemember, promptDelete: promptDelete, promptFind: promptFind, promptRememberDraft: promptRememberDraft }

    return module.exports
  },
})
