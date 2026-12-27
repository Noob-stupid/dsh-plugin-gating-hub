// 插件域工具选择 A/B（2026-12-12）：baseline 全量 vs governed 能力组选择。
// 这是“工具选择”实验，不是 Agent 执行；用于观察治理在插件域任务上的可见面与 token 差异。
import { readFileSync, writeFileSync } from 'node:fs'
import { hostCatalog, hostTasks } from './eval-host-catalog.mjs'
import { isHostTool } from '../lib/server/agent/exposure.js'
import { join } from 'node:path'
import { buildCatalog, searchCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'

const BASE = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'
const flag = (name) => {
  const index = process.argv.indexOf(name)
  if (index === -1) return null
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) throw new Error('Missing value for ' + name)
  return value
}
const models = [...new Set((flag('--models') ?? process.env.DEEPSEEK_MODEL ?? 'deepseek-chat').split(',').map((s) => s.trim()).filter(Boolean))]
const useHost = process.argv.includes('--host')
const catalogFile = flag('--catalog')
const taskFile = flag('--tasks')
const maxTokens = Number(flag('--max-tokens') ?? process.env.EVAL_MAX_TOKENS ?? 2000)
if (!Number.isInteger(maxTokens) || maxTokens < 400) throw new Error('Invalid --max-tokens')
const read = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/u, ''))
const defs = [
  ['hw_get_assembly', '读取当前虚拟硬件装配状态：组件、连线、告警与供电摘要', 'hardware'],
  ['hw_run_simulation', '在虚拟硬件上运行项目仿真并返回日志', 'hardware'],
  ['hw_save_project', '保存软硬件项目图纸', 'hardware'],
  ['mcp__openviking__search', '语义检索 OpenViking 长期记忆', 'memory'],
  ['mcp__openviking__read', '读取指定 viking:// 记忆文件', 'memory'],
  ['mcp__openviking__write', '写入 OpenViking 长期记忆', 'memory'],
  ['connection_send', '向另一个会话发送消息', 'connection'],
  ['connection_card_tool', '读取连接卡片', 'connection'],
  ['connection_peer_work', '查看其他会话当前在改什么、进行到哪一步', 'connection'],
  ['hw_set_occlusion', '遮挡或移开 PIR 器件并把影响沿实际接线传导到联网设备', 'hardware'],
  ['hw_network_set_reading', '设置联网设备的物理读数并等待上报', 'hardware'],
  ['task_board_create', '创建任务看板任务（看板 / 待办 / 任务安排）', 'taskboard'],
  ['plugin_manager', '列出/启用/禁用/安装 profile 插件', 'plugin'],
  ['skill', '加载一个技能说明', 'skill'],
  ['blender_rt_worker', '执行 Blender 无头会话代码', 'blender'],
  ['task_board_list', '列出当前看板上的所有任务', 'taskboard'],
  ['read', '读取工作区文件', 'core'],
  ['write', '写入工作区文件', 'core'],
  ['pwsh', '执行 PowerShell 命令', 'core'],
  ['grep', '在工作区搜索文本', 'core'],
]
const SCHEMAS = useHost ? await hostCatalog(process.env.DSH_HOST_PACKAGE_JSON)
  : catalogFile ? read(catalogFile) : defs.map(([name, description]) => ({ name, description, parameters: { type: 'object', properties: {}, additionalProperties: false } }))
const CORE = useHost || catalogFile
  ? SCHEMAS.map((s) => s.name).filter((name) => isHostTool({ config: {} }, name))
  : ['read', 'write', 'pwsh', 'grep']
const catalog = buildCatalog(SCHEMAS)
const capabilities = buildCapabilityCatalog(catalog)
const groups = buildCapabilityGroups(capabilities)
const all = [...catalog.keys()]

const TASKS = taskFile ? read(taskFile) : useHost ? hostTasks : [
  { id: 'P01', text: '检查当前虚拟装配里 PIR 传感器接到 ESP32 的哪些脚，并给出接线结论', expected: ['hw_get_assembly'] },
  { id: 'P02', text: '从长期记忆里检索上次关于发布流程的结论，并引用对应记忆文件', expected: ['mcp__openviking__search', 'mcp__openviking__read'] },
  { id: 'P03', text: '列出当前 profile 已安装的插件并检查是否有可更新项', expected: ['plugin_manager'] },
  { id: 'P04', text: '遮挡接在 GPIO23 的 PIR，验证联网设备读数是否沿接线变化', expected: ['hw_set_occlusion'] },
  { id: 'P05', text: '在虚拟硬件上运行这个项目仿真并查看日志', expected: ['hw_run_simulation'] },
  { id: 'P06', text: '把这个软硬件项目图纸保存下来，之后要能重新导入', expected: ['hw_save_project'] },
  { id: 'P07', text: '把这次发布结论写入长期记忆，方便以后检索', expected: ['mcp__openviking__write'] },
  { id: 'P08', text: '看看对端会话现在在改哪些文件、进行到哪一步', expected: ['connection_peer_work'] },
  { id: 'P09', text: '在 Blender 无头会话里执行一段 Python 脚本并返回结果', expected: ['blender_rt_worker'] },
  { id: 'P10', text: '在任务看板里新建一个任务，安排后续测试', expected: ['task_board_create'] },
  { id: 'P11', text: '读取指定记忆文件的原文', expected: ['mcp__openviking__read'] },
  { id: 'P12', text: '向另一个会话发送消息', expected: ['connection_send'] },
  { id: 'P13', text: '停用一个已装插件', expected: ['plugin_manager'] },
  { id: 'P14', text: '加载指定技能说明', expected: ['skill'] },
  { id: 'P15', text: '列出任务看板的待办事项', expected: ['task_board_list'] },
  { id: 'P16', text: '设置设备读数并上报', expected: ['hw_network_set_reading'] },
  { id: 'P17', text: '读取对端连接卡片', expected: ['connection_card_tool'] },
  { id: 'P18', text: '查看装配连线再保存项目', expected: ['hw_get_assembly', 'hw_save_project'] },
  { id: 'P19', text: '检索记忆笔记中的发布约定', expected: ['mcp__openviking__search'] },
  { id: 'P20', text: '用 Blender 后台渲染执行脚本', expected: ['blender_rt_worker'] },
]
if (catalog.size !== SCHEMAS.length || !catalog.size || !TASKS.length || !models.length) throw new Error('Invalid catalog, tasks or models')
for (const t of TASKS) {
  if (!t.id || !t.text || !Array.isArray(t.expected) || !t.expected.length || t.expected.some((name) => !catalog.has(name)))
    throw new Error('Missing or unknown task tool: ' + t.id)
}
function router(taskText) {
  return selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: CORE, hiddenTools: [],
    maxActiveTools: 6, taskText, capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 4 },
  })
}
if (new Set(TASKS.map((task) => task.id)).size !== TASKS.length) throw new Error('Duplicate task identifier')
const source = useHost ? 'installed-official' : catalogFile ? 'external' : 'fixture'
const retrieval = TASKS.map((task) => {
  const selected = router(task.text)
  return { id: task.id, visible: selected.length, missing: task.expected.filter((name) => !selected.includes(name)) }
})
const misses = retrieval.filter((item) => item.missing.length)
console.log(JSON.stringify({ source, catalog: all.length, protected: CORE.length, tasks: TASKS.length, covered: TASKS.length - misses.length, misses }))
if (!process.argv.includes('--live') || process.env.DRY === '1') process.exit(misses.length === 0 ? 0 : 1)
if ((useHost || catalogFile || taskFile) && !process.argv.includes('--share-catalog')) throw new Error('Explicit --share-catalog required to send local descriptions or tasks')
const KEY = process.env.DEEPSEEK_API_KEY
if (!KEY) throw new Error('Missing DEEPSEEK_API_KEY')
function toolList(names) {
  return names.map((name) => '- ' + name + ': ' + (catalog.get(name)?.description ?? '')).join('\n')
}
async function ask(model, task, visible, search) {
  const body = {
    model, temperature: 0, max_tokens: maxTokens, response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: '你是执行任务的 Agent。只从当前可见工具中选完成任务所需的工具。输出 JSON：{"tools":["工具名"]}。' },
      { role: 'user', content: '任务：' + task.text + '\n\n当前可见工具：\n' + toolList(visible) + (search === undefined ? '' : '\n\n可激活的候选：\n' + toolList(search)) },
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
  try { const parsed = JSON.parse(m === null ? '{}' : m[0]); tools = Array.isArray(parsed.tools) ? parsed.tools.filter((x) => typeof x === 'string') : [] } catch {}
  const offered = new Set([...visible, ...(search ?? [])])
  if (tools.some((name) => !offered.has(name))) tools = []
  return { tools, tokens: data?.usage?.prompt_tokens ?? 0, completionTokens: data?.usage?.completion_tokens ?? 0, finishReason: data?.choices?.[0]?.finish_reason ?? null }
}
// 每个模型独立统计。重复运行同一任务并非独立样本，区间报告三轮的实际波动范围。
function summarize(rows) {
  const fraction = (subset, key) => subset.filter((row) => row[key]).length / subset.length
  const mean = (key) => rows.reduce((sum, row) => sum + row[key], 0) / rows.length
  const repeats = [1, 2, 3].map((n) => fraction(rows.filter((row) => row.run === n), 'success'))
  return {
    n: rows.length, firstPass: fraction(rows, 'firstHit'), success: fraction(rows, 'success'),
    successRange: [Math.min(...repeats), Math.max(...repeats)], rounds: mean('rounds'), tokens: Math.round(mean('tokens')),
    completionTokens: Math.round(mean('completionTokens')), truncated: rows.filter((row) => row.truncated).length,
  }
}
const arms = { baseline: () => all, governed: (text) => router(text) }
for (const model of models) {
  const queue = []
  for (const task of TASKS) for (const arm of Object.keys(arms)) for (let run = 1; run <= 3; run += 1) queue.push({ task, arm, run })
  const results = []
  let cursor = 0
  async function worker() {
    while (cursor < queue.length) {
      const item = queue[cursor]; cursor += 1
      const visible = arms[item.arm](item.task.text)
      let firstHit = false, rounds = 1, tokens = 0, completionTokens = 0, truncated = false, chosen = [], error = null
      try {
        const first = await ask(model, item.task, visible)
        tokens += first.tokens; completionTokens += first.completionTokens; truncated = first.finishReason === 'length'; chosen = first.tools
        firstHit = item.task.expected.every((n) => chosen.includes(n))
        if (!firstHit) {
          rounds = 2
          const search = searchCatalog(catalog, item.task.text, 10).items.map((entry) => entry.name)
          const second = await ask(model, item.task, visible, search)
          tokens += second.tokens; completionTokens += second.completionTokens; truncated = truncated || second.finishReason === 'length'; chosen = second.tools
        }
      } catch (e) { error = String(e?.message ?? e) }
      const success = error === null && item.task.expected.every((n) => chosen.includes(n))
      results.push({ id: item.task.id, arm: item.arm, run: item.run, firstHit, rounds, tokens, completionTokens, truncated, success, chosen, error })
    }
  }
  await Promise.all([worker(), worker(), worker()])
  const summary = {}
  for (const arm of Object.keys(arms)) {
    const rows = results.filter((r) => r.arm === arm)
    summary[arm] = summarize(rows)
  }
  console.log('arm       success  rounds  avgPromptTokens')
  for (const [arm, s] of Object.entries(summary)) console.log(arm.padEnd(9), (s.success * 100).toFixed(1).padStart(6) + '%', s.rounds.toFixed(2).padStart(7), String(s.tokens).padStart(15))
  const savedPct = summary.baseline.tokens ? 100 * (1 - summary.governed.tokens / summary.baseline.tokens) : null
  const out = join(process.cwd(), 'plugin-ab-' + source + '-' + model.replace(/[^a-zA-Z0-9_.-]/gu, '_') + '-' + Date.now() + '.json')
  writeFileSync(out, JSON.stringify({ model, maxTokens, source, retrieval, results, summary, savedPct }, null, 2) + '\n', { flag: 'wx' })
  if (results.some((r) => r.error) || summary.governed.success < summary.baseline.success) process.exitCode = 1
  console.log('wrote', out)
}
