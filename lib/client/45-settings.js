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

