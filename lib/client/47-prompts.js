// ── 提示词库（本地） ──
// 存的指令在 `/` 菜单里按名取用；同名覆盖，不联网。片段源：build-client。

    var PROMPT_KEY = 'dsh-composer-ease:prompts'
    var PROMPT_MAX = 60
    var promptList = null
 // 最近一段正常草稿（打开 `/` 菜单时输入框只剩命令串）
    var lastPromptDraft = ''

    function promptLoad() {
      if (promptList) return promptList
      promptList = []
      try {
        var raw = window.localStorage.getItem(PROMPT_KEY)
        var j = raw ? JSON.parse(raw) : null
        if (j && j.length) {
          promptList = j.filter(function (x) { return x && typeof x.name === 'string' && typeof x.text === 'string' })
        }
      } catch (e) {}
      return promptList
    }

    function promptSave() {
      try { window.localStorage.setItem(PROMPT_KEY, JSON.stringify(promptList.slice(0, PROMPT_MAX))) } catch (e) {}
    }

 /** 名字取正文首行、空白压平、最长 24 字。 */
    function promptNameOf(text) {
      var t = String(text || '').replace(/\s+/g, ' ').trim()
      return t ? t.slice(0, 24) : ''
    }

 /** 存一条提示词（同名覆盖，超上限丢最旧）。 */
    function promptRemember(text) {
      var raw = String(text || '').trim()
      if (!raw) return ''
      var name = promptNameOf(raw)
      var list = promptLoad()
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === name) { list.splice(i, 1); break }
      }
      list.unshift({ name: name, text: raw, at: Date.now() })
      if (list.length > PROMPT_MAX) list.length = PROMPT_MAX
      promptSave()
      return name
    }

    function promptFind(name) {
      var list = promptLoad()
      for (var i = 0; i < list.length; i++) if (list[i].name === String(name)) return list[i].text
      return ''
    }

    function promptDelete(name) {
      var list = promptLoad()
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === String(name)) { list.splice(i, 1); promptSave(); return true }
      }
      return false
    }

 /** `/` 菜单的提示词行 + 「保存当前草稿」。 */
    function promptRows(q) {
      var query = String(q || '').trim().toLowerCase()
      var list = promptLoad(), out = []
      for (var i = 0; i < list.length; i++) {
        var it = list[i]
        if (query && ('提示词：' + it.name + ' ' + it.text).toLowerCase().indexOf(query) < 0) continue
        out.push({
          name: '提示词：' + it.name,
          label: it.name,
          description: String(it.text).replace(/\s+/g, ' ').slice(0, 90),
          hint: '点击插入草稿',
        })
      }
      if (!query || '保存草稿为提示词'.indexOf(query) >= 0) {
        out.push({
          name: '保存草稿为提示词',
          label: '保存当前草稿为提示词',
          description: '把输入框里的内容存进提示词库（同名覆盖）',
          hint: '点击即存',
        })
      }
      return out
    }
 /** 记下草稿（命令行与空串不算）。 */
    function notePromptDraft(text) {
      var t = String(text || '')
      if (!t.trim() || t.charAt(0) === '/' || t.length > 4000) return
      lastPromptDraft = t
    }

    function promptFromDraft() {
      var cur = ''
      try { cur = lastComposer ? String(textOf(lastComposer) || '') : '' } catch (e) {}
      if (cur.trim() && cur.charAt(0) !== '/') return cur
      return String(lastPromptDraft || '')
    }

 /** 保存当前草稿为提示词。 */
    function promptRememberDraft() {
      var d = promptFromDraft()
      if (d && d.trim()) promptRemember(d)
    }
