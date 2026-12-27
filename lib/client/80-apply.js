// ── 装载与卸载 ──
// apply：单例守卫、输入触发源注册、事件监听与卸载。片段源：build-client 拼回 lib/client.js。

    function apply(ctx) {
 // 先跑设置迁移（旧默认值不该粘住）
      migrateSettings()
 // 单例：重复装载会让一次按键被两套监听各处理一遍
      if (typeof window !== 'undefined' && window.__DSH_COMPOSER_PRO_APPLIED__) {
        try { console.warn('[dsh-composer-ease] already applied, skip duplicate mount') } catch (e) {}
        return function () {}
      }
      if (typeof window !== 'undefined') window.__DSH_COMPOSER_PRO_APPLIED__ = true
      try {
        var strays = document.querySelectorAll('#dsh-cp-popup, #dsh-cp-ghost')
        for (var si = 0; si < strays.length; si++) strays[si].parentNode && strays[si].parentNode.removeChild(strays[si])
      } catch (e) {}
 /* 宿主输入触发源：ctx.inject([...], scope => …)；dsh.client.inject 与 exports.inject 都要声明 inputTriggers。 */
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
 // 挂 window capture（要早于宿主在编辑器根节点上的监听）
      var win = (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') ? window : null
      var keyHost = win || d
      keyHost.addEventListener('keydown', onKeyDown, true)
      keyHost.addEventListener('beforeinput', onBeforeInput, true)
 // ── 引号未闭合标红（不阻断输入）──
      if (document.getElementById && !document.getElementById('dce-quote-style')) {
        var st = document.createElement('style')
        st.id = 'dce-quote-style'
 // 波浪线由 paintQuoteWarn() 画在文字底边（覆盖层）；不再挂 ::after 文字提示。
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
 // 预热上下文词：首次扫描放空闲时
    try { setTimeout(function () { try { contextWords(lastComposer || null) } catch (eW) {} }, 600) } catch (eS) {}
    try { setTimeout(function () { try { fetch(ROUTE_WORDS + '?prefix=a&words=1'); fetch(ROUTE_SYMBOLS + '?prefix=a') } catch (eF) {} }, 300) } catch (eS2) {}

exports.__helpers__ = { expandVariables: expandVariables, variableCandidates: variableCandidates, signatureLookup: signatureLookup, extractFailFiles: extractFailFiles, setFailFiles: setFailFiles, lexicalContext: lexicalContext, classifyStep: classifyStep, noteStep: noteStep, lastStep: lastStep, suggestAfterStep: suggestAfterStep, nextStepCandidates: nextStepCandidates, scenarioOf: scenarioOf, setScenarioDraft: setScenarioDraft, historyPrefixTails: historyPrefixTails, rememberPrompt: rememberPrompt, histOlder: histOlder, histNewer: histNewer, histReset: histReset, rememberWord: rememberWord, habitBoost: habitBoost, shouldMirrorCloser: shouldMirrorCloser, builtinSources: builtinSources, gracefulFilter: gracefulFilter, scoreItem: scoreItem, matchQuality: matchQuality, usageScore: usageScore, noteAccepted: noteAccepted, decideType: decideType, buildTypeEdits: buildTypeEdits, autoCloseMode: autoCloseMode, setAutoCloseMode: setAutoCloseMode, shouldAutoCloseBefore: shouldAutoCloseBefore, AC_MODES: AC_MODES, AC_BEFORE_QUOTES: AC_BEFORE_QUOTES, AC_BEFORE_BRACKETS: AC_BEFORE_BRACKETS, pairStrict: pairStrict, setPairStrict: setPairStrict, migrateSettings: migrateSettings, resetSettings: resetSettings, fwHalf: fwHalf, setFwHalf: setFwHalf, repairWrapDup: repairWrapDup, unclosedQuoteCount: unclosedQuoteCount, expandSnippet: expandSnippet, isKindOn: isKindOn, toggleKind: toggleKind, kindPresetLabel: kindPresetLabel, cycleKindPreset: cycleKindPreset, quoteMode: quoteMode, setQuoteMode: setQuoteMode, lintQuotes: lintQuotes, quoteCount: quoteCount, buildTriggerSources: buildTriggerSources, settingsRows: settingsRows, looseScore: looseScore, typoScore: typoScore, rescueRows: rescueRows, inCommentLine: inCommentLine, PAIRS: PAIRS, PAIRED_CHAR: PAIRED_CHAR, CLOSERS: CLOSERS, shouldPair: shouldPair, tokenBefore: tokenBefore, keyAction: keyAction, docWords: docWords, langHint: langHint, inferLang: inferLang, inferLangVote: inferLangVote, watermarkFor: watermarkFor, conversationText: conversationText, contextWords: contextWords, contextReset: function () { ctxCache.at = 0; ctxCache.words = [] }, caretChar: caretChar, caretOffset: caretOffset, flatText: flatText,
  registerProvider: registerProvider, providerCandidates: providerCandidates, exposeProviderApi: exposeProviderApi, rememberServerItems: rememberServerItems, serverCacheView: serverCacheView,
  __providerList__: function () { return PROVIDERS.map(function (x) { return x.id }) }, wordsOn: wordsOn, setWordsOn: setWordsOn, histSearchItems: histSearchItems, histSearchRivalPresent: histSearchRivalPresent, turnSuggestions: turnSuggestions, turnIsBusy: turnIsBusy, promptRows: promptRows, promptRemember: promptRemember, promptDelete: promptDelete, promptFind: promptFind, promptRememberDraft: promptRememberDraft }
