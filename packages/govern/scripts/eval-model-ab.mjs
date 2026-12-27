// 真实模型工具选择 A/B（2026-12-03）
// 三臂：baseline（全量）/ governed（能力组）/ shared（能力组 + 共享池）。
// 每任务最多 2 轮：第一轮只给可见工具；若模型选不齐，第二轮给 search 结果（模拟 search+activate）。
// 指标：成功率、平均轮数、prompt tokens（usage 真值）。
// 这是“工具选择 + 一轮补搜”的 A/B，不是完整 Agent E2E。
import { mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'
import { detectSharedPool } from '../lib/server/agent/shared-pool.js'
import { searchCatalog } from '../lib/server/agent/catalog.js'
import { SCHEMAS, TASKS, CORE } from './eval-tasks.mjs'

const BASE = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'
const MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
const KEY = loadKey()
if (KEY === '') { console.error('没有 DEEPSEEK_API_KEY'); process.exit(2) }
function loadKey() {
  if (typeof process.env.DEEPSEEK_API_KEY === 'string' && process.env.DEEPSEEK_API_KEY.trim() !== '') return process.env.DEEPSEEK_API_KEY.trim()
  try {
    const text = readFileSync(join(homedir(), '.dsh', '.credentials.yaml'), 'utf8')
    const m = /DEEPSEEK_API_KEY\s*:\s*["']?([^"'\s]+)["']?/u.exec(text)
    return m ? m[1] : ''
  } catch { return '' }
}

const catalog = buildCatalog(SCHEMAS)
const capabilities = buildCapabilityCatalog(catalog)
const groups = buildCapabilityGroups(capabilities)
const shared = detectSharedPool({ groups, capabilities }).filter((item) => item.state === 'shared').map((item) => item.name)
const all = [...catalog.keys()]

function routerFor(taskText) {
  return selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: CORE, hiddenTools: [],
    maxActiveTools: 8, taskText, capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
}

function toolList(names) {
  return names.map((name) => '- ' + name + ': ' + (catalog.get(name)?.description ?? '')).join('\n')
}

async function ask(task, visible, searchResults) {
  const body = {
    model: MODEL, temperature: 0, max_tokens: 400, response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: '你是执行任务的 Agent。只能使用当前可见工具。输出 JSON：{"tools":["工具名"],"done":true}。若缺工具，先输出你需要但不可见的工具名。' },
      { role: 'user', content: '任务：' + task.text + '\n\n当前可见工具：\n' + toolList(visible) + (searchResults === undefined ? '' : '\n\n搜索到的候选工具（可激活）：\n' + toolList(searchResults)) + '\n\n请输出完成任务所需的最小工具集合。' },
    ],
  }
  const res = await fetch(BASE.replace(/\/$/u, '') + '/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
    body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const data = await res.json()
  const text = data?.choices?.[0]?.message?.content ?? '{}'
  const m = /\{[\s\S]*\}/u.exec(text)
  let tools = []
  try { const parsed = JSON.parse(m === null ? '{}' : m[0]); tools = arrayOf(parsed.tools) } catch {}
  return { tools: tools.filter((name) => typeof name === 'string'), tokens: data?.usage?.prompt_tokens ?? 0 }
}
function arrayOf(value) { return Array.isArray(value) ? value : [] }

const arms = { baseline: (text) => all, governed: (text) => routerFor(text), shared: (text) => [...new Set([...routerFor(text), ...shared])] }
const results = {}
for (const [arm, select] of Object.entries(arms)) results[arm] = []
const entries = Object.entries(arms)
let cursor = 0
const queue = []
for (const task of TASKS) for (const [arm] of entries) queue.push({ task, arm })
async function worker() {
  while (cursor < queue.length) {
    const item = queue[cursor]
    cursor += 1
    const { task, arm } = item
    const select = arms[arm]
    // 治理工具（auto_plan 等）线上常驻，不参与可见面收窄；这里显式加上，避免口径差。
    const visible = [...new Set([...select(task.text), 'plugin_console_auto_plan', 'plugin_console_tool_search', 'plugin_console_tool_activate'])]
    let rounds = 1
    let tokens = 0
    let chosen = []
    let error = null
    try {
      const first = await ask(task, visible)
      tokens += first.tokens
      chosen = first.tools
      const firstOk = task.expected.every((name) => chosen.includes(name)) && chosen.every((name) => visible.includes(name))
      if (!firstOk) {
        rounds = 2
        const search = searchCatalog(catalog, task.text, 10).items.map((entry) => entry.name)
        const second = await ask(task, visible, search)
        tokens += second.tokens
        chosen = second.tools
      }
    } catch (err) { error = String(err && err.message ? err.message : err) }
    const success = error === null && task.expected.every((name) => chosen.includes(name))
    results[arm].push({ id: task.id, rounds, tokens, success, error, chosen })
  }
}
await Promise.all(Array.from({ length: 4 }, () => worker()))

console.log('臂         成功     平均轮数  平均prompt tokens')
for (const [arm, rows] of Object.entries(results)) {
  const n = rows.length
  const success = rows.filter((row) => row.success).length / n
  const rounds = rows.reduce((sum, row) => sum + row.rounds, 0) / n
  const tokens = Math.round(rows.reduce((sum, row) => sum + row.tokens, 0) / n)
  console.log(arm.padEnd(10), (success * 100).toFixed(1).padStart(6) + '%', rounds.toFixed(2).padStart(9), String(tokens).padStart(12))
}
for (const [arm, rows] of Object.entries(results)) {
  const fails = rows.filter((row) => !row.success)
  if (fails.length > 0) console.log('MISS', arm, fails.map((row) => row.id).join(','))
}
mkdirSync(join(process.cwd(), 'docs'), { recursive: true })
writeFileSync(join(process.cwd(), 'docs', 'eval-model-ab-20261203.json'), JSON.stringify(results, null, 2) + '\n', 'utf8')
console.log('已写 docs/eval-model-ab-20261203.json')
import { writeFileSync } from 'node:fs'
