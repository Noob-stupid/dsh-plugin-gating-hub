// 路由 A/B 评测 harness（2026-12-03）
//
// 三个对照臂（同一批任务、同一目录）：
//   A baseline：全部工具可见（现状）；
//   B governed：能力组治理后的选择（我们的方案）；
//   C random  ：与 B 相同数量、随机抽样（分离“少给工具”与“选得准”）。
//
// 指标：覆盖率（该用的工具是否都在）、precision（选中里该用的占比）、
//       schema 字节、可见工具数、需要 search/activate 的额外轮数。
// 说明：这是检索层 A/B，不是模型任务成功率；模型 A/B 用同一任务集另跑。

import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups, matchCapabilityGroups } from '../lib/server/agent/capability.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'

const T = (name, description, props) => ({ name, description, parameters: { type: 'object', properties: props } })
const schemas = [
  T('mcp__openviking__search', 'Search long-term memory and resources', { query: { type: 'string' } }),
  T('mcp__openviking__read', 'Read memory files by URI', { uris: { type: 'array' } }),
  T('mcp__openviking__write', 'Write content into memory files', { uri: { type: 'string' }, content: { type: 'string' } }),
  T('mcp__openviking__add_resource', 'Add a URL or file as a resource', { path: { type: 'string' } }),
  T('mcp__openviking__find', 'Semantic search across memories', { query: { type: 'string' } }),
  T('hw_get_assembly', 'Read the current hardware assembly', {}),
  T('hw_edit_assembly', 'Place, move or wire components', { action: { type: 'object' } }),
  T('hw_run_simulation', 'Run a hardware project simulation', { projectPath: { type: 'string' }, duration: { type: 'number' } }),
  T('hw_save_project', 'Save a hardware project', { project: { type: 'object' } }),
  T('hw_list_projects', 'List built-in hardware projects', {}),
  T('hw_set_occlusion', 'Occlude or clear a sensor', { componentId: { type: 'string' }, occluded: { type: 'boolean' } }),
  T('connection_send', 'Send a message to the peer session', { text: { type: 'string' } }),
  T('connection_peer_work', 'Read what the peer is doing', {}),
  T('connection_conventions', 'Read agreed conventions', { keyword: { type: 'string' } }),
  T('connection_declare', 'Declare a shared convention', { text: { type: 'string' }, topic: { type: 'string' } }),
  T('connection_card_tool', 'Call a card tool on the connection', { tool: { type: 'string' }, args: { type: 'object' } }),
  T('read', 'Read a text file', { file_path: { type: 'string' } }),
  T('write', 'Write a text file', { file_path: { type: 'string' }, content: { type: 'string' } }),
  T('edit', 'Edit a text file in place', { file_path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' } }),
  T('glob', 'Find files by glob', { pattern: { type: 'string' } }),
  T('grep', 'Search file contents', { pattern: { type: 'string' }, path: { type: 'string' } }),
  T('pwsh', 'Run a PowerShell command', { command: { type: 'string' } }),
  T('web_search', 'Search the web', { queries: { type: 'array' } }),
  T('web_fetch', 'Fetch a web page', { url: { type: 'string' } }),
  T('plugin_console_tool_search', 'Search the tool catalog', { query: { type: 'string' } }),
  T('plugin_console_tool_activate', 'Activate tools found by search', { names: { type: 'array' } }),
  T('plugin_console_auto_plan', 'Plan a task from capabilities', { taskText: { type: 'string' } }),
  T('mcp__openviking__remember', 'Store a message in memory', { messages: { type: 'array' } }),
  T('mcp__openviking__forget', 'Delete a memory URI', { uri: { type: 'string' } }),
  T('mcp__openviking__grep', 'Regex search inside memory files', { uri: { type: 'string' }, pattern: { type: 'array' } }),
  T('hw_network_control', 'Start or stop virtual network devices', { action: { type: 'string' } }),
  T('hw_network_set_reading', 'Set a sensor reading', { componentId: { type: 'string' }, reading: { type: 'object' } }),
  T('hw_inject_fault', 'Inject a hardware fault', { target: { type: 'string' }, type: { type: 'string' } }),
  T('connection_card_tool_list', 'List card tools', {}),
  T('connection_send_urgent', 'Send an urgent peer message', { text: { type: 'string' } }),
  T('connection_peer_list', 'List peer sessions', {}),
  T('connection_work_status', 'Read peer work status', {}),
]

const catalog = buildCatalog(schemas)
const capabilities = buildCapabilityCatalog(catalog)
const groups = buildCapabilityGroups(capabilities)
const allNames = [...catalog.keys()]

const tasks = [
  { id: 'mem-search', text: '在长期记忆里搜一下上次的部署结论', expected: ['mcp__openviking__search', 'mcp__openviking__find'] },
  { id: 'mem-write', text: '把这段结论写进记忆文件并记住', expected: ['mcp__openviking__write', 'mcp__openviking__remember'] },
  { id: 'mem-resource', text: '把这个 GitHub 仓库加进资源库', expected: ['mcp__openviking__add_resource'] },
  { id: 'mem-read', text: '读一下这条记忆的原文', expected: ['mcp__openviking__read'] },
  { id: 'hw-assembly', text: '看看当前硬件装配里有哪些器件和连线', expected: ['hw_get_assembly'] },
  { id: 'hw-wire', text: '把 PIR 的 OUT 连到 ESP32 的 E4，然后保存项目', expected: ['hw_edit_assembly', 'hw_save_project'] },
  { id: 'hw-sim', text: '跑一下这个硬件项目 5 秒仿真', expected: ['hw_run_simulation'] },
  { id: 'hw-occlude', text: '模拟有人挡住座位传感器', expected: ['hw_set_occlusion'] },
  { id: 'hw-net', text: '启动联网设备，让它开始上报', expected: ['hw_network_control'] },
  { id: 'peer-msg', text: '把接口变更发给对端会话', expected: ['connection_send'] },
  { id: 'peer-status', text: '看看对端现在在改哪些文件', expected: ['connection_peer_work'] },
  { id: 'peer-conv', text: '查一下我们约定的字段名', expected: ['connection_conventions'] },
  { id: 'peer-declare', text: '把坐标单位约定写进共享公约', expected: ['connection_declare'] },
  { id: 'file-read', text: '读一下 package.json', expected: ['read'] },
  { id: 'file-search', text: '在仓库里找所有 .mjs 文件里的 TODO', expected: ['glob', 'grep'] },
  { id: 'file-edit', text: '把这个配置项改成新值', expected: ['edit'] },
  { id: 'web', text: '搜一下 DSH 最新版本并打开官网', expected: ['web_search', 'web_fetch'] },
  { id: 'shell', text: '跑一下 git status 看看工作区', expected: ['pwsh'] },
  { id: 'plan', text: '帮我把这个任务拆成可执行的步骤', expected: ['plugin_console_auto_plan'] },
  { id: 'catalog', text: '工具目录里有没有能发邮件的工具', expected: ['plugin_console_tool_search'] },
]

function schemaBytesOf(names) {
  return names.reduce((sum, name) => sum + (catalog.get(name)?.schemaBytes ?? 0), 0)
}
function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
function randomSubset(taskId, count) {
  const rand = rng(taskId.split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7))
  const pool = [...allNames]
  for (let i = pool.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]] }
  return pool.slice(0, count)
}

const CORE = ['read', 'write', 'edit', 'glob', 'grep', 'pwsh', 'web_search', 'web_fetch', 'plugin_console_tool_search', 'plugin_console_tool_activate']
// 共享池：同时出现在 >=2 个组里的工具（跨组共用件），常驻、不占名额。
const groupCount = new Map()
for (const group of groups) for (const member of group.members ?? []) groupCount.set(member.name, (groupCount.get(member.name) ?? 0) + 1)
const SHARED = [...groupCount.entries()].filter(([, n]) => n >= 2).map(([name]) => name)
const arms = { baseline: [], oracle: [], governed: [], expand: [], hybrid: [], random: [] }
for (const task of tasks) {
  const governed = selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: CORE, hiddenTools: [],
    maxActiveTools: 8, taskText: task.text, capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
  const random = randomSubset(task.id, Math.max(1, governed.length))
  const matched = matchCapabilityGroups(task.text, groups)
  // 低置信扩组：命中组的所有成员都放进来（不只正分词），宁可多给也不漏。
  const expand = [...new Set([...governed, ...matched.slice(0, 2).flatMap((group) => (group.members ?? []).map((member) => member.name))])].filter((name) => catalog.has(name))
  const hybrid = [...new Set([...governed, ...SHARED])].filter((name) => catalog.has(name))
  const oracle = task.expected
  for (const [arm, selected] of Object.entries({ baseline: allNames, oracle, governed, expand, hybrid, random })) {
    const hit = task.expected.filter((name) => selected.includes(name))
    const extraRounds = hit.length === task.expected.length ? 0 : 2
    arms[arm].push({
      covered: hit.length === task.expected.length,
      precision: selected.length === 0 ? 0 : hit.length / selected.length,
      count: selected.length,
      schemaBytes: schemaBytesOf(selected),
      extraRounds,
      missing: task.expected.filter((name) => !selected.includes(name)),
    })
  }
}

function summarize(rows) {
  const n = rows.length
  return {
    coverage: rows.filter((row) => row.covered).length / n,
    precision: rows.reduce((sum, row) => sum + row.precision, 0) / n,
    count: rows.reduce((sum, row) => sum + row.count, 0) / n,
    schemaBytes: rows.reduce((sum, row) => sum + row.schemaBytes, 0) / n,
    extraRounds: rows.reduce((sum, row) => sum + row.extraRounds, 0) / n,
  }
}

const summary = Object.fromEntries(Object.entries(arms).map(([arm, rows]) => [arm, summarize(rows)]))
const base = summary.baseline
console.log('臂          覆盖     precision  工具数   Schema(B)  额外轮数')
for (const [arm, m] of Object.entries(summary)) {
  console.log(arm.padEnd(10), (m.coverage * 100).toFixed(1).padStart(5) + '%', m.precision.toFixed(3).padStart(10), m.count.toFixed(1).padStart(7), Math.round(m.schemaBytes).toString().padStart(10), m.extraRounds.toFixed(2).padStart(9))
}
console.log('')
console.log('schema 降幅（governed vs baseline）:', ((1 - summary.governed.schemaBytes / base.schemaBytes) * 100).toFixed(1) + '%')
console.log('缺工具任务数:', Object.entries(arms).map(([arm, rows]) => arm + '=' + rows.filter((row) => !row.covered).length).join(' '))
console.log('共享池大小:', SHARED.length, '匹配组中位数:', (() => { const c = tasks.map((task) => matchCapabilityGroups(task.text, groups).length).sort((a, b) => a - b); return c[Math.floor(c.length / 2)] })())
for (const task of tasks) {
  const index = tasks.indexOf(task)
  if (!arms.governed[index].covered) console.log('MISS', task.id, 'expected=' + task.expected.join(','), 'missing=' + arms.governed[index].missing.join(','))
}
console.log('')
console.log(JSON.stringify(summary))
