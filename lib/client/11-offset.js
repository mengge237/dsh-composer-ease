// ── 文本偏移 ──
// 字符偏移与 DOM 点换算（flatChars/pointAtOffset/offsetOfCaret）。

 /** 摊平成字符点序列：文本节点逐字符；<br> 与块结束记一个 null（换行位）。 */
    function flatChars(ed) {
      var out = []
      function walk(node) {
        if (node.nodeType === 3) {
          var v = node.nodeValue || ''
          for (var i = 0; i < v.length; i++) out.push({ node: node, off: i })
          return
        }
        if (node.nodeType !== 1) return
        if (node.tagName === 'BR') { out.push(null); return }
        var block = /^(P|DIV|LI)$/.test(node.tagName)
        var kids = node.childNodes || []
        for (var k = 0; k < kids.length; k++) walk(kids[k])
        if (block) out.push(null)
      }
      try { walk(ed) } catch (e) { return [] }
      return out
    }
 /** 文本偏移（同 textOf 口径）→ DOM 点；null 换行位不参与计数。 */
    function pointAtOffset(chars, off) {
      var n = -1, i, c
      for (i = 0; i < chars.length; i++) {
        c = chars[i]
        if (!c) continue
        n++
        if (n === off) return { node: c.node, off: c.off }
      }
      for (i = chars.length - 1; i >= 0; i--) {
        c = chars[i]
        if (c) return { node: c.node, off: c.off + 1 }
      }
      return null
    }
 /** 字符点下标 → 文本偏移。 */
    function flatIndexOf(chars, idx) {
      var n = 0
      for (var i = 0; i < idx && i < chars.length; i++) if (chars[i]) n++
      return n
    }
 /** 光标在字符点序列里的下标。 */
    function offsetOfCaret(chars, container, offset) {
      for (var i = 0; i < chars.length; i++) {
        var c = chars[i]
        if (c && c.node === container && c.off === offset) return i
      }
      return -1
    }

    function textLenOf(frag) {
      try {
        var w = document.createTreeWalker(frag, 4 /* SHOW_TEXT */, null)
        var n = 0, node
        while ((node = w.nextNode())) n += (node.nodeValue || '').length
        return n
      } catch (e) { return 0 }
    }
    function caretOffset(ed) {
      try {
        var sel = window.getSelection()
        if (!sel || !sel.rangeCount) return -1
        var r = sel.getRangeAt(0)
        var chars = flatChars(ed)
        if (!chars.length) {
          var preOld = r.cloneRange()
          preOld.selectNodeContents(ed)
          preOld.setEnd(r.endContainer, r.endOffset)
          return preOld.toString().length
        }
        var at = offsetOfCaret(chars, r.endContainer, r.endOffset)
        if (at >= 0) return flatIndexOf(chars, at)
 // 光标在元素边界：找第一个不早于它的字符点
        for (var i = 0; i < chars.length; i++) {
          var c = chars[i]
          if (!c) continue
          try {
            var probe = document.createRange()
            probe.setStart(c.node, c.off)
            probe.collapse(true)
            if (r.compareBoundaryPoints(Range.START_TO_START, probe) <= 0) return flatIndexOf(chars, i)
          } catch (e2) {}
        }
        var total = 0
        for (var j = 0; j < chars.length; j++) if (chars[j]) total++
        return total
      } catch (e) { return -1 }
    }
 /** 摆光标（文本域写 selectionStart，contenteditable 走 Range）。 */
    function setCaret(ed, off) {
      if (off < 0) return
      if (isText(ed)) { try { ed.selectionStart = ed.selectionEnd = off } catch (e) {} ; return }
      setSelectionRange(ed, off, off)
    }
 /** 光标偏移（文本域与 contenteditable 同口径）。 */
    function caretPos(ed) {
      if (isText(ed)) { try { return ed.selectionStart } catch (e) { return -1 } }
      return caretOffset(ed)
    }
