import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { detectSharedPool, sharedNames } from '../lib/server/agent/shared-pool.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'
import { buildObservedGroups, tracesFromEvents } from '../lib/server/agent/observed-groups.js'

// ① 跨组计数：同一工具出现在 >=2 个组 ⇒ 共享
{
  const pool = detectSharedPool({
    groups: [
      { id: 'g1', members: [{ name: 'mcp__x__search' }, { name: 'hw_a' }] },
      { id: 'g2', members: [{ name: 'mcp__x__search' }, { name: 'hw_b' }] },
    ],
  })
  assert.deepEqual(sharedNames(pool), ['mcp__x__search'])
  assert.ok(pool[0].reasons.includes('groups:2'))
  console.log('PASS ① a tool in two groups enters the shared pool')
}

// ② 手动配置 + 跨领域能力卡
{
  const pool = detectSharedPool({
    manual: ['connection_card_tool'],
    capabilities: [{ name: 'openviking_search', domains: ['memory', 'research'] }, { name: 'hw_get_assembly', domains: ['hardware'] }],
  })
  assert.deepEqual(sharedNames(pool).sort(), ['connection_card_tool', 'openviking_search'])
  assert.ok(pool.find((item) => item.name === 'openviking_search').reasons.includes('domains:2'))
  console.log('PASS ② manual list and multi-domain capabilities are shared')
}

// ③ 遥测：同一工具在两个不同 agent/会话里用过 ⇒ 共享
{
  const pool = detectSharedPool({
    events: [
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a1', isError: false },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a2', isError: false },
      { kind: 'execute', tool: 'hw_once', agentId: 'a1', isError: false },
    ],
  })
  assert.deepEqual(sharedNames(pool), ['mcp__x__find'])
  assert.ok(pool[0].reasons.includes('agents:2'))
  console.log('PASS ③ cross-session reuse promotes a tool to shared')
}

// ④ policy：共享工具常驻且不占名额；hidden 仍然优先
{
  const catalog = buildCatalog([
    { name: 'shared_tool', description: 'used across projects', parameters: { type: 'object', properties: {} } },
    { name: 'task_tool_a', description: 'task specific alpha', parameters: { type: 'object', properties: {} } },
    { name: 'task_tool_b', description: 'task specific beta', parameters: { type: 'object', properties: {} } },
  ])
  const capabilities = buildCapabilityCatalog(catalog)
  const groups = buildCapabilityGroups(capabilities)
  const active = selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: [], sharedTools: ['shared_tool'],
    hiddenTools: [], maxActiveTools: 1, taskText: 'task specific alpha', capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
  assert.ok(active.includes('shared_tool'), '共享工具必须常驻')
  assert.ok(active.includes('task_tool_a'), '任务工具仍应选中')
  assert.ok(active.length <= 2, '共享工具不应挤掉任务工具的名额：' + active.join(','))
  const hidden = selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: [], sharedTools: ['shared_tool'],
    hiddenTools: ['shared_tool'], maxActiveTools: 1, taskText: 'task specific alpha', capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
  assert.equal(hidden.includes('shared_tool'), false, '显式 hidden 必须优先于共享池')
  console.log('PASS ④ shared tools stay visible without consuming the active cap; hidden still wins')
}

// ⑥ 轨迹组：同一工具可同时属于 taxonomy 组与 observed 组（多对多）→ 进共享池
{
  const events = [
    { kind: 'execute', agentId: 's1', tool: 'hw_get_assembly', isError: false },
    { kind: 'execute', agentId: 's1', tool: 'hw_run_simulation', isError: false },
    { kind: 'execute', agentId: 's2', tool: 'hw_get_assembly', isError: false },
    { kind: 'execute', agentId: 's2', tool: 'hw_run_simulation', isError: false },
    { kind: 'execute', agentId: 's2', tool: 'read', isError: false },
  ]
  const traces = tracesFromEvents(events)
  const capabilities = [{ name: 'hw_get_assembly' }, { name: 'hw_run_simulation' }, { name: 'read' }]
  const observed = buildObservedGroups({ traces, capabilities })
  assert.equal(observed.length, 1)
  assert.deepEqual(observed[0].members.map((m) => m.name).sort(), ['hw_get_assembly', 'hw_run_simulation'])
  assert.equal(observed[0].kind, 'observed')
  const taxonomy = [{ id: 'tax', kind: 'taxonomy', members: [{ name: 'hw_get_assembly' }, { name: 'hw_run_simulation' }, { name: 'hw_x' }] }]
  const pool = detectSharedPool({ groups: [...taxonomy, ...observed], capabilities })
  assert.deepEqual(sharedNames(pool).sort(), ['hw_get_assembly', 'hw_run_simulation'])
  assert.ok(pool.every((item) => item.reasons.some((reason) => reason.startsWith('groups:'))))
  console.log('PASS ⑥ observed groups overlap taxonomy (many-to-many) and feed the shared pool')
}

// ⑥b 上限：最多保留 max 个，manual 优先，其余按跨组/领域/会话得分
{
  const capabilities = Array.from({ length: 10 }, (_, i) => ({ name: 't' + i }))
  const groups = capabilities.flatMap((item) => [
    { id: 'g1-' + item.name, members: [{ name: item.name }, { name: 't0' }] },
    { id: 'g2-' + item.name, members: [{ name: item.name }, { name: 't0' }] },
  ])
  const pool = detectSharedPool({ groups, capabilities, manual: ['t9'], max: 3 })
  assert.equal(pool.length, 3)
  assert.equal(pool[0].name, 't9', 'manual 优先级最高')
  assert.equal(pool[1].name, 't0', '跨组命中最多的排第二')
  assert.ok(pool.every((item) => Number.isFinite(item.score)))
  const unlimited = detectSharedPool({ groups, capabilities, max: Number.POSITIVE_INFINITY })
  assert.equal(unlimited.length, 10)
  console.log('PASS ⑥b shared pool cap keeps the highest-signal tools (manual first)')
}

// ⑦ 只出现一次的轨迹不成组（support 门槛）与空输入不炸
{
  const once = buildObservedGroups({ traces: [['a', 'b']], capabilities: [{ name: 'a' }, { name: 'b' }] })
  assert.deepEqual(once, [], 'support < 2 不成组')
  assert.deepEqual(detectSharedPool({}), [])
  assert.deepEqual(sharedNames(null), [])
  console.log('PASS ⑦ single-occurrence trace does not form a group; empty input is safe')
}
