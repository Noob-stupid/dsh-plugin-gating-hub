// 轨迹统计（2026-12-03）：读本机遥测，给出“真实轨迹累积到多少”的可执行指标。
// 用法：node scripts/trace-stats.mjs
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { buildObservedGroups, tracesFromEvents } from '../lib/server/agent/observed-groups.js'

const home = process.env.DSH_HOME || join(homedir(), '.dsh')
const file = join(home, 'plugin-console', 'tool-governance-events.jsonl')
let lines = []
try { lines = readFileSync(file, 'utf8').split('\n').filter(Boolean) } catch { console.log('没有遥测文件：' + file); process.exit(0) }
const events = []
for (const line of lines) { try { const value = JSON.parse(line); if (value !== null && typeof value === 'object') events.push(value) } catch {} }
const executes = events.filter((event) => event.kind === 'execute')
const traces = tracesFromEvents(executes)
const observed = buildObservedGroups({ traces, capabilities: [] })
let pairs = 0
for (const tools of traces) {
  const unique = [...new Set(tools)].sort()
  for (let i = 0; i < unique.length; i += 1) for (let j = i + 1; j < unique.length; j += 1) pairs += 1
}
console.log('遥测文件   : ' + file)
console.log('事件总数   : ' + events.length)
console.log('execute    : ' + executes.length)
console.log('会话/轨迹  : ' + traces.length)
console.log('工具对     : ' + pairs)
console.log('轨迹组     : ' + observed.length)
for (const group of observed) console.log('  - ' + group.id + ' support=' + group.evidence.support + ' members=' + group.members.map((m) => m.name).join(','))
console.log('')
console.log(traces.length >= 200 ? '样本已够（>=200），可评估共享池增益' : '样本不足：还差 ' + Math.max(0, 200 - traces.length) + ' 条轨迹')
