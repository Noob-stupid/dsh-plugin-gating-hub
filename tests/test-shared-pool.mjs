import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { detectSharedPool, sharedNames } from '../lib/server/agent/shared-pool.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'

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

// ⑤ 空输入不炸
{
  assert.deepEqual(detectSharedPool({}), [])
  assert.deepEqual(sharedNames(null), [])
  console.log('PASS ⑤ empty input yields empty pool')
}
