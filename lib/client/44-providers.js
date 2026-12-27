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
