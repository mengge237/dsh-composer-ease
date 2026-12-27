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
