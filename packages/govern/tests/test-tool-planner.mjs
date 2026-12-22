import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { planTask, TASK_TEMPLATES } from '../lib/server/agent/planner.js'

const catalog = buildCatalog([
  { name: 'water_model_optimizer', description: 'Return physical water modeling readings', parameters: { type: 'object', properties: { projectPath: { type: 'string' } } } },
  { name: 'spatial_grid_optimizer', description: 'Return spatial modeling grid artifacts', parameters: { type: 'object', properties: { geometry: { type: 'object' } } } },
  { name: 'web_search', description: 'Search the web and return sources', parameters: { type: 'object', properties: { queries: { type: 'array' } }, required: ['queries'] } },
  { name: 'web_fetch', description: 'Fetch a web page and return readable content', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  { name: 'memory_search', description: 'Search knowledge memory and return notes', parameters: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'write', description: 'Write a document', parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } } } },
])
const capabilities = buildCapabilityCatalog(catalog)
const groups = buildCapabilityGroups(capabilities)

const plan = planTask({
  taskText: '对比水建模和联网资料，生成调研报告',
  capabilities,
  capabilityGroups: groups,
  templates: [TASK_TEMPLATES.find((template) => template.id === 'multi_source_compare')],
})
assert.equal(plan.ok, true, JSON.stringify(plan.compatibility))
assert.equal(plan.templateId, 'multi_source_compare')
assert.equal(plan.composite.mode, 'dag')
assert.ok(plan.groups.length >= 2)
assert.ok(plan.composite.steps.filter((step) => step.id.startsWith('source_')).length >= 2)
const sink = plan.composite.steps.find((step) => step.id === 'write_document')
assert.equal(sink.tool, 'write')
assert.equal(sink.args.file_path, '${outputPath}')
assert.ok(sink.requires.length >= 2)
const webSource = plan.composite.steps.find((step) => step.tool === 'web_search')
assert.deepEqual(webSource.args, { queries: ['对比水建模和联网资料，生成调研报告'] })
assert.equal(plan.composite.steps.some((step) => step.tool === 'web_fetch'), false)
console.log('PASS ① task template plans a cross-group DAG with artifact handoff')

const brief = planTask({ taskText: '只读研究联网搜索', capabilities, capabilityGroups: groups })
assert.equal(brief.ok, true, JSON.stringify(brief.compatibility))
assert.equal(brief.templateId, 'research_brief')
assert.deepEqual(brief.composite.inputs, {})
assert.equal(brief.composite.steps.some((step) => step.tool === 'write'), false)
console.log('PASS ①b read-only template produces an executable no-write DAG')

const hiddenPlan = planTask({
  taskText: '对比水建模和联网资料，生成调研报告',
  capabilities,
  capabilityGroups: groups,
  hiddenTools: ['web_search', 'web_fetch'],
  templates: [TASK_TEMPLATES.find((template) => template.id === 'multi_source_compare')],
})
assert.equal(hiddenPlan.ok, false)
assert.ok(hiddenPlan.compatibility.issues.some((issue) => issue.includes('requires 2')))
console.log('PASS ② hidden capabilities cannot satisfy a cross-group template')

const noSink = new Map(capabilities)
noSink.delete('write')
const noSinkPlan = planTask({ taskText: '生成网页调研报告', capabilities: noSink, capabilityGroups: groups })
assert.equal(noSinkPlan.ok, false)
assert.ok(noSinkPlan.compatibility.issues.some((issue) => issue.includes('document sink')))
console.log('PASS ③ planning fails clearly when no compatible document sink exists')

const incompatible = new Map(capabilities)
incompatible.set('web_search', { ...capabilities.get('web_search'), outputs: ['binary'] })
incompatible.set('web_fetch', { ...capabilities.get('web_fetch'), outputs: ['binary'] })
const incompatiblePlan = planTask({ taskText: '联网搜索生成调研报告', capabilities: incompatible, capabilityGroups: groups })
assert.equal(incompatiblePlan.ok, false)
assert.ok(incompatiblePlan.compatibility.issues.some((issue) => issue.includes('text artifact')))
console.log('PASS ④ incompatible output contracts block the plan')
