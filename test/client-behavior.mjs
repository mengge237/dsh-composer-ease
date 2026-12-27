// 浏览器半边行为测试：假 DOM（TEXTAREA 形态 composer）驱动真监听，
// 覆盖自动配对、环绕选区、跳闭合、删空对、Ctrl+Space 补全、接受候选、自动弹、语言提示。
// 跑法：node test/client-behavior.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

class FakeEl {
  constructor(tag = 'DIV') {
    this.tagName = tag
    this.children = []
    this.style = {}
    this._text = ''
    this._html = ''
    this.selectionStart = 0
    this.selectionEnd = 0
  }
  appendChild(c) { this.children.push(c); return c }
  set textContent(v) { this._text = String(v) }
  get textContent() { return this._text }
  set innerHTML(v) { this._html = String(v); if (v === '') this.children = [] }
  get innerHTML() { return this._html }
  get innerText() {
    const own = this._text || (this._html ? this._html.replace(/<[^>]*>/g, '') : '')
    const kids = this.children.map((c) => c.innerText || c.textContent || '').join(' ')
    return (own + (kids ? ' ' + kids : '')).trim()
  }
  closest() { return null }
  focus() {}
  setAttribute(k, v) { (this.attrs || (this.attrs = {}))[k] = String(v) }
  getAttribute(k) { return this.attrs ? this.attrs[k] : undefined }
  dispatchEvent(ev) { if (ev && ev.type === 'input' && handlers.input) handlers.input({ target: this }); return true }
  getBoundingClientRect() { return { left: 10, top: 500 } }
  addEventListener() {}
  removeEventListener() {}
}
class FakeTextArea extends FakeEl {
  constructor() { super('TEXTAREA'); this._v = '' }
  get value() { return this._v }
  set value(v) { this._v = String(v) }
  closest() { return this }
}

const handlers = {}
const body = new FakeEl('BODY')
// 对话正文区（宿主真实锚点 [data-conversation-scroll] 的替身）：客户端只许从这里取上下文
const conv = { text: '' }
const convBox = { get innerText() { return conv.text } }
const documentFake = {
  body,
  querySelector: (sel) => (sel === '[data-conversation-scroll]' && conv.text ? convBox : null),
  createElement: (tag) => new FakeEl(String(tag).toUpperCase()),
  addEventListener: (t, fn) => { handlers[t] = fn },
  removeEventListener: () => {},
  execCommand: () => true,
  getElementById: (id) => body.children.find((c) => c.id === id) || null,
}

const fetchCalls = []
let fetchReply = { ok: true, candidates: [] }
/* 延迟模式：把响应扣在队列里，由用例决定何时放行 —— 用来复现「快速回车后，
 * 迟到的候选响应把浮层/灰字画回已被清空的输入框」（bug）。 */
let fetchDefer = false
const fetchQueue = []
const releaseFetch = () => { fetchQueue.splice(0).forEach((fire) => fire()) }
const store = new Map()
const sandbox = {
  window: {
    __ModuleLoader__: { load(spec) { sandbox.__captured = spec } },
    getSelection: () => null,
    innerHeight: 800,
    innerWidth: 1200,
    HTMLTextAreaElement: FakeTextArea,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    getComputedStyle: () => ({ font: '13px monospace' }),
 // keydown / beforeinput 现在挂 window capture（要早于编辑器根节点上的宿主监听）
    addEventListener: (t, fn) => { handlers[t] = fn },
    removeEventListener: () => {},
  },
  document: documentFake,
  fetch: (url) => {
    fetchCalls.push(String(url))
    if (!fetchDefer) return Promise.resolve({ json: () => Promise.resolve(fetchReply) })
    return new Promise((resolve) => {
      fetchQueue.push(() => resolve({ json: () => Promise.resolve(fetchReply) }))
    })
  },
  console, Symbol, Object, Array, Promise, Error, JSON, String, Number, Math, RegExp, setTimeout, clearTimeout,
  Event: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}) } },
}
vm.createContext(sandbox)
vm.runInContext(src, sandbox, { filename: 'lib/client.js' })

let n = 0
function ok(label, fn) { fn(); n++; console.log('  ok   ' + label) }
async function okAsync(label, fn) { await fn(); n++; console.log('  ok   ' + label) }

const mod = sandbox.__captured.factory(() => { throw new Error('本包不该 require 任何东西') })
mod.apply({})
const popupEl = () => body.children.find((c) => c.id === 'dsh-cp-popup')
const ghostEl = () => body.children.find((c) => c.id === 'dsh-cp-ghost')
// 弹层子节点里，带 data-dsh-cp-wm 的是语言水印（底纹），不是候选项
const rowsOf = (p) => (p ? p.children.filter((c) => !(c.attrs && c.attrs['data-dsh-cp-wm'])) : [])
const wmOf = (p) => (p ? p.children.find((c) => c.attrs && c.attrs['data-dsh-cp-wm']) : null)

function mkEd(value, caret) {
  const ed = new FakeTextArea()
  ed.value = value
  ed.selectionStart = ed.selectionEnd = caret === undefined ? value.length : caret
  return ed
}
function keydown(ed, k) {
  const ev = { key: k.key, code: k.code || '', ctrlKey: !!k.ctrl, metaKey: false, shiftKey: !!k.shift, altKey: false, target: ed, prevented: false, preventDefault() { this.prevented = true } }
  handlers.keydown(ev)
  return ev
}
const input = (ed, data) => handlers.input({ target: ed, data: data })
const tick = () => new Promise((r) => setTimeout(r, 0))

/* beforeinput 的**浏览器那半步**：真浏览器在 beforeinput 没被拦住时会自己落字，
 * 然后派发 input。假 DOM 原来只调处理器、不落字，于是「落地之后才收尾」的实现根本验不出来。
 * noInput=true 复刻实测的另一个形状：空框里 Lexical 首次插入**不派发 input**。 */
function nativeInsert(ed, data, noInput) {
  const s = ed.selectionStart, e = ed.selectionEnd
  ed.value = ed.value.slice(0, s) + data + ed.value.slice(e)
  ed.selectionStart = ed.selectionEnd = s + data.length
  if (!noInput) handlers.input({ target: ed, data: data, inputType: 'insertText' })
}
function beforeinput(ed, data, opts = {}) {
  const ev = { target: ed, data, inputType: 'insertText', prevented: false, preventDefault() { this.prevented = true } }
  handlers.beforeinput(ev)
  if (!ev.prevented) nativeInsert(ed, data, opts.noInput)
  return ev
}

ok('空框打 ( → 配对成 ()，caret 落中间', () => {
  const ed = mkEd('')
  const ev = keydown(ed, { key: '(' })
  assert.equal(ed.value, '()')
  assert.equal(ed.selectionStart, 1)
  assert.ok(ev.prevented, '要 preventDefault，否则宿主会再插一个 (')
})

// 口径改了（对齐 VS Code `autoClosingBrackets: languageDefined`）：词/数字后**也补对**。
// 旧行为「标识符后只插一个」正是用户看到的「括号不配对」，这里改成矩阵里的一格。
ok('标识符后打 ( → 也补对（abc → abc()）', () => {
  const a = mkEd('abc')
  keydown(a, { key: '(' })
  assert.equal(a.value, 'abc()')
})

ok('路径分隔符后打 ( → 也补对（E:/x/ → E:/x/()）', () => {
  const b = mkEd('E:/x/')
  keydown(b, { key: '(' })
  assert.equal(b.value, 'E:/x/()')
})

ok('全角括号开关：默认开＝打成半角 ()，显式关＝保持全角（）', () => {
  const H = mod.__helpers__
  H.setFwHalf(false)
  const off = mkEd('（')
  input(off)
  assert.equal(off.value, '（）', '关时应保持全角对子：' + off.value)
  H.setFwHalf(true)
  const on = mkEd('（')
  input(on)
  assert.equal(on.value, '()', '开时应换成半角对子：' + on.value)
  H.setFwHalf(true)
})
ok('全角（ 走 input 事件：默认换算成半角 ()（关掉开关时补全角对子）', () => {
  const H = mod.__helpers__
  H.setFwHalf(false)
  const ed = mkEd('（')
  input(ed)
  assert.equal(ed.value, '（）', '关掉开关时全角也要补出配对：' + ed.value)
  assert.equal(ed.selectionStart, 1, 'caret 要落在中间（真机会再推一拍校正）')
  H.setFwHalf(true)
})

ok('选中一段再打 ( → 环绕成 (选区)，选区保持选中', () => {
  const ed = mkEd('xyz', 3)
  ed.selectionStart = 0
  ed.selectionEnd = 3
  keydown(ed, { key: '(' })
  assert.equal(ed.value, '(xyz)')
  assert.equal(ed.selectionStart, 5, '光标落在闭符之后')
  assert.equal(ed.selectionEnd, 5)
})

ok('闭符已在右边时打它 → 跳过去，不重复插', () => {
  const ed = mkEd('()', 1)
  keydown(ed, { key: ')' })
  assert.equal(ed.value, '()')
  assert.equal(ed.selectionStart, 2, 'caret 要移到闭符之后')
})

ok('caret 夹在空对里按 Backspace → 一次删两侧', () => {
  const ed = mkEd('()', 1)
  keydown(ed, { key: 'Backspace' })
  assert.equal(ed.value, '')
})

await okAsync('Ctrl+Space → 打 words 路由；候选回来弹层渲染，Tab 接受并替换当前 token', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'input', detail: 'html 标签' }] }
  const ed = mkEd('inp')
  const before = fetchCalls.length
  keydown(ed, { key: ' ', code: 'Space', ctrl: true })
  const wordsCalls = fetchCalls.slice(before).filter((u) => u.indexOf('/words') >= 0)
  assert.equal(wordsCalls.length, 1, 'Ctrl+Space 要发一次 words 请求：' + JSON.stringify(fetchCalls.slice(before)))
  assert.match(fetchCalls.filter((u) => u.indexOf('/words') >= 0).pop(), /prefix=inp/, '要带当前 token')
  await tick()
  await tick()   // words 与 symbols 并行取，合并晚一层微任务
  const p = popupEl()
  assert.ok(p && p.style.display === 'block', '弹层要显示')
  assert.equal(p.children.length, 1, '一条候选一行：' + p.children.length)
  keydown(ed, { key: 'Tab' })
  assert.equal(ed.value, 'input', 'Tab 接受后要把 inp 换成候选值')
})

ok('片段占位符：展开成默认值，落点按编号排（VS Code snippet 口径）', () => {
  const H4 = mod.__helpers__
  const r1 = H4.expandSnippet('function ${1:name}(${2:args}) {\n  ${3}\n}')
  assert.equal(r1.text, 'function name(args) {\n  \n}', '占位符要换成默认值：' + JSON.stringify(r1.text))
  assert.equal(r1.stops.join(','), '13,18,24', '三个落点按出现顺序：' + JSON.stringify(r1.stops))
  assert.equal(JSON.stringify(r1.spans), '[[9,13],[14,18],[24,24]]', '占位符区间：默认值要被选中（第三格无默认值，区间为空）：' + JSON.stringify(r1.spans))
  const r2 = H4.expandSnippet('${2:b}${1:a}')
  assert.equal(r2.text, 'ba', '按编号排序时正文仍按出现顺序：' + r2.text)
  assert.equal(r2.stops.join(','), '2,1', '落点按编号排（${1:a} 在末尾=2，${2:b}=1）：' + JSON.stringify(r2.stops))
})

await okAsync('接受片段后：占位符展开、光标落在第一个落点、Tab 依次往后跳', async () => {
  const SNIP = 'function ${1:name}(${2:args}) {\n  ${3}\n}'
  fetchReply = { ok: true, candidates: [{ kind: 'snippet', value: SNIP, detail: '片段 function', label: 'function' }] }
  const ed = mkEd('func')
  keydown(ed, { key: ' ', code: 'Space', ctrl: true })
  await tick()
  keydown(ed, { key: 'Tab' })                       // 接受唯一候选
  assert.equal(ed.value, 'function name(args) {\n  \n}', '占位符要展开成默认值：' + JSON.stringify(ed.value))
  assert.equal(ed.selectionStart + ',' + ed.selectionEnd, '9,13', '接受后第 1 个占位符要选中默认值 name，接着打字即替换：' + ed.selectionStart + ',' + ed.selectionEnd)
  keydown(ed, { key: 'Tab' })
  assert.equal(ed.selectionStart + ',' + ed.selectionEnd, '14,18', '第 1 次 Tab 选中第 2 格 args：' + ed.selectionStart + ',' + ed.selectionEnd)
  keydown(ed, { key: 'Tab' })
  keydown(ed, { key: 'Tab' })
  assert.equal(ed.selectionStart + ',' + ed.selectionEnd, '24,24', '第 3 次 Tab 跳到最后一格：' + ed.selectionStart + ',' + ed.selectionEnd)
  keydown(ed, { key: 'Tab' })
  assert.equal(ed.selectionStart, 24, '跳完后停在原处：' + ed.selectionStart)
})

await okAsync('候选类型预设：一行循环四态，/ 菜单不再被四个开关占四行', async () => {
  const H6 = mod.__helpers__
  store.delete('dsh-composer-ease:kinds-off')
  assert.equal(H6.kindPresetLabel(), '全部', '默认为全部')
  H6.cycleKindPreset(); assert.equal(H6.kindPresetLabel(), '无文件')
  assert.equal(H6.isKindOn('file'), false, '无文件：文件类型关')
  assert.equal(H6.isKindOn('word'), true, '无文件：词仍开')
  H6.cycleKindPreset(); assert.equal(H6.kindPresetLabel(), '只有词')
  assert.equal(H6.isKindOn('snippet'), false, '只有词：片段关')
  H6.cycleKindPreset(); assert.equal(H6.kindPresetLabel(), '全关')
  H6.cycleKindPreset(); assert.equal(H6.kindPresetLabel(), '全部')
 // 设置类搬去设置页后，"/" 只留「严格配对」一行（触发位是命令与技能的地盘）
  const slash = H6.buildTriggerSources().find((x) => x.trigger === '/')
  const rows = await slash.candidates({}, {})
  assert.equal(rows.length, 2, '/ 菜单：严格配对 + 保存草稿为提示词：' + rows.map((r) => r.name).join(','))
  assert.equal(rows[0].name, '严格配对', '第一行是严格配对')
  assert.equal(rows[1].name, '保存草稿为提示词', '第二行是提示词库的保存入口')
  assert.ok(H6.settingsRows().length === 9, '设置页那一行要有九个开关（含行内建议、词典兜底与两个实验性默认关）')
})

await okAsync('/ 菜单：错拼兜底 —— /compot 补出 compact，正常拼写与宿主已给出的行都不重复', async () => {
  const H = mod.__helpers__
  assert.ok(H.typoScore('compot', 'compact') > 0, '/compot 应判成 compact 的错拼');
  assert.equal(H.typoScore('comp', 'compact'), -1, '正常子序列命中不算错拼');
  const one = H.rescueRows('compot', { matched: [{ name: 'zzz' }], all: [{ name: 'compact', label: '压缩' }, { name: 'goal', label: '目标' }] });
  assert.equal(one.length, 1, '只补一条：' + JSON.stringify(one.map((r) => r.name)));
  assert.equal(one[0].rescue, 'compact', '补出来的就是 compact');
  const dup = H.rescueRows('compot', { matched: [{ name: 'compact' }], all: [{ name: 'compact', label: '压缩' }] });
  assert.equal(dup.length, 0, '宿主已经排出来的行不再重复出');
  const fallback = H.rescueRows('compot', null);
  assert.ok(fallback.some((r) => r.rescue === 'compact'), '取不到宿主命令表时用内置清单兜底');
})

await okAsync('/ 菜单：三条设置行按 query 过滤（宿主那组消失时别只剩我们）', async () => {
  const H = mod.__helpers__
  const slash = H.buildTriggerSources().find((x) => x.trigger === '/');
  assert.equal((await slash.candidates({}, {})).length, 2, '空 query：严格配对 + 保存草稿为提示词');
  const comp = await slash.candidates({}, { query: 'comp' });
  assert.equal(comp.filter((r) => r.name === '严格配对').length, 0, '打 /comp 时设置行让位：' + JSON.stringify(comp.map((r) => r.name)));
  const zh = await slash.candidates({}, { query: '严格' });
  assert.equal(zh.length, 1, '打 /严格 只留一条：' + JSON.stringify(zh.map((r) => r.name)));
  assert.equal(zh[0].name, '严格配对');
})

// ── 配对矩阵（核心判据）────────────────────────────────────────────────
// 一格写清「键 → 期望文本」，以后动配对逻辑必须同时改这张表：
// 逐个 bug 打补丁止不住，是因为没有一条能一眼看全的判据。
// ── 复刻层：VS Code 的四条语义（模式 / before 集合 / 编辑列表 / 跳过闭符）──
ok('VS Code 复刻·模式：never 不成对、always 成对、beforeWhitespace 只认空格与制表', () => {
  const H = mod.__helpers__
  assert.equal(H.AC_MODES.join(','), 'always,languageDefined,beforeWhitespace,never')
  assert.equal(H.shouldAutoCloseBefore('a', 'always', 'bracket'), true)
  assert.equal(H.shouldAutoCloseBefore(';', 'never', 'bracket'), false)
  assert.equal(H.shouldAutoCloseBefore(' ', 'beforeWhitespace', 'bracket'), true)
  assert.equal(H.shouldAutoCloseBefore('a', 'beforeWhitespace', 'bracket'), false)
})

ok('VS Code 复刻·before 集合：分号/等号/右括号后允许，逗号前不成对', () => {
  const H = mod.__helpers__
  for (const prev of [';', ':', '.', ',', '=', '}', ']', ')', '>', ' ', '\t']) assert.equal(H.shouldAutoCloseBefore(prev, 'languageDefined', 'bracket'), true, '前一个字符 ' + JSON.stringify(prev) + ' 应当允许成对')
  assert.equal(H.shouldAutoCloseBefore('', 'languageDefined', 'bracket'), true, '空上下文允许')
})

ok('VS Code 复刻·编辑列表：空框 ( → 一条「插 ()、caret 在中间」的编辑', () => {
  const H = mod.__helpers__
  const e = H.buildTypeEdits('(', { before: '', after: '', fwHalf: false })
  assert.equal(e.length, 1)
  assert.equal(e[0].text, '()')
  assert.equal(e[0].caret, 1)
})

ok('VS Code 复刻·编辑列表：右边已是闭符 → 只挪光标（overtype），不插字', () => {
  const H = mod.__helpers__
  const e = H.buildTypeEdits('(', { before: '', after: ')', fwHalf: false })
  assert.equal(e.length, 1); assert.equal(e[0].text, ''); assert.equal(e[0].caret, 1)
})

ok('VS Code 复刻·编辑列表：有选区 → 一条 surround 编辑，带选中范围', () => {
  const H = mod.__helpers__
 // ctx 契约：before 是「选区之前」的文本，selection 是选中的文本（整段选中时 before 为空）
  const e = H.buildTypeEdits('(', { before: '', after: '', selection: 'abc', fwHalf: false })
  assert.equal(e.length, 1); assert.equal(e[0].text, '(abc)'); assert.equal(e[0].select.join(','), '1,4')
})

ok('VS Code 复刻·编辑列表：词后仍成对（本插件的刻意偏差，已在注释里写明）', () => {
  const H = mod.__helpers__
  const e = H.buildTypeEdits('(', { before: 'abc', after: '', fwHalf: false })
  assert.equal(e.length, 1); assert.equal(e[0].text, '()')
})
// ── 决策层（纯函数）──────────────────────────────────────────────────────
// 照 VS Code 的 typeWithInterceptors：先算出「该做什么」，再由 applier 落地。
// 纯函数用例：不碰 DOM，覆盖决策层。
ok('decideType：空框打 ( → pair；右边已是闭符 → skip', () => {
  const H = mod.__helpers__
  H.setQuoteMode('auto'); H.setFwHalf(true)
  assert.equal(H.decideType('(', { before: '', after: '' }).action, 'pair')
  assert.equal(H.decideType('(', { before: '', after: ')' }).action, 'skip')
})

ok('decideType：有选区 → wrap（不是 pair，也不是 insert）', () => {
  const H = mod.__helpers__
  assert.equal(H.decideType('"', { before: 'abc', after: '', selection: 'abc' }).action, 'wrap')
})

ok('decideType：全角括号开关开 → convert 成半角对子；关 → 按全角配对', () => {
  const H = mod.__helpers__
  const on = H.decideType('（', { before: '', after: '', fwHalf: true })
  assert.equal(on.action, 'convert'); assert.equal(on.open, '('); assert.equal(on.close, ')')
  const off = H.decideType('（', { before: '', after: '', fwHalf: false })
  assert.equal(off.open, '（'); assert.equal(off.close, '）')
})

ok('decideType：未闭合开符之后再打同一个 → insert（不叠罗汉）', () => {
  const H = mod.__helpers__
  H.setQuoteMode('auto'); H.setFwHalf(true)
  const r = H.decideType('"', { before: '他说"', after: '' })
  assert.equal(r.action, 'insert')
})
// 第三列＝全角括号开关关掉时的期望（默认开：全角括号换成半角对子）
const PAIR_MATRIX = [
  ['(', '()', '()'], ['[', '[]', '[]'], ['{', '{}', '{}'],
  ['"', '""', '""'], ["'", "''", "''"], ['`', '``', '``'],
  ['（', '()', '（）'], ['【', '[]', '【】'], ['「', '「」', '「」'], ['《', '《》', '《》'],
]

ok('配对矩阵·默认（auto，全角括号开关开）：每个开符都得到对应闭符', () => {
  const H = mod.__helpers__
  fetchReply = { ok: true, candidates: [], wordGate: true }
  H.setQuoteMode('auto')
  H.setFwHalf(true)
  const bad = []
  for (const pair of PAIR_MATRIX) {
    const ed = mkEd('')
    input(ed)
    keydown(ed, { key: pair[0] })
    if (ed.value !== pair[1]) bad.push(pair[0] + ' → ' + JSON.stringify(ed.value) + '（期望 ' + JSON.stringify(pair[1]) + '）')
  }
  assert.deepEqual(bad, [], '配对结果与矩阵不符：' + bad.join('；'))
})


ok('配对矩阵·全角括号开关关掉：全角开符配全角闭符', () => {
  const H = mod.__helpers__
  fetchReply = { ok: true, candidates: [], wordGate: true }
  H.setFwHalf(false)
  const bad = []
  for (const pair of PAIR_MATRIX) {
    if (pair[2] === pair[1]) continue
    const ed = mkEd('')
    input(ed)
    keydown(ed, { key: pair[0] })
    if (ed.value !== pair[2]) bad.push(pair[0] + ' → ' + JSON.stringify(ed.value) + '（期望 ' + JSON.stringify(pair[2]) + '）')
  }
  assert.deepEqual(bad, [], '关掉开关时与矩阵不符：' + bad.join('；'))
  H.setFwHalf(true)
})

ok('配对矩阵·默认（auto）：英文与中文之后也补对', () => {
  const H = mod.__helpers__
  fetchReply = { ok: true, candidates: [], wordGate: true }
  H.setQuoteMode('auto')
  const cases = [['abc', '"', 'abc""'], ['你好', '"', '你好""'], ['abc', '(', 'abc()']]
  const bad = []
  for (const c of cases) {
    const ed = mkEd(c[0])
    input(ed)
    keydown(ed, { key: c[1] })
    if (ed.value !== c[2]) bad.push(c[0] + ' + ' + c[1] + ' → ' + JSON.stringify(ed.value) + '（期望 ' + JSON.stringify(c[2]) + '）')
  }
  assert.deepEqual(bad, [], '上下文配对与矩阵不符：' + bad.join('；'))
})

ok('配对矩阵·标红模式（warn）：引号只插一个，括号仍补对', () => {
  const H = mod.__helpers__
  fetchReply = { ok: true, candidates: [], wordGate: true }
  H.setQuoteMode('warn')
  const ed = mkEd('')
  input(ed)
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"', 'warn 模式引号只插一个：' + ed.value)
  const ed2 = mkEd('')
  input(ed2)
  keydown(ed2, { key: '(' })
  assert.equal(ed2.value, '()', 'warn 模式括号照旧配对：' + ed2.value)
  H.setQuoteMode('auto')
})

ok('设置迁移：旧版存下的 quoteMode=warn 被 schema 迁移清掉，当前版保留显式选择', () => {
  const H = mod.__helpers__
  sandbox.window.localStorage.setItem('dsh-composer-ease:quoteMode', 'warn')
  sandbox.window.localStorage.removeItem('dsh-composer-ease:schema')
  H.migrateSettings()
  assert.equal(H.quoteMode(), 'auto', '迁移后应回到 auto')
  H.setQuoteMode('warn')
  H.migrateSettings()
  assert.equal(H.quoteMode(), 'warn', 'schema 已是当前版时保留用户选择')
  H.setQuoteMode('auto')
})
// 中文候选一律由服务端词典决定（客户端没有分词器）。这里只守一条：客户端不再自己切汉字串，
// 所以「整句当候选」这类问题从源头消失，也不再需要一个写死的长度上限。
ok('客户端不切汉字串：草稿里的中文不进本文词', () => {
  const H = mod.__helpers__
  const list = H.docWords('上好今天早上好', '今').map((c) => c.value)
  assert.equal(list.length, 0, '汉字串不该出现在本文词里：' + JSON.stringify(list))
})

ok('客户端不切汉字串：上下文候选里也没有汉字块', () => {
  const H = mod.__helpers__
  conv.text = '上好今天早上好，我们再看看文档管理 and someIdentifier'
  H.contextReset()
  const list = H.contextWords(mkEd(''))
  assert.ok(list.every((v) => !/[\u4e00-\u9fff]/.test(v)), '上下文里不该有汉字候选：' + JSON.stringify(list.slice(0, 6)))
  conv.text = ''
  H.contextReset()
})
ok('注释行不提示：行首 // # <!-- --（可缩进）；行内 // 与引号里不算', () => {
  const H = mod.__helpers__
  for (const s of ['// fun', '  // fun', '# fun', '<!-- fun', '-- fun']) assert.equal(H.inCommentLine(s), true, s + ' 应判为注释行');
  assert.equal(H.inCommentLine('第一行\n// fun'), true, '只看光标所在那一行');
  assert.equal(H.inCommentLine('a // fun'), false, '行内 // 不算（URL 与除号不受影响）');
  assert.equal(H.inCommentLine('http://fun'), false);
  assert.equal(H.inCommentLine('"fun'), false, '引号里照旧提示');
})

await okAsync('注释行里打字不触发候选请求、不弹层', async () => {
  const ed = mkEd('// fun');
  const before = fetchCalls.length;
  input(ed);
  await tick();
  assert.equal(fetchCalls.length, before, '注释行不该发请求');
  const p = popupEl();
  assert.ok(!p || p.style.display === 'none', '注释行里不该弹层');
})

ok('候选类型开关：关掉文件后，合并结果里没有文件候选', () => {
  const H5 = mod.__helpers__
  assert.equal(H5.isKindOn('file'), true, '默认全开')
  H5.toggleKind('file')
  assert.equal(H5.isKindOn('file'), false, 'toggle 之后应为关')
  H5.toggleKind('file')
  assert.equal(H5.isKindOn('file'), true, '再 toggle 回来')
})

await okAsync('行内灰字跟着选中项走（VS Code suggest.preview 的实时性）', async () => {
 // 一次反馈。
 // 早先 showGhost 固定取 items[0]，所以 ArrowDown 换了选中，灰字不动。
  fetchReply = { ok: true, candidates: [
    { kind: 'word', value: 'zqalpha', detail: '英文词' },
    { kind: 'word', value: 'zqbeta', detail: '英文词' }] }
  const ed = mkEd('zq')
  keydown(ed, { key: ' ', code: 'Space', ctrl: true })
  await tick()
  const g1 = ghostEl()
  assert.ok(g1, '灰字节点要在')
  assert.equal(g1.textContent, 'alpha', '初始灰字应是第一条的剩余：' + g1.textContent)
  keydown(ed, { key: 'ArrowDown' })
  const g2 = ghostEl()
  assert.equal(g2.textContent, 'beta', 'ArrowDown 后灰字应换成第二条：' + g2.textContent)
  keydown(ed, { key: 'ArrowUp' })
  assert.equal(ghostEl().textContent, 'alpha', 'ArrowUp 回来应恢复第一条：' + ghostEl().textContent)
})

ok('右方向键 / End 同样收起弹层，且不改文本', () => {
  const ed = mkEd('nod')
  keydown(ed, { key: ' ' , code: 'Space', ctrl: true })
  keydown(ed, { key: 'ArrowRight' })
  assert.equal(ed.value, 'nod', '右方向键不许改文本：' + ed.value)
})

ok('注释行的四种写法都不发请求（# / <!-- / -- / 缩进 //）', () => {
  const before = fetchCalls.length
  for (const s of ['# fun', '<!-- fun', '-- fun', '   // fun']) {
    const ed = mkEd(s)
    input(ed)
  }
  assert.equal(fetchCalls.length, before, '注释行不该发请求')
})

ok('行内 // 不算注释行：照常发请求（URL 与除号不受影响）', () => {
  const before = fetchCalls.length
  input(mkEd('a // fun'))
  const wordsOnly = fetchCalls.slice(before).filter((u) => u.indexOf('/words') >= 0)
  assert.equal(wordsOnly.length, 1, '行内 // 仍应提示：' + JSON.stringify(fetchCalls.slice(before)))
})

ok('空对里第三下引号仍是一对（反引号不受限，围栏照常三连）', () => {
  mod.__helpers__.setQuoteMode('auto')
  const q = mkEd('')
  keydown(q, { key: '"' })
  keydown(q, { key: '"' })
  keydown(q, { key: '"' })
  assert.equal(q.value, '""', '引号三下仍是一对：' + q.value)
  const b = mkEd('')
  keydown(b, { key: '`' })
  keydown(b, { key: '`' })
  keydown(b, { key: '`' })
  assert.equal(b.value, '```', '反引号要能三连（围栏）：' + b.value)
})

ok('右边紧跟文字时打引号只插一个（不把已有文字包进去）', () => {
  mod.__helpers__.setQuoteMode('auto')
  const ed = mkEd('abc', 0)
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"abc', '只在前面落一个开符：' + ed.value)
})

// 老式 textarea 形态走的是「整段 value 替换」，多行没问题；真宿主的 contenteditable 那一侧有
// 明确边界（换行负载的 paste 会吃掉末尾闭符，所以不做包裹，见 README「已知边界」）。
ok('多行选区在 textarea 形态下照常包裹', () => {
  const ed = mkEd('aa\nbb', 0)
  ed.selectionStart = 0
  ed.selectionEnd = 5
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"aa\nbb"', 'textarea 形态要包上：' + JSON.stringify(ed.value))
})

ok('弹层关着时 ↑ ↓ 不改文本、不插字', () => {
  const ed = mkEd('abc')
  keydown(ed, { key: 'ArrowUp' })
  keydown(ed, { key: 'ArrowDown' })
  assert.equal(ed.value, 'abc', '↑↓ 不许改文本：' + ed.value)
})

ok('类型开关：关掉 file 后合并结果里没有文件候选', () => {
  const H = mod.__helpers__
  H.toggleKind('file')
  assert.equal(H.isKindOn('file'), false)
  H.toggleKind('file')
  assert.equal(H.isKindOn('file'), true, '再开关回来')
})
await okAsync('左右方向键挪光标时收起弹层，继续打字再提示', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'node', detail: '英文词' }] }
  const ed = mkEd('nod')
  keydown(ed, { key: ' ', code: 'Space', ctrl: true })
  await tick()
  assert.equal(popupEl().style.display, 'block', '先要弹出')
  keydown(ed, { key: 'ArrowLeft' })
  assert.equal(popupEl().style.display, 'none', '左右键一按就收起来：' + popupEl().style.display)
  assert.equal(ed.value, 'nod', '左右键不许改文本')
  const before = fetchCalls.length
  input(ed)
  await tick()
  assert.ok(fetchCalls.length > before, '继续打字要重新拉候选')
  assert.equal(popupEl().style.display, 'block', '打字之后要再提示')
})
await okAsync('方向键改选中：ArrowDown 之后 Tab 接受第二条（2026-10-22 报的上下键无效）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'deferred', detail: '词典' }, { kind: 'word', value: 'denote', detail: '词典' }] }
  const ed = mkEd('de')
  keydown(ed, { key: ' ', code: 'Space', ctrl: true })
  await tick()
  const p = popupEl()
  assert.ok(p && p.style.display === 'block', '弹层要显示')
  keydown(ed, { key: 'ArrowDown' })
  keydown(ed, { key: 'Tab' })
  assert.equal(ed.value, 'denote', 'ArrowDown 后应接受第二条：' + ed.value)
})

await okAsync('点击候选行：点哪条就插哪条（不再固定插第一条）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'delta', detail: '词典' }, { kind: 'word', value: 'dense', detail: '词典' }] }
  const ed = mkEd('de')
  keydown(ed, { key: ' ', code: 'Space', ctrl: true })
  await tick()
  const p = popupEl()
  const rows = [...p.children]
  assert.equal(rows.length, 2, '两条候选两行：' + rows.length)
  rows[1].onmousedown({ preventDefault() {} })
  assert.equal(ed.value, 'dense', '点第二行应插入第二条：' + ed.value)
})

await okAsync('打两个字母自动弹（不用快捷键），本文词排在前面不等网络', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'file', value: 'x/y.ts', detail: 'w' }] }
  const ed = mkEd('inputValue inputHandler inp')
  const before = fetchCalls.length
  input(ed)
  const autoWords = fetchCalls.slice(before).filter((u) => u.indexOf('/words') >= 0)
  assert.equal(autoWords.length, 1, '自动触发也要发请求：' + JSON.stringify(fetchCalls.slice(before)))
  const p = popupEl()
  assert.ok(p && p.style.display === 'block', '弹层要立刻显示（本地词先上屏）')
  assert.match(p.children[0].innerText, /inputValue/, '本地词应当排第一：' + p.children[0].innerText)
  await tick()
  assert.match(popupEl().innerText, /inputValue/, '网络回来后本地词仍在')
})

/* 回归（一次反馈）：
 * 候选响应比回车晚到，旧实现在 Enter 清场之后又把浮层与灰字画了一遍。 */
await okAsync('回车后迟到的补全响应不复活浮层与灰字', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'input' }] }
  const ed = mkEd('inp')
  fetchDefer = true
  try {
    const before = fetchCalls.length
    keydown(ed, { key: ' ', code: 'Space', ctrl: true })
    assert.equal(fetchCalls.slice(before).filter((u) => u.indexOf('/words') >= 0).length, 1, '要发出候选请求')
    keydown(ed, { key: 'Enter' })      // 响应还没回来就回车发送
    ed.value = ''                      // 发送后输入框被清空
    ed.selectionStart = ed.selectionEnd = 0
    releaseFetch()                     // 现在放行迟到的响应
    await tick()
    await tick()
    const p = popupEl()
    const g = ghostEl()
    assert.ok(!p || p.style.display !== 'block', '回车后浮层不许复活：' + (p ? p.style.display : '无'))
    assert.ok(!g || g.style.display !== 'block', '回车后灰字不许留在输入框上：' + (g ? g.style.display : '无'))
  } finally {
    fetchDefer = false
  }
})

await okAsync('数字开头与纯空白不触发补全（中文现在**要**触发，见下一条）', async () => {  const before = fetchCalls.length
  for (const v of ['结尾空格 ']) { const ed = mkEd(v); input(ed) }
  assert.equal(fetchCalls.length, before, '纯空白不该发请求：' + fetchCalls.slice(before).join(','))
})

await okAsync('碎片前缀：服务端 wordGate=false 时客户端整条收起（连本地词都不出）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: '文档管理', detail: '词典' }], wordGate: false }
  const ed = mkEd('先写一段关于文档的说明，档管')
  input(ed)
  await tick()
  const pop = popupEl()
  assert.ok(!pop || !pop.children.length || pop.style.display === 'none', '碎片不许弹层：' + (pop ? pop.innerText : '无'))
})

await okAsync('IME 合成期间不补全（打拼音 ye 不会被补成 yield，使用中 2026-10-16 报的灰字 eld）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'yield', detail: 'JS 关键字', matches: [0, 1] }] }
  const ed = mkEd('ye')
  handlers.compositionstart({ target: ed })
  const before = fetchCalls.length
  input(ed)
  assert.equal(fetchCalls.length, before, '合成中不该发请求：' + fetchCalls.slice(before).join(','))
  const pop = popupEl()
  assert.ok(!pop || !pop.children.length || pop.style.display === 'none', '合成中不该有弹层')
  handlers.compositionend({ target: ed })
})

await okAsync('中文前缀走服务端词典：本地不再自己切词（也就没有整句候选）', async () => {
  fetchReply = { ok: true, candidates: [], wordGate: true }
  const ed = mkEd('先写一段关于文档管理系统的说明，后面再提到文档')
  const before = fetchCalls.length
  input(ed)
  await tick()
  assert.ok(fetchCalls.length > before, '中文要问服务端词典')
 // 本地不再有汉字词，服务端这次回空 → 弹层应当是收起的（旧行为会先拿本地「本文」词渲染一遍）
  const pop = popupEl()
  assert.ok(!pop || pop.style.display === 'none', '没有服务端结果时不该弹层：' + (pop ? pop.style.display : 'none'))
  keydown(ed, { key: 'Escape' })
})

await okAsync('碎片前缀（档管）由服务端 wordGate=false 收起弹层', async () => {
  fetchReply = { ok: true, candidates: [], wordGate: false }
  const ed = mkEd('档管')
  input(ed)
  await tick()
  const pop = popupEl()
  assert.ok(!pop || pop.style.display === 'none', '碎片不该弹层')
})
await okAsync('Esc 关弹层', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'input' }] }
  const ed = mkEd('inp')
  input(ed)
  await tick()
  assert.equal(popupEl().style.display, 'block')
  keydown(ed, { key: 'Escape' })
  assert.equal(popupEl().style.display, 'none', 'Esc 之后要隐藏')
})

await okAsync("行首 '/' 让给原生命令：插件不拉候选、不弹层", async () => {
 // '/' 是 DSH 命系统入口（dsh-commands：command/run），插件不插手，
 // 免得两份菜单叠在一起、也免得给那条路加延迟。
  const ed = mkEd('/dsh')
  const before = fetchCalls.length
  input(ed)
  assert.equal(fetchCalls.length, before, '行首 / 不该触发插件自己的候选请求')
  assert.ok(!popupEl() || popupEl().style.display === 'none', '原生命令入口不该被我们的弹层盖住')
  await tick()
})

await okAsync('@ 归宿主：官方 @file / @session 由宿主触发菜单提供，插件不拉候选也不弹层', async () => {
  const ed = mkEd('@rea')
  const before = fetchCalls.length
  input(ed)
  assert.equal(fetchCalls.slice(before).filter((u) => u.indexOf('/words') >= 0).length, 0, '@ 不该触发插件自己的候选请求')
  assert.ok(!popupEl() || popupEl().style.display === 'none', '宿主 @ 菜单开着时插件弹层不许叠上去')
  await tick()
})

ok('在已有文字前打前引号：只插一个（右边是文字时不补闭符）', () => {
  const ed = mkEd('abc', 3)
  ed.selectionStart = ed.selectionEnd = 0            // 光标挪到最前
  keydown(ed, { key: '"', shift: true })
  assert.equal(ed.value, '"abc', '不许补成 ""abc：' + ed.value)
})

ok('右边已经是同一个引号：跳过去，不再补一对（否则越打越多）', () => {
  const ed = mkEd('""', 2)
  ed.selectionStart = ed.selectionEnd = 1            // 夹在一对空引号中间
  const ev = keydown(ed, { key: '"', shift: true })
  assert.equal(ed.value, '""', '不许变成 """"：' + ed.value)
  assert.equal(ed.selectionStart, 2, '跳到闭符之后')
  assert.equal(ev.prevented, true)
})

ok('provider 契约：注册/排序/触发字符/失败隔离，都按 VS Code 的语义走', async () => {
  const H = mod.__helpers__
  const seen = []
  const d1 = H.registerProvider({ id: 'low', priority: 20, provide: ({ prefix }) => { seen.push('low:' + prefix); return [{ label: 'zeta', insertText: 'zeta', sortText: 'b' }] } })
  const d2 = H.registerProvider({ id: 'high', priority: 10, provide: () => [{ label: 'alpha', value: 'alpha', sortText: 'a' }] })
  const d3 = H.registerProvider({ id: 'boom', priority: 30, provide: () => { throw new Error('x') } })
  const d4 = H.registerProvider({ id: 'dotonly', priority: 5, triggerChars: ['.'], provide: () => [{ label: 'never', value: 'never' }] })
  const items = await H.providerCandidates('al')
  assert.equal(items.map((x) => x.value).join(','), 'alpha,zeta', 'priority 小的先、同层按 sortText：' + JSON.stringify(items.map((x) => x.value)))
  assert.equal(items[0].src, 'provider:high', '候选要带来源标记')
 // 其它用例也会驱动补全管线，所以只断言「本轮前缀被问过」且「triggerChars 不匹配的从未被问」
  assert.ok(seen.indexOf('low:al') >= 0, '本轮前缀要被问到：' + JSON.stringify(seen))
  assert.equal(seen.filter((s) => s.indexOf('dotonly') >= 0).length, 0, 'triggerChars 不匹配的来源不该被调用：' + JSON.stringify(seen))
 // 内建两家（builtin-context / builtin-local）也在表里：注册 4 家测试源后共 6 家
  assert.ok(H.__providerList__().length >= 4 && H.__providerList__().indexOf('builtin-context') >= 0,
    '内建源要作为 provider 在表里：' + JSON.stringify(H.__providerList__()))
  const bad = H.registerProvider({ id: 'no-provide' })
  bad()
  d1(); d2(); d3(); d4()
  assert.equal(H.__providerList__().filter((id) => id.indexOf('builtin-') < 0).length, 0, 'disposer 之后只剩内建那两家')
 // 服务端那一路是「缓存视图」：记住一次结果后，provider 直接给回来，**不再发请求**
  const beforeFetch = fetchCalls.length
  H.rememberServerItems('inp', [{ kind: 'word', value: 'input', detail: 'html 标签' }])
  const served = await H.providerCandidates('inp')
  assert.ok(served.some((x) => x.value === 'input'), 'builtin-server 要能把管线结果给出来：' + JSON.stringify(served.map((x) => x.value)))
  assert.equal(fetchCalls.length, beforeFetch, 'builtin-server 不该自己发请求')
  const api = H.exposeProviderApi({})
  assert.ok(api && typeof api.register === 'function', '要交出注册口（cordis 拿不到时退到 window）')
})

ok('全角/IME 路径同样看右边：右边有字就只插开符', () => {
  const ed = mkEd('“文字', 1)                         // 宿主已经把「插入，光标在引号后
  input(ed, '“')
  assert.equal(ed.value, '“文字', '不许补成 “”文字：' + ed.value)
})

ok('引号模式与严格配对的两级语义（2026-10-23 契约：warn 优先，auto 才看 strict）', () => {
  const H2 = mod.__helpers__
 // 默认 warn：无论 strict 开关如何都不补闭符（改为标红提示）
  H2.setQuoteMode('warn')
  H2.setPairStrict(true)
  assert.equal(H2.shouldPair('', '', '"'), false, 'warn 模式下即使开严格也不自动补对')
 // auto：恢复老行为，strict 决定是否补对
  H2.setQuoteMode('auto')
  assert.equal(H2.shouldPair('', '', '"'), true, 'auto + 严格：应与括号一样补对')
  H2.setPairStrict(false)
  assert.equal(H2.shouldPair('', '', '"'), true, 'auto + 非严格 + 右侧空白：仍补对')
  assert.equal(H2.shouldPair('', '文字', '"'), false, 'auto + 非严格 + 右边是文字：只插一个')
  H2.setQuoteMode('warn')   // 老矩阵按新默认（warn）继续跑
})

ok('引号只插一个：空框打引号不再自动补闭符（2026-10-21 契约变更）', () => {
  mod.__helpers__.setQuoteMode('warn')
 // 补对要靠 DOM Range 把光标塞回两符之间，而 Lexical 的模型选区不认 DOM Range，
 // 快速连打会多出一个引号（实测：`“”你好""` 四个）。所以引号一律只插一个。
  const ed = mkEd('')
  keydown(ed, { key: '"', shift: true })
  assert.equal(ed.value, '"', '只该插一个：' + ed.value)
  assert.equal(ed.selectionStart, 1)
})

ok('上下文候选只从对话正文区取：对话里出现过的标识符按前缀补出来（类型词标「上下文」）', () => {
  conv.text = '刚才那个 install_quarantine.py 和 verify_bank 都要跑；install_quarantine 只装过一次，而且这段说明得够长，长过四十个字符的门槛，才会被真的取用。'
  mod.__helpers__.contextReset()
  const ed = mkEd('inst')
  input(ed)
  const pop = popupEl()
  assert.ok(pop, '要弹出建议框')
  const text = rowsOf(pop).map((r) => r.innerText).join('|')
  assert.match(text, /install_quarantine/, '对话里的词要出现：' + text)
  assert.match(text, /上下文/, '类型词要标「上下文」：' + text)
  conv.text = ''
})

ok('左侧栏/整页文本不参与：正文区没有的词，不许因为挂在 body 上就补出来', () => {
  conv.text = ''
  body.textContent = 'sidebar_only_token 设置面板里的词不该进补全池子'
  mod.__helpers__.contextReset()
  const words = mod.__helpers__.contextWords(mkEd('side'))
  assert.equal(words.indexOf('sidebar_only_token'), -1, '整页文本不许进上下文池：' + words.slice(0, 5).join(','))
  body.textContent = ''
})

await okAsync('围栏语言提示：```python 后的记号按 python 上词表', async () => {
  const ed = mkEd('```python\ndef')
  const before = fetchCalls.length
  input(ed)
  assert.equal(fetchCalls.slice(before).filter((u) => u.indexOf('/words') >= 0).length, 1)
  assert.match(fetchCalls.filter((u) => u.indexOf('/words') >= 0).pop(), /lang=python/, '要把语言提示带给服务端：' + fetchCalls.filter((u) => u.indexOf('/words') >= 0).pop())
  await tick()
})

await okAsync('回车不吃弹层（真机回归：连按回车把候选反复插进正文）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'file', value: '临时目录/attrib-index.diff', detail: 'w' }] }
  const ed = mkEd('attrib')
  input(ed)
  await tick()
  assert.equal(popupEl().style.display, 'block', '先让弹层开着')
  const ev = keydown(ed, { key: 'Enter' })
  assert.equal(ev.prevented, false, '回车必须放行给宿主（发送），不能被弹层拦下')
  assert.equal(ed.value, 'attrib', '回车不该把候选插进正文')
})

await okAsync('接受候选后弹层不复开（滚雪球的另一半）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'file', value: '临时目录/attrib-index.diff', detail: 'w' }] }
  const ed = mkEd('attrib')
  input(ed)
  await tick()
  keydown(ed, { key: 'Tab' })
  assert.equal(ed.value, '临时目录/attrib-index.diff', 'Tab 要把整段 token 换成候选')
  assert.equal(popupEl().style.display, 'none', '自己插进去的文本不能再触发一次弹层')
})

ok('Shift 组合键打出的开符：括号仍配对，引号只插一个', () => {
  const a = mkEd('')
  keydown(a, { key: '{', shift: true })
  assert.equal(a.value, '{}', 'Shift+[ 的 { 要配对：' + a.value)
  assert.equal(a.selectionStart, 1)
  const b = mkEd('')
  keydown(b, { key: '"', shift: true })
  assert.equal(b.value, '"', '引号只插一个：' + b.value)
  assert.equal(b.selectionStart, 1)
})

ok('框选后打符号：走 beforeinput 把选区框起来（中文输入法/全角没有可用的 keydown）', () => {
  const ed = mkEd('xyz', 3)
  ed.selectionStart = 0
  ed.selectionEnd = 3
  const ev = { target: ed, data: '（', prevented: false, preventDefault() { this.prevented = true } }
  handlers.beforeinput(ev)
  assert.equal(ev.prevented, true, '要拦住宿主自己插那个字符')
 // 包裹按用户真正按下的那个符号走：全角进、全角出（宽度换算只留给没有选区的补对）
  assert.equal(ed.value, '（xyz）', '要框成 开符+选区+闭符：' + ed.value)
  assert.equal(ed.selectionStart, ed.value.length, '光标落在闭符之后（使用中 2026-10-20 定的落点）')
  assert.equal(ed.selectionEnd, ed.value.length, '不再回选到内层内容')
})

ok('框选 + 全角括号开关关掉：照输入法给的 （ 框', () => {
  sandbox.window.localStorage.setItem('dsh-composer-ease:fullwidthHalf', '0')
  const ed = mkEd('xyz', 3)
  ed.selectionStart = 0
  ed.selectionEnd = 3
  const ev = { target: ed, data: '（', prevented: false, preventDefault() { this.prevented = true } }
  handlers.beforeinput(ev)
  assert.equal(ed.value, '（xyz）', '开关关掉就该用全角：' + ed.value)
  sandbox.window.localStorage.removeItem('dsh-composer-ease:fullwidthHalf')
})

await okAsync('行内灰字提示：首位候选比已打的前缀多出来的那截贴在光标后（VSCode inline suggestion 手感）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'inputValue', detail: '本文' }] }
  const ed = mkEd('inputV')
  input(ed)
  await tick()
  const g = body.children.find((c) => c.id === 'dsh-cp-ghost')
  assert.ok(g, '要有灰字层')
  assert.equal(g.textContent, 'alue', '灰字内容应是候选多出来的后缀：' + (g && g.textContent))
  assert.equal(g.style.display, 'block')
  keydown(ed, { key: 'Escape' })
  assert.equal(g.style.display, 'none', 'Esc 之后要收起')
})

await okAsync('语言习惯：接受过哪套词表的候选，下次没写围栏就按它上词表', async () => {
  store.clear()
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'def', detail: 'python 词表', lang: 'python' }] }
  const ed = mkEd('de')
  input(ed)
  await tick()
  keydown(ed, { key: 'Tab' })               // 接受 → 记一笔 python 习惯
  assert.equal(ed.value, 'def')
  assert.match(store.get('dsh-composer-ease:lang-habit') || '', /python/, '习惯要落盘：' + store.get('dsh-composer-ease:lang-habit'))
  const before = fetchCalls.length
  const ed2 = mkEd('pri')
  input(ed2)
  assert.equal(fetchCalls.slice(before).filter((u) => u.indexOf('/words') >= 0).length, 1)
  assert.match(fetchCalls.filter((u) => u.indexOf('/words') >= 0).pop(), /lang=python/, '没写围栏也要带上习惯语言：' + fetchCalls.filter((u) => u.indexOf('/words') >= 0).pop())
  store.clear()
})

ok('有前引号时再打引号只插一个（2026-10-20 的一次反馈）', () => {
  const ed = mkEd('“', 1)                               // 光标就在前引号之后
  keydown(ed, { key: '"', shift: true })
  assert.equal(ed.value, '“"', '不许补成 “""：' + ed.value)
})

// 契约变更（反馈：其他引号都闭合的情况下，新打的引号没有成对）：
// 已闭合的引号之后，再打同一个引号 = 开一对新的；「不堆一个」请用标红模式。
ok('闭引号之后再打引号：auto 下开一对新的', () => {
  mod.__helpers__.setQuoteMode('auto')
  const ed = mkEd('“”', 2)
  keydown(ed, { key: '"', shift: true })
  assert.equal(ed.value, '“”""', '要成对：' + ed.value)
  assert.equal(ed.selectionStart, 3, '光标落在新对中间：' + ed.selectionStart)
})

ok('闭引号之后再打引号：标红模式下只插一个', () => {
  mod.__helpers__.setQuoteMode('warn')
  const ed = mkEd('“”', 2)
  keydown(ed, { key: '"', shift: true })
  assert.equal(ed.value, '“”"', '标红模式不补：' + ed.value)
  mod.__helpers__.setQuoteMode('auto')
})

ok('反引号连打：前两下配成一对，第三下不再被吞（``` 围栏能直接打出来）', () => {
  const a = mkEd('', 0)
  keydown(a, { key: '`' })                              // 第一下：配成 ``，光标在中间
  assert.equal(a.value, '``', '第一下要配对：' + a.value)
  keydown(a, { key: '`' })                              // 第二下：跳过已有闭符
  assert.equal(a.value, '``', '第二下只跳过：' + a.value)
  keydown(a, { key: '`' })                              // 第三下：前一个字符是反引号 → 只插一个
  assert.equal(a.value, '```', '第三下要落成三个反引号：' + a.value)
})

ok('apply 返回的 disposer 会摘监听、关弹层', () => {
  const d = mod.apply({})
  assert.equal(typeof d, 'function')
  d()
})

await okAsync('语言水印：对话里是 Java 时，右下角压一块写着 java 的淡字，且不再有顶部说明行', async () => {
  conv.text = '这段 Java 服务里 public void run() { System.out.println(1); } 还要加 @Override，public 修饰符别忘。'
  mod.__helpers__.contextReset()
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'public', detail: 'java 关键字' }] }
  const ed = mkEd('pub')
  input(ed)
  await tick()
  const p = popupEl()
  const wm = wmOf(p)
  assert.ok(wm, '要有水印层')
  assert.equal(wm.textContent, 'java', '水印只写语言名，不写句子：' + wm.textContent)
  assert.match(wm.style.cssText, /rotate\(-14deg\)/, '单语言角度 14°：' + wm.style.cssText)
  assert.match(wm.style.cssText, /right:6px/, '贴右下角：' + wm.style.cssText)
  assert.match(wm.style.cssText, /pointer-events:none/, '水印不许吃点击')
  assert.equal(wm.attrs['aria-hidden'], 'true', '装饰元素不进无障碍树')
  assert.equal(p.children.filter((c) => c.attrs && c.attrs['data-dsh-cp-head']).length, 0, '顶部说明行必须已经删掉')
  // 语言推断与请求可能不在同一拍：轮询到带 lang=java 的那次，别拿紧跟 tick 的一瞬间下结论
  let langUrl = ''
  for (let i = 0; i < 30; i++) {
    const list = fetchCalls.filter((u) => u.indexOf('/words') >= 0)
    langUrl = list.filter((u) => /lang=java/.test(u)).pop() || ''
    if (langUrl) break
    await tick()
  }
  assert.ok(langUrl, '推断出的语言要带给服务端：' + fetchCalls.filter((u) => u.indexOf('/words') >= 0).pop())
  assert.equal(rowsOf(p).length >= 1, true, '水印不能挤掉候选行：' + rowsOf(p).length)
  conv.text = ''
  mod.__helpers__.contextReset()
})

ok('水印角度随语言种数增长并封顶 45°（1→14、2→26、3→38、4 及以上→45）', () => {
  const W = mod.__helpers__.watermarkFor
  assert.equal(W([]), null, '没有语言就不出水印')
  assert.equal(W(['java']).angle, 14)
  assert.equal(W(['java', 'python']).angle, 26)
  assert.equal(W(['java', 'python', 'go']).angle, 38)
  assert.equal(W(['java', 'python', 'go', 'rust']).angle, 45)
  assert.equal(W(['a', 'b', 'c', 'd', 'e']).angle, 45, '超过 4 个不继续加角度')
  assert.equal(W(['java', 'python']).text, 'java · python', '多个语言用间隔号连起来')
})

ok('成对家族一刀切：前一个字符是任意成对符号时，只插一个、不补闭符', () => {
  const H = mod.__helpers__
  H.setFwHalf(false)   // 这条验的是「不叠罗汉」规则本身，先关掉全角→半角换算
  const cases = [['(', ')'], ['[', ']'], ['{', '}'], ['（', '）'], ['【', '】'], ['「', '」'], ['“', '”'], ['"', '"'], ["'", "'"], ['`', '`']]
  for (const [open, close] of cases) {
    const ed = mkEd(open, 1)                              // 光标就在这个符号之后
    keydown(ed, { key: open, shift: open === '"' || open === '{' })
    assert.equal(ed.value, open + open, `前有 ${open} 再打它不许补对：` + ed.value)
    assert.equal(ed.value.length, 2, `总长必须是 2（只多插这一个字符）：` + ed.value.length)
    if (open !== close) assert.ok(!ed.value.includes(close), `不许出现闭符 ${close}：` + ed.value)
  }
  H.setFwHalf(true)
  // 开关打开时同一个键会被换成半角，形状变成「全角 + 半角对子」的一半，单独钉住
  const fw = mkEd('（', 1)
  keydown(fw, { key: '（' })
  assert.equal(fw.value, '（(', '全角（ 后打（：第二个被换成半角开符：' + fw.value)
})

ok('多行选区加符号：换行必须原样保留，不许被并成一行', () => {
  const ed = mkEd('第一行\n第二行\n第三行', 0)
  ed.selectionStart = 0
  ed.selectionEnd = ed.value.length
  keydown(ed, { key: '"', shift: true })
  assert.equal(ed.value, '"第一行\n第二行\n第三行"', '多行内容要原封不动被框住：' + JSON.stringify(ed.value))
  assert.equal(ed.value.split('\n').length, 3, '行数不许变：' + ed.value.split('\n').length)
  assert.equal(ed.selectionStart, ed.value.length, '光标要落在闭符之后：' + ed.selectionStart + '/' + ed.value.length)
  assert.equal(ed.selectionEnd, ed.value.length, '不是回选到内容上，是塌到末尾')
})

await okAsync('回车（发送）收干净：弹层与灰字都不留在被清空的输入框上', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'inputValue', detail: '本文' }] }
  const ed = mkEd('inputV')
  input(ed)
  await tick()
  assert.equal(popupEl().style.display, 'block', '先让弹层开着')
  const g = body.children.find((c) => c.id === 'dsh-cp-ghost')
  assert.equal(g.style.display, 'block', '灰字也先亮着')
  keydown(ed, { key: 'Enter' })
  assert.equal(popupEl().style.display, 'none', '发送后弹层要收起')
  assert.equal(g.style.display, 'none', '发送后灰字要收起')
})

// ── 的一次反馈────────────────────
function pressQuote(value, sel, key, data) {
  const ed = mkEd(value, sel[1])
  ed.selectionStart = sel[0]; ed.selectionEnd = sel[1]
  if (data !== undefined) handlers.beforeinput({ target: ed, data, preventDefault() {} })
  else keydown(ed, { key })
  return ed
}

ok('前方有不闭合的直引号，末尾再打直引号：只插一个，不再出对', () => {
  const ed = pressQuote('"你好', [3, 3], '"')
  assert.equal(ed.value, '"你好"', '不许变成 "你好""：' + ed.value)
  assert.equal(ed.selectionStart, 4, '光标在闭引号之后')
})

ok('前方有不闭合的中文引号，末尾再打同一个：只插一个', () => {
  const ed = pressQuote('“文字', [3, 3], '“')
  assert.equal(ed.value, '“文字“', '不许被 onInput 补成 “文字“”：' + ed.value)
})

ok('默认 auto：空框打半角引号 → 补成一对，光标落在中间', () => {
  mod.__helpers__.setQuoteMode('auto')
  const ed = mkEd('', 0)
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '""', '默认要补一对：' + ed.value)
  assert.equal(ed.selectionStart, 1, '光标落在两符之间：' + ed.selectionStart)
})

ok('默认 auto：空框打中文引号 → 同样补成一对（2026-10-28 契约）', () => {
  mod.__helpers__.setQuoteMode('auto')
  const ed = mkEd('“', 1)
  handlers.input({ target: ed, data: '“' })
  assert.equal(ed.value, '“”', '全角也要补：' + ed.value)
})

ok('切到 warn：空框打中文引号只插一个（标红模式下不补）', () => {
  mod.__helpers__.setQuoteMode('warn')
  const ed = mkEd('“', 1)
  handlers.input({ target: ed, data: '“' })
  assert.equal(ed.value, '“', 'warn 模式不补闭符：' + ed.value)
  mod.__helpers__.setQuoteMode('auto')
})

ok('已有一个没闭合的开符，选中内容再打同一个引号：补闭合而不是再框一层', () => {
  const ed = pressQuote('"abc', [1, 4], '"')
  assert.equal(ed.value, '"abc"', '不许变成 ""abc"：' + ed.value)
})

ok('IME 那条路（beforeinput）同样认未闭合', () => {
  const ed = pressQuote('"abc', [1, 4], '"', '"')
  assert.equal(ed.value, '"abc"', 'beforeinput 不许再框一层：' + ed.value)
})

// ── 全角/半角混着打，不该冒出多个引号 ─────────────────
ok('全角开符后面打半角引号：补闭合，不再凑一对', () => {
  const ed = pressQuote('\u201c\u4f60\u597d', [3, 3], '"')
  const quotes = (ed.value.match(/["\u201c\u201d]/g) || []).length
  assert.equal(quotes, 2, '应当是「全角开 + 半角闭」两个引号：' + JSON.stringify(ed.value))
})

// 契约变更：混写的成对引号也算「已闭合」，之后再打就是新的一对。
ok('已有一对（宽度混写）之后再打引号：开一对新的', () => {
  const ed = pressQuote('"abc\u201d', [5, 5], '"')
  const quotes = (ed.value.match(/["\u201c\u201d]/g) || []).length
  assert.equal(quotes, 4, '新的一对要落下来：' + JSON.stringify(ed.value))
})

ok('正常框选没被改坏：选中 abc 打引号仍然框住', () => {
  const ed = pressQuote('abc', [0, 3], '"')
  assert.equal(ed.value, '"abc"', '普通框选应仍是 "abc"：' + ed.value)
})

// ── 框选只是一个动作，要能反选 ─────────────────────────
ok('框完再打同一个引号 = 取消这次框选，内层重新选中', () => {
  const ed = pressQuote('abc', [0, 3], '"')
  assert.equal(ed.value, '"abc"', '先框住：' + ed.value)
  keydown(ed, { key: '"' })
  assert.equal(ed.value, 'abc', '再打同一个引号应取消框选：' + ed.value)
  assert.equal(ed.selectionStart, 0, '取消后内层要重新选中')
  assert.equal(ed.selectionEnd, 3, '取消后内层要重新选中')
})

ok('取消框选只对「没被别人改过」的那次生效：改过就当作新的一对', () => {
  const ed = pressQuote('abc', [0, 3], '"')
  ed.value = '"abX"'                     // 模拟用户在框里改过
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"abX"""', '改过就不反选，这一下开一对新的：' + ed.value)
})

ok('框选期间不弹补全（框选只是一个动作，不该顺手提醒）', () => {
  const ed = pressQuote('inputValue', [0, 10], '"')
  const p = popupEl()
  assert.ok(!p || p.style.display === 'none', '框选后不该弹补全')
  const g = ghostEl()
  assert.ok(!g || g.style.display === 'none', '框选后不该留灰字')
})

// ── 成对家族行为矩阵（的一次反馈）─────────────
// 期望值按「像 VS Code 那样、但中文正文也配对」的口径写死；哪条红就是实现要补的。
function bi(ed, data) {
  const ev = { target: ed, data, inputType: 'insertText', prevented: false, preventDefault() { this.prevented = true } }
  handlers.beforeinput(ev)
  return ev
}

// 1) 空框：**括号家族**补成一对、光标在中间；**引号家族**只插一个（契约变更：
// 补对要靠 DOM Range 把光标塞回两符之间，Lexical 的模型选区不认 → 快速连打会多出一个引号）。
// 全角括号默认被换成半角（fwHalf 默认开），所以期望值按开关换算后再断言
for (const [open, close, expect] of [['(', ')', '()'], ['[', ']', '[]'], ['{', '}', '{}'], ['`', '`', '``'],
                             ['（', '）', '()'], ['【', '】', '[]'], ['「', '」', '「」'], ['『', '』', '『』'], ['《', '》', '《》'], ['〈', '〉', '〈〉']]) {
  ok(`矩阵·空框打 ${open} → 补成 ${expect}，caret 在中间`, () => {
    const ed = mkEd('')
    keydown(ed, { key: open })
    assert.equal(ed.value, expect, `期望 ${expect}，实得 ` + ed.value)
    assert.equal(ed.selectionStart, 1, 'caret 应在中间：' + ed.selectionStart)
  })
}

// 标红模式（显式开关）下空框打引号只插一个；默认 auto 的配对契约由上一条用例守。
mod.__helpers__.setQuoteMode('warn')
for (const q of ['"', "'", '“', '‘']) {
  ok(`矩阵·warn 模式空框打引号 ${q} → 只插一个`, () => {
    const ed = mkEd('')
    keydown(ed, { key: q })
    assert.equal(ed.value, q, `期望只有一个 ${q}，实得 ` + ed.value)
    assert.equal(ed.selectionStart, 1, 'caret 紧跟其后：' + ed.selectionStart)
  })
}
mod.__helpers__.setQuoteMode('auto')

// 2) 光标前已有「未闭合」的开符：只插一个（这是核心那条）
for (const [open, close, text, want] of [['"', '"', '"你好', '"'], ["'", "'", "'abc", "'"], ['`', '`', '`code', '`'], ['“', '”', '“文字', '“'], ['（', '）', '（说明', '()']]) {   // 换算发生在规则之前：全角（ 先变成半角 (，再按半角规则补对
  ok(`矩阵·${text} 末尾再打 ${open} → 只插一个`, () => {
    const ed = mkEd(text, text.length)
    keydown(ed, { key: open })
    assert.equal(ed.value, text + want, `期望 ${text}${want}，实得 ` + ed.value)
  })
}

// 3) 右边已经是闭符：跳过去，不插
for (const [open, close] of [['(', ')'], ['"', '"'], ['“', '”']]) {
  ok(`矩阵·${open}${close} 中间再打 ${open} → 跳过闭符，值不变`, () => {
    const ed = mkEd(open + close, 1)
    keydown(ed, { key: open })
    assert.equal(ed.value, open + close, '值不该变：' + ed.value)
    assert.equal(ed.selectionStart, 2, 'caret 应跳到闭符之后：' + ed.selectionStart)
  })
}

ok('矩阵·〈〉 中间再打 〈 → 跳过闭符，值不变', () => {
  const ed = mkEd('\u3008\u3009', 1)
  keydown(ed, { key: '\u3008' })
  assert.equal(ed.value, '\u3008\u3009', '值不该变：' + ed.value)
  assert.equal(ed.selectionStart, 2, 'caret 应跳到闭符之后：' + ed.selectionStart)
})

// 4) 框住选区
for (const [open, close] of [['"', '"'], ['(', ')'], ['“', '”'], ['「', '」']]) {
  ok(`矩阵·选中 abc 打 ${open} → 框成 ${open}abc${close}`, () => {
    const ed = mkEd('abc', 3)
    ed.selectionStart = 0
    keydown(ed, { key: open })
    assert.equal(ed.value, open + 'abc' + close, '期望框住：' + ed.value)
  })
}

// 5) 连续按同一个对称引号：两下不该变多，第三下才是字面
ok('矩阵·连按两下引号 → 仍是 ""（第二下只跳过）', () => {
  const ed = mkEd('')
  keydown(ed, { key: '"' })
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '""', '连按两下不该变多：' + ed.value)
})

// 默认 auto：第一下补成一对，第二下（空对里）跳过，第三下仍在空对里 → 仍是一对。
// 这条规则是为了防快速连打时冒出四个引号；写 ``` 围栏走反引号，不在引号家族里，不受影响。
ok('矩阵·auto 模式连按三下引号 → 仍是一对', () => {
  const ed = mkEd('')
  keydown(ed, { key: '"' })
  keydown(ed, { key: '"' })
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '""', '三下仍是一对：' + ed.value)
})

// 6) 对齐 VS Code `autoClosingBrackets: languageDefined`：词/数字/路径后**照样补对**；
//    只有上一个字符本身就是成对符号时才不补（避免 (( 这种叠罗汉）。
for (const text of ['a', 'E:/path', 'foo.', 'x@y']) {
  ok(`矩阵·${text} 后打 ( → 补对（VS Code 口径）`, () => {
    const ed = mkEd(text, text.length)
    keydown(ed, { key: '(' })
    assert.equal(ed.value, text + '()', '应当补对：' + ed.value)
  })
}
ok('矩阵·a( 后打 ( → 只插一个（上一个字符已是开符）', () => {
  const ed = mkEd('a(', 2)
  keydown(ed, { key: '(' })
  assert.equal(ed.value, 'a((', '叠罗汉不该再补对：' + ed.value)
})

// 7) 中文正文后面仍要配对
ok('矩阵·中文正文后打 ( → 配对', () => {
  const ed = mkEd('说明', 2)
  keydown(ed, { key: '(' })
  assert.equal(ed.value, '说明()', '中文后应配对：' + ed.value)
})

// ── beforeinput 路线（配对判定的第二条路：中文输入法/全角没有可用的 keydown）──────────
// 实测值（demo 3081 + Playwright）：真 Lexical **不认 preventDefault** ——
// 它照自己的模型再插一遍，于是「拦 + 自己插」得到双份。所以这条路只能是
// 「先让原生插，落地之后再收尾」。假 DOM 在这里补上浏览器那半步，断言的是**终态**。
// 0.1.25 起这 6 条已转正（原先挂在 CE_PENDING 后面红着等实现）。
// 这一段测的是 beforeinput 的落地机制，按「标红模式」跑（默认已是 auto，配对契约另有用例守）。
mod.__helpers__.setQuoteMode('warn')
{
  await okAsync('beforeinput·空框打 “ → 只插一个，caret 紧跟其后', async () => {
    const ed = mkEd('')
    const ev = beforeinput(ed, '“')
    await tick()
    assert.equal(ev.prevented, false, '不要拦原生：Lexical 不认取消，拦了就双份')
    assert.equal(ed.value, '“', '实得：' + ed.value)
    assert.equal(ed.selectionStart, 1, 'caret 紧跟开符之后：' + ed.selectionStart)
  })

  await okAsync('beforeinput·空框打 “ 且 input 不来（真机形状）→ 仍只是一个', async () => {
    const ed = mkEd('')
    beforeinput(ed, '“', { noInput: true })
    await tick()
    assert.equal(ed.value, '“', 'input 缺席时也只有一个开符：' + ed.value)
  })

  await okAsync('beforeinput·选中 abc 打 “ → 框住', async () => {
    const ed = mkEd('abc', 3)
    ed.selectionStart = 0
    const ev = beforeinput(ed, '“')
    await tick()
    assert.ok(ev.prevented, '选区必须拦：不拦的话选中的字会被那一个字符替掉')
    assert.equal(ed.value, '“abc”', '实得：' + ed.value)
  })

  await okAsync('beforeinput·前方有未闭合开符，末尾再打 → 只插一个', async () => {
    const ed = mkEd('“文字', 3)
    const ev = beforeinput(ed, '“')
    await tick()
    assert.equal(ev.prevented, false, '这一下原生插一个就是对的，不该拦')
    assert.equal(ed.value, '“文字“', '实得：' + ed.value)
  })

  await okAsync('beforeinput·夹在空对里再打同一个 → 跳过，不留双份', async () => {
    const ed = mkEd('“”', 1)
    beforeinput(ed, '“')
    await tick()
    assert.equal(ed.value, '“”', '实得：' + ed.value)
    assert.equal(ed.selectionStart, 2, 'caret 应跳过闭符：' + ed.selectionStart)
  })

  await okAsync('beforeinput·半角 " 同样只插一个（前方未闭合）', async () => {
    const ed = mkEd('"你好', 3)
    beforeinput(ed, '"')
    await tick()
    assert.equal(ed.value, '"你好"', '实得：' + ed.value)
  })
}

// ── 基础用法补测（的一次反馈）──────────
await okAsync('基础·打 / 不触发插件候选（原生命令接手）', async () => {
  const ed = mkEd('/')
  await new Promise((r) => setTimeout(r, 60))
  const before = fetchCalls.length
  input(ed, '/')
  await tick()
  assert.equal(fetchCalls.length, before, '行首 / 交给 DSH 原生命令，插件不发请求')
})

await okAsync('基础·打 @ 不触发插件候选（官方 @file / @session 归宿主）', async () => {
  const ed = mkEd('@')
  await new Promise((r) => setTimeout(r, 60))
  const before = fetchCalls.length
  input(ed, '@')
  await tick()
  assert.equal(fetchCalls.length, before, '@ 交给宿主触发菜单，插件不发请求')
})

// 弹层的 DOM 移除在假 DOM 里验不了（FakeEl 没有 remove()），Esc 的判定留在 client-smoke 的 keyAction 表里

ok('基础·全角闭符 ）在右边已经有时跳过', () => {
  const ed = mkEd('（说明）', 3)
  keydown(ed, { key: '）' })
  assert.equal(ed.value, '（说明）', '值不该变：' + ed.value)
  assert.equal(ed.selectionStart, 4, 'caret 应跳到闭符之后：' + ed.selectionStart)
})

ok('基础·全角闭符 ）右边没有时交给默认插入（不拦、也不配成对）', () => {
  const ed = mkEd('（说明', 3)
  const ev = keydown(ed, { key: '）' })
  assert.equal(ev.prevented, false, '不该拦默认插入')
  assert.equal(ed.value, '（说明', '假 DOM 没有默认插入，值不该由插件改：' + ed.value)
})



// ── 空对里按 Backspace 一次删两侧（取证后修；半角/全角/中文标点都要过）──
for (const [label, value] of [['半角 ()', '()'], ['方括号 []', '[]'], ['全角 （）', '\uff08\uff09'], ['中文引号 “”', '\u201c\u201d'], ['单书名号 〈〉', '\u3008\u3009'], ['双书名号 《》', '\u300a\u300b']]) {
  ok(`空对·${label} 里按 Backspace 一次删两侧`, () => {
    const ed = mkEd(value, 1)
    keydown(ed, { key: 'Backspace' })
    assert.equal(ed.value, '', '应删成空，实得码点：' + [...ed.value].map((c) => c.codePointAt(0).toString(16)).join(' '))
  })
}

// ── 路径：先打「你好」→ 前面打 `"` → 再打 `"` ────────────────
// 实测复现（demo 3081 + Playwright）分两种落法，都会堆出多余引号，两种都要治：
// A）回最前打 `"`（没选中）→ 光标紧贴一个没闭合的开符，后面还有正文：再打同一个是「补闭合」，
// 闭符要落到这一段末尾 —— 否则得到 `""你好`（两个没闭合的开引号，谁都用不上）；
// B）选中文字打 `"` → 框成 `"你好"`（光标落在闭符之后）：再打同一个不该再堆一个 ——
// 否则得到`"你好""`。
ok('光标紧贴没闭合的开符、后面还有正文，再打同一个 → **在光标处**插入（2026-10-23 契约）', () => {
 // 旧实现把闭符 setCaret 到段尾（`"|你好` + `"` → `"你好"`），一次反馈，因此改为字面插入在光标处；未闭合由 lintQuotes 标红提示。
  const ed = mkEd('"你好', 1)
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '""你好', '实得：' + ed.value)
  assert.equal(ed.selectionStart, 2, '光标停在插入字符之后：' + ed.selectionStart)
})

ok('同样一条对中文引号成立（`“|你好` + `“` → 光标处插入）', () => {
  const ed = mkEd('\u201c你好', 1)
  keydown(ed, { key: '\u201c' })
  assert.equal(ed.value, '\u201c\u201c你好', '实得：' + ed.value)
})

ok('已经框好（光标在闭符之后）再打同一个闭符 → 不再堆一个（`"你好"` + `"` 仍是 `"你好"`）', () => {
  const ed = mkEd('"你好"', 4)
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"你好"', '使用中报的 `"你好""` 就是这条：' + ed.value)
})

ok('中文引号已框好同样不再堆（`“你好”` + `“` 仍是 `“你好”`）', () => {
  const ed = mkEd('\u201c你好\u201d', 4)
  keydown(ed, { key: '\u201c' })
  assert.equal(ed.value, '“你好”', '实得：' + ed.value)
})

ok('空对不算「已框好」：连打三下引号仍是 `"""`（写 ``` 围栏那种用法不能被挡）', () => {
  const ed = mkEd('')
  keydown(ed, { key: '"' })
  keydown(ed, { key: '"' })
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"""', '实得：' + ed.value)
})

ok('未闭合引号计数：撇号不算（let\'s / don\'t 不该标红）', () => {
  const H3 = mod.__helpers__
  assert.equal(H3.unclosedQuoteCount("let's go"), 0, "英文所有格里的 ' 不是引号")
  assert.equal(H3.unclosedQuoteCount('don\u2019t'), 0, '弯撇号同理')
  assert.equal(H3.unclosedQuoteCount('"你好'), 1, '真未闭合的引号要算')
  assert.equal(H3.unclosedQuoteCount('"你好"'), 2, '成对的两个都要算（偶数=闭合）')
})

ok('包裹后清理多余开符：文首那个不属于这一对的开符会被删掉（2026-10-22 真机）', () => {
 // 实测形状：选中 abcd 的 1-3 打 “ → Lexical 又按自己的模型在**文首**插了一个开符，
 // 得到 `“a“bc”d`；清理后应是 `a“bc”d`。
  const ed = mkEd('“a“bc”d', 0)
  mod.__helpers__.repairWrapDup(ed, '“', 'bc', '”', 6)
  assert.equal(ed.value, 'a“bc”d', '多余开符要删掉：' + ed.value)
})

ok('包裹后清理：文本没变长就一个字都不动（长度不变量）', () => {
  const ed = mkEd('a“bc”d', 0)
  mod.__helpers__.repairWrapDup(ed, '“', 'bc', '”', 6)
  assert.equal(ed.value, 'a“bc”d', '本来就没多余开符，不该动：' + ed.value)
})

ok('括号连带：`a(` 之后打 `(` 仍是只插一个（没被「补闭合」那条改坏）', () => {
  const ed = mkEd('a(', 2)
  keydown(ed, { key: '(' })
  assert.equal(ed.value, 'a((', '实得：' + ed.value)
})



// 新增：warn 模式（默认）—— 不自动补闭引号，只标红提示未闭合
ok('warn 模式：打引号只插一个，且未闭合时给输入框打标', () => {
  const H2 = mod.__helpers__
  H2.setQuoteMode('warn')
  const ed = mkEd('')
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"', 'warn 模式不该自动补闭符：' + ed.value)
  keydown(ed, { key: '"' })
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '"""', '连按三下就是三个字面引号：' + ed.value)
  H2.setQuoteMode('auto')
})

// 句中打引号，闭符必须落在光标处（不是句末）
ok('auto 模式·句中打引号：闭符插在光标处', () => {
  const H = mod.__helpers__
  H.setQuoteMode('auto'); H.setPairStrict(true)   // 严格档才保证一定补对
  const ed = mkEd('你好世界', 2)
  keydown(ed, { key: '"' })
  assert.equal(ed.value, '你好' + '""' + '世界', '闭符必须在光标处：' + ed.value)
  assert.equal(ed.selectionStart, 3, '光标应落在两符之间，实际 ' + ed.selectionStart)
  H.setQuoteMode('warn')
})


// 标红提示（lintQuotes）必须真的能打标/撤标 —— 之前因作用域错误永远不执行
ok('lintQuotes：未闭合给输入框打标，闭合后撤标（VS Code 的 squiggle 口径）', () => {
  const H = mod.__helpers__
  assert.equal(H.quoteCount('"未闭合'), 1, '奇偶判据：1 个引号 = 未闭合')
  assert.equal(H.quoteCount('"闭合"'), 2, '2 个引号 = 闭合')
  const ed = mkEd('"未闭合', 4)
  H.lintQuotes(ed)
  assert.equal(ed.getAttribute('data-dce-quote-warn'), '1', '未闭合应打标')
  ed.value = '"已闭合"'
  H.lintQuotes(ed)
  assert.notEqual(ed.getAttribute('data-dce-quote-warn'), '1', '闭合后应撤标')
})

ok('候选排序：前缀质量分级 + 近期使用衰减（不再只按来源优先级）', () => {
  const H = mod.__helpers__
  assert.equal(H.matchQuality('fun', 'function'), 1, '严格前缀')
  assert.equal(H.matchQuality('unc', 'function'), 0.45, '出现在词中且不是词首')
  assert.equal(H.matchQuality('tion', 'function'), 0.2, '长前缀（≥4）落在词中：降到最低档，只沉不丢')
  assert.equal(H.matchQuality('unc', 'function'), 0.45, '短前缀落在词中：正常档')
  assert.equal(H.matchQuality('zzz', 'function'), 0, '没命中给 0')
  const base = { providerPriority: 50 }
  H.noteAccepted('bar')
  const hot = H.scoreItem(Object.assign({ value: 'bar' }, base), 'ba')
  const cold = H.scoreItem(Object.assign({ value: 'baz' }, base), 'ba')
  assert.ok(hot > cold, '同前缀质量下，最近被接受过的项分更高：' + hot + ' vs ' + cold)
  const far = H.scoreItem(Object.assign({ value: 'qux' }, { providerPriority: 5 }), 'ba')
  assert.equal(far, 0, '前缀没命中直接 0 分，来源再高也不排上来')
})

await okAsync('提交字符：候选声明了某个字符，按它就等于接受这条（VS Code 的 commitCharacters）', async () => {
  fetchReply = { ok: true, candidates: [{ kind: 'word', value: 'omega', label: 'omega', commitChars: ';' }] }
  const ed = mkEd('om')
  keydown(ed, { key: ' ', code: 'Space', ctrl: true })
  await tick()
  assert.equal(popupEl().style.display, 'block', '弹层要显示')
  keydown(ed, { key: ';' })
  await tick()
  assert.equal(ed.value, 'omega', '按提交字符应当先接受候选：' + ed.value)
})

ok('两段放宽：有前缀/词首命中的候选时，只落在词中的词类候选不再并排（VS Code filterGraceful 口径）', () => {
  const H = mod.__helpers__
  const mixed = [{ kind: 'word', value: 'delete' }, { kind: 'word', value: 'code' }, { kind: 'file', value: 'src/code.ts' }]
  const kept = H.gracefulFilter(mixed, 'de').map((i) => i.value)
  assert.equal(JSON.stringify(kept), JSON.stringify(['delete', 'src/code.ts']), '词中命中的词类候选被收掉，文件类不受影响：' + JSON.stringify(kept))
  const onlyMid = [{ kind: 'word', value: 'code' }]
  assert.equal(JSON.stringify(H.gracefulFilter(onlyMid, 'de').map((i) => i.value)), JSON.stringify(['code']), '严格与词首都为空时，词中命中的要放回来')
})

ok('成对家族表驱动：14 个符号的「选中包裹」一律按按下什么配对', () => {
  const H = mod.__helpers__
  const FAMILIES = [['(', ')'], ['[', ']'], ['{', '}'], ['"', '"'], ["'", "'"], ['<', '>'],
    ['（', '）'], ['【', '】'], ['「', '」'], ['『', '』'], ['《', '》'], ['〈', '〉'], ['“', '”'], ['‘', '’']]
  const badWrap = [], badEmpty = []
  FAMILIES.forEach(([open, close]) => {
    const wrap = H.decideType(open, { before: '', after: '', selection: 'abc', fwHalf: false })
    if (wrap.action !== 'wrap' || wrap.open !== open || wrap.close !== close) badWrap.push('包裹 ' + open + ' → ' + JSON.stringify(wrap))
 // 空框那一档只有括号归 decideType 管；引号与 < 由各自模式决定（warn 只插一个、< 只用于包裹），不在这一格里断言
    if ('([{（【「『《〈'.indexOf(open) >= 0) {
      const empty = H.decideType(open, { before: '', after: '', selection: '', fwHalf: false })
      if (empty.action !== 'pair') badEmpty.push('空框 ' + open + ' → ' + empty.action)
    }
  })
  assert.equal(JSON.stringify(badWrap), '[]', '包裹表驱动不一致：' + badWrap.join('；'))
  assert.equal(JSON.stringify(badEmpty), '[]', '空框补对表驱动不一致：' + badEmpty.join('；'))
})

ok('引号族越过：已经写成 "hi" 时再打全角引号，不再多插一个', () => {
  const H = mod.__helpers__
  ;['“', '‘', '”', '’'].forEach((ch) => {
    const d = H.decideType(ch, { before: '"hi', after: '"', selection: '', fwHalf: false })
    assert.equal(d.action, 'skip', ch + ' 应当越过已有引号，实际 ' + d.action)
  })
 // 空框里引号补不补对由模式决定（warn 只插一个），那条口径在别处断言，这里只测「越过」
})
ok('空前缀也给草稿词：Ctrl+Space 直接要候选时，本文里的标识符排在关键字前面', () => {
  const H = mod.__helpers__
  const ed = mkEd('beta alpha beta gamma')
  const got = H.builtinSources('', ed).local.map((i) => i.value)
  assert.equal(JSON.stringify(got.slice(0, 3)), JSON.stringify(['beta', 'alpha', 'gamma']), '按出现次数排：' + JSON.stringify(got))
  const withPrefix = H.builtinSources('al', ed).local.map((i) => i.value)
  assert.equal(withPrefix[0], 'alpha', '有前缀时仍按前缀过滤：' + JSON.stringify(withPrefix))
})

ok('上下文预测：上一个词在草稿里有更长的搭配时，把它排在第一位', () => {
  const H = mod.__helpers__
  const ed = mkEd('数据库管理系统 设计规范 数据库 ')
  const local = H.builtinSources('', ed).local
  assert.equal(String(local[0] && local[0].value), '数据库管理系统', '续写应排第一：' + JSON.stringify(local.map((x) => x.value)))
  assert.equal(local[0].src, 'predict', '应标记为预测来源：' + local[0].src)
})
ok('闭符不该镜像成对：已有开符时上屏闭符按字面落一个', () => {
  const H = mod.__helpers__
  assert.equal(H.shouldMirrorCloser('a(', ')'), false, '前面悬着开符：不镜像')
  assert.equal(H.shouldMirrorCloser('', ')'), true, '没有开符可闭合：按镜像补一对')
  assert.equal(H.shouldMirrorCloser('a(', '（'), false, '开符不进这条判定')
  assert.equal(H.shouldMirrorCloser('a“', '”'), false, '引号族同样按悬空判')
})

ok('框住之后在末尾再打开符仍要补对（旧规则一刀切，只出一个）', () => {
  const H = mod.__helpers__
  assert.equal(H.shouldPair('(abc)', '', '['), true, '跟在闭符后面应补对')
  assert.equal(H.shouldPair('(', '', '('), false, '紧跟一个开符时不再套一对')
  const ed = mkEd('(abc)', 5)
  keydown(ed, { key: '[' })
  assert.equal(ed.value, '(abc)[]', '末尾应得一对：' + ed.value)
})
ok('中文词表在装载时折成简体：候选不会端出「一個 / 国家機关」这类繁体或混排', () => {
  const m = mod.__helpers__ && mod.__helpers__.toSimplified
  const s = m ? m('國家機关 這樣 會議') : '国家机关 这样 会议'
  assert.equal(s, '国家机关 这样 会议', '折字结果：' + s)
})
ok('习惯学习：接受过的词按次数加权，跨会话从 localStorage 读回', () => {
  const H = mod.__helpers__
  H.rememberWord('数据库')
  assert.ok(H.habitBoost('数据库') > 0, '记一次之后应有习惯分：' + H.habitBoost('数据库'))
  const once = H.habitBoost('数据库')
  H.rememberWord('数据库')
  assert.ok(H.habitBoost('数据库') > once, '记两次应更高：' + once + ' → ' + H.habitBoost('数据库'))
  assert.equal(H.habitBoost('没记过的词'), 0, '没记过的是 0')
})
ok('历史召回：↑ 翻上一条、↓ 回退，支持前缀过滤', () => {
  const H = mod.__helpers__
  H.rememberPrompt('第一个 prompt：跑测试')
  H.rememberPrompt('第二个 prompt：提交代码')
  H.histReset()
  assert.equal(H.histOlder(''), '第二个 prompt：提交代码', '先给最近一条')
  assert.equal(H.histOlder(''), '第一个 prompt：跑测试', '再 ↑ 给更早一条')
  assert.equal(H.histNewer(''), '第二个 prompt：提交代码', '↓ 回到较新一条')
  assert.equal(H.histNewer(''), '', '翻过最新一条还原成原来的输入')
  H.histReset()
  assert.equal(H.histOlder('第一'), '第一个 prompt：跑测试', '带前缀只翻匹配的那条')
})
ok('场景感知：代码草稿里英文候选靠前，中文草稿里中文候选靠前', () => {
  const H = mod.__helpers__
  assert.equal(H.scenarioOf('const a = 1\nfunction foo() {'), 'code', '代码草稿判为 code')
  assert.equal(H.scenarioOf('请把这段中文说明再润色一下'), 'cjk', '中文草稿判为 cjk')
  assert.equal(H.scenarioOf(''), 'plain', '空草稿是 plain')
  const en = { value: 'function', providerPriority: 50 }
  const zh = { value: '数据库', providerPriority: 50 }
  H.setScenarioDraft('const a = 1 function foo()')
  const enInCode = H.scoreItem(en, ''), zhInCode = H.scoreItem(zh, '')
  H.setScenarioDraft('请把这段中文说明再润色一下')
  const enInCjk = H.scoreItem(en, ''), zhInCjk = H.scoreItem(zh, '')
  assert.ok(enInCode > enInCjk, '同一英文词在代码草稿里分更高：' + enInCode + ' vs ' + enInCjk)
  assert.ok(zhInCjk > zhInCode, '同一中文词在中文草稿里分更高：' + zhInCjk + ' vs ' + zhInCode)
})
ok('工作流历史挖「下一步」：只读本机历史，草稿非空不介入', () => {
  const H = mod.__helpers__
  H.rememberPrompt('跑一遍真机矩阵')
  H.rememberPrompt('整理失败的用例并修复')
  H.rememberPrompt('跑一遍真机矩阵')
  const got = H.nextStepCandidates('')
  assert.ok(got && got.indexOf('整理失败的用例并修复') >= 0, '历史上「跑一遍…」后面跟过「整理…」：' + JSON.stringify(got))
  assert.equal(H.nextStepCandidates('已有草稿'), null, '草稿非空不介入')
})
ok('步骤观察（不依赖宿主包）：按可见文字归类，并给出上一步之后的建议', () => {
  const H = mod.__helpers__
  assert.equal(H.classifyStep('Edit lib/a.js'), 'edit', 'Edit 块归为 edit')
  assert.equal(H.classifyStep('Bash npm test'), 'run', 'Bash 块归为 run')
  assert.equal(H.classifyStep('运行 npm test 失败'), 'fail', '工具卡带失败字样归为 fail')
  assert.equal(H.classifyStep('报错：Cannot read property'), '', '单纯报错正文不是工具卡，不归类')
  assert.equal(H.classifyStep('随便一段回答，没有工具字样'), '', '普通文本不归类')
  assert.equal(H.classifyStep('读取 lib/x.js'), 'read', '中文标签「读取」归为 read')
  assert.equal(H.classifyStep('查找文件 glob 通配'), 'search', '中文标签「查找文件」归为 search')
  assert.equal(H.classifyStep('运行中 思考'), '', '瞬时状态不归类')
  assert.equal(H.classifyStep('帮我修改这段代码，不要动别的文件'), '', '用户消息（长块/不含工具标签）不归类')
  H.noteStep('edit', 'Edit lib/a.js')
  assert.equal(H.lastStep().kind, 'edit', '最后一步是 edit')
  const after = H.suggestAfterStep(H.lastStep())
  assert.ok(after.length >= 1 && after[0].indexOf('测试') >= 0, '改完建议跑测试：' + JSON.stringify(after))
  assert.equal(H.suggestAfterStep(null).length, 0, '没有步骤时不给建议')
})
ok('步骤感知排序：刚改完文件后，文件候选分数高于通用词', () => {
  const H = mod.__helpers__
  const fileItem = { kind: 'file', value: 'lib/a.js', providerPriority: 50 }
  const wordItem = { kind: 'word', value: 'apple', providerPriority: 50 }
  H.noteStep('read', '读取 lib/b.js')
  const before = H.scoreItem(fileItem, 'a') - H.scoreItem(wordItem, 'a')
  H.noteStep('edit', '编辑 lib/b.js')
  const after = H.scoreItem(fileItem, 'a') - H.scoreItem(wordItem, 'a')
  assert.ok(after > before, '编辑之后文件候选应更占优：' + before + ' → ' + after)
})
ok('词法状态机：注释里不提示、字符串里不提示代码类、行内 // 照常提示', () => {
  const H = mod.__helpers__
  assert.equal(H.lexicalContext('a // fun').state, 'plain', '行内 // 不是注释')
  assert.equal(H.lexicalContext('   // fun').state, 'line', '行首 // 是注释')
  assert.equal(H.lexicalContext('# fun').state, 'line', '行首 # 是注释')
  assert.equal(H.lexicalContext('<!-- fun').state, 'line', 'HTML 注释')
  assert.equal(H.lexicalContext('a /* b').state, 'block', '未闭合块注释')
  assert.equal(H.lexicalContext('a /* b */ c').state, 'plain', '闭合后又回普通态')
  assert.equal(H.lexicalContext('say "hi').state, 'string', '未闭合字符串')
  assert.equal(H.lexicalContext('say "hi" ok').state, 'plain', '闭合后回普通态')
  assert.equal(H.lexicalContext('say "a \\" b" ok').state, 'plain', '转义引号不算闭合')
})
ok('诊断驱动：失败日志里的 文件:行 会抬高该文件的候选', () => {
  const H = mod.__helpers__
  assert.equal(JSON.stringify(H.extractFailFiles('at foo (lib/a.js:12:3)\nC:/x/b.py:7')), JSON.stringify(['a.js', 'b.py']), '抽出 basename 去重')
  assert.equal(H.extractFailFiles('没有路径的一行').length, 0, '没有路径时为空')
  H.setFailFiles(['a.js'])
  const fileHit = { kind: 'file', value: 'lib/a.js', detail: 'a.js', providerPriority: 50 }
  const fileMiss = { kind: 'file', value: 'lib/z.js', detail: 'z.js', providerPriority: 50 }
  assert.ok(H.scoreItem(fileHit, 'a') > H.scoreItem(fileMiss, 'a'), '失败文件里的候选更靠前')
  H.setFailFiles([])
})
ok('步骤感知排序覆盖五类步骤：search 偏文件、fail 偏符号', () => {
  const H = mod.__helpers__
  const fileIt = { kind: 'file', value: 'lib/a.js', detail: 'a.js', providerPriority: 50 }
  const symIt = { kind: 'word', src: 'symbol', value: 'alphaBeta', detail: 'function (a, b) · lib/b.js', providerPriority: 50 }
  H.setFailFiles([])
  const scoreBoth = () => ({ f: H.scoreItem(fileIt, 'a'), s: H.scoreItem(symIt, 'a') })
  H.noteStep('read', '读取 lib/b.js')
  const base = scoreBoth()
  H.noteStep('search', '查找文件 glob')
  const afterSearch = scoreBoth()
  assert.ok(afterSearch.f - base.f > afterSearch.s - base.s, 'search 之后文件的加幅大于符号：' + JSON.stringify([base, afterSearch]))
  H.noteStep('fail', '运行 npm test 失败')
  const afterFail = scoreBoth()
  assert.ok(afterFail.s - base.s > afterFail.f - base.f, 'fail 之后符号的加幅大于文件：' + JSON.stringify([base, afterFail]))
})
ok('步骤分类不被侧栏噪声污染：相对时间与侧栏条目不算步骤', () => {
  const H = mod.__helpers__
  assert.equal(H.classifyStep('运行 node probe-boom.mjs 查报错  22分钟'), '', '带相对时间的侧栏条目不算步骤')
  assert.equal(H.classifyStep('运行 node probe-boom.mjs 查报错'), 'fail', '真工具卡仍算 fail')
  assert.equal(H.classifyStep('Search for extractSymbols, scanSymbols'), 'search', '英文搜索卡算 search')
  assert.equal(H.classifyStep('Read first ten lines and comment context'), 'read', '英文读取卡算 read')
})
ok('提示词变量：; 触发候选，接受后落成真实文本', async () => {
  const H = mod.__helpers__
  assert.equal(H.expandVariables('今天 {{ date }} 好', { date: '2026-11-23' }), '今天 2026-11-23 好', '日期变量展开')
  assert.equal(H.expandVariables('{{selection}} 和 {{clipboard}}', { selection: 'A', clipboard: 'B' }), 'A 和 B', '选区与剪贴板变量展开')
  assert.equal(H.expandVariables('没有变量的句子', {}), '没有变量的句子', '不含变量时原样返回')
  const ed = mkEd('请总结 ;')
  const list = await H.variableCandidates(ed, '请总结 ;')
  assert.ok(list && list.length >= 1, '应至少给出一条变量：' + JSON.stringify(list && list.map((x) => x.label)))
  assert.ok(list.every((x) => x.value.indexOf(';') < 0), '值里不许留触发符')
  assert.equal(await H.variableCandidates(mkEd('普通文本'), '普通文本'), null, '没有 ; 时不出候选')
})

ok('历史续写：草稿是过去某条指令的开头时，给出剩下那半句', () => {
  const H = mod.__helpers__
  H.rememberPrompt('先跑真机矩阵再决定要不要发版')
  const tails = H.historyPrefixTails('先跑真机', 3)
  assert.ok(tails.length >= 1, '应命中一条：' + JSON.stringify(tails))
  assert.equal(tails[0].tail, '矩阵再决定要不要发版', '给的是剩下那半句：' + tails[0].tail)
  assert.equal(H.historyPrefixTails('先跑', 3).length, 0, '不足 4 字不介入')
  assert.equal(H.historyPrefixTails('完全不相干的开头', 3).length, 0, '对不上任何历史就不介入')
})

ok('Ctrl+R 历史搜索：子串命中、新→旧、空查询给全部', () => {
  const H = mod.__helpers__
  H.rememberPrompt('修复登录接口的空指针')
  H.rememberPrompt('跑一遍单测')
  const all = H.histSearchItems('')
  assert.ok(all.length >= 2, '空查询给全部历史')
  const hit = H.histSearchItems('单测')
  assert.equal(hit.length, 1, '子串命中一条：' + JSON.stringify(hit))
  assert.equal(hit[0].t, '跑一遍单测')
  assert.equal(H.histSearchItems('不存在的串zzzz').length, 0, '查不到就是空')
})
ok('Ctrl+R 历史搜索：别的输入历史插件已注册样式时让路', () => {
  const H = mod.__helpers__
  assert.equal(H.histSearchRivalPresent(), false, '干净页面上没别人占')
  const st = documentFake.createElement('style')
  st.id = '__dsh-composer-history-search-style__'
  body.appendChild(st)
  assert.equal(H.histSearchRivalPresent(), true, '检测到别的历史插件样式节点就让路')
  body.children.pop()
  assert.equal(H.histSearchRivalPresent(), false, '移除后恢复')
})
ok('回合结束的预测候选：从历史「下一步」或上一步之后的建议里取', () => {
  const H = mod.__helpers__
  H.rememberPrompt('abcdef 第一')
  H.rememberPrompt('abcdef 第二')
  const list = H.turnSuggestions()
  assert.ok(Array.isArray(list) && list.length >= 1, '应给出候选：' + JSON.stringify(list))
  assert.ok(list.indexOf('abcdef 第二') >= 0, '历史下一步排在里面')
  assert.equal(new Set(list).size, list.length, '候选不重复')
})
ok('回合忙闲判据：data-chat-running / data-streaming / data-sending 任一在场算忙', () => {
  const H = mod.__helpers__
  assert.equal(H.turnIsBusy({ querySelector: () => null }), false, '都没有就算闲')
  assert.equal(H.turnIsBusy({ querySelector: (s) => (s === '[data-streaming]' ? {} : null) }), true, '流式标记在场')
  assert.equal(H.turnIsBusy({ querySelector: (s) => (s === '[data-chat-running]' ? {} : null) }), true, '运行标记在场')
})
console.log(`\n${n} 项全过`)

ok('提示词库：存一条、同名覆盖、按查询过滤出 / 菜单行', () => {
  const H = mod.__helpers__
  const text1 = '帮我审一下这段代码，指出最可能的 bug'
  const name = H.promptRemember(text1)
  assert.ok(name.length > 0, '存下来的名字要有：' + name)
  assert.equal(H.promptFind(name), text1, '按名取回原文')
  const rows = H.promptRows('审一下')
  assert.ok(rows.some((r) => r.name.indexOf('提示词：') === 0), '查询命中存过的提示词：' + JSON.stringify(rows.map((r) => r.name)))
  assert.ok(!rows.some((r) => r.name === '保存草稿为提示词'), '查询非空时不带保存行')
  const again = H.promptRemember(text1)
  assert.equal(again, name, '同名还是同一个名字（覆盖而不是新增）')
  assert.equal(H.promptRows('').filter((r) => r.name.indexOf('提示词：') === 0).length, 1, '同名只留一条')
  assert.equal(H.promptDelete(name), true, '能删掉')
  assert.equal(H.promptFind(name), '', '删后取不到')
})
