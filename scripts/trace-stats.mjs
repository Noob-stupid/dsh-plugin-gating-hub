// 轨迹统计（2026-12-03）：读本机遥测，给出“真实轨迹累积到多少”的可执行指标。
// 用法：node scripts/trace-stats.mjs
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { buildObservedGroups, tracesFromEvents } from '../lib/server/agent/observed-groups.js'

const home = process.env.DSH_HOME || join(homedir(), '.dsh')
const file = join(home, 'plugin-console', 'tool-governance-events.jsonl')
const lines = []
for (const suffix of ['.3', '.2', '.1', '']) {
  try { lines.push(...readFileSync(file + suffix, 'utf8').split('\n').filter(Boolean)) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}
const events = []
for (const line of lines) { try { const value = JSON.parse(line); if (value !== null && typeof value === 'object') events.push(value) } catch {} }
const executes = events.filter((event) => event.kind === 'execute' && typeof event.agentId === 'string' && event.agentId)
const traces = tracesFromEvents(executes)
const episodes = new Map()
for (const event of executes) {
  if (!event.episodeId || !event.tool) continue
  const item = episodes.get(event.episodeId) ?? { id: event.episodeId, mode: event.mode, project: null, text: null, outcome: 'unknown', gold: [], failures: 0 }
  if (event.isError) item.failures++
  else if (!item.gold.includes(event.tool)) item.gold.push(event.tool)
  episodes.set(event.episodeId, item)
}
if (process.argv.includes('--review')) {
  console.log(JSON.stringify([...episodes.values()], null, 2))
  process.exit(0)
}
const observed = buildObservedGroups({ traces, capabilities: [] })
let pairs = 0
for (const tools of traces) {
  const unique = [...new Set(tools)].sort()
  for (let i = 0; i < unique.length; i += 1) for (let j = i + 1; j < unique.length; j += 1) pairs += 1
}
console.log('仅统计本地最近四份日志，不含原始参数或会话内容')
console.log('事件总数   : ' + events.length)
console.log('execute    : ' + executes.length)
console.log('会话/轨迹  : ' + traces.length)
console.log('待标注任务  : ' + episodes.size)
console.log('工具对     : ' + pairs)
console.log('轨迹组     : ' + observed.length)
console.log('会话数不能代替已验证成功的独立任务数。训练样本由 routing-lab 单独核验。')
