import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { createAutoPlanTool, executionDecision } from '../lib/server/agent/auto-plan.js'
import { previewRuntimePlan } from '../lib/server/agent/planner.js'

const catalog = buildCatalog([
  { name: 'web_search', description: 'Search the web and return sources', parameters: { type: 'object', properties: { queries: { type: 'array' } }, required: ['queries'] } },
  { name: 'web_search_alt', description: 'Search the web for alternative sources', parameters: { type: 'object', properties: { queries: { type: 'array' } }, required: ['queries'] } },
  { name: 'web_fetch', description: 'Fetch a web page and return readable content', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  { name: 'write', description: 'Write a document', parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } }, required: ['file_path', 'content'] } },
])
const capabilities = buildCapabilityCatalog(catalog)
const capabilityGroups = buildCapabilityGroups(capabilities)
const writePlan = {
  ok: true,
  composite: { name: 'plugin_console_test_write', steps: [{ tool: 'web_search' }, { tool: 'write' }] },
}
const readPlan = {
  ok: true,
  composite: { name: 'plugin_console_test_read', steps: [{ tool: 'web_search' }, { tool: 'web_fetch' }] },
}

assert.equal(executionDecision(writePlan, 'suggest', capabilities).allowed, false)
assert.equal(executionDecision(writePlan, 'auto-read', capabilities).allowed, false)
assert.equal(executionDecision(writePlan, 'auto-safe', capabilities).allowed, true)
assert.equal(executionDecision(readPlan, 'auto-read', capabilities).allowed, true)
const unknownPlan = { ok: true, composite: { name: 'plugin_console_test_unknown', steps: [{ tool: 'mcp__billing__charge' }] } }
assert.equal(executionDecision(unknownPlan, 'auto-read', capabilities).allowed, false)
console.log('PASS ① execution modes separate read-only and write-capable plans')

const runtime = {
  status: 'running',
  config: { capabilitySemantics: { planningMode: 'suggest', maxGroupTools: 6 } },
  capabilities,
  capabilityGroups,
  compositeDefinitions: new Map(),
}
let applyCalls = 0
let failNextExecution = false
let executionSummary = 'Composite completed (1/1, 1ms)'
const applyPlan = (taskText, options = {}) => {
  applyCalls += 1
  const plan = previewRuntimePlan(runtime, taskText, {
    readOnly: runtime.config.capabilitySemantics.planningMode === 'auto-read',
    excludeTools: options.excludeTools ?? [],
  })
  runtime.compositeDefinitions.set(plan.composite.name, {
    execute: async () => {
      if (failNextExecution) {
        failNextExecution = false
        executionSummary = 'Composite stopped: web_search failed'
        return { ok: false, results: [{ tool: 'web_search', isError: true }] }
      }
      executionSummary = 'Composite completed (1/1, 1ms)'
      return { ok: true, results: [] }
    },
    output: { render: () => [{ type: 'text', text: executionSummary }] },
  })
  return { ok: true }
}
const suggestTool = createAutoPlanTool(runtime, { applyPlan })
const suggested = await suggestTool.execute({ taskText: '联网搜索生成调研报告', outputPath: 'D:/doc.md' }, { callId: 'root', token: Symbol('root'), signal: new AbortController().signal })
assert.equal(suggested.executed, false)
assert.equal(suggested.ok, true)
assert.equal(applyCalls, 0)
console.log('PASS ② suggest mode returns a plan without applying or executing it')

runtime.config.capabilitySemantics.planningMode = 'auto-read'
const blocked = await suggestTool.execute({ taskText: '联网搜索生成调研报告', outputPath: 'D:/doc.md' }, { callId: 'root', token: Symbol('root'), signal: new AbortController().signal })
assert.equal(blocked.executed, false)
assert.equal(blocked.ok, false)
assert.match(blocked.error, /auto-read/u)
assert.equal(applyCalls, 0)
console.log('PASS ③ auto-read blocks write plans before applying them')

const readExecuted = await suggestTool.execute({ taskText: '只读研究联网搜索' }, { callId: 'root', token: Symbol('root'), signal: new AbortController().signal })
assert.equal(readExecuted.ok, true)
assert.equal(readExecuted.executed, true)
assert.equal(readExecuted.plan.templateId, 'research_brief')
console.log('PASS ③b auto-read executes a no-write plan without outputPath')

applyCalls = 0
runtime.config.capabilitySemantics.planningMode = 'auto-safe'
const safeTool = suggestTool
const executed = await safeTool.execute({ taskText: '联网搜索生成调研报告', outputPath: 'D:/doc.md' }, { callId: 'root', token: Symbol('root'), signal: new AbortController().signal })
assert.equal(executed.ok, true)
assert.equal(executed.executed, true)
assert.equal(applyCalls, 1)
console.log('PASS ④ auto-safe applies and executes the approved plan definition')

failNextExecution = true
const replanned = await safeTool.execute({ taskText: '联网搜索生成调研报告', outputPath: 'D:/doc.md' }, { callId: 'root', token: Symbol('root'), signal: new AbortController().signal })
assert.equal(replanned.ok, true)
assert.equal(replanned.replanned, true)
assert.equal(replanned.attempts, 2)
assert.match(replanned.initialError, /web_search failed/u)
console.log('PASS ⑤ a failed source triggers one fallback plan without that tool')
