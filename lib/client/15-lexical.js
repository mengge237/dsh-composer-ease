// ── 模块：词法上下文（纯逻辑）────────────────────────
// 判断光标前处于普通/行注释/块注释/字符串哪一态；供输入处理决定要不要提示。


    function lexicalContext(text) {
      var s = String(text || '')
      var state = 'plain'
      var quote = ''
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i)
        var n = s.charAt(i + 1)
        if (state === 'block') { if (c === '*' && n === '/') { state = 'plain'; i++ } ; continue }
        if (state === 'line') { if (c === '\n') state = 'plain'; continue }
        if (state === 'string') {
          if (c === '\\') { i++; continue }
          if (c === quote) { state = 'plain'; quote = '' }
          continue
        }
        if (c === '/' && n === '/') {
          var ls = s.lastIndexOf('\n', i - 1) + 1
          if (/^\s*$/.test(s.slice(ls, i))) { state = 'line'; i++; continue }
        }
        if (c === '/' && n === '*') { state = 'block'; i++; continue }
        if (c === '#' && (i === 0 || s.charAt(i - 1) === '\n')) { state = 'line'; continue }
        if (c === "'" || c === '"' || c === '`') { state = 'string'; quote = c; continue }
      }
      if (state === 'plain') {
        var lineStart = s.lastIndexOf('\n') + 1
        if (/^\s*(<!--|--)/.test(s.slice(lineStart))) state = 'line'
      }
      return { state: state, quote: quote }
    }
 /* 从一段输出里挑出「文件:行」的路径（失败的日志里常见）。只取 basename，最多 6 个。 */
    var FAIL_FILE_RE = /([A-Za-z0-9_./\\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|java)):(\d+)/g
    function extractFailFiles(text) {
      var s = String(text || '')
      FAIL_FILE_RE.lastIndex = 0
      var out = [], seen = {}
      var m
      while ((m = FAIL_FILE_RE.exec(s)) !== null) {
        var base = m[1].split(/[\\/]/).pop()
        if (!base || seen[base]) continue
        seen[base] = 1
        out.push(base)
        if (out.length >= 6) break
      }
      return out
    }
    function inCommentLine(before) {
      var s = String(before || '')
      var i = s.lastIndexOf('\n')
      return COMMENT_LINE.test(i < 0 ? s : s.slice(i + 1))
    }

 /** 按实时选区替换光标前的一个字符：不读 innerText、不算偏移。
 *  取不到实时字符就返回 false（调用方保持原样），宁可少改一次也不要把内容弄丢。*/
    function replaceLiveCharBeforeCaret(ed, expect, text) {
      if (isText(ed)) return replaceBeforeCaret(ed, 1, text)
      var sel = window.getSelection()
      if (!sel || !sel.rangeCount) return false
      var range = sel.getRangeAt(0)
      if (!range.collapsed) return false
      var node = range.startContainer
      var off = range.startOffset
      if (!node || node.nodeType !== 3 || off < 1) return false
      var removed = String(node.nodeValue.charAt(off - 1))
 // 只替换「预期的那一个字符」：读到的不是它就说明这次时机不对，撒手别动（否则会把别人的字删掉）
      if (expect && removed !== String(expect)) return false
      var pick = document.createRange()
      pick.setStart(node, off - 1)
      pick.setEnd(node, off)
      sel.removeAllRanges()
      sel.addRange(pick)
      suppressInput++
      try { insertText(ed, text) } catch (eR) { } finally { suppressInput-- }
      // 复核：插入没落地就把刚删的那个字符还回去
      var sel2 = window.getSelection()
      var landed = ''
      try {
        if (sel2 && sel2.rangeCount) {
          var r2 = sel2.getRangeAt(0)
          var n2 = r2.startContainer
          if (n2 && n2.nodeType === 3 && r2.startOffset > 0) landed = String(n2.nodeValue.charAt(r2.startOffset - 1))
        }
      } catch (eR2) {}
      if (landed !== String(text).charAt(String(text).length - 1)) {
        var back = document.createRange()
        try {
          back.setStart(node, Math.max(0, off - 1))
          back.setEnd(node, Math.max(0, off - 1))
          sel.removeAllRanges()
          sel.addRange(back)
          insertText(ed, removed)
        } catch (eR3) {}
        return false
      }
      return true
    }
