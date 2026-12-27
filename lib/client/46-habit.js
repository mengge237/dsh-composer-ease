// ── 习惯学习 ──
// rememberWord / habitBoost：按次数记接受过的候选（localStorage，跨会话）。片段源：build-client。

    var HABIT_KEY = 'dsh-composer-ease:habit'
    var habitMap = {}
    var habitLoaded = false
    var habitSaveTimer = null

    function loadHabit() {
      if (habitLoaded) return
      habitLoaded = true
      try {
        var raw = window.localStorage.getItem(HABIT_KEY)
        var j = raw ? JSON.parse(raw) : null
        if (j && typeof j === 'object') {
          for (var k in j) if (Object.prototype.hasOwnProperty.call(j, k)) habitMap[k] = Number(j[k]) || 0
        }
      } catch (e) {}
    }

    function saveHabitSoon() {
      if (habitSaveTimer) return
      try {
        habitSaveTimer = setTimeout(function () {
          habitSaveTimer = null
          try { window.localStorage.setItem(HABIT_KEY, JSON.stringify(habitMap)) } catch (e) {}
        }, 400)
      } catch (e) {}
    }

 /** 记一次被接受（≤24 字）。 */
    function rememberWord(value) {
      var k = String(value == null ? '' : value)
      if (!k || k.length > 24) return
      loadHabit()
      habitMap[k] = (habitMap[k] || 0) + 1
      saveHabitSoon()
    }

 /** 习惯分 0~1（对数，6 次封顶）。 */
    function habitBoost(value) {
      loadHabit()
      var n = habitMap[String(value == null ? '' : value)] || 0
      if (!n) return 0
      return Math.min(1, Math.log(1 + n) / Math.log(6))
    }
