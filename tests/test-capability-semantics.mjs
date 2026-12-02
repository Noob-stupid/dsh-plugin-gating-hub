import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups, matchCapabilityGroups, selectGroupCapabilities } from '../lib/server/agent/capability.js'
import { selectActiveTools, updateToolStats } from '../lib/server/agent/policy.js'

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
