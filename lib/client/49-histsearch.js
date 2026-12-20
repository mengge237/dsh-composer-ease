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
