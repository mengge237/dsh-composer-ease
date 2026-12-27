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
