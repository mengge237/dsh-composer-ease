#!/usr/bin/env node
// 提交信息闸：用 commitlint（config-conventional + 首行 72 字符）核范围里每条提交。
// 口径：有 origin/master 就查它到 HEAD，没有就只查 HEAD 一条。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const run = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })

let range = ['-1']
try {
  run('git', ['rev-parse', '--verify', 'origin/master'])
  range = ['origin/master..HEAD']
} catch (e) {}

let msgs = []
try {
  msgs = run('git', ['log', ...range, '--format=%H%x00%B%x01']).split('\u0001').filter((x) => x.trim())
} catch (e) {
  console.error('读不到提交范围，跳过')
  process.exit(0)
}
if (!msgs.length) { console.log('提交信息闸：范围内没有提交'); process.exit(0) }

let bad = 0
for (const m of msgs) {
  const [sha, body] = m.split('\u0000')
  try {
    execFileSync('npx', ['--no-install', 'commitlint'], { cwd: ROOT, input: body, stdio: ['pipe', 'pipe', 'pipe'], shell: true })
  } catch (e) {
    bad++
    const out = String(e.stdout || '') + String(e.stderr || '')
    console.error('RED  ' + sha.slice(0, 8) + ' ' + (body.split('\n')[0] || '').slice(0, 60))
    console.error(out.split('\n').filter((l) => l.includes('✖') || l.includes('must') || l.includes('max')).slice(0, 2).join('\n'))
  }
}
if (!bad) console.log('提交信息闸：' + msgs.length + ' 条提交均通过（commitlint）')
process.exit(bad ? 1 : 0)
