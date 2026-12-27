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
