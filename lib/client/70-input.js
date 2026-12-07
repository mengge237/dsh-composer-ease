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
        suppressInput++
        if (replaceBeforeCaret(ed, 1, asciiOpen + asciiClose)) return
        suppressInput--
      }
 // 闭符走同一条原语：宿主已经落下那一个全角字符，这里原位换成半角（实测「删+再插」在 Lexical 上不落地）
      if (fwHalf() && FW_CLOSE_ASCII[prev] && !keyJustHandled) {
        var ac = FW_CLOSE_ASCII[prev]
        var atClose = textBeforeCaret(ed).length - 1
 // 光标后已经有一个半角闭符：这次是「越过」，把刚落下的全角那个抹掉，别堆成 （））
        var nextClose = textOf(ed).charAt(atClose + 1)
        suppressInput++
        if (nextClose === ac) { if (replaceBeforeCaret(ed, 1, '')) return }
        else if (replaceBeforeCaret(ed, 1, ac)) return
        suppressInput--
      }
      var typedData = ev && typeof ev.data === 'string' ? ev.data : ''
      if (want && isQuoteChar(prev) && typedData && typedData.indexOf(want) === 0) return
      if (want && prev.charCodeAt(0) > 127 && !keyJustHandled && caretChar(ed, +1) !== want
          && !isUnbalancedBefore(b0.slice(0, -1), prev, want)
          && shouldPair(b0.slice(0, -1), caretChar(ed, +1), prev)) {
        suppressInput++
        if (replaceBeforeCaret(ed, 1, prev + want)) {
          var pairText = textOf(ed)
          setCaret(ed, b0.length)
          placeCaretVerified(ed, b0.length, pairText)
          ensureCaretAt(ed, b0.length)
          return
        }
        suppressInput--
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
 // '/' 是 DSH 原生命令入口（dsh-commands：command/run、command/done）：
 // 插件不插手，免得两份菜单叠在一起、也免得给那条路加延迟（融合而不是抢）。
        if (m[2] === '/') { if (popup.open) closePopup(); return }
        lastToken = m[2] + m[3]; fetchCandidates(lastToken, ed); return
      }
      var w = before.match(/([A-Za-z_][A-Za-z0-9_]{1,}|[\u4e00-\u9fff]{1,})$/)
      if (w) {
        var tok = w[1]
 // 汉字没有空格分词：整句会被当成一个 token，取最后 4 个字当前缀（够长又不至于永不命中）
        if (/^[\u4e00-\u9fff]+$/.test(tok)) {
 // 中文至少要 2 个字才算「完整词义」，单字不提示（）
          if (tok.length < 2 && !starterCandidates(ed) && !starterCandidatesFor(tok)) { if (popup.open) closePopup(); return }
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
        if (/^[\u4e00-\u9fff]$/.test(data)) {
          var onlyChar = data
          setTimeout(function () {
            try {
              if (String(textOf(ed)).trim() !== onlyChar) return
              if (!starterCandidatesFor(onlyChar)) return
              fetchCandidates(onlyChar, ed)
            } catch (e1) {}
          }, 160)
        }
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
      var fileSource = {
        trigger: '@',
        name: '便捷输入框',                 // 分组名：与宿主「文件与文件夹」并列，名字要唯一（重复注册会抛）
        order: 50,
        showGroupTitle: true,
        candidates: function (session, req) {
          var q = String((req && req.query) || '')
          return fetchItems(q).then(function (items) {
            return items.map(function (it) {
              var v = String(it.value || '')
              return {
                name: v,
                label: triggerBasename(v),
                description: String(it.detail || ''),
                hint: it.kind === 'file' ? '文件' : (it.kind === 'model' ? '模型' : ''),
              }
            })
          })
        },
        onPick: function (pick) { return { text: String(pick.candidate.name) } },
      }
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
          return hostCommands(ctx, session, req).then(function (host) {
            var leading = !req || req.position !== 'inline'
            return rows.concat(rescueRows(q, host, leading))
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
          return { text: '' }        // 清掉输入框里的 '/'，不插入任何文字
        },
      }
      return [fileSource, slashSource]
    }
