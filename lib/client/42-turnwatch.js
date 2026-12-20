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
