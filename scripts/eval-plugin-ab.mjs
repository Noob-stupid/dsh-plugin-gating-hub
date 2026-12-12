// 插件域工具选择 A/B（2026-12-12）：baseline 全量 vs governed 能力组选择。
// 这是“工具选择”实验，不是 Agent 执行；用于观察治理在插件域任务上的可见面与 token 差异。
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { buildCatalog, searchCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'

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
  ['task_board_create', '创建任务看板任务', 'taskboard'],
  ['read', '读取工作区文件', 'core'],
  ['write', '写入工作区文件', 'core'],
  ['pwsh', '执行 PowerShell 命令', 'core'],
  ['grep', '在工作区搜索文本', 'core'],
]
const SCHEMAS = defs.map(([name, description]) => ({ name, description, parameters: { type: 'object', properties: {}, additionalProperties: false } }))
const CORE = ['read', 'write', 'pwsh', 'grep']
const catalog = buildCatalog(SCHEMAS)
const capabilities = buildCapabilityCatalog(catalog)
const groups = buildCapabilityGroups(capabilities)
const all = [...catalog.keys()]

const TASKS = [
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
]
function router(taskText) {
  return selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: CORE, hiddenTools: [],
    maxActiveTools: 6, taskText, capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 4 },
  })
}
for (const t of TASKS) console.error(t.id, 'governed=', router(t.text).join(','))
if (process.env.DRY === '1') process.exit(0)

function toolList(names) {
  return names.map((name) => '- ' + name + ': ' + (catalog.get(name)?.description ?? '')).join('\n')
}
async function ask(task, visible, search) {
  const body = {
    model: MODEL, temperature: 0, max_tokens: 400, response_format: { type: 'json_object' },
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
  return { tools, tokens: data?.usage?.prompt_tokens ?? 0 }
}
const arms = { baseline: () => all, governed: (text) => router(text) }
const queue = []
for (const task of TASKS) for (const arm of Object.keys(arms)) for (let run = 1; run <= 3; run += 1) queue.push({ task, arm, run })
const results = []
let cursor = 0
async function worker() {
  while (cursor < queue.length) {
    const item = queue[cursor]; cursor += 1
    const visible = arms[item.arm](item.task.text)
    let rounds = 1, tokens = 0, chosen = [], error = null
    try {
      const first = await ask(item.task, visible)
      tokens += first.tokens; chosen = first.tools
      if (!item.task.expected.every((n) => chosen.includes(n))) {
        rounds = 2
        const search = searchCatalog(catalog, item.task.text, 10).items.map((entry) => entry.name)
        const second = await ask(item.task, visible, search)
        tokens += second.tokens; chosen = second.tools
      }
    } catch (e) { error = String(e?.message ?? e) }
    const success = error === null && item.task.expected.every((n) => chosen.includes(n))
    results.push({ id: item.task.id, arm: item.arm, run: item.run, rounds, tokens, success, chosen, error })
  }
}
await Promise.all([worker(), worker(), worker()])
const summary = {}
for (const arm of Object.keys(arms)) {
  const rows = results.filter((r) => r.arm === arm)
  summary[arm] = { n: rows.length, success: rows.filter((r) => r.success).length / rows.length, rounds: rows.reduce((s, r) => s + r.rounds, 0) / rows.length, tokens: Math.round(rows.reduce((s, r) => s + r.tokens, 0) / rows.length) }
}
console.log('arm       success  rounds  avgPromptTokens')
for (const [arm, s] of Object.entries(summary)) console.log(arm.padEnd(9), (s.success * 100).toFixed(1).padStart(6) + '%', s.rounds.toFixed(2).padStart(7), String(s.tokens).padStart(15))
writeFileSync(join(process.cwd(), 'docs', 'plugin-selection-ab-20261212.json'), JSON.stringify({ tasks: TASKS, results, summary }, null, 2) + '\n', 'utf8')
console.log('wrote docs/plugin-selection-ab-20261212.json')
