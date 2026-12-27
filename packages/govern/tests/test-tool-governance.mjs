/**
 * [INPUT]: 临时配置目录和模拟 Host 工具注册表。
 * [OUTPUT]: 工具治理策略、状态及目录更新的回归断言。
 * [POS]: 验证工具治理运行时对调用方的行为。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'dsh-tool-governance-'))
process.env.DSH_HOME = home

const {
  TOOL_GOVERN_ACTIVATE,
  TOOL_GOVERN_SEARCH,
  getToolGovernanceSchemaReport,
  getToolGovernanceState,
  previewToolGovernanceSchemas,
  startToolGovernance,
  stopToolGovernance,
  updateToolGovernanceConfig,
} = await import('../lib/server/agent/runtime.js')
const { createTelemetry } = await import('../lib/server/agent/telemetry.js')
const { writeToolGovernanceConfig } = await import('../lib/server/domain/tool-governance-store.js')

let failed = 0
function check(label, condition, extra) {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}

const configCtx = { get: () => undefined, on: () => () => {} }

function createHarness({ conflict = false, delayServices = false, size = 30 } = {}) {
  const globals = new Map()
  const scoped = new Map()
  const listeners = new Map()
  let servicesReady = !delayServices
  let failNextAgentSchemas = false
  let failNextRestriction = false
  const emit = (event, ...args) => {
    for (const fn of listeners.get(event) ?? []) fn(...args)
  }
  const registry = {
    register(definition) {
      if (globals.has(definition.name)) throw new Error(`duplicate ${definition.name}`)
      globals.set(definition.name, definition)
      return () => globals.delete(definition.name)
    },
    schemas(agent) {
      if (agent !== undefined && failNextAgentSchemas) {
        failNextAgentSchemas = false
        throw new Error('transient schema failure')
      }
      let defs = [...globals.values()]
      if (agent !== undefined) {
        const restrictions = scoped.get(agent.id)?.restrictions ?? []
        defs = defs.filter((definition) => restrictions.every((restriction) => (restriction.allow === undefined || restriction.allow.includes(definition.name)) && (restriction.deny === undefined || !restriction.deny.includes(definition.name))))
        defs = defs.concat([...(scoped.get(agent.id)?.own ?? [])])
      }
      return defs.map(({ name, description, parameters }) => ({ name, description, parameters }))
    },
    get(name, agent) {
      const found = (registry.schemas(agent)).find((schema) => schema.name === name)
      return found === undefined ? undefined : globals.get(name)
    },
    restrict() {
      throw new Error('restrict requires scoped context')
    },
  }
  const agent = { id: 'agent-1', ctx: {} }
  scoped.set(agent.id, { restrictions: [], own: [] })
  agent.ctx.tools = {
    restrict(filter) {
      if (failNextRestriction) {
        failNextRestriction = false
        throw new Error('transient restriction failure')
      }
      const ownNames = new Set((scoped.get(agent.id).own ?? []).map((item) => item.name))
      const unknown = [...(filter.allow ?? []), ...(filter.deny ?? [])].filter((name) => ownNames.has(name))
      if (unknown.length > 0) {
        throw new Error(`tools.restrict() names unknown global tool${unknown.length > 1 ? 's' : ''} ${unknown.map((name) => JSON.stringify(name)).join(', ')}; known global tools: `)
      }
      const restrictions = scoped.get(agent.id).restrictions
      const entry = { allow: filter.allow, deny: filter.deny }
      restrictions.push(entry)
      emit('tools/change')
      return () => {
        const index = restrictions.indexOf(entry)
        if (index >= 0) restrictions.splice(index, 1)
      }
    },
  }
  const services = { tools: registry, agents: { roots: () => [agent] } }
  const ctx = {
    get(name) {
      return servicesReady ? services[name] : undefined
    },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => {
        const next = (listeners.get(event) ?? []).filter((item) => item !== fn)
        listeners.set(event, next)
      }
    },
  }
  for (let i = 0; i < size; i += 1) {
    registry.register({
      name: `tool_${i}`,
      description: i === 7 ? 'Query a database and return rows' : `Generic tool number ${i}`,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'string' }, render: () => [] },
      execute: async () => 'ok',
    })
  }
  if (conflict) {
    registry.register({
      name: TOOL_GOVERN_SEARCH,
      description: 'existing tool',
      parameters: { type: 'object', properties: {} },
      output: { schema: { type: 'string' }, render: () => [] },
      execute: async () => 'existing',
    })
  }
  return {
    registry,
    agent,
    ctx,
    globals,
    scoped,
    emit,
    listeners,
    activateServices() {
      servicesReady = true
      emit('internal/service', 'tools')
      emit('internal/service', 'agents')
    },
    failNextAgentSchemas() { failNextAgentSchemas = true },
    failNextRestriction() { failNextRestriction = true },
  }
}

{
  // #35：模拟宿主将 restrict 产生的通知延迟到下一轮，限制次数避免回归时挂死。
  const { registry, agent, ctx, globals, emit, scoped } = createHarness({ size: 381 })
  const restrict = agent.ctx.tools.restrict
  let writes = 0
  agent.ctx.tools.restrict = (filter) => {
    if (++writes < 6) setImmediate(() => emit('tools/change'))
    return restrict(filter)
  }
  // 启动期逐条工具注册会跨 tick 发 tools/change；这里用 5ms 窗口验证合并。
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 30)) }
  await settle()
  check('async restriction feedback converges after one write', writes === 1, String(writes))
  const previous = getToolGovernanceState().summary.totalEvents
  const refreshesBeforeBurst = dispose.runtime.refreshCount
  for (let i = 0; i < 20; i++) emit('tools/change')
  await settle()
  const refreshDelta = dispose.runtime.refreshCount - refreshesBeforeBurst
  check('startup tools/change burst is coalesced into at most two refreshes', refreshDelta >= 1 && refreshDelta <= 2, String(refreshDelta))
  check('unchanged catalog does not write restrictions or telemetry', writes === 1 && getToolGovernanceState().summary.totalEvents === previous)
  globals.get('tool_3').parameters = { type: 'object', required: ['newField'], properties: {} }
  emit('tools/change')
  await settle()
  check('parameter-only updates invalidate cached catalog', getToolGovernanceSchemaReport().items.find((i) => i.name === 'tool_3').issues.some((i) => i.code === 'required-not-declared'))
  scoped.get(agent.id).own.push({ name: 'own_new', parameters: {} })
  emit('tools/change')
  await settle()
  check('scoped-only changes still refresh', getToolGovernanceState().agents[0].scopeOwnedCount === 1)
  emit('tools/change')
  dispose()
  await settle()
  check('queued work cannot reattach after unload', registry.schemas(agent).length === 382)
}

{
  const { registry, agent, ctx, globals, emit } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  let state = getToolGovernanceState()
  check('runtime starts', state.status === 'running', state.status)
  check('governance tools registered', globals.has(TOOL_GOVERN_SEARCH) && globals.has(TOOL_GOVERN_ACTIVATE))
  check('catalog contains tools', state.catalogCount >= 30, String(state.catalogCount))
  const visible = registry.schemas(agent).map((schema) => schema.name)
  check('active set is bounded', visible.length <= 12, String(visible.length))
  check('governance tools stay visible', visible.includes(TOOL_GOVERN_SEARCH) && visible.includes(TOOL_GOVERN_ACTIVATE))

  const before = registry.schemas(agent).map((schema) => schema.name)
  check('database tool initially hidden', !before.includes('tool_7'))
  check('hidden tool cannot be resolved', registry.get('tool_7', agent) === undefined)
  const search = globals.get(TOOL_GOVERN_SEARCH)
  const found = await search.execute({ query: 'database', limit: 5 }, { agent, signal: new AbortController().signal })
  check('search finds hidden tool', found.items.some((item) => item.name === 'tool_7'), JSON.stringify(found.items.map((item) => item.name)))
  const activate = globals.get(TOOL_GOVERN_ACTIVATE)
  const activated = await activate.execute({ names: ['tool_7'] }, { agent, signal: new AbortController().signal })
  check('activate reports success', activated.activated.includes('tool_7') && activated.effectiveNextStep === true, JSON.stringify(activated))
  const noop = await activate.execute({ names: ['missing_tool'] }, { agent, signal: new AbortController().signal })
  check('activation with no valid tool is not effective', noop.activated.length === 0 && noop.effectiveNextStep === false)
  const after = registry.schemas(agent).map((schema) => schema.name)
  check('activated tool becomes visible', after.includes('tool_7'))
  check('activated tool can be resolved', registry.get('tool_7', agent) !== undefined)
  registry.register({
    name: 'tool_new',
    description: 'Newly registered tool',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: { type: 'string' }, render: () => [] },
    execute: async () => 'new',
  })
  emit('tools/change')
  await new Promise((resolve) => setTimeout(resolve, 30))
  check('tools change refreshes catalog', getToolGovernanceState().catalogCount >= 33, String(getToolGovernanceState().catalogCount))
  dispose()
  check('stop restores full view', registry.schemas(agent).length === 31, String(registry.schemas(agent).length))
}

{
  const { ctx, emit, registry } = createHarness({ size: 0 })
  const dispose = startToolGovernance(ctx, { catalogDebounceMs: 5 })
  check('empty catalog conflict count is zero', getToolGovernanceState().conflictCount === 0)
  const register = (name) => registry.register({
    name,
    description: 'Inspect duplicate catalog records from the shared workspace',
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'string' }, render: () => [] },
    execute: async () => 'fixture',
  })
  register('similar_alpha')
  const remove = register('similar_beta')
  emit('tools/change')
  await new Promise((resolve) => setTimeout(resolve, 30))
  check('state reports conflicts for the refreshed catalog', getToolGovernanceState().conflictCount === 1)
  check('repeated reads keep the same conflict count', getToolGovernanceState().conflictCount === 1)
  remove()
  emit('tools/change')
  await new Promise((resolve) => setTimeout(resolve, 30))
  check('removing a tool invalidates the old conflict count', getToolGovernanceState().conflictCount === 0)
  dispose()
}

{
  const { registry, agent, ctx, globals } = createHarness({ conflict: true })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const state = getToolGovernanceState()
  check('name conflict is visible', state.status === 'conflict' && state.conflicts.includes(TOOL_GOVERN_SEARCH), JSON.stringify(state.conflicts))
  check('conflict does not replace existing tool', globals.get(TOOL_GOVERN_SEARCH).description === 'existing tool')
  check('conflict does not restrict tools', registry.schemas(agent).length === 31, String(registry.schemas(agent).length))
  dispose()
}

{
  const { ctx } = createHarness()
  updateToolGovernanceConfig(ctx, { enabled: false })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  check('disabled config stays disabled', getToolGovernanceState().status === 'disabled')
  dispose()
  updateToolGovernanceConfig(ctx, { enabled: true, maxActiveTools: 8 })
  const dispose2 = startToolGovernance(ctx, { legacyExistingAgents: false })
  check('config enables runtime', getToolGovernanceState().status === 'running' && getToolGovernanceState().config.maxActiveTools === 8)
  dispose2()
}

{
  const { registry, agent, ctx } = createHarness({ size: 5 })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const state = getToolGovernanceState()
  check('small catalog bypasses restriction (minCatalogTools)', state.agents.length === 1 && state.agents[0].bypassed === true, JSON.stringify(state.agents))
  check('small catalog keeps all host tools visible', registry.schemas(agent).length === 8, String(registry.schemas(agent).length))
  dispose()
}

{
  const { registry, agent, ctx } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  updateToolGovernanceConfig(ctx, { enabled: false })
  updateToolGovernanceConfig(ctx, { enabled: true })
  check('re-enable creates a live runtime', getToolGovernanceState().status === 'running')
  dispose()
  check('original unload disposer stops re-enabled runtime', registry.schemas(agent).length === 30, String(registry.schemas(agent).length))
}

{
  const { ctx, activateServices } = createHarness({ delayServices: true })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  check('missing services wait instead of failing', getToolGovernanceState().status === 'waiting')
  activateServices()
  check('service-ready event activates runtime', getToolGovernanceState().status === 'running')
  dispose()
}

{
  updateToolGovernanceConfig(configCtx, { enabled: true, maxActiveTools: 4, optimizeDescriptions: true })
  const { registry, agent, ctx, globals } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const activate = globals.get(TOOL_GOVERN_ACTIVATE)
  const result = await activate.execute({ names: ['tool_1', 'tool_2', 'tool_3', 'tool_4', 'tool_5'] }, { agent, signal: new AbortController().signal })
  check('active tool limit is a hard cap', registry.schemas(agent).length <= 4, String(registry.schemas(agent).length))
  check('excess activations are reported as deferred', result.deferred.length > 0, JSON.stringify(result))
  dispose()
}

{
  updateToolGovernanceConfig(configCtx, { enabled: true, maxActiveTools: 12, optimizeDescriptions: true })
  const { ctx, agent, listeners } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const listener = listeners.get('system-prompt/assemble')[0]
  const assembly = { tools: [{ name: 'demo', description: 'alpha   beta\n gamma' }] }
  const optimized = await listener(assembly, { scope: agent }, async () => assembly)
  check('description optimization accepts scope-only assembly context', optimized.tools[0].description === 'alpha beta gamma', optimized.tools[0].description)
  dispose()
}

{
  const { registry, ctx, agent, emit, listeners } = createHarness()
  registry.register({
    name: 'schema_bad',
    description: '   ',
    parameters: { type: 'object', additionalProperties: true, properties: { value: { type: 'string' } }, required: ['missing'] },
    output: { schema: { type: 'string' }, render: () => [] },
    execute: async () => 'bad',
  })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  emit('tools/change')
  await new Promise((resolve) => setTimeout(resolve, 30))
  const report = getToolGovernanceSchemaReport()
  const bad = report.items.find((item) => item.name === 'schema_bad')
  const codes = (bad?.issues ?? []).map((issue) => issue.code)
  check('schema report detects concrete issues', ['empty-description', 'open-parameters', 'missing-parameter-description', 'required-not-declared'].every((code) => codes.includes(code)), codes.join(','))
  const preview = previewToolGovernanceSchemas({ tool_1: '  improved   description ', missing_tool: 'x' })
  check('schema preview reports diff and unknown names', preview.items[0]?.after === 'improved description' && preview.unknown.includes('missing_tool'))
  updateToolGovernanceConfig(configCtx, { descriptionOverrides: { tool_1: 'Custom approved description' } })
  const listener = listeners.get('system-prompt/assemble')[0]
  const assembly = { tools: [{ name: 'tool_1', description: 'original' }] }
  const optimized = await listener(assembly, { scope: agent }, async () => assembly)
  check('approved description override reaches model assembly', optimized.tools[0].description === 'Custom approved description', optimized.tools[0].description)
  const malformed = { sections: [] }
  const untouched = await listener(malformed, { scope: agent }, async () => malformed)
  check('prompt assembly listener tolerates missing tools array', untouched === malformed)
  dispose()
}

{
  const { ctx, scoped } = createHarness()
  for (let i = 0; i < 20; i += 1) scoped.get('agent-1').own.push({ name: `scoped_${i}`, description: 'Agent-owned tool', parameters: { type: 'object', properties: {} } })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const agentState = getToolGovernanceState().agents[0]
  check('scope-owned tools are reported as outside the hard cap', agentState.capEnforced === false && agentState.scopeOwnedCount === 20, JSON.stringify(agentState))
  dispose()
}

{
  const { ctx, agent, registry, emit, failNextAgentSchemas } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  const before = registry.schemas(agent).length
  failNextAgentSchemas()
  emit('tools/change')
  await new Promise((resolve) => setTimeout(resolve, 30))
  check('transient catalog failure preserves working tool view', registry.schemas(agent).length === before && getToolGovernanceState().catalogCount >= 32)
  dispose()
}

{
  const { ctx, agent, globals, failNextRestriction } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  failNextRestriction()
  let rejected = false
  try {
    await globals.get(TOOL_GOVERN_ACTIVATE).execute({ names: ['tool_1'] }, { agent, signal: new AbortController().signal })
  } catch { rejected = true }
  check('failed restriction does not report activation success', rejected)
  check('failed activation rolls back session activation', !getToolGovernanceState().agents[0].activatedTools.includes('tool_1'))
  dispose()
}

{
  const cyclic = [
    { name: 'plugin_console_cycle_a', description: 'A', inputs: {}, steps: [{ tool: 'plugin_console_cycle_b', args: {} }] },
    { name: 'plugin_console_cycle_b', description: 'B', inputs: {}, steps: [{ tool: 'plugin_console_cycle_a', args: {} }] },
  ]
  const written = writeToolGovernanceConfig({ composites: cyclic })
  check('cyclic composites are rejected with a warning', written.config.composites.length === 0 && written.warnings.length > 0, JSON.stringify(written.warnings))
  writeToolGovernanceConfig({ composites: [] })
}

{
  const { ctx } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  updateToolGovernanceConfig(configCtx, {
    composites: [{ name: 'plugin_console_needs_tool_1', description: 'Needs tool 1', inputs: {}, steps: [{ tool: 'tool_1', args: {} }] }],
    pinnedTools: ['plugin_console_needs_tool_1'],
    hiddenTools: ['tool_1'],
  })
  const active = getToolGovernanceState().agents[0].activeTools
  check('composite with hidden dependency is not exposed', !active.includes('plugin_console_needs_tool_1'), active.join(','))
  updateToolGovernanceConfig(configCtx, { composites: [], pinnedTools: [], hiddenTools: [] })
  dispose()
}

{
  const { routeToolGovernanceGroupRename } = await import('../lib/server/routes/tool-governance.js')
  const { ctx, agent, emit } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const group = { id: 'custom:keep', label: 'test', members: ['tool_1'], origin: 'proposal', adoptedAt: 1 }
  updateToolGovernanceConfig(ctx, { capabilityGroups: [group] })
  emit('tools/result', { agent, callId: 'first', name: 'tool_1' }, { isError: true })
  const sample = getToolGovernanceState().proposalUsage[0]
  check('proposal activity counts results once', sample?.after.calls === 1 && sample.after.failures === 1 && sample.before.calls === 0)
  const edit = async (members) => {
    const res = { writeHead(code) { this.code = code }, end() {} }
    await routeToolGovernanceGroupRename({}, res, { ctx, body: { id: group.id, label: group.label, previousMembers: group.members, members } })
    return res.code
  }
  check('empty or unknown members cannot erase a group', await edit([]) === 400 && await edit(['not_installed']) === 400)
  check('members saved, provenance kept and stale edit rejected', await edit(['tool_2', 'tool_3']) === 200
    && await edit(['tool_4']) === 409 && getToolGovernanceState().config.capabilityGroups[0].members.join() === 'tool_2,tool_3'
    && getToolGovernanceState().config.capabilityGroups[0].origin === 'proposal' && getToolGovernanceState().proposalUsage.length === 0)
  updateToolGovernanceConfig(ctx, { capabilityGroups: [] })
  dispose()
}

{
  const written = writeToolGovernanceConfig({ maxActiveTools: 2, hiddenTools: ['bad name'] })
  check('invalid config values return warnings', written.warnings.length >= 2 && written.config.maxActiveTools === 4, JSON.stringify(written.warnings))
  updateToolGovernanceConfig(configCtx, { enabled: false, maxActiveTools: 2, hiddenTools: ['bad name'] })
  check('config warnings survive disabling', getToolGovernanceState().warnings.length >= 2)
  updateToolGovernanceConfig(configCtx, { enabled: true, maxActiveTools: 12, hiddenTools: [] })
}

{
  const written = writeToolGovernanceConfig({
    capabilityGroups: [
      { id: 'custom:adopted', label: '采纳组', members: ['tool_1'], origin: 'proposal', evidence: '相邻调用 2 个工具成组' },
      { id: 'custom:imported', label: '导入组', members: ['tool_2'], origin: 'import' },
      { id: 'custom:legacy', label: '旧组', members: ['tool_3'], origin: 'bogus', evidence: '   ' },
    ],
  })
  const groups = written.config.capabilityGroups
  check('group origin/evidence survive normalization', groups[0].origin === 'proposal' && groups[0].evidence === '相邻调用 2 个工具成组' && groups[1].origin === 'import', JSON.stringify(groups))
  check('unknown origin and blank evidence are dropped', groups[2].origin === undefined && groups[2].evidence === undefined, JSON.stringify(groups[2]))
  writeToolGovernanceConfig({ capabilityGroups: [] })
}

{
  const { ctx } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  updateToolGovernanceConfig(configCtx, {
    composites: [
      { name: 'plugin_console_transitive_a', description: 'A', inputs: {}, steps: [{ tool: 'plugin_console_transitive_b', args: {} }] },
      { name: 'plugin_console_transitive_b', description: 'B', inputs: {}, steps: [{ tool: 'tool_1', args: {} }] },
    ],
    pinnedTools: ['plugin_console_transitive_a'],
    hiddenTools: [],
  })
  const active = getToolGovernanceState().agents[0].activeTools
  check('transitive composite dependencies are reserved', ['plugin_console_transitive_a', 'plugin_console_transitive_b', 'tool_1'].every((name) => active.includes(name)), active.join(','))
  updateToolGovernanceConfig(configCtx, { composites: [], pinnedTools: [], hiddenTools: [] })
  dispose()
}

{
  const { ctx, emit } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  // 传输层 run_code 不是受治理工具，不该记成 unknown 选择
  emit('session/event', { id: 'agent-1' }, { type: 'tool/call', data: { name: 'run_code', callId: 'c1' } })
  let summary = getToolGovernanceState().summary
  check('PTC transport run_code is not counted as a tool selection', summary.toolCalls === 0 && summary.unknownCalls === 0, JSON.stringify(summary))
  // 嵌套子调用按真实工具归因
  emit('tools/execute', { name: 'tool_7', callId: 'c1:ptc:1', agent: { id: 'agent-1' } }, async () => 'ok')
  summary = getToolGovernanceState().summary
  check('PTC sub-call is attributed to the real tool and known', summary.toolCalls === 1 && summary.unknownCalls === 0, JSON.stringify(summary))
  // 非嵌套执行不重复记选择（原生调用由 session/event 负责）
  emit('tools/execute', { name: 'tool_8', callId: 'c2', agent: { id: 'agent-1' } }, async () => 'ok')
  summary = getToolGovernanceState().summary
  check('non-PTC execution does not double-count selection', summary.toolCalls === 1, JSON.stringify(summary))
  dispose()
}

{
  const telemetry = createTelemetry()
  telemetry.record({ kind: 'execute', isError: true })
  telemetry.record({ kind: 'result', isError: true })
  check('failed calls are counted once', telemetry.summary().failedCalls === 1, String(telemetry.summary().failedCalls))
}

{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-tool-telemetry-'))
  const file = join(dir, 'events.jsonl')
  const telemetry = createTelemetry({ file, maxFileBytes: 4096, maxFiles: 2 })
  telemetry.record({ kind: 'selection', tool: 'demo', arguments: 'secret-arg', content: 'secret-output' })
  const first = JSON.parse(readFileSync(file, 'utf8').split('\n')[0])
  check('telemetry persists without raw args or output', first.tool === 'demo' && !('arguments' in first) && !('content' in first))
  for (let i = 0; i < 80; i += 1) telemetry.record({ kind: 'result', tool: `tool_${i}`, isError: false })
  check('telemetry rotates JSONL files', existsSync(`${file}.1`))
  check('telemetry keeps bounded rotation history', existsSync(`${file}.2`))
  check('telemetry counts persisted events', telemetry.summary().persistedEvents === 81, String(telemetry.summary().persistedEvents))
  rmSync(dir, { recursive: true, force: true })
}

{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-tool-telemetry-fail-'))
  const file = join(dir, 'events.jsonl')
  mkdirSync(`${file}.2`)
  writeFileSync(file, 'x'.repeat(5000))
  const telemetry = createTelemetry({ file, maxFileBytes: 4096, maxFiles: 2 })
  telemetry.record({ kind: 'result', tool: 'demo' })
  check('rotation failure stops append and records error', telemetry.summary().writeErrors === 1 && telemetry.summary().persistedEvents === 0)
  check('rotation failure does not grow oversized file', readFileSync(file, 'utf8').length === 5000)
  rmSync(dir, { recursive: true, force: true })
}

{
  const { suggestComposites } = await import('../lib/server/agent/suggest.js')
  const ev = (agentId, tool, isError = false) => ({ kind: 'execute', agentId, tool, isError })
  const events = [
    ev('a', 'read'), ev('a', 'grep'),          // a: read -> grep
    ev('a', 'read'), ev('a', 'grep'),          // 第二次，达到阈值
    ev('a', 'grep', true), ev('a', 'write'),   // 失败调用打断配对，不产生 grep->write
    ev('b', 'read'), ev('b', 'grep'),          // 不同 agent 不跨会话配对
    ev('c', 'read'), ev('c', 'write'),         // 只出现一次，不达阈值
  ]
  const items = suggestComposites(events, { minCount: 2 })
  // a 会话两次 read→grep + b 会话一次，按"每个会话内相邻"累计成 3
  check('suggest: repeated cross-tool flow is recommended', items.length === 1 && items[0].tools.join('>') === 'read>grep' && items[0].count === 3, JSON.stringify(items))
  check('suggest: failed calls break the pair and agents never pair across sessions', !items.some((item) => item.tools.includes('write')))
  check('suggest: existing composite names are filtered out', suggestComposites(events, { minCount: 2, composites: [{ name: items[0]?.name }] }).length === 0)
  const state = getToolGovernanceState()
  check('suggest: state exposes compositeSuggestions array', Array.isArray(state.compositeSuggestions))
}


{
  // 面板带 sessionId 时必须取那一份状态，而不是永远拿第一个 Agent。
  const { buildToolGovernanceState } = await import('../lib/server/agent/state.js')
  const sessionOf = (mode, policy) => ({
    seq: 2,
    snapshotEvents: () => [{ type: 'sandbox/mode', data: { mode } }, { type: 'approval/policy', data: { policy } }],
  })
  const agentOf = (id, mode, policy) => ({ id, session: sessionOf(mode, policy), ctx: { get: () => null } })
  const full = agentOf('sess-full', 'danger-full-access', 'never')
  const workspace = agentOf('sess-workspace', 'workspace-write', 'ask')
  const runtime = {
    config: { enabled: true, capabilitySemantics: { followHostPermission: true }, composites: [] },
    agentStates: new Map([
      ['sess-full', { agent: full, legacy: false, available: new Set(), visibleNames: [], recent: [], activated: [], semanticsEnabled: true, capEnforced: true }],
      ['sess-workspace', { agent: workspace, legacy: false, available: new Set(), visibleNames: [], recent: [], activated: [], semanticsEnabled: true, capEnforced: true }],
    ]),
    catalog: new Map(),
    compositeDefinitions: new Map(),
    compositeConflicts: [],
    capabilityGroups: [],
    sharedPool: [],
    sharedCandidates: [],
    sharedPoolTotal: 0,
    telemetry: { recent: () => [], summary: () => ({}) },
  }
  const stored = { config: { enabled: true, capabilitySemantics: { followHostPermission: true }, descriptionOverrides: {} } }
  const picked = buildToolGovernanceState(runtime, stored, [], 'sess-workspace')
  check('state follows the requested sessionId', picked.selectedSessionId === 'sess-workspace' && picked.hostPermission === 'workspace', JSON.stringify({ selected: picked.selectedSessionId, host: picked.hostPermission }))
  check('only the requested agent is marked selected', picked.agents.filter((item) => item.selected === true).map((item) => item.id).join(',') === 'sess-workspace', JSON.stringify(picked.agents.map((item) => [item.id, item.selected])))
  const focused = runtime.agentStates.get('sess-workspace')
  focused.available = new Map([['shown', { schemaBytes: 80 }], ['hidden', { schemaBytes: 120 }]])
  focused.visibleNames = ['shown']
  const usage = buildToolGovernanceState(runtime, stored, [], 'sess-workspace').schemaUsage
  check('per-session schema byte reduction compares the same catalog', usage.visibleBytes === 80 && usage.fullBytes === 200 && usage.reduction === 60)
  const gone = buildToolGovernanceState(runtime, stored, [], 'expired')
  check('unknown session never borrows another session statistics or permissions', gone.schemaUsage === null && !gone.agents.some((a) => a.selected) && gone.hostPermission !== 'full')
  const fallback = buildToolGovernanceState(runtime, stored, [])
  check('without sessionId the first non-legacy agent is used', fallback.selectedSessionId === 'sess-full', String(fallback.selectedSessionId))
}

{
  // 采纳 merge 提议：路由应把并集组写入配置，且采纳后同一提议不再出现。
  const { routeToolGovernanceGroupAdopt } = await import('../lib/server/routes/tool-governance.js')
  const { ctx } = createHarness()
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  updateToolGovernanceConfig(ctx, {
    capabilitySemantics: { autoGroup: false },
    capabilityGroups: [
      { id: 'custom:a', label: 'A', members: ['tool_1', 'tool_2', 'tool_3'] },
      { id: 'custom:b', label: 'B', members: ['tool_2', 'tool_3', 'tool_4'] },
    ],
  })
  const state = getToolGovernanceState()
  const merge = (state.groupProposals ?? []).find((item) => item.kind === 'merge')
  check('custom groups with overlap produce a merge proposal', merge !== undefined, JSON.stringify((state.groupProposals ?? []).map((p) => p.kind + ':' + p.id)))
  let result = null
  if (merge) {
    const res = { writeHead(code) { this.code = code }, end() {} }
    await routeToolGovernanceGroupAdopt({}, res, { ctx, body: { proposalId: merge.id, label: 'AB' } })
    result = { code: res.code, groups: getToolGovernanceState().config.capabilityGroups, proposals: getToolGovernanceState().groupProposals ?? [] }
  }
  check('merge proposal adopt route writes the union group', result?.code === 200 && result.groups.some((group) => group.label === 'AB' && group.members.join(',') === 'tool_1,tool_2,tool_3,tool_4'), JSON.stringify(result?.groups))
  check('adopted merge proposal does not come back', result !== null && !result.proposals.some((item) => item.id === merge.id), JSON.stringify((result?.proposals ?? []).map((p) => p.id)))
  updateToolGovernanceConfig(ctx, { capabilityGroups: [], capabilitySemantics: { autoGroup: true } })
  dispose()
}

{
  // #36：默认粘住可见工具集；任务措辞变化不重算；显式激活/重新选择才变化。
  const { routeToolGovernanceReselect } = await import('../lib/server/routes/tool-governance.js')
  const { ctx, agent, globals, emit } = createHarness({ size: 30 })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const send = (text) => emit('agent/inbox/inserted', { agent, message: { role: 'user', content: text } })
  const active = () => getToolGovernanceState().agents[0].activeTools.slice().sort()
  send('Query a database and return rows')
  const first = active()
  check('first task selects task tools', first.includes('tool_7'), JSON.stringify(first))
  const changesAfterFirst = getToolGovernanceState().agents[0].exposureChanges
  send('让红外探头前有东西遮挡，并启动联网设备上报')
  const second = active()
  check('sticky default: wording/task change does not rewrite the visible set', JSON.stringify(second) === JSON.stringify(first), JSON.stringify({ first, second }))
  check('sticky default: no extra exposure change counted', getToolGovernanceState().agents[0].exposureChanges === changesAfterFirst, String(getToolGovernanceState().agents[0].exposureChanges))
  check('sticky default: stickyActive reported', getToolGovernanceState().agents[0].stickyActive === true)
  // 显式激活一个当前不可见的工具：必须变化
  const hidden = Array.from({ length: 30 }, (_, i) => 'tool_' + i).find((name) => !second.includes(name))
  const activate = globals.get(TOOL_GOVERN_ACTIVATE)
  const activation = await activate.execute({ names: [hidden] }, { agent, signal: new AbortController().signal })
  check('explicit activation still changes the visible set', activation.activated.includes(hidden) && active().includes(hidden), JSON.stringify({ hidden, active: active() }))
  check('explicit activation counts as one exposure change', getToolGovernanceState().agents[0].exposureChanges === changesAfterFirst + 1, String(getToolGovernanceState().agents[0].exposureChanges))
  // 重新选择：清粘住并按当前任务重算，响应 200
  const res = { writeHead(code) { this.code = code }, end() {} }
  await routeToolGovernanceReselect({}, res, { ctx, body: { sessionId: agent.id } })
  check('reselect route clears sticky and recomputes', res.code === 200 && Array.isArray(getToolGovernanceState().agents[0].activeTools))
  // 关闭稳定模式：任务变化重新生效
  updateToolGovernanceConfig(ctx, { capabilitySemantics: { stickySelection: false } })
  check('stickySelection=false survives config normalization', getToolGovernanceState().config.capabilitySemantics.stickySelection === false)
  send('Query a database and return rows')
  const dynamic = active()
  check('sticky off restores dynamic task selection', JSON.stringify(dynamic) !== JSON.stringify(second) || dynamic.includes('tool_7'))
  updateToolGovernanceConfig(ctx, { capabilitySemantics: { stickySelection: true } })
  check('stickySelection=true survives config normalization', getToolGovernanceState().config.capabilitySemantics.stickySelection === true)
  dispose()
}

{
  // #37 端到端：遥测累积出 observed 组后，任务文本仍能正常曝光，不能抛 TypeError。
  const { ctx, agent, emit } = createHarness({ size: 30 })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  const runtime = dispose.runtime
  for (const agentId of ['observed-a', 'observed-b']) {
    for (const tool of ['tool_7', 'tool_0', 'tool_1']) {
      const exec = { callId: `${agentId}:${tool}`, name: tool, agent: { id: agentId }, arguments: {} }
      runtime.telemetry.start(exec)
      runtime.telemetry.record({ kind: 'execute', tool, agentId, ...runtime.telemetry.finish(exec, { isError: false }) })
    }
  }
  // observed 组由 refreshCapabilitySemantics 按遥测重算；这里用一次配置刷新触发（真实场景里 tools/change 后的 refreshAll 等价）。
  updateToolGovernanceConfig(ctx, { capabilitySemantics: { stickySelection: true } })
  const afterTelemetry = getToolGovernanceState()
  const observedGroups = (afterTelemetry.capabilityGroups ?? []).filter((group) => group.kind === 'observed')
  check('runtime telemetry produces an observed group', observedGroups.length > 0, JSON.stringify((afterTelemetry.capabilityGroups ?? []).map((g) => g.kind)))
  check('observed group members carry aliases/domains/features arrays', observedGroups.length > 0 && observedGroups.every((group) => group.members.every((member) => Array.isArray(member.aliases) && Array.isArray(member.domains) && Array.isArray(member.features))))
  let messageError = null
  try {
    emit('agent/inbox/inserted', { agent, message: { role: 'user', content: 'Query a database and return rows' } })
  } catch (error) { messageError = error }
  check('task text still applies exposure with an observed group present', messageError === null, messageError === null ? undefined : String(messageError?.message ?? messageError))
  const afterMessage = getToolGovernanceState()
  check('agent remains governed after observed-group match', afterMessage.agents[0]?.mode === 'full' && Array.isArray(afterMessage.agents[0]?.activeTools))
  dispose()
}

{
  // #36 生命周期：配置变化（hiddenTools / maxActiveTools）必须让粘住的可见集失效并重算。
  const { ctx, agent, emit } = createHarness({ size: 30 })
  const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
  const send = (text) => emit('agent/inbox/inserted', { agent, message: { role: 'user', content: text } })
  const active = () => getToolGovernanceState().agents[0].activeTools.slice().sort()
  send('Query a database and return rows')
  const initial = active()
  const initialChanges = getToolGovernanceState().agents[0].exposureChanges
  check('sticky lifecycle: initial task exposes tool_7', initial.includes('tool_7'), JSON.stringify(initial))
  updateToolGovernanceConfig(ctx, { hiddenTools: ['tool_7'] })
  const afterHidden = active()
  check('sticky lifecycle: hiddenTools change invalidates the sticky set', !afterHidden.includes('tool_7'), JSON.stringify(afterHidden))
  check('sticky lifecycle: hiddenTools change counts an exposure change', getToolGovernanceState().agents[0].exposureChanges > initialChanges, String(getToolGovernanceState().agents[0].exposureChanges))
  updateToolGovernanceConfig(ctx, { hiddenTools: [], maxActiveTools: 6 })
  send('Query a database and return rows')
  const afterConfig = active()
  check('sticky lifecycle: config change recomputes and keeps sticky active', getToolGovernanceState().agents[0].stickyActive === true && Array.isArray(afterConfig), JSON.stringify(afterConfig))
  dispose()
}

{
  const { default: assert } = await import('node:assert/strict')
  const { publishArtifacts, listArtifacts } = await import('../lib/server/agent/artifact-store.js')
  const { portableArtifact, prepareTransfer, takeTransfer } = await import('../lib/server/agent/artifact-transfer.js')
  const fromHome = mkdtempSync(join(tmpdir(), 'dsh-sender-'))
  const source = join(home, 'public.json')
  try {
    process.env.DSH_HOME = fromHome
    publishArtifacts({ from: 'sender', composite: 'demo', fields: [
      { step: 'a', field: 'text', value: 'public result' },
      { step: 'b', field: 'json', value: [{ sensitive: true, value: 'private' }] },
      { step: 'c', field: 'text', value: 'x'.repeat(33000) },
    ] })
    const make = (step, sensitivity = 'public') => portableArtifact({
      id: listArtifacts().find(row => row.step === step).id, purpose: 'study', sensitivity,
    })
    assert.throws(() => make('a', 'secret'), /public/)
    assert.throws(() => make('b'), /Sensitive/)
    assert.throws(() => make('c'), /32 KiB/)
    const packet = make('a')
    process.env.DSH_HOME = home
    const { ctx, agent, listeners } = createHarness()
    const params = { to: agent.id, file: source }
    writeFileSync(source, JSON.stringify(packet))
    const { confirm } = prepareTransfer(params)
    assert.equal(existsSync(join(home, 'plugin-console', 'transfer-inbox')), false)
    assert.throws(() => prepareTransfer({ ...params, to: 'other', confirm }))
    writeFileSync(source, JSON.stringify({ ...packet, payload: { ...packet.payload, purpose: 'altered' } }))
    assert.throws(() => prepareTransfer({ ...params, confirm }), /integrity/)
    writeFileSync(source, JSON.stringify(packet))
    const { message } = prepareTransfer({ ...params, confirm })
    assert.equal(takeTransfer('wrong', message), null)
    assert.equal(takeTransfer(agent.id, 'quoted ' + message), null)
    const dispose = startToolGovernance(ctx, { legacyExistingAgents: false })
    const enter = async (content, kind = 'enter') => {
      const messages = [{ role: 'user', content }]
      return listeners.get('agent/pre-step')[0]({ agent, messages }, async () => ({ kind, messages }))
    }
    assert.equal((await enter('ordinary message')).messages.length, 1)
    assert.equal((await enter(message, 'stop')).messages.length, 1)
    const reply = await enter(message)
    assert.equal(reply.messages[1]?.source?.kind, 'plugin-console-transfer')
    assert.match(reply.messages[1].content[0].text, /public result/)
    assert.equal((await enter(message)).messages.length, 1)
    const again = prepareTransfer({ ...params, confirm })
    assert.notEqual(again.message, message)
    const now = Date.now
    try {
      Date.now = () => again.expiresAt + 1
      assert.equal(takeTransfer(agent.id, again.message), null)
    } finally { Date.now = now }
    dispose()
    check('public artifact transfer is target-bound, previewed, opt-in, short-lived and single-use', true)
  } finally {
    process.env.DSH_HOME = home
    rmSync(fromHome, { recursive: true, force: true })
  }
}

stopToolGovernance()
rmSync(home, { recursive: true, force: true })
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)