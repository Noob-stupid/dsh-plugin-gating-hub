import { strict as assert } from 'node:assert'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const candidates = [
  process.env.DSH_HOST_PACKAGE_JSON,
  'D:/dsh/_npx-repair/official-asar/dsh/package.json',
  'D:/dsh/deepseek-harness/package.json',
].filter((value) => typeof value === 'string' && value !== '')
const hostPackage = candidates.find((file) => existsSync(file))
if (hostPackage === undefined) {
  console.log('SKIP real host tool-governance test — set DSH_HOST_PACKAGE_JSON to a DSH host package.json')
  process.exit(0)
}

const requireHost = createRequire(hostPackage)
const loadHost = async (name) => import(pathToFileURL(requireHost.resolve(name)).href)
const { Context } = await loadHost('@deepseek-ai/cordis')
const { default: SystemPrompt } = await loadHost('@deepseek-ai/dsh-system-prompt')
const { default: ToolRuntime } = await loadHost('@deepseek-ai/dsh-tools')
const { createScope } = await loadHost('@deepseek-ai/dsh-scope')

const home = mkdtempSync(join(tmpdir(), 'dsh-tool-governance-host-'))
process.env.DSH_HOME = home
const {
  TOOL_GOVERN_ACTIVATE,
  TOOL_GOVERN_SEARCH,
  getToolGovernanceState,
  startToolGovernance,
  stopToolGovernance,
  updateToolGovernanceConfig,
} = await import('../lib/server/agent/runtime.js')

const ctx = new Context()
let scope = null
let scope2 = null
let dispose = null
try {
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  if (typeof ctx.tools.setExecutor === 'function') {
    const native = await loadHost('@deepseek-ai/dsh-tool-executor-native')
    native.apply.inject = native.inject
    await ctx.plugin(native.apply)
  }
  const executeCall = async (input) => {
    if (typeof ctx.tools.selectExecutor === 'function') {
      const batch = await ctx.tools.execute({
        calls: [{ id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments) }],
        agent: input.agent,
        signal: input.signal,
      })
      return batch.results[0].result
    }
    return ctx.tools.execute(input)
  }
  for (let i = 0; i < 80; i += 1) {
    ctx.tools.register({
      name: `host_smoke_${i}`,
      description: i === 7 ? 'Query a database and return rows' : `Generic host smoke tool ${i}`,
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: { schema: { type: 'string' }, render: () => [{ type: 'text', text: 'ok' }] },
      execute: async () => 'ok',
    })
  }
  ctx.tools.register({
    name: 'host_dag_source',
    description: 'Produce structured data for a DAG',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: { schema: { type: 'object' }, render: (_args, value) => Array.isArray(value?.content) ? value.content : [{ type: 'text', text: 'source' }] },
    execute: async () => ({ content: [{ type: 'text', text: '{"value":"dag-ok"}' }], isError: false }),
  })
  ctx.tools.register({
    name: 'host_dag_sink',
    description: 'Consume structured data from a DAG',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { data: { type: 'object', description: 'DAG artifact' } },
      required: ['data'],
    },
    output: { schema: { type: 'string' }, render: () => [{ type: 'text', text: 'sink' }] },
    execute: async (args) => {
      if (args.data?.value !== 'dag-ok') throw new Error('bad DAG artifact')
      return 'dag-ok'
    },
  })
  for (const name of ['host_auto_search_a', 'host_auto_search_b']) {
    ctx.tools.register({
      name,
      description: 'Search the web and return sources',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: { queries: { type: 'array', items: { type: 'string' } } },
        required: ['queries'],
      },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      isConcurrencySafe: () => true,
      execute: async (args) => JSON.stringify({ query: args.queries[0] }),
    })
  }
  ctx.tools.register({
    name: 'host_auto_write',
    description: 'Write a document',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { file_path: { type: 'string' }, content: { type: 'string' } },
      required: ['file_path', 'content'],
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async (args) => `wrote ${args.content.length} chars`,
  })

  const agent = { id: 'host-smoke-agent' }
  scope = createScope(ctx, agent)
  agent.ctx = scope.ctx
  const wrapper = {
    get(name) {
      if (name === 'tools') return ctx.get('tools')
      if (name === 'agents') return { roots: () => [agent], list: () => [agent] }
      return undefined
    },
    on: (...args) => ctx.on(...args),
  }

  dispose = startToolGovernance(wrapper, { legacyExistingAgents: false })
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))

  const state = getToolGovernanceState()
  assert.equal(state.status, 'running')
  assert.equal(state.agents.length, 1)
  assert.ok(state.catalogCount >= 88, `catalogCount=${state.catalogCount}`)
  const usage = state.schemaUsage
  assert.ok(usage?.fullBytes > usage?.visibleBytes && usage.visibleBytes >= usage.reservedBytes)
  assert.equal(usage.visibleBytes, ctx.tools.schemas(agent).reduce((bytes, tool) => bytes + Buffer.byteLength(JSON.stringify(tool.parameters ?? {})), 0))
  console.log('MEASURE initial host fixture', JSON.stringify(usage))

  const agent2 = { id: 'host-smoke-agent-2' }
  scope2 = createScope(ctx, agent2)
  agent2.ctx = scope2.ctx
  ctx.emit('agent/created', { agent: agent2 })
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(getToolGovernanceState().agents.length, 2)
  assert.ok(ctx.tools.schemas(agent2).length <= 12)

  const visible = ctx.tools.schemas(agent).map((schema) => schema.name)
  assert.ok(visible.includes(TOOL_GOVERN_SEARCH))
  assert.ok(visible.includes(TOOL_GOVERN_ACTIVATE))
  assert.ok(visible.length <= 12, `visible=${visible.length}`)

  const signal = new AbortController().signal
  const found = await executeCall({
    callId: 'host-search-1',
    name: TOOL_GOVERN_SEARCH,
    arguments: { query: 'database', limit: 5 },
    agent,
    signal,
  })
  assert.equal(found.isError, false)
  assert.ok(found.content.some((block) => block.text.includes('host_smoke_7')))

  const activated = await executeCall({
    callId: 'host-activate-1',
    name: TOOL_GOVERN_ACTIVATE,
    arguments: { names: ['host_smoke_7'] },
    agent,
    signal,
  })
  assert.equal(activated.isError, false)
  assert.ok(ctx.tools.schemas(agent).some((schema) => schema.name === 'host_smoke_7'))

  const denied = await executeCall({
    callId: 'host-denied-1',
    name: 'host_smoke_8',
    arguments: {},
    agent,
    signal,
  })
  assert.equal(denied.isError, true)

  updateToolGovernanceConfig(wrapper, {
    composites: [{
      name: 'plugin_console_host_smoke_combo',
      description: 'Run two host smoke tools',
      inputs: { value: { type: 'string', description: 'Smoke value', required: true } },
      steps: [
        { tool: 'host_smoke_7', args: { value: '${value}' } },
        { tool: 'host_smoke_8', args: { value: '${value}' } },
      ],
      requiresConfirmation: false,
    }, {
      name: 'plugin_console_host_dag_combo',
      description: 'Pass a structured artifact between host tools',
      mode: 'dag',
      inputs: {},
      steps: [
        { id: 'source', capability: 'host.source', tool: 'host_dag_source', args: {}, requires: [], produces: { data: 'json' } },
        { id: 'sink', capability: 'host.sink', tool: 'host_dag_sink', args: { data: '${steps.source.data}' }, requires: ['source'], produces: {} },
      ],
      requiresConfirmation: false,
    }],
  })
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(getToolGovernanceState().compositeCount, 2)
  const compositeSearch = await executeCall({
    callId: 'host-composite-search',
    name: TOOL_GOVERN_SEARCH,
    arguments: { query: 'host smoke combo', limit: 5 },
    agent,
    signal,
  })
  assert.equal(compositeSearch.isError, false)
  assert.ok(compositeSearch.content.some((block) => block.text.includes('plugin_console_host_smoke_combo')))
  const compositeActivation = await executeCall({
    callId: 'host-composite-activate',
    name: TOOL_GOVERN_ACTIVATE,
    arguments: { names: ['plugin_console_host_smoke_combo'] },
    agent,
    signal,
  })
  assert.equal(compositeActivation.isError, false)
  assert.ok(ctx.tools.schemas(agent).some((schema) => schema.name === 'plugin_console_host_smoke_combo'))
  const composite = await executeCall({
    callId: 'host-composite-1',
    name: 'plugin_console_host_smoke_combo',
    arguments: { value: 'ok' },
    agent,
    signal,
  })
  assert.equal(composite.isError, false)
  assert.ok(composite.content.some((block) => block.text.includes('Composite completed')))

  updateToolGovernanceConfig(wrapper, {
    maxActiveTools: 20,
    pinnedTools: ['plugin_console_host_smoke_combo', 'plugin_console_host_dag_combo'],
  })
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const dag = await executeCall({
    callId: 'host-dag-1',
    name: 'plugin_console_host_dag_combo',
    arguments: {},
    agent,
    signal,
  })
  assert.equal(dag.isError, false)
  assert.ok(dag.content.some((block) => block.text.includes('Composite completed')), JSON.stringify(dag))
  assert.ok(dag.content.some((block) => block.text.includes('artifacts: data')))

  updateToolGovernanceConfig(wrapper, {
    composites: [],
    pinnedTools: [],
    maxActiveTools: 20,
    capabilitySemantics: { ...getToolGovernanceState().config.capabilitySemantics, planningMode: 'auto-read' },
  })
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const autoPlan = await executeCall({
    callId: 'host-auto-plan-1',
    name: 'plugin_console_auto_plan',
    arguments: { taskText: '只读研究联网搜索' },
    agent,
    signal,
  })
  assert.equal(autoPlan.isError, false, JSON.stringify(autoPlan))
  assert.ok(autoPlan.content.some((block) => block.text.includes('Auto plan executed')), JSON.stringify(autoPlan))
  assert.ok(autoPlan.content.some((block) => block.text.includes('research_brief')), JSON.stringify(autoPlan))

  // Exercise the official foreground subagent entry and real Cordis tool scopes.
  // A deterministic provider runs one scoped tool instead of calling a paid model.
  let hasDelegation = true
  try { requireHost.resolve('@deepseek-ai/dsh-tool-subagent') } catch { hasDelegation = false }
  if (hasDelegation) {
    const delegate = await loadHost('@deepseek-ai/dsh-tool-subagent')
    const child = {
      id: 'isolated-foreground-child',
      session: { header: { parentSession: agent.id, origin: 'subagent' },
        events: [{ type: 'sandbox/mode', data: { mode: 'danger-full-access' } }] },
    }
    agent.session = { events: [{ type: 'sandbox/mode', data: { mode: 'read-only' } }] }
    let childScope, remove, disposed = false
    const provider = { name: 'fixture', capabilities: { depthLimit: true }, inheritsParentContext: false }
    const scoped = 'fixture_child_only'
    const run = async (request) => {
      assert.equal(request.parent.id, agent.id)
      childScope = createScope(ctx, child)
      child.ctx = childScope.ctx
      child.ctx.plugin({
        name: 'fixture-child-scope', inject: ['tools'],
        apply(local) {
          local.tools.register({
            name: scoped, description: 'child-only read',
            parameters: { type: 'object', properties: {} },
            output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
            execute: async () => 'scoped result',
          })
        },
      })
      ctx.emit('agent/created', { agent: child })
      await new Promise(resolve => setTimeout(resolve, 30))
      const snapshot = getToolGovernanceState(child.id).agents.find(a => a.selected)
      assert.equal(snapshot.parentSessionId, agent.id)
      assert.equal(snapshot.planningMode, 'auto-read')
      assert.ok(snapshot.activeTools.includes(scoped))
      assert.equal(snapshot.capEnforced, false)
      assert.ok(snapshot.scopeOwnedCount >= 1)
      assert.ok(!ctx.tools.schemas(agent).some(s => s.name === scoped))
      const result = await executeCall({ name: scoped, agent: child, arguments: {}, signal, callId: 'local-read' })
      assert.equal(result.isError, false, JSON.stringify(result))
      return { stopReason: 'completed', output: result.content }
    }
    delegate.apply({
      on: (...args) => ctx.on(...args),
      tools: { register(def) { remove = ctx.tools.register(def); return remove } },
      subagents: {
        getProvider: () => provider,
        start: (_name, request) => ({
          id: 'fixture-run', result: run(request),
          async dispose() {
            ctx.emit('agent/disposed', { agent: child })
            await childScope?.dispose()
            disposed = true
          },
        }),
      },
    }, { provider: provider.name, enableRunInBackground: false, maxDepth: 3 })
    try {
      const result = await executeCall({ name: 'subagent', agent, signal, callId: 'delegate-read',
        arguments: { description: 'Scoped tool check', prompt: 'Read the local fixture' } })
      assert.equal(result.isError, false, JSON.stringify(result))
      assert.ok(result.content.some(b => b.text?.includes('scoped result')), JSON.stringify(result))
      assert.equal(disposed, true)
      assert.ok(!getToolGovernanceState().agents.some(a => a.id === child.id))
      console.log('PASS official subagent tool, deterministic provider, child-only scope, inherited permissions, release')
    } finally { remove?.() }
  } else console.log('SKIP host lacks the optional subagent tool')

  dispose()
  dispose = null
  assert.equal(ctx.tools.schemas(agent).length, 85)
  console.log('PASS real host 80-tool governance: catalog/restrict/search/activate/deny/composite/DAG/auto-plan/restore')
} finally {
  if (typeof dispose === 'function') dispose()
  if (scope !== null) await scope.dispose()
  if (scope2 !== null) await scope2.dispose()
  stopToolGovernance()
  rmSync(home, { recursive: true, force: true })
}
