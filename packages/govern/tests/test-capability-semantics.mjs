import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups, matchCapabilityGroups, selectGroupCapabilities } from '../lib/server/agent/capability.js'
import { selectActiveTools, updateToolStats } from '../lib/server/agent/policy.js'
import { resolveGroupImport } from '../lib/server/agent/group-import.js'
import { buildGroupProposals } from '../lib/server/agent/group-reflect.js'

const schemas = [
  {
    name: 'water_model_optimizer',
    description: 'Optimize physical water modeling parameters and return readings',
    parameters: { type: 'object', properties: { projectPath: { type: 'string' }, duration: { type: 'number' } } },
  },
  {
    name: 'spatial_grid_optimizer',
    description: 'Optimize spatial modeling grids and geometry',
    parameters: { type: 'object', properties: { geometry: { type: 'object' }, resolution: { type: 'number' } } },
  },
  {
    name: 'financial_model_optimizer',
    description: 'Optimize financial modeling assumptions',
    parameters: { type: 'object', properties: { portfolio: { type: 'object' } } },
  },
  {
    name: 'alpha_robotics_arm',
    description: 'Control robotic arm joints and servo motors',
    parameters: { type: 'object', properties: { joints: { type: 'array' } } },
  },
  {
    name: 'beta_servo_controller',
    description: 'Control servo motors and robotic arm actuators',
    parameters: { type: 'object', properties: { motors: { type: 'array' } } },
  },
  {
    name: 'web_search',
    description: 'Search the web for current information and return sources',
    parameters: { type: 'object', properties: { queries: { type: 'array' } } },
  },
  {
    name: 'web_fetch',
    description: 'Fetch a web page and return readable content',
    parameters: { type: 'object', properties: { url: { type: 'string' } } },
  },
  {
    name: 'mcp__openviking__add_resource',
    description: 'Add a resource to long-term memory and index it',
    parameters: { type: 'object', properties: { path: { type: 'string' } } },
  },
]
const catalog = buildCatalog(schemas)
const capabilities = buildCapabilityCatalog(catalog)
const groups = buildCapabilityGroups(capabilities)

assert.equal(capabilities.get('water_model_optimizer').family, 'geoscience-modeling')
assert.ok(capabilities.get('mcp__openviking__add_resource').riskHints.includes('write'), 'add_resource must be write-risk')
assert.equal(capabilities.get('spatial_grid_optimizer').family, 'geoscience-modeling')
assert.notEqual(capabilities.get('financial_model_optimizer').family, 'geoscience-modeling')
const geoscienceGroup = groups.find((group) => group.id === 'geoscience-modeling')
assert.ok(geoscienceGroup)
assert.deepEqual(geoscienceGroup.members.map((item) => item.name).sort(), ['spatial_grid_optimizer', 'water_model_optimizer'])
console.log('PASS ① water and spatial modeling form one geoscience collaboration group')

const autoGroup = groups.find((group) => group.kind === 'auto' && group.members.some((item) => item.name === 'alpha_robotics_arm'))
assert.ok(autoGroup)
assert.equal(autoGroup.members.some((item) => item.name === 'beta_servo_controller'), true)
console.log('PASS ①b unknown robotics capabilities are clustered automatically from shared features')

const matched = matchCapabilityGroups('请用水建模和空间建模完成仿真', groups)
assert.equal(matched[0]?.id, 'geoscience-modeling')
const selected = selectGroupCapabilities('请用水建模和空间建模完成仿真', capabilities, groups)
assert.deepEqual(selected.names.sort(), ['spatial_grid_optimizer', 'water_model_optimizer'])
assert.equal(selected.names.includes('financial_model_optimizer'), false)
console.log('PASS ② task selects only matching capabilities from the group')

const cross = selectGroupCapabilities('水建模并联网搜索最新资料', capabilities, groups)
assert.equal(cross.names.includes('water_model_optimizer'), true)
assert.equal(cross.names.includes('web_search'), true)
assert.ok(cross.groups.length >= 2)
console.log('PASS ②b one task can combine capabilities from multiple collaboration groups')

const lowConfidence = buildCapabilityGroups(capabilities, { minConfidence: 0.99 })
assert.equal(lowConfidence.length, 0)
console.log('PASS ③ low-confidence groups are not auto-expanded')

const active = selectActiveTools({
  available: catalog,
  governanceTools: [],
  baselineTools: [],
  protectedTools: [],
  hiddenTools: [],
  maxActiveTools: 4,
  taskText: '水建模和空间建模',
  capabilities,
  capabilityGroups: groups,
  capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
})
assert.equal(active.includes('water_model_optimizer'), true)
assert.equal(active.includes('spatial_grid_optimizer'), true)
assert.equal(active.includes('financial_model_optimizer'), false)
const hiddenActive = selectActiveTools({
  available: catalog,
  governanceTools: [],
  baselineTools: [],
  protectedTools: [],
  hiddenTools: ['water_model_optimizer'],
  maxActiveTools: 4,
  taskText: '水建模和空间建模',
  capabilities,
  capabilityGroups: groups,
  capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
})
assert.equal(hiddenActive.includes('water_model_optimizer'), false)
console.log('PASS ④ smart selection expands matching group members without overriding hidden tools')

// ⑤ 分组纯度：不同插件（openviking / hw）的工具不能被凑进同一个组
{
  const mixed = buildCatalog([
    { name: 'mcp__openviking__write', description: 'Write content into memory and index it', parameters: { type: 'object', properties: { uri: { type: 'string' }, content: { type: 'string' } } } },
    { name: 'mcp__openviking__read', description: 'Read content from memory files', parameters: { type: 'object', properties: { uris: { type: 'array' } } } },
    { name: 'hw_save_project', description: 'Save a hardware assembly project with content', parameters: { type: 'object', properties: { project: { type: 'object' } } } },
    { name: 'hw_get_assembly', description: 'Read the current hardware assembly and content', parameters: { type: 'object', properties: {} } },
  ])
  const mixedGroups = buildCapabilityGroups(buildCapabilityCatalog(mixed))
  const familyOf = (name) => name.startsWith('mcp__openviking__') ? 'openviking' : name.startsWith('hw_') ? 'hw' : 'core'
  for (const group of mixedGroups) {
    const families = new Set(group.members.map((member) => familyOf(member.name)))
    assert.equal(families.size, 1, `group ${group.id} mixes families: ${[...families].join(',')}`)
  }
  console.log('PASS ⑤ grouping stays inside one package family (no cross-plugin fake groups)')
}

// ⑥ 用户自定义协作组：显式导入即生效，且成员按现有工具过滤
{
  const custom = buildCapabilityGroups(capabilities, {
    customGroups: [{ id: 'my-research-flow', label: '我的调研流程', members: ['mcp__openviking__add_resource', 'web_search', 'not_a_tool'] }],
  })
  const mine = custom.find((group) => group.id === 'my-research-flow')
  assert.ok(mine, 'custom group missing')
  assert.equal(mine.kind, 'custom')
  assert.deepEqual(mine.members.map((item) => item.name).sort(), ['mcp__openviking__add_resource', 'web_search'], 'unknown member must be filtered out')
  const picked = selectGroupCapabilities('调研并记住资料', capabilities, custom)
  assert.ok(picked.names.includes('mcp__openviking__add_resource'), 'custom group must drive selection')
  console.log('PASS ⑥ user-imported capability groups are honored and validated')
}

// ⑥b 导入时缺失的成员要给出可执行的去处（包名 + 市场搜索词）
{
  const resolved = resolveGroupImport(new Set(['hw_get_assembly', 'web_search']), {
    id: 'my-flow', label: '我的流程', members: ['hw_get_assembly', 'web_search', 'mcp__openviking__write', 'unknown_tool'],
  })
  assert.equal(resolved.ok, true)
  assert.deepEqual(resolved.group.members.sort(), ['hw_get_assembly', 'web_search'])
  assert.deepEqual(resolved.missing.map((item) => item.name).sort(), ['mcp__openviking__write', 'unknown_tool'])
  const ov = resolved.missing.find((item) => item.name === 'mcp__openviking__write')
  assert.equal(ov.packageName, '@openviking/dsh-memory-plugin')
  assert.equal(resolved.missing.find((item) => item.name === 'unknown_tool').packageName, null)
  console.log('PASS ⑥b imported group reports missing members with package hints')
}

// ⑥c 反思：从遥测提出新组/合并/移出，但只提议不自动生效
{
  const ev = (agentId, tool, isError = false) => ({ kind: 'execute', agentId, tool, isError })
  const events = []
  for (let i = 0; i < 4; i += 1) events.push(ev('a', 'hw_get_assembly'), ev('a', 'hw_run_simulation'))
  for (let i = 0; i < 20; i += 1) events.push(ev('b', 'web_search'))
  const proposals = buildGroupProposals(events, [
    { id: 'g1', label: '组一', members: [{ name: 'hw_get_assembly' }, { name: 'hw_run_simulation' }, { name: 'hw_save_project' }] },
    { id: 'g2', label: '组二', members: [{ name: 'hw_get_assembly' }, { name: 'hw_run_simulation' }, { name: 'hw_extra' }] },
  ])
  const kinds = new Set(proposals.map((item) => item.kind))
  assert.ok(kinds.has('merge'), '应提出合并建议')
  assert.ok(kinds.has('remove'), '应提出移出建议（hw_save_project 在窗口内 0 次使用）')
  const remove = proposals.find((item) => item.kind === 'remove')
  assert.equal(remove.member, 'hw_save_project')
  assert.ok(proposals.every((item) => item.evidence.length > 0), '每条建议都要带证据')
  // 新建：没有现成组覆盖 read→grep 时也会提议
  const fresh = buildGroupProposals([ev('c', 'read'), ev('c', 'grep'), ev('c', 'read'), ev('c', 'grep')], [])
  assert.ok(fresh.some((item) => item.kind === 'new' && item.members.join(',') === 'grep,read'), JSON.stringify(fresh))
  console.log('PASS ⑥c reflection proposes new/merge/remove groups with evidence (proposal only)')
}

// ⑥d 合并提议：采纳后的并集组不能再和原组合并（包含关系跳过），标签不许递归套“合并：”
{
  const members = (...names) => names.map((name) => ({ name }))
  const a = { id: 'g-a', label: '组 A', kind: 'taxonomy', confidence: 0.8, members: members('a1', 'a2', 'a3') }
  const b = { id: 'g-b', label: '组 B', kind: 'taxonomy', confidence: 0.8, members: members('a2', 'a3', 'a4') }
  const first = buildGroupProposals([], [a, b])
  const merges = first.filter((item) => item.kind === 'merge')
  assert.equal(merges.length, 1, 'A/B 重叠 2/3 应只产生一条合并提议')
  assert.equal(merges[0].label.startsWith('合并：合并：'), false)

  const union = { id: 'custom:merge', label: merges[0].label, kind: 'custom', confidence: 1, members: members('a1', 'a2', 'a3', 'a4') }
  const after = buildGroupProposals([], [a, b, union])
  assert.equal(after.filter((item) => item.kind === 'merge').length, 0, '采纳后的并集组与原组是包含关系，不得再提议合并')

  const c = { id: 'g-c', label: '组 C', kind: 'taxonomy', confidence: 0.8, members: members('a3', 'a4', 'a5') }
  const chained = buildGroupProposals([], [union, c]).filter((item) => item.kind === 'merge')
  assert.ok(chained.length >= 1)
  assert.equal(chained[0].label.includes('合并：合并：'), false, '标签必须去掉旧前缀：' + chained[0].label)
  console.log('PASS ⑥d merge proposals skip containment, dedupe by members and strip label prefixes')
}

// ⑦ 单独可用：组内任何一个成员在"直接点名"时都必须能被选中（分组不能把单工具藏起来）
{
  for (const group of groups) {
    for (const member of group.members) {
      const picked = selectActiveTools({
        available: catalog,
        governanceTools: [],
        baselineTools: [],
        protectedTools: [],
        hiddenTools: [],
        maxActiveTools: 6,
        taskText: member.name,
        capabilities,
        capabilityGroups: groups,
        capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
      })
      assert.ok(picked.includes(member.name), `group ${group.id} member ${member.name} is not selectable on its own`)
    }
  }
  console.log('PASS ⑦ every group member stays individually selectable')
}

const toolStats = new Map()
for (let index = 0; index < 3; index += 1) updateToolStats(toolStats, 'water_model_optimizer', false)
for (let index = 0; index < 3; index += 1) updateToolStats(toolStats, 'spatial_grid_optimizer', true)
const feedbackActive = selectActiveTools({
  available: catalog,
  governanceTools: [],
  baselineTools: [],
  protectedTools: [],
  hiddenTools: [],
  maxActiveTools: 1,
  taskText: '水建模和空间建模',
  capabilities,
  capabilityGroups: groups,
  capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  toolStats,
})
assert.equal(feedbackActive.includes('water_model_optimizer'), true)
assert.equal(feedbackActive.includes('spatial_grid_optimizer'), false)
console.log('PASS ⑤ successful tools gain priority while repeatedly failing tools are deprioritized')

// ⑧ 分组来源（origin/evidence）只做展示，但必须原样带到面板上
{
  const withOrigin = buildCapabilityGroups(capabilities, {
    customGroups: [
      { id: 'adopted-flow', label: '采纳组', members: ['web_search', 'water_model_optimizer'], origin: 'proposal', evidence: '相邻调用 2 个工具成组' },
      { id: 'imported-flow', label: '导入组', members: ['web_search'], origin: 'import' },
      { id: 'legacy-flow', label: '旧组', members: ['web_search'] },
    ],
  })
  const adopted = withOrigin.find((group) => group.id === 'adopted-flow')
  const imported = withOrigin.find((group) => group.id === 'imported-flow')
  const legacy = withOrigin.find((group) => group.id === 'legacy-flow')
  assert.equal(adopted.origin, 'proposal')
  assert.equal(adopted.evidence, '相邻调用 2 个工具成组')
  assert.equal(imported.origin, 'import')
  assert.equal(imported.evidence, undefined)
  assert.equal(legacy.origin, undefined)
  // 来源不参与匹配：带来源与不带来源的同一批组，选中结果必须一致
  const plain = buildCapabilityGroups(capabilities, {
    customGroups: [
      { id: 'adopted-flow', label: '采纳组', members: ['web_search', 'water_model_optimizer'] },
      { id: 'imported-flow', label: '导入组', members: ['web_search'] },
      { id: 'legacy-flow', label: '旧组', members: ['web_search'] },
    ],
  })
  assert.deepEqual(
    selectGroupCapabilities('水建模和空间建模', capabilities, withOrigin).names,
    selectGroupCapabilities('水建模和空间建模', capabilities, plain).names,
  )
  console.log('PASS ⑧ group origin/evidence reach the panel without affecting selection')
}

// ⑨ 中文「任务看板」意图能命中 task_board_create（2026-12-12，P10 回归）
{
  const boardSchemas = [
    { name: 'task_board_create', description: 'Create a task board task (task / board / todo)', parameters: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'read', description: 'Read a workspace file', parameters: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'write', description: 'Write a workspace file', parameters: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'pwsh', description: 'Run a PowerShell command', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  ]
  const boardCatalog = buildCatalog(boardSchemas)
  const boardCapabilities = buildCapabilityCatalog(boardCatalog)
  const boardGroups = buildCapabilityGroups(boardCapabilities)
  const selected = selectActiveTools({
    available: boardCatalog, governanceTools: [], baselineTools: [], protectedTools: ['read'], hiddenTools: [],
    maxActiveTools: 5, taskText: '在任务看板里新建一个任务，安排后续测试',
    capabilities: boardCapabilities, capabilityGroups: boardGroups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 4 },
  })
  assert.ok(selected.includes('task_board_create'), '任务看板意图没有选中 task_board_create：' + selected.join(','))
  console.log('PASS ⑨ Chinese task-board intent selects task_board_create')
}

{
  const { CORE, TASKS, SCHEMAS } = await import('../scripts/eval-tasks.mjs')
  const available = buildCatalog(SCHEMAS)
  const capabilities = buildCapabilityCatalog(available)
  const capabilityGroups = buildCapabilityGroups(capabilities)
  const select = (taskText, maxActiveTools = 8, hiddenTools = []) => selectActiveTools({
    available, capabilities, capabilityGroups, protectedTools: CORE, taskText, maxActiveTools, hiddenTools,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
  const missing = TASKS.filter(({ text, expected }) => !expected.every((name) => select(text).includes(name)))
  assert.deepEqual(missing.map((task) => task.id), [])
  const memory = ['mcp__openviking__find', 'mcp__openviking__search']
  for (const text of ['检索一下之前存的笔记', '翻翻长期记忆里的资料', '在长期记忆里搜一下上次的部署结论']) {
    const chosen = select(text, 2).filter((name) => !CORE.includes(name))
    assert.deepEqual(chosen.sort(), memory, text + ' ' + chosen)
    assert.ok(!select(text, 2, [memory[0]]).includes(memory[0]))
  }
  assert.ok(select('通知另一个智能体', 2).includes('connection_send'))
  assert.ok(select('列出协作者正在修改的文件', 2).includes('connection_peer_work'))
  assert.ok(!select('检索网页上的最新新闻').includes(memory[0]))
  console.log('PASS fixed 20/20 initial coverage and Chinese intent checks with a two-tool budget')
}
// ⑩ issue #37：observed 组成员缺 aliases/domains/features 会让任务文本匹配直接抛 TypeError
{
  const { buildObservedGroups } = await import('../lib/server/agent/observed-groups.js')
  const traces = [
    ['water_model_optimizer', 'spatial_grid_optimizer'],
    ['water_model_optimizer', 'spatial_grid_optimizer'],
  ]
  const observed = buildObservedGroups({ traces, capabilities })
  assert.equal(observed.length, 1)
  assert.equal(observed[0].kind, 'observed')
  for (const member of observed[0].members) {
    assert.ok(Array.isArray(member.aliases), 'observed member aliases must be an array')
    assert.ok(Array.isArray(member.domains), 'observed member domains must be an array')
    assert.ok(Array.isArray(member.features), 'observed member features must be an array')
  }
  const observedMatched = matchCapabilityGroups('请用水建模和空间建模完成仿真', observed)
  assert.ok(observedMatched.some((group) => group.kind === 'observed'), 'observed group must be matchable by task text')
  const observedSelected = selectGroupCapabilities('请用水建模和空间建模完成仿真', capabilities, observed)
  assert.deepEqual(observedSelected.names.sort(), ['spatial_grid_optimizer', 'water_model_optimizer'])
  // 经过 selectActiveTools（完整曝光路径）不能再抛
  const selectedWithObserved = selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: [], hiddenTools: [],
    maxActiveTools: 5, taskText: '请用水建模和空间建模完成仿真',
    capabilities, capabilityGroups: [...groups, ...observed],
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 4 },
  })
  assert.ok(Array.isArray(selectedWithObserved))
  // 兜底：即使旧数据/第三方构造的成员只有 { name }，匹配器也不能抛
  const bare = [{ id: 'observed:legacy', label: '轨迹协作：2 个工具', kind: 'observed', confidence: 0.7, members: [{ name: 'water_model_optimizer' }, { name: 'spatial_grid_optimizer' }] }]
  assert.doesNotThrow(() => matchCapabilityGroups('water_model_optimizer spatial_grid_optimizer', bare))
  assert.doesNotThrow(() => selectGroupCapabilities('water_model_optimizer spatial_grid_optimizer', capabilities, bare))
  console.log('PASS ⑩ observed group members carry arrays and bare { name } members no longer crash matching')
}
