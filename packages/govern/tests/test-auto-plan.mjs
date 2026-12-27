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

// ⑥ 多轮重规划：连续失败两次后第三次成功；用完重试次数就停
{
  const catalog2 = buildCatalog([
    { name: 'web_search', description: 'Search the web and return sources', parameters: { type: 'object', properties: { queries: { type: 'array' } }, required: ['queries'] } },
    { name: 'web_search_alt', description: 'Search the web for alternative sources', parameters: { type: 'object', properties: { queries: { type: 'array' } }, required: ['queries'] } },
    { name: 'web_search_third', description: 'Search the web with another engine', parameters: { type: 'object', properties: { queries: { type: 'array' } }, required: ['queries'] } },
    { name: 'write', description: 'Write a document', parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } }, required: ['file_path', 'content'] } },
  ])
  const capabilities2 = buildCapabilityCatalog(catalog2)
  const makeRuntime = (maxReplans) => ({
    status: 'running',
    config: { capabilitySemantics: { planningMode: 'auto-safe', maxGroupTools: 6, maxReplans } },
    capabilities: capabilities2,
    capabilityGroups: buildCapabilityGroups(capabilities2),
    compositeDefinitions: new Map(),
  })
  const makeTool = (runtime, failures) => {
    let remaining = failures
    const apply = (taskText, options = {}) => {
      const planned = previewRuntimePlan(runtime, taskText, { excludeTools: options.excludeTools ?? [] })
      runtime.compositeDefinitions.set(planned.composite.name, {
        execute: async () => {
          if (remaining > 0) {
            remaining -= 1
            return { ok: false, results: [{ tool: planned.composite.steps[0].tool, isError: true }] }
          }
          return { ok: true, results: [] }
        },
        output: { render: () => [{ type: 'text', text: 'done' }] },
      })
      return { ok: true }
    }
    return createAutoPlanTool(runtime, { applyPlan: apply })
  }
  const exec = { callId: 'root', token: Symbol('root'), signal: new AbortController().signal }

  const recovered = await makeTool(makeRuntime(3), 2).execute({ taskText: '联网搜索生成调研报告', outputPath: 'D:/doc.md' }, exec)
  assert.equal(recovered.ok, true)
  assert.equal(recovered.attempts, 3)
  assert.equal(recovered.replanned, true)
  console.log('PASS ⑥ two consecutive failures still recover on the third attempt')

  const exhausted = await makeTool(makeRuntime(2), 5).execute({ taskText: '联网搜索生成调研报告', outputPath: 'D:/doc.md' }, exec)
  assert.equal(exhausted.ok, false)
  assert.equal(exhausted.executed, true)
  assert.ok(exhausted.attempts <= 3, `重试次数不应超过 maxReplans+1，实际 ${exhausted.attempts}`)
  console.log('PASS ⑥b replanning stops at the configured retry budget')
}

// ⑦ 规划模式跟随 DSH 权限档位
{
  const { hostNeverAsks, hostPermissionOf, planningModeForHost } = await import('../lib/server/agent/host-permission.js')
  const { planningModeFor } = await import('../lib/server/agent/auto-plan.js')
  const agentOf = (events) => ({ id: 'a', session: { events } })
  const runtimeOf = (semantics) => ({ config: { capabilitySemantics: semantics }, agentStates: new Map(), ctx: {} })

  const readOnly = hostPermissionOf({}, agentOf([{ type: 'sandbox/mode', data: { mode: 'read-only' } }]))
  assert.equal(readOnly.level, 'read-only')
  assert.equal(planningModeForHost(readOnly), 'auto-read')
  const workspace = hostPermissionOf({}, agentOf([{ type: 'sandbox/mode', data: { mode: 'workspace-write' } }, { type: 'approval/policy', data: { policy: 'ask' } }]))
  assert.equal(planningModeForHost(workspace), 'auto-safe')
  assert.equal(hostNeverAsks(workspace), false)
  const full = hostPermissionOf({}, agentOf([{ type: 'sandbox/mode', data: { mode: 'danger-full-access' } }, { type: 'approval/policy', data: { policy: 'never' } }]))
  assert.equal(planningModeForHost(full), 'auto-safe')
  assert.equal(hostNeverAsks(full), true)

  // 真实 Session 没有 events 数组，必须走 snapshotEvents()。
  const snapshotAgent = {
    id: 'a',
    session: {
      seq: 2,
      snapshotEvents: () => [
        { type: 'sandbox/mode', data: { mode: 'danger-full-access' } },
        { type: 'approval/policy', data: { policy: 'never' } },
      ],
    },
  }
  const snapshot = hostPermissionOf({}, snapshotAgent)
  assert.equal(snapshot.level, 'full')
  assert.equal(hostNeverAsks(snapshot), true)

  // 没有事件时读 sandboxPolicy / approval 的会话解析口。
  const services = {
    get: (name) => name === 'sandboxPolicy'
      ? { resolve: () => ({ mode: 'workspace-write' }) }
      : name === 'approval'
        ? { config: { policy: 'ask' } }
        : null,
  }
  const fromServices = hostPermissionOf(services, { id: 'b', session: { seq: 0, snapshotEvents: () => [] } })
  assert.equal(fromServices.level, 'workspace')
  assert.equal(fromServices.approval, 'ask')

  // 只有 permission/preset 事件时，用预设表还原档位。
  const presetCtx = {
    get: (name) => name === 'permissionPresets'
      ? { resolve: () => ({ sandbox: 'read-only', approval: 'ask' }) }
      : null,
  }
  const fromPreset = hostPermissionOf(presetCtx, {
    id: 'c',
    session: { seq: 1, snapshotEvents: () => [{ type: 'permission/preset', data: { preset: 'read-only' } }] },
  })
  assert.equal(fromPreset.level, 'read-only')

  assert.equal(planningModeFor(runtimeOf({ planningMode: 'suggest', followHostPermission: true }), snapshotAgent), 'auto-safe')

  const agent = agentOf([{ type: 'sandbox/mode', data: { mode: 'read-only' } }])
  assert.equal(planningModeFor(runtimeOf({ planningMode: 'suggest', followHostPermission: true }), agent), 'auto-read')
  assert.equal(planningModeFor(runtimeOf({ planningMode: 'auto-safe', followHostPermission: false }), agent), 'auto-safe')
  assert.equal(planningModeFor(runtimeOf({ planningMode: 'suggest', followHostPermission: true }), agentOf([])), 'suggest')
  console.log('PASS ⑦ planning mode follows the DSH permission level unless the user opts out')
}

{
  const { planningModeFor } = await import('../lib/server/agent/auto-plan.js')
  const { planningPermissionOf, hostNeverAsks } = await import('../lib/server/agent/host-permission.js')
  const session = (id, parentSession, mode, policy) => ({ id, session: {
    header: { parentSession },
    events: [{ type: 'sandbox/mode', data: { mode } }, { type: 'approval/policy', data: { policy } }],
  } })
  const root = session('root', null, 'read-only', 'ask')
  const child = session('child', 'root', 'workspace-write', 'never')
  const grand = session('grand', 'child', 'danger-full-access', 'never')
  const runtime = {
    config: { capabilitySemantics: { followHostPermission: true, planningMode: 'auto-safe' } },
    agentStates: new Map([root, child, grand].map(agent => [agent.id, { agent }])),
  }
  assert.equal(planningModeFor(runtime, grand), 'auto-read')
  assert.equal(hostNeverAsks(planningPermissionOf(runtime, grand)), false)
  runtime.config.capabilitySemantics.followHostPermission = false
  assert.equal(planningModeFor(runtime, grand), 'auto-read', 'manual auto-safe cannot override parent')
  root.session.events[0].data.mode = 'danger-full-access'
  assert.equal(planningPermissionOf(runtime, grand).level, 'workspace')
  assert.equal(planningModeFor(runtime, grand), 'auto-safe')
  assert.equal(hostNeverAsks(planningPermissionOf(runtime, grand)), false)
  root.session.events[1].data.policy = 'never'
  assert.equal(hostNeverAsks(planningPermissionOf(runtime, grand)), true)
  grand.session.events[0].data.mode = 'read-only'
  assert.equal(planningModeFor(runtime, grand), 'auto-read')
  root.session.header.parentSession = 'grand'
  assert.equal(planningModeFor(runtime, grand), 'suggest', 'cyclic parent chain')
  runtime.agentStates.delete('root')
  assert.equal(planningModeFor(runtime, grand), 'suggest', 'disposed parent')
  assert.equal(planningModeFor(runtime, { session: { header: { origin: 'subagent' } } }), 'suggest')
  console.log('PASS delegated planner follows the most restrictive live permission and approval chain')
}
