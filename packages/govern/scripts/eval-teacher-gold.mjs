// Teacher 轨迹采集：让真实模型在“全量工具”下选一次工具，得到 gold set，再对比路由器首次覆盖。
// 用法：node scripts/eval-teacher-gold.mjs [--limit N]
// 读取 DEEPSEEK_API_KEY（env 或 ~/.dsh/.credentials.yaml），不打印 key。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'
import { detectSharedPool } from '../lib/server/agent/shared-pool.js'
import { SCHEMAS, TASKS, CORE } from './eval-tasks.mjs'

const BASE = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'
const MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
const KEY = loadKey()
if (KEY === '') { console.error('没有 DEEPSEEK_API_KEY（env 或 ~/.dsh/.credentials.yaml）'); process.exit(2) }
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
const SHARED = detectSharedPool({ groups, capabilities }).map((item) => item.name)
const toolLines = [...catalog.values()].map((item) => item.name + ': ' + item.description).join('\n')
const limitArg = process.argv.indexOf('--limit')
const LIMIT = limitArg >= 0 ? Number(process.argv[limitArg + 1]) : TASKS.length
const tasks = TASKS.slice(0, Number.isFinite(LIMIT) && LIMIT > 0 ? LIMIT : TASKS.length)

async function askModel(task, attempt = 0) {
  const body = {
    model: MODEL,
    temperature: 0,
    max_tokens: 300,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: '你是工具路由器。只返回 JSON：{"tools":["工具名"]}，不要解释。' },
      { role: 'user', content: '任务：' + task.text + '\n\n可用工具（名字: 描述）：\n' + toolLines + '\n\n请给出完成该任务所需的最小工具集合（只要工具名，必须来自上面的列表）。' },
    ],
  }
  const res = await fetch(BASE.replace(/\/$/u, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  })
  if (!res.ok) {
    if (attempt < 1) return askModel(task, attempt + 1)
    throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200))
  }
  const data = await res.json()
  const text = data?.choices?.[0]?.message?.content ?? ''
  const match = /\{[\s\S]*\}/u.exec(text)
  if (match === null) {
    if (attempt < 1) return askModel(task, attempt + 1)
    return []
  }
  try {
    const parsed = JSON.parse(match[0])
    const list = Array.isArray(parsed.tools) ? parsed.tools : Array.isArray(parsed) ? parsed : []
    return [...new Set(list.filter((name) => typeof name === 'string' && catalog.has(name)))]
  } catch {
    if (attempt < 1) return askModel(task, attempt + 1)
    return []
  }
}

const results = []
let cursor = 0
async function worker() {
  while (cursor < tasks.length) {
    const index = cursor
    cursor += 1
    const task = tasks[index]
    let gold = []
    let error = null
    try { gold = await askModel(task) } catch (err) { error = String(err && err.message ? err.message : err) }
    const routerWithShared = selectActiveTools({
      available: catalog, governanceTools: [], baselineTools: [], protectedTools: CORE, sharedTools: SHARED, hiddenTools: [],
      maxActiveTools: 8, taskText: task.text, capabilities, capabilityGroups: groups,
      capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
    })
    const router = selectActiveTools({
      available: catalog, governanceTools: [], baselineTools: [], protectedTools: CORE, hiddenTools: [],
      maxActiveTools: 8, taskText: task.text, capabilities, capabilityGroups: groups,
      capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
    })
    const covered = gold.length > 0 && gold.every((name) => router.includes(name))
    results[index] = {
      id: task.id, text: task.text, gold, router, covered,
      coveredWithShared: gold.length > 0 && gold.every((name) => routerWithShared.includes(name)),
      error,
      missing: gold.filter((name) => !router.includes(name)),
      extraRounds: gold.length === 0 ? null : covered ? 0 : 2,
    }
  }
}
await Promise.all(Array.from({ length: 4 }, () => worker()))

const ok = results.filter((row) => row !== undefined && row.gold.length > 0)
const coveredCount = ok.filter((row) => row.covered).length
const summary = {
  model: MODEL, tasks: results.length, answered: ok.length,
  coverage: results.length === 0 ? 0 : coveredCount / results.length,
  sharedTools: SHARED,
  coverageWithShared: results.length === 0 ? 0 : results.filter((row) => row?.coveredWithShared === true).length / results.length,
  avgGold: ok.length === 0 ? 0 : ok.reduce((sum, row) => sum + row.gold.length, 0) / ok.length,
  avgRouter: results.length === 0 ? 0 : results.reduce((sum, row) => sum + (row?.router.length ?? 0), 0) / results.length,
  extraRounds: ok.length === 0 ? null : ok.reduce((sum, row) => sum + row.extraRounds, 0) / ok.length,
}
console.log('任务              gold  router 覆盖  缺')
for (const row of results) {
  if (row === undefined) continue
  console.log(row.id.padEnd(16), String(row.gold.length).padStart(4), String(row.router.length).padStart(7), row.covered ? '  ✓ ' : '  ✗ ', row.missing.join(',').slice(0, 40))
}
console.log('')
console.log(JSON.stringify(summary))
mkdirSync(join(process.cwd(), 'docs'), { recursive: true })
writeFileSync(join(process.cwd(), 'docs', 'eval-teacher-gold-20261203.json'), JSON.stringify({ summary, results }, null, 2) + '\n', 'utf8')
console.log('已写 docs/eval-teacher-gold-20261203.json')
