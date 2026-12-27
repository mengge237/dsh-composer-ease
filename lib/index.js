// dsh-composer-ease 服务端：给浏览器侧补全供数据（只读路由，不发消息、不写文件）。
// GET /dsh-composer-ease/config.json → 键位/配对表 + 词表规模与出处
// GET /dsh-composer-ease/words?prefix=&lang= → 候选：语言词表 + 工作区文件 + 模型名 + 片段
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { scanSymbols } from './symbols.js'
import { LANG_WORDS, HTML_ATTRS, LANG_ALIASES, WORD_STATS, COMMON_WORDS } from './words.js'
import { fuzzyScore } from './fuzzy.js'
import { CJK_LEXICON, lexiconMatches, isCompleteWord, CJK_MAX_LEN } from './cjk-lexicon.js'
import { enMatches, isCompleteEnWord, EN_COMMON } from './en-lexicon.js'
import { DOMAIN_WORDS } from './domain-words.js'

const name = 'dsh-composer-ease'
const inject = ['webServer']

/** 数据来源与出处（只借数据，不搬代码）。 */
const SOURCES = [
  { what: 'JS / Python / Java 关键字', repo: 'https://github.com/microsoft/monaco-editor', license: 'MIT', commit: 'f54d769', path: 'src/languages/definitions/<lang>/<lang>.ts' },
  { what: 'HTML 标签与全局属性', repo: 'https://github.com/codemirror/lang-html', license: 'MIT', commit: '06eec80', path: 'src/complete.ts' },
  { what: 'CSS 伪类与 at 规则表', repo: 'https://github.com/codemirror/lang-css', license: 'MIT', commit: '7b7835b', path: 'src/complete.ts' },
  { what: 'CSS 属性名', repo: 'https://github.com/mdn/browser-compat-data', license: 'CC0-1.0', commit: '0416078', path: 'css/properties/*.json' },
 // 中英词表本仓自带；中文上游见 cjk 那行。
  { what: '中文常用词表（2-4 字，按频次前 30000）', repo: 'https://github.com/mengge237/dsh-composer-ease', license: 'MIT', commit: '02e67e6', path: 'lib/cjk-lexicon.js（上游 fxsjy/jieba extra_dict/dict.txt.big，MIT）' },
  { what: '英文词表（T2：30k，语料频次排序）', repo: 'https://github.com/words/an-array-of-english-words', license: 'MIT', commit: 'v2.0.0', path: 'lib/en-lexicon.js（生成：tools/gen-lexicon.mjs）' },
  { what: '本机领域词（T3：文档高频、词表没有的）', repo: 'https://github.com/mengge237/dsh-composer-ease', license: 'MIT', commit: 'e00dda0', path: 'lib/domain-words.js' },
]

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')

/** 自动配对表（交互设计参照 VS Code，未复制源码）+ 全角/中文成对符。 */
const PAIRS = { '(': ')', '[': ']', '{': '}', '`': '`', '"': '"', "'": "'",
                '（': '）', '【': '】', '「': '」', '《': '》', '“': '”', '‘': '’' }

/** 常用代码片段（kind:'snippet'，整段插入）；支持 ${n:默认值} 占位符。 */
const SNIPPETS = [
 // 片段一律单行（多行粘贴在 Lexical 上不可靠）。
  { label: 'function', value: 'function ${1:name}(${2:args}) {}' },
  { label: 'arrow', value: 'const ${1:fn} = (${2:x}) => ${3:body}' },
  { label: 'if', value: 'if (${1:cond}) {}' },
  { label: 'for', value: 'for (let ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {}' },
  { label: 'try/catch', value: 'try {} catch (${1:err}) {}' },
  { label: 'log', value: 'console.log(${1:value})' },
]

function readJsonOrNull(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return null }
}

/** 工作区根：workspace.json 的 tables.workspaces，按 updatedAt 倒序取前 3 个（第一个是当前）。 */
function workspaceRoots() {
  const st = readJsonOrNull(path.join(DSH_HOME, 'storages', 'workspace.json'))
  const tab = st && st.tables && st.tables.workspaces
  const list = tab ? Object.values(tab) : (st && Array.isArray(st.workspaces) ? st.workspaces : [])
  const withTime = []
  for (const w of list) {
    const p = w && w.path
    if (!p) continue
    let ok = false
    try { ok = fs.statSync(p).isDirectory() } catch {}
    if (!ok) continue
    const t = Date.parse((w && w.updatedAt) || (w && w.createdAt) || '') || 0
    withTime.push({ p, t })
  }
  withTime.sort((a, b) => b.t - a.t)
  return withTime.slice(0, 3).map((x) => x.p)
}

/* 不进候选的目录：构建产物、临时/中间态目录。 */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', '__pycache__', '.next',
  '.venv', 'venv', '.idea', '.参考实现', '临时目录', '临时目录', 'coverage', 'out', 'vendor', '.cache',
  '.turbo', 'backups', 'backups-live', 'storages', 'sessions', '.dsh-build', '.sidebar-upstream',
 // 别人的仓副本（ref_repo/third_party/external/_upstream）跳过
  'ref_repo', 'third_party', 'external', '_upstream'])

/* 「常用作上下文」评分：README/CHANGELOG/AGENTS 这类分高。 */
const TOP_NAMES = /^(readme|changelog|agents|claude|contributing|package)\.md$/i
/* 他人仓副本里的 README 扣分。 */
const VENDORED = /(^|\/)(ref_repo|third_party|external|_upstream|vendor)\//i
 // 判据是路径：harness 安装目录、插件目录、依赖目录一律压低
const HARNESS_DIR = /(deepseek[-_]harness|dsh-(fixes|kit|shim|020rc2|017)|node_modules|(^|\/)plugins\/)/i
function contextScore(rel, depth, bonus) {
  const base = rel.slice(rel.lastIndexOf('/') + 1)
  let s = 0
  if (TOP_NAMES.test(base) && depth === 0) s = 1000
  else if (TOP_NAMES.test(base)) s = 700
  else if (rel.endsWith('.md') && depth === 0) s = 500
  else if (rel.startsWith('docs/') && rel.endsWith('.md')) s = 400
  else if (rel.endsWith('.md')) s = 300
  if (VENDORED.test(rel)) s -= 500
  if (HARNESS_DIR.test(rel)) s -= 2000      // 压到 0 以下：只有词候选全部落空时它才可能进池
  return s + (bonus || 0)
}

/** 目录内相对路径清单：深度 ≤ maxDepth，按 contextScore 降序、同分按 mtime。 */
function collectFiles(root, maxDepth, cap, bonus) {
  const items = []
  const walk = (dir, rel, depth) => {
    if (depth > maxDepth) return
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.name.startsWith('.') && depth > 0) continue
      const childRel = rel ? rel + '/' + e.name : e.name
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), childRel, depth + 1)
        continue
      }
      let mtime = 0
      try { mtime = fs.statSync(path.join(dir, e.name)).mtimeMs } catch {}
      items.push({ rel: childRel, score: contextScore(childRel, depth, bonus), mtime })
    }
  }
  walk(root, '', 0)
  items.sort((a, b) => (b.score - a.score) || (b.mtime - a.mtime) || (a.rel < b.rel ? -1 : 1))
  const out = []
  for (const it of items) {
    if (out.length >= cap) break
    out.push({ rel: it.rel, ctx: it.score })
  }
  return out
}

/** 从 settings.yaml 取模型 id（`- id:` 行）。 */
function parseModelIds(text) {
  const out = []
  for (const m of String(text || '').matchAll(/^ {8,}- id:\s*([A-Za-z0-9._:/-]+)/gm)) {
    if (out.indexOf(m[1]) < 0) out.push(m[1])
  }
  return out
}

function modelIdsAllProfiles() {
  const ids = []
  for (const p of [path.join(DSH_HOME, 'settings.yaml'),
                   path.join(DSH_HOME, 'profiles', 'web', 'cordis.patch.yml'),
                   path.join(DSH_HOME, 'profiles', 'desktop', 'cordis.patch.yml')]) {
    try { for (const id of parseModelIds(fs.readFileSync(p, 'utf8'))) if (ids.indexOf(id) < 0) ids.push(id) } catch {}
  }
  return ids
}

/** 打分：fuzzyScore（lib/fuzzy.js，MIT）；命中位置供客户端加粗。文件另有路径闸。 */
/** 中文候选：词典里前缀命中的词（能否提示见 isCompleteWord）。 */
function lexiconCandidates(prefix) {
  const p = String(prefix || '')
  if (!p || !/[\u4e00-\u9fff]/.test(p)) return []
 // 边界交给词典：有以它开头的词就给
  return lexiconMatches(p, 8).map((w) => ({ kind: 'word', value: w, detail: '词典', src: 'cjk-lexicon.js' }))
}

 // 工作区符号：扫描有上限，缓存 60s
let SYMBOL_CACHE = { at: 0, list: [], warming: false }
function symbolsCached(roots) {
  const now = Date.now()
  if (now - SYMBOL_CACHE.at < 60000) return SYMBOL_CACHE.list
 // 冷启动：先返回手上这份，扫描放到下一拍
  if (!SYMBOL_CACHE.warming) {
    SYMBOL_CACHE.warming = true
    setImmediate(() => {
      try {
        const res = scanSymbols(fs, path, roots.map((r) => r.root || r))
        SYMBOL_CACHE = { at: Date.now(), list: res.symbols, warming: false }
      } catch (e) { SYMBOL_CACHE = { at: Date.now(), list: [], warming: false } }
    })
  }
  return SYMBOL_CACHE.list
}
function symbolCandidates(prefix, roots, cap) {
  const p = String(prefix || '')
  if (p.length < 2) return []
  const out = []
  for (const s of symbolsCached(roots)) {
    if (!s.name.toLowerCase().startsWith(p.toLowerCase())) continue
    out.push({ kind: 'word', value: s.name, label: s.name, detail: s.kind + ' ' + (s.params ? '(' + s.params + ')' : '') + ' · ' + s.file, src: 'symbol' })
    if (out.length >= (cap || 12)) break
  }
  return out
}
function rankCandidates(cands, prefix, cap) {
  const p = String(prefix || '').toLowerCase()
  const re = p ? new RegExp('(^|[/\\\\])' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : null
  const scored = []
  let pyRank = 0
  for (const c of cands) {
    const v = String(c.value || '')
    const vl = v.toLowerCase()
 // 拼音候选保持原顺序，分数递减
    if (p && c.kind === 'file') {
      if (!re.test(vl) && !(p.length >= 3 && vl.includes(p))) continue
    }
    if (!p) {
      scored.push({ c, score: 0, matches: [], len: v.length })
      continue
    }
 // 词候选：2 字或 ≥4 字必须词首匹配（3 字保留模糊）；文件不收紧
    if (c.kind === 'word' && (p.length === 2 || p.length >= 4) && !vl.startsWith(p)) continue
    const r = fuzzyScore(p, p, 0, vl, vl, 0)
    if (!r) continue
 // 命中位置归一成正序（fuzzyScore 给的是倒序）
    scored.push({ c, score: r[0], matches: r.slice(2).slice().sort((x, y) => x - y), len: v.length })
  }
 // 排序键：来源 > fuzzyScore > 上下文分 > 长度
  const srcKey = (c) => (c.kind !== 'word' ? 2 : (c.src === 'draft' ? 0 : 1))
  scored.sort((a, b) => (srcKey(a.c) - srcKey(b.c))
    || b.score - a.score
    || ((b.c.ctx || 0) - (a.c.ctx || 0))
    || a.len - b.len
    || (a.c.value < b.c.value ? -1 : 1))
 // 纯字母前缀（≥3）按词优先分区（稳定分区，组内顺序不变）
  let ordered = scored
 // 带连字符的（gh-、dsh-）同样按词优先
  if (/^[A-Za-z][A-Za-z0-9-]{2,}$/.test(p)) {
 // 词最多 6 条、非词至少 2 条（否则文件被饿死）
    const word = [], other = []
    for (const s of scored) (s.c.kind === 'word' ? word : other).push(s)
    const cap0 = cap || 8
    const wq = Math.min(6, word.length)
    const oq = Math.min(Math.max(2, cap0 - wq), other.length)
    ordered = word.slice(0, wq).concat(other.slice(0, oq))
    if (ordered.length < cap0) ordered = ordered.concat(word.slice(wq), other.slice(oq))
  }
 // 不做相对分数截断（弱匹配仍要列出）；压噪声靠上限 8、词优先、目录降权
  return ordered.slice(0, cap || 12).map((s) => Object.assign({}, s.c, { matches: s.matches }))
}

/** 文件索引与模型 id 缓存（20s TTL）。 */
const INDEX_TTL_MS = 20000
const indexCache = { files: null, filesAt: 0, models: null, modelsAt: 0 }
function filesCached() {
  const now = Date.now()
  if (indexCache.files && now - indexCache.filesAt < INDEX_TTL_MS) return indexCache.files
  const out = []
  const roots = workspaceRoots()
  for (let i = 0; i < roots.length; i++) {
    const base = roots[i].replace(/\\/g, '/').replace(/\/+$/, '')
 // 当前工作区（roots[0]）+200
    const bonus = i === 0 ? 200 : 0
    for (const f of collectFiles(base, 3, 400, bonus)) {
      out.push({ rel: f.rel, base: path.basename(base), ctx: f.ctx, current: i === 0 })
    }
  }
  indexCache.files = out
  indexCache.filesAt = now
  return out
}
function modelsCached() {
  const now = Date.now()
  if (indexCache.models && now - indexCache.modelsAt < INDEX_TTL_MS) return indexCache.models
  indexCache.models = modelIdsAllProfiles()
  indexCache.modelsAt = now
  return indexCache.models
}

/** 围栏标记 → 词表键；认不出返回空串。 */
function normalizeLang(hint) {
  const h = String(hint || '').trim().toLowerCase().replace(/^\./, '')
  if (!h) return ''
  if (Object.prototype.hasOwnProperty.call(LANG_WORDS, h)) return h
  return LANG_ALIASES[h] || ''
}

/** 语言词表 → 候选（公共池：HTML 标签 + JS 关键字）。 */
function wordCandidates(prefix, lang) {
  const out = []
 // 中文只由词典提供候选，不混名词表池
  if (/^[\u4e00-\u9fff]/.test(String(prefix || ''))) return lexiconCandidates(prefix)
 // 拉丁前缀也当拼音试一把，命中则排在词表前
  const seen = new Set()
  const push = (value, detail, src, langKey) => {
    if (!value || seen.has(value)) return
    seen.add(value)
    out.push({ kind: 'word', value, detail, src, lang: langKey })
  }
  const pool = []
  if (lang && LANG_WORDS[lang]) pool.push([LANG_WORDS[lang], lang + ' 词表', lang])
 // 高频文件名先入池（README.md / package.json 等）
  pool.push([COMMON_WORDS, '常用文件名'])
  pool.push([LANG_WORDS.html, 'html 标签', 'html'])
  pool.push([LANG_WORDS.javascript, 'JS 关键字', 'javascript'])
  pool.push([HTML_ATTRS, 'html 属性', 'html'])
  if (lang === 'css') pool.push([LANG_WORDS.css, 'CSS 属性', 'css'])
   // 来源档位：lang 关键字 450 > 常用文件名 445 > html 标签/属性 425
  const tierOf = (detail) => (/关键字/.test(detail) ? 450 : (/常用文件名/.test(detail) ? 445 : (/html/.test(detail) ? 425 : 0)))
  for (const [words, detail, langKey] of pool) for (const w of words) { const n0 = out.length; push(w, detail, 'words.js', langKey); if (out.length > n0 && tierOf(detail)) out[out.length - 1].ctx = tierOf(detail) }
 // 词典补在池子之后
  if (/^[\u4e00-\u9fff]/.test(String(prefix || ''))) {
    for (const w of lexiconMatches(prefix, 8)) push(w, '词典', 'cjk-lexicon.js', 'zh')
  } else if (/^[A-Za-z][A-Za-z-]{1,23}$/.test(String(prefix || ''))) {
 // 英文不清零：前缀正是补全的用法
    const pl = String(prefix || '').toLowerCase()
    // 短前缀（<=3）只留常用词
    for (const w of enMatches(prefix, 8)) { if (pl.length <= 3 && !EN_COMMON.has(String(w).toLowerCase())) continue; push(w, '英文词', 'en-lexicon.js', 'en') }
 // 本机领域词（dsh / gh-archive 这类）
    let domN = 0
    for (const w of DOMAIN_WORDS) {
      if (domN >= 6) break
      if (!w.startsWith(pl)) continue
      const before = out.length
      push(w, '本机词', 'domain-words.js', 'en')
      if (out.length > before) domN++
    }
 // 以 prefix 开头的词按三档抬 ctx 分
    for (const c of out) {
      if (c.kind !== 'word') continue
      const v = String(c.value || '').toLowerCase()
      if (!v.startsWith(pl)) continue
 // 整词加分只给真实英文词；生僻词（非 EN_COMMON）压到 380
      const rare = c.src === 'en-lexicon.js' && !EN_COMMON.has(v)
      const base = c.ctx || 0; const want = (v === pl && isCompleteEnWord(v)) ? 480 : (EN_COMMON.has(v) ? Math.max(base, 440) : (rare ? 380 : Math.max(base, 400)))
      c.ctx = Math.max(c.ctx || 0, want)
    }
  }
  return out
}

/** 词典驱动的中文分词（正向最大匹配）。 */
function segmentCjk(text) {
  const out = []
  for (const run of String(text || '').match(/[\u4e00-\u9fff]+/g) || []) {
    let i = 0
    while (i < run.length) {
      let hit = ''
      for (let n = Math.min(CJK_MAX_LEN, run.length - i); n >= 2; n--) {
        const cand = run.slice(i, i + n)
        if (CJK_LEXICON.has(cand)) { hit = cand; break }
      }
      if (hit) { out.push(hit); i += hit.length } else i += 1
    }
  }
  return out
}

/** 草稿里的中文词（按出现次数排，只留 prefix 开头）。 */
function draftCjkWords(prefix, draft, cap) {
  const p = String(prefix || '')
  if (!p || !/[\u4e00-\u9fff]/.test(p)) return []
  const counts = new Map()
  for (const w of segmentCjk(String(draft || '').slice(-2000))) {
    if (!w.startsWith(p)) continue
    counts.set(w, (counts.get(w) || 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .slice(0, cap || 6)
    .map(([w]) => ({ kind: 'word', value: w, detail: '本文', src: 'draft' }))
}
/** 上下文里的标识符（拉丁/符号），按 prefix 开头、出现次数排。 */
function draftTokenWords(prefix, draft, cap) {
  const p = String(prefix || '')
  if (!p || /[\u4e00-\u9fff]/.test(p)) return []
  const text = String(draft || '').slice(-4000)
  const re = /[A-Za-z_$][A-Za-z0-9_$.-]*/g
  const counts = new Map()
  let m
  while ((m = re.exec(text))) {
    const t = m[0]
    if (t.length <= p.length) continue
    if (!t.toLowerCase().startsWith(p.toLowerCase())) continue
    counts.set(t, (counts.get(t) || 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .slice(0, cap || 6)
    .map(([w]) => ({ kind: 'word', value: w, detail: '本文', src: 'draft' }))
}

function buildCandidates(prefix, lang, draft, opts) {
 // 中文不再按「前缀是否完整词」清零：由词典是否有以它开头的词决定
  const wordsOn = !opts || opts.words !== false
  const cands = []
 // 上下文词排最前（中文走分词，拉丁走标识符）
  const ctxWords = draftCjkWords(prefix, draft, 6).concat(draftTokenWords(prefix, draft, 6))
  for (const c of ctxWords) cands.push(c)
 // 词典/词表降为兜底
  const fallbackCap = ctxWords.length ? 3 : 999
  let fallbackUsed = 0
  if (wordsOn) for (const c of wordCandidates(prefix, lang)) {
    if (fallbackUsed >= fallbackCap) break
    if (ctxWords.some((x) => x.value === c.value)) continue
    cands.push(c); fallbackUsed++
  }
  for (const f of filesCached()) cands.push({ kind: 'file', value: f.rel, detail: f.base, ctx: f.ctx })
  for (const id of modelsCached()) cands.push({ kind: 'model', value: id, detail: '模型' })
  for (const s of SNIPPETS) cands.push({ kind: 'snippet', value: s.value, detail: '片段 ' + s.label, label: s.label })
 // 去重：同一词只留先出现的（草稿词优先）
  const seenVal = new Set()
  const uniq = cands.filter((c) => { const v = String(c.value); if (seenVal.has(v)) return false; seenVal.add(v); return true })
  return rankCandidates(uniq, prefix, 8)
}

/** 信任栅栏：只接本机 loopback；带 Origin 必须同源。 */
function isTrusted(ctx, req) {
  const host = String(req.headers.host || '')
  const h = host.split(':')[0]
  if (!(h === '127.0.0.1' || h === 'localhost' || h === '[::1]')) return false
  const origin = req.headers.origin
  if (origin) { try { if (new URL(origin).host !== host) return false } catch { return false } }
  return true
}

function send(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
}

function apply(ctx) {
  const disposers = []
  const registerRoute = (route) => ctx.webServer.register(Object.assign({}, route, {
    handler: async (req, res) => {
      if (!isTrusted(ctx, req)) return send(res, 403, { ok: false, error: '只接受本机来源' })
      return route.handler(req, res)
    },
  }))

   // 冷启动预热：装载后先建词表/符号缓存
  setImmediate(() => {
    try { buildCandidates('a', 'js', '') } catch (e1) {}
    try { symbolsCached(workspaceRoots()) } catch (e2) {}
  })
  disposers.push(registerRoute({
    kind: 'exact',
    path: '/' + name + '/config.json',
    handler(req, res) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: 'use GET' })
      send(res, 200, {
        ok: true, pairs: PAIRS,
        keys: { completion: 'Ctrl+Space（打 2 个以上字母也自动弹）', accept: 'Tab / Enter', dismiss: 'Esc' },
        version: '0.2.0',
        wordStats: WORD_STATS,
        sources: SOURCES,
      })
    },
  }))

  disposers.push(registerRoute({
    kind: 'exact',
    path: '/' + name + '/symbols',
    handler(req, res) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: 'use GET' })
      const url = new URL(req.url, 'http://127.0.0.1')
      const prefix = url.searchParams.get('prefix') || ''
      const items = symbolCandidates(prefix, workspaceRoots())
      send(res, 200, { ok: true, prefix, symbols: items })
    },
  }))

  disposers.push(registerRoute({
    kind: 'exact',
    path: '/' + name + '/words',
    handler(req, res) {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: 'use GET' })
        const url = new URL(req.url, 'http://127.0.0.1')
        const prefix = url.searchParams.get('prefix') || ''
 // 草稿尾巴最多 800 字
        const draft = String(url.searchParams.get('draft') || '').slice(-800)
        const lang = normalizeLang(url.searchParams.get('lang'))
        const wordsOff = url.searchParams.get('words') === '0'
        send(res, 200, { ok: true, prefix, lang, candidates: buildCandidates(prefix, lang, draft, { words: !wordsOff }),
 // 中文前缀只有词典能接出词时才放行
        wordGate: /^[\u4e00-\u9fff]/.test(String(prefix || '')) ? lexiconCandidates(prefix).length > 0 : true })
      } catch (err) {
        send(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
    },
  }))

  ctx.effect(() => () => { for (const d of disposers) { try { d() } catch {} } })
}

export { name, inject, apply }
export const internals = { symbolCandidates,
  isCompleteWord, lexiconCandidates, PAIRS, SNIPPETS, SOURCES, rankCandidates, contextScore, parseModelIds, collectFiles, workspaceRoots, buildCandidates, wordCandidates, normalizeLang, DSH_HOME }
