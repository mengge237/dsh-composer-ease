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
