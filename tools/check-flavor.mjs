#!/usr/bin/env node
// 文风闸：文档与提交信息里不许出现套话，提交首行不许过长。
//
// 为什么单独一条：散文闸只管代码注释，README / docs / 提交信息这三处此前没人管，
// 而它们恰恰是对外最显眼的部分。「AI 味」在可测的两项里，一项是解释性注释比例，
// 另一项是提交形状——后者就是这里管的：小步、首行短、不写套话。
//
// 判据：
// ① 文档（README*.md / docs/*.md / CONTRIBUTING.md）命中套话表即红
// ② 提交首行超过 72 个字符即红（只查基线之后的提交，历史不追）
// ③ 提交信息命中套话表即红
// 用法：node tools/check-flavor.mjs [--list]

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const LIST = process.argv.includes('--list')
const HEAD_LIMIT = 72
const BASELINE = path.join(ROOT, 'tools', 'flavor-baseline.json')

// 只在「明显是凑字数」时才判红，避免把正常用词误伤
const PHRASES = [
  '综上所述', '总而言之', '值得注意的是', '让我们', '旨在', '深入探讨',
  '至关重要', '一站式', '赋能', '无缝', '优雅地', '不难发现', '由此可见',
  '在当今', '随着人工智能', '本文将',
]

let bad = 0
const docFiles = ['README.md', 'README.zh.md', 'CONTRIBUTING.md']
for (const dir of ['docs']) {
  const d = path.join(ROOT, dir)
  if (!fs.existsSync(d)) continue
  for (const e of fs.readdirSync(d)) if (e.endsWith('.md')) docFiles.push(path.join(dir, e))
}
for (const rel of docFiles) {
  const f = path.join(ROOT, rel)
  if (!fs.existsSync(f)) continue
  const lines = fs.readFileSync(f, 'utf8').split('\n')
  lines.forEach((line, i) => {
    for (const p of PHRASES) {
      if (line.includes(p)) {
        bad++
        console.error('RED  ' + rel + ':' + (i + 1) + ' 套话「' + p + '」' + (LIST ? '  ' + line.trim().slice(0, 80) : ''))
      }
    }
  })
}

let since = null
if (fs.existsSync(BASELINE)) {
  try { since = JSON.parse(fs.readFileSync(BASELINE, 'utf8')).since || null } catch (e) { since = null }
}
if (!since) {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
  fs.writeFileSync(BASELINE, JSON.stringify({ since: head, note: '只查此提交之后的提交' }, null, 2) + '\n')
  console.log('记下基线 ' + head.slice(0, 8) + '（此后新增的提交才查）')
} else {
  const range = since + '..HEAD'
  const out = execFileSync('git', ['log', range, '--format=%H%x09%s'], { cwd: ROOT, encoding: 'utf8' })
  const rows = out.split('\n').filter(Boolean)
  for (const row of rows) {
    const [sha, subject] = row.split('\t')
    if (!subject) continue
    if (subject.length > HEAD_LIMIT) {
      bad++
      console.error('RED  提交 ' + sha.slice(0, 8) + ' 首行 ' + subject.length + ' 字符（上限 ' + HEAD_LIMIT + '）：' + subject.slice(0, 60) + '…')
    }
    for (const p of PHRASES) {
      if (subject.includes(p)) { bad++; console.error('RED  提交 ' + sha.slice(0, 8) + ' 有套话「' + p + '」') }
    }
  }
  const body = execFileSync('git', ['log', range, '--format=%b'], { cwd: ROOT, encoding: 'utf8' })
  for (const p of PHRASES) {
    if (body.includes(p)) { bad++; console.error('RED  提交正文有套话「' + p + '」') }
  }
}

if (bad === 0) console.log('文风闸：干净（文档无套话，新增提交首行均 ≤' + HEAD_LIMIT + ' 字符）')
else console.error('文风闸：' + bad + ' 处需要改')
process.exit(bad === 0 ? 0 : 1)
