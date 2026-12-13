// 工具治理生命周期：注册表变更时刷新目录与策略；冲突统计由 state 按需计算（PR #33）。
import { appendToolGovernanceAudit, eventsFile, readToolGovernanceConfig, writeToolGovernanceConfig } from '../domain/tool-governance-store.js'
import { buildCatalog, buildSchemaReport, optimizeDescription, searchCatalog } from './catalog.js'
import { onCatalogChange, schemaKey, updateCatalog } from './catalog-refresh.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from './capability.js'
import { detectSharedPool } from './shared-pool.js'
import { buildObservedGroups, tracesFromEvents } from './observed-groups.js'
import { clusterTraces, projectCountsForTools } from './project-clusters.js'
import { AUTO_PLAN_TOOL, createAutoPlanTool, installAutoPlanPolicy } from './auto-plan.js'
import { planConfigPatch, previewRuntimePlan } from './planner.js'
import { evaluateAutoRollback, resetRollout, rolloutEnabled } from './rollout.js'
import { disableGovernanceRuntime, enableGovernanceRuntime, applyExposure, governancePreExecuteDecision, governanceToolVisibleTo, isHostTool } from './exposure.js'
import { syncCompositeTools } from './composite.js'
import { extractMessageText, updateToolStats } from './policy.js'
import { listAgents } from './agent-list.js'
import { createTelemetry } from './telemetry.js'
import { buildToolGovernanceState } from './state.js'

export const TOOL_GOVERN_SEARCH = 'plugin_console_tool_search'
export const TOOL_GOVERN_ACTIVATE = 'plugin_console_tool_activate'
const GOVERNANCE_TOOLS = [TOOL_GOVERN_SEARCH, TOOL_GOVERN_ACTIVATE, AUTO_PLAN_TOOL]

let activeRuntime = null
let lastConfigWarnings = []

function text(value) {
  return [{ type: 'text', text: String(value) }]
}

function agentIdOf(agent) {
  return typeof agent?.id === 'string' ? agent.id : null
}

function createSearchTool(runtime) {
  return {
    name: TOOL_GOVERN_SEARCH,
    description: 'Search the complete tool catalog when the current task needs a tool that is not currently exposed. Returns compact summaries; activate a result with plugin_console_tool_activate.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Keywords describing the needed capability.' },
        limit: { type: 'integer', description: 'Maximum results, 1-20. Default 10.' },
      },
      required: ['query'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string' },
          total: { type: 'integer' },
          truncated: { type: 'boolean' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                sourceKind: { type: 'string' },
                riskHints: { type: 'array', items: { type: 'string' } },
                schemaBytes: { type: 'integer' },
              },
              required: ['name', 'description', 'sourceKind', 'riskHints', 'schemaBytes'],
            },
          },
        },
        required: ['query', 'total', 'truncated', 'items'],
      },
      render: (_args, value) => {
        const lines = value.items.map((item) => `${item.name} — ${item.description} [${item.sourceKind}, ${item.schemaBytes}B]`)
        return text(`Tool search: ${value.query}\n${lines.join('\n') || '(no matches)'}${value.truncated ? '\n(results truncated)' : ''}`)
      },
    },
    presentCall: (args) => ({ card: 'generic', title: 'Tool search', kind: 'search', rawInput: args }),
    presentResult: (_args, result) => ({ card: 'generic', title: 'Tool search', content: result.content }),
    async execute(args, exec) {
      exec.signal?.throwIfAborted?.()
      const query = typeof args?.query === 'string' ? args.query.trim() : ''
      if (query === '') throw new Error('plugin_console_tool_search requires a non-empty query')
      const state = runtime.agentStates.get(agentIdOf(exec.agent))
      if (state === undefined) throw new Error('tool governance is not active for this agent')
      const found = searchCatalog(state.available, query, args?.limit)
      return { query, ...found }
    },
  }
}

function createActivateTool(runtime) {
  return {
    name: TOOL_GOVERN_ACTIVATE,
    description: 'Activate one or more tools found with plugin_console_tool_search. Activated tools become visible to the model on the next step.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        names: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exact tool names to activate.',
        },
      },
      required: ['names'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          activated: { type: 'array', items: { type: 'string' } },
          unavailable: { type: 'array', items: { type: 'string' } },
          hidden: { type: 'array', items: { type: 'string' } },
          deferred: { type: 'array', items: { type: 'string' } },
          effectiveNextStep: { type: 'boolean' },
        },
        required: ['activated', 'unavailable', 'hidden', 'deferred', 'effectiveNextStep'],
      },
      render: (_args, value) => text([
        `Activated: ${value.activated.join(', ') || '(none)'}`,
        value.unavailable.length > 0 ? `Unavailable: ${value.unavailable.join(', ')}` : '',
        value.hidden.length > 0 ? `Hidden by policy: ${value.hidden.join(', ')}` : '',
        value.deferred.length > 0 ? `Deferred by active-tool limit: ${value.deferred.join(', ')}` : '',
        'Changes take effect on the next step.',
      ].filter(Boolean).join('\n')),
    },
    presentCall: (args) => ({ card: 'generic', title: 'Activate tools', kind: 'other', rawInput: args }),
    presentResult: (_args, result) => ({ card: 'generic', title: 'Activate tools', content: result.content }),
    async execute(args, exec) {
      exec.signal?.throwIfAborted?.()
      const names = Array.isArray(args?.names) ? args.names.filter((name) => typeof name === 'string').slice(0, 20) : []
      if (names.length === 0) throw new Error('plugin_console_tool_activate requires at least one tool name')
      const state = runtime.agentStates.get(agentIdOf(exec.agent))
      if (state === undefined) throw new Error('tool governance is not active for this agent')
      const activated = []
      const unavailable = []
      const hidden = []
      const hiddenSet = new Set(runtime.config.hiddenTools)
      const previousActivated = [...state.activated]
      for (const name of names) {
        if (!state.available.has(name)) unavailable.push(name)
        else if (hiddenSet.has(name) && !GOVERNANCE_TOOLS.includes(name)) hidden.push(name)
        else {
          activated.push(name)
          if (!state.activated.includes(name)) state.activated.push(name)
        }
      }
      if (!applyExposure(state)) {
        state.activated = previousActivated
        throw new Error('unable to update the active tool set')
      }
      const active = new Set(state.activeNames)
      const deferred = activated.filter((name) => !active.has(name))
      const effectiveNextStep = activated.length > 0 && deferred.length === 0 && unavailable.length === 0 && hidden.length === 0
      return { activated: activated.filter((name) => active.has(name)), unavailable, hidden, deferred, effectiveNextStep }
    },
  }
}

// 子智能体由子上下文创建，不一定触发本插件收到的 agent/created；
// 每次工具面刷新/工具执行时按 agents 服务做一次补挂，保证子 Agent 也被治理。
function reconcileAgents(runtime) {
  if (runtime === null || runtime === undefined || runtime.agents === undefined) return
  for (const agent of listAgents(runtime.agents)) {
    if (typeof agent?.id !== 'string' || runtime.agentStates.has(agent.id)) continue
    attachAgent(runtime, agent, { legacy: false })
  }
}

function refreshAgent(state, force = true) {
  const runtime = state.runtime
  const previousAvailable = state.available
  try {
    const agentSchemas = runtime.tools.schemas(state.agent)
    if (!force && state.viewKey && schemaKey(agentSchemas) === state.viewKey) return
    // 全局目录保留本轮被隐藏的工具，作用域内的工具从当前视图补齐，避免卸载后残留。
    const next = new Map(runtime.catalog)
    for (const [name, item] of buildCatalog(agentSchemas)) if (!next.has(name)) next.set(name, item)
    state.available = next
    // attach 时的 host 工具快照：用于应用 restriction 后的不变量校验。
    if (!(state.hostBaseline instanceof Set)) {
      state.hostBaseline = new Set(agentSchemas.map((schema) => schema.name).filter((name) => isHostTool(runtime, name)))
    }
  } catch (error) {
    runtime.lastError = String(error?.message ?? error)
    state.available = previousAvailable
    return
  }
  applyExposure(state)
}

// 子作用域可能收不到全局 agent/created，首次模型调用前就应挂载，不能等到 tools/result。
function ensureScopedAgent(runtime, agent) {
  if (typeof agent?.id !== 'string') return
  if (!runtime.agentStates.has(agent.id)) {
    try { if (typeof agent.ctx?.inject === 'function') attachAgent(runtime, agent) }
    catch (error) { runtime.lastError = String(error?.message ?? error) }
  }
  return runtime.agentStates.get(agent.id)
}

function attachAgent(runtime, agent, options = {}) {
  if (runtime.agentStates.has(agent.id)) return
  const state = {
    runtime,
    agent,
    legacy: options.legacy === true,
    available: new Map(),
    scopedTools: null,
    restrictionDispose: null,
    restrictionHidden: null,
    hostBaseline: null,
    allowedNames: null,
    activeNames: [],
    visibleNames: [],
    bypassed: false,
    capEnforced: true,
    scopeOwnedCount: 0,
    recent: [],
    activated: [],
    taskText: '',
    semanticsEnabled: rolloutEnabled(agent.id, runtime.config.capabilitySemantics?.rolloutPercent ?? 100),
  }
  runtime.agentStates.set(agent.id, state)
  if (typeof agent?.ctx?.inject === 'function') {
    try {
      agent.ctx.inject(['tools'], (toolsCtx) => {
        if (activeRuntime !== runtime || runtime.agentStates.get(agent.id) !== state) return
        state.scopedTools = toolsCtx.tools
        refreshAgent(state)
      })
      return
    } catch (error) {
      // agent 的 ctx 已经销毁（子智能体退出后仍在列表里，或子 Agent 用的是 inactive 子上下文）
      // ——不挂、不冒泡，也不把它当成治理错误写进 lastError（live 里这条会被误读成故障）。
      runtime.agentStates.delete(agent.id)
      return
    }
  } else {
    state.scopedTools = agent?.ctx?.tools ?? runtime.tools
  }
  refreshAgent(state)
}

function detachAgent(runtime, agent) {
  const state = runtime.agentStates.get(agent.id)
  if (state?.agent !== agent) return
  runtime.agentStates.delete(agent.id)
  if (typeof state.restrictionDispose === 'function') state.restrictionDispose()
}

function refreshCapabilitySemantics(runtime) {
  runtime.capabilities = buildCapabilityCatalog(runtime.catalog)
  runtime.capabilityGroups = buildCapabilityGroups(runtime.capabilities, {
    minConfidence: runtime.config.capabilitySemantics?.minConfidence ?? 0.65,
    maxGroupTools: runtime.config.capabilitySemantics?.maxGroupTools ?? 12,
    customGroups: runtime.config.capabilityGroups ?? [],
  })
  // 轨迹组：同一会话里反复一起出现的工具；允许与 taxonomy/auto 组重叠（多对多来源）。
  const observed = buildObservedGroups({
    traces: tracesFromEvents(typeof runtime.telemetry?.recent === 'function' ? runtime.telemetry.recent(300) : []),
    capabilities: runtime.capabilities,
  })
  if (observed.length > 0) {
    const existing = new Set(runtime.capabilityGroups.map((group) => group.id))
    runtime.capabilityGroups = [...runtime.capabilityGroups, ...observed.filter((group) => !existing.has(group.id))]
  }
  // 共享池必须在分组算完之后再推导（依赖 groups 的跨组计数）。
  const events = typeof runtime.telemetry?.recent === 'function' ? runtime.telemetry.recent(300) : []
  const { traces, clusters } = clusterTraces(tracesFromEvents(events, { withProjects: true }))
  const sharedInput = {
    groups: runtime.capabilityGroups ?? [],
    capabilities: runtime.capabilities,
    manual: runtime.config.sharedTools ?? [],
    events,
    projectCounts: projectCountsForTools(traces, clusters),
    decayDays: Number.isFinite(runtime.config.sharedDecayDays) ? runtime.config.sharedDecayDays : 14,
  }
  const allShared = detectSharedPool({ ...sharedInput, max: Number.POSITIVE_INFINITY })
  runtime.sharedPoolTotal = allShared.filter((item) => item.state === 'shared').length
  runtime.sharedCandidates = allShared.filter((item) => item.state !== 'shared')
  runtime.sharedPoolMax = Number.isFinite(runtime.config.maxSharedTools) ? runtime.config.maxSharedTools : 8
  runtime.sharedPool = detectSharedPool({ ...sharedInput, max: runtime.sharedPoolMax }).filter((item) => item.state === 'shared')
}

function refreshAll(runtime, force = true) {
  if (runtime.refreshing || runtime.applying) return
  runtime.refreshing = true
  try {
    const changed = updateCatalog(runtime, force)
    if (changed || runtime.tracesChanged) refreshCapabilitySemantics(runtime)
    runtime.tracesChanged = false
    for (const state of runtime.agentStates.values()) refreshAgent(state, changed)
    reconcileAgents(runtime)
  } finally {
    runtime.refreshing = false
  }
}

function stopToolGovernance() {
  const runtime = activeRuntime
  if (runtime === null) return
  activeRuntime = null
  for (const dispose of runtime.disposers ?? []) {
    try { dispose() } catch {}
  }
  for (const state of runtime.agentStates?.values() ?? []) {
    try { state.restrictionDispose?.() } catch {}
  }
  for (const dispose of runtime.compositeDisposers ?? []) {
    try { dispose() } catch {}
  }
  try { runtime.compositePolicyDispose?.() } catch {}
  for (const dispose of runtime.toolDisposers ?? []) {
    try { dispose() } catch {}
  }
}

function startToolGovernance(ctx, options = {}) {
  stopToolGovernance()
  const stored = readToolGovernanceConfig()
  const runtime = {
    ctx,
    config: stored.config,
    status: stored.config.enabled ? 'starting' : 'disabled',
    error: stored.error,
    conflicts: [],
    catalog: new Map(),
    capabilities: new Map(),
    capabilityGroups: [],
    toolStats: new Map(),
    semanticStats: new Map(),
    rolloutDisabled: false,
    rolloutReason: null,
    agentStates: new Map(),
    disposers: [],
    toolDisposers: [],
    compositeDisposers: [],
    compositePolicyDispose: null,
    compositeDefinitions: new Map(),
    compositeConflicts: [],
    compositeStacks: new Map(),
    configWarnings: lastConfigWarnings,
    telemetry: createTelemetry({ file: eventsFile() }),
    applying: false,
    refreshing: false,
    lastError: null,
  }
  activeRuntime = runtime
  const dispose = () => { if (activeRuntime?.ctx === ctx) stopToolGovernance() }
  // 治理工具用条件注册（when）决定模型可见面：关闭治理或旧会话（compat）时不可见，
  // 但注册本身一直保留；只有插件 stop/unload 才注销。这样反复开关不会产生
  // register/unregister 抖动，也不会让旧会话出现“全部工具变 additions”。
  runtime.governanceToolNames = new Set(GOVERNANCE_TOOLS)
  runtime.toolVisibility = (context) => governanceToolVisibleTo(runtime, context?.agent)

  const tools = typeof ctx.get === 'function' ? ctx.get('tools') : undefined
  const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
  if (tools === undefined || agents === undefined || typeof tools.register !== 'function' || typeof tools.restrict !== 'function' || typeof tools.schemas !== 'function') {
    runtime.status = typeof ctx.on === 'function' ? 'waiting' : 'unsupported'
    runtime.error = 'Waiting for the host tools/agents services.'
    if (typeof ctx.on === 'function') {
      const off = ctx.on('internal/service', function (name) {
        if ((name === 'tools' || name === 'agents') && activeRuntime === runtime) {
          stopToolGovernance()
          startToolGovernance(ctx)
        }
      }, { global: true })
      if (typeof off === 'function') runtime.disposers.push(off)
    }
    return dispose
  }
  runtime.tools = tools
  runtime.agents = agents

  const existing = new Set()
  try {
    for (const schema of tools.schemas()) existing.add(schema.name)
  } catch (error) {
    runtime.status = 'error'
    runtime.error = String(error?.message ?? error)
    return dispose
  }
  runtime.conflicts = GOVERNANCE_TOOLS.filter((name) => existing.has(name) || tools.get(name) !== undefined)
  if (runtime.conflicts.length > 0) {
    runtime.status = 'conflict'
    runtime.error = `Tool name conflict: ${runtime.conflicts.join(', ')}`
    return dispose
  }

  try {
    runtime.toolDisposers.push(tools.register(createSearchTool(runtime), { when: runtime.toolVisibility }))
    runtime.toolDisposers.push(tools.register(createActivateTool(runtime), { when: runtime.toolVisibility }))
    runtime.toolDisposers.push(tools.register(createAutoPlanTool(runtime, { applyPlan: (taskText, options) => applyToolGovernancePlan(ctx, taskText, options) }), { when: runtime.toolVisibility }))
    // pre-execute 策略：compat 只做调用治理；full 与 restriction 配合。
    if (typeof ctx.on === 'function') {
      const off = ctx.on('tools/pre-execute', async (exec, next) => {
        const decision = governancePreExecuteDecision(runtime, exec)
        return decision ?? next()
      })
      if (typeof off === 'function') runtime.disposers.push(off)
    }
    installAutoPlanPolicy(runtime)
  } catch (error) {
    stopToolGovernance()
    runtime.status = 'error'
    runtime.error = String(error?.message ?? error)
    activeRuntime = runtime
    return dispose
  }

  const listen = (event, handler) => {
    const off = ctx.on(event, handler)
    if (typeof off === 'function') runtime.disposers.push(off)
  }
  listen('agent/created', ({ agent }) => attachAgent(runtime, agent))
  listen('agent/disposed', ({ agent }) => detachAgent(runtime, agent))
  listen('agent/pre-step', async ({ agent, messages }, next) => {
    const state = ensureScopedAgent(runtime, agent)
    const latest = Array.isArray(messages) ? messages.findLast((message) => message?.role === 'user') : null
    const task = extractMessageText(latest)
    if (state && task && state.taskText !== task) {
      runtime.telemetry.beginTask(agent, !runtime.config.enabled ? 'baseline' : state.legacy ? 'compat' : 'governed')
      state.taskText = task
      applyExposure(state)
    }
    return next()
  })
  listen('agent/inbox/inserted', ({ agent, message }) => {
    const state = ensureScopedAgent(runtime, agent)
    if (state === undefined) return
    if (message?.role === 'user') runtime.telemetry.beginTask(agent, !runtime.config.enabled ? 'baseline' : state.legacy ? 'compat' : 'governed')
    state.taskText = extractMessageText(message)
    applyExposure(state)
  })
  listen('tools/change', onCatalogChange(runtime, refreshAll))
  listen('tools/execute', async (exec, next) => {
    ensureScopedAgent(runtime, exec?.agent)
    reconcileAgents(runtime)
    runtime.telemetry.start(exec)
    // PTC/Code Mode：模型每步调用的是 run_code，真正的工具调用以 "<callId>:ptc:N" 出现在这里。
    // 选择遥测必须按这些子调用归因，否则会把 run_code 记成 unknown，把嵌套调用整段丢掉。
    if (typeof exec.callId === 'string' && exec.callId.includes(':ptc:')) {
      const state = runtime.agentStates.get(agentIdOf(exec.agent))
      runtime.telemetry.record({
        kind: 'selection',
        tool: exec.name,
        callId: exec.callId,
        agentId: agentIdOf(exec.agent),
        known: state?.available.has(exec.name) === true,
        active: state?.activeNames.includes(exec.name) === true,
      })
    }
    return next()
  })
  listen('tools/result', (exec, result) => {
    runtime.tracesChanged = true
    const measured = runtime.telemetry.finish(exec, result)
    runtime.telemetry.record({ kind: 'execute', tool: exec.name, callId: exec.callId, agentId: agentIdOf(exec.agent), ...measured })
    runtime.telemetry.record({ kind: 'result', tool: exec.name, callId: exec.callId, agentId: agentIdOf(exec.agent), ...measured })
    updateToolStats(runtime.toolStats, exec.name, result.isError === true)
    if (exec.name === AUTO_PLAN_TOOL) updateToolStats(runtime.semanticStats, exec.name, result.isError === true || result.value?.ok === false)
    if (evaluateAutoRollback(runtime, applyExposure)) appendToolGovernanceAudit({ action: 'auto-rollback', reason: runtime.rollbackReason })
    const state = runtime.agentStates.get(agentIdOf(exec.agent))
    if (state !== undefined && !GOVERNANCE_TOOLS.includes(exec.name) && result.isError !== true && !state.recent.includes(exec.name)) {
      state.recent.unshift(exec.name)
      state.recent = state.recent.slice(0, 8)
      applyExposure(state)
    }
  })
  listen('session/event', (session, event) => {
    if (event?.type !== 'tool/call') return
    // run_code 是 PTC 的传输层，不是受治理的工具；它的子调用由 tools/execute 归因。
    if (event.data?.name === 'run_code') return
    const state = runtime.agentStates.get(session?.id)
    runtime.telemetry.record({
      kind: 'selection',
      tool: event.data?.name ?? null,
      callId: event.data?.callId ?? null,
      agentId: session?.id ?? null,
      known: state?.available.has(event.data?.name) === true,
      active: state?.activeNames.includes(event.data?.name) === true,
    })
  })
  listen('system-prompt/assemble', async (assembly, context, next) => {
    const result = await next()
    if (!runtime.config.optimizeDescriptions || result === null || typeof result !== 'object' || !Array.isArray(result.tools)) return result
    const agent = context?.agent ?? [...runtime.agentStates.values()].find((state) => state.agent === context?.scope)?.agent
    if (agent === undefined || !runtime.agentStates.has(agent.id)) return result
    return {
      ...result,
      tools: result.tools.map((tool) => tool.name === 'run_code'
        ? tool
        : {
          ...tool,
          description: typeof runtime.config.descriptionOverrides?.[tool.name] === 'string'
            ? runtime.config.descriptionOverrides[tool.name]
            : optimizeDescription(tool.description),
        }),
    }
  })

  runtime.status = runtime.config.enabled ? 'running' : 'disabled'
  runtime.catalog = buildCatalog(tools.schemas())
  syncCompositeTools(runtime)
  updateCatalog(runtime, true)
  refreshCapabilitySemantics(runtime)
  for (const agent of listAgents(agents)) attachAgent(runtime, agent, { legacy: options.legacyExistingAgents !== false })
  appendToolGovernanceAudit({ action: 'start', toolCount: runtime.catalog.size, agentCount: runtime.agentStates.size })
  return dispose
}

function updateToolGovernanceConfig(ctx, patch = {}) {
  const written = writeToolGovernanceConfig(patch)
  if (!written.ok) return { ok: false, error: written.error, state: getToolGovernanceState() }
  lastConfigWarnings = written.warnings ?? []
  // 关闭/开启治理都是 in-place 操作：停策略、释放 restriction、条件注册转 false；
  // 但工具注册与路由保留；只有插件 stop/unload（dispose）才真注销。
  const live = activeRuntime !== null && ['running', 'starting', 'disabled'].includes(activeRuntime.status)
  if (!written.config.enabled) {
    if (live) disableGovernanceRuntime(activeRuntime, written.config)
  } else if (!live) {
    startToolGovernance(ctx)
  } else {
    const compositesChanged = JSON.stringify(activeRuntime.config.composites) !== JSON.stringify(written.config.composites)
    if (activeRuntime.status === 'disabled') enableGovernanceRuntime(activeRuntime, written.config)
    else activeRuntime.config = written.config
    resetRollout(activeRuntime)
    // 重新开启不重新注册工具：只有 composites 配置真的变了才同步注册。
    if (compositesChanged) syncCompositeTools(activeRuntime)
    refreshAll(activeRuntime)
  }
  if (activeRuntime !== null) activeRuntime.configWarnings = written.warnings ?? []
  appendToolGovernanceAudit({ action: 'config', enabled: written.config.enabled, maxActiveTools: written.config.maxActiveTools })
  return { ok: true, state: getToolGovernanceState() }
}

function getToolGovernanceSchemaReport() {
  const runtime = activeRuntime
  const report = runtime === null ? buildSchemaReport(new Map()) : buildSchemaReport(runtime.catalog)
  return { ok: true, status: runtime?.status ?? 'inactive', ...report }
}

function previewToolGovernanceSchemas(descriptions = {}) {
  const runtime = activeRuntime
  const source = descriptions !== null && typeof descriptions === 'object' && !Array.isArray(descriptions) ? descriptions : {}
  const items = []
  const unknown = []
  for (const [name, description] of Object.entries(source).slice(0, 50)) {
    if (typeof description !== 'string') continue
    const item = runtime?.catalog.get(name)
    if (item === undefined) {
      unknown.push(name)
      continue
    }
    const next = description.replace(/\s+/gu, ' ').trim().slice(0, 2000)
    const before = item.description
    items.push({
      name,
      before,
      after: next,
      beforeBytes: Buffer.byteLength(before, 'utf8'),
      afterBytes: Buffer.byteLength(next, 'utf8'),
      changed: before !== next,
    })
  }
  return { ok: true, items, unknown }
}

function previewToolGovernancePlan(taskText, options = {}) {
  return previewRuntimePlan(activeRuntime, taskText, options)
}

function applyToolGovernancePlan(ctx, taskText, options = {}) {
  const plan = previewToolGovernancePlan(taskText, options)
  if (!plan.ok) return { ok: false, plan, state: getToolGovernanceState() }
  const current = activeRuntime?.config ?? readToolGovernanceConfig().config
  const result = updateToolGovernanceConfig(ctx, planConfigPatch(current, plan))
  appendToolGovernanceAudit({ action: 'apply-plan', template: plan.templateId, composite: plan.composite.name, capabilities: plan.capabilities.length })
  return { ok: result.ok, plan, state: result.state, error: result.error }
}

function getToolGovernanceState(sessionId = null) {
  return buildToolGovernanceState(activeRuntime, readToolGovernanceConfig(), lastConfigWarnings, sessionId)
}

export { applyToolGovernancePlan, getToolGovernanceSchemaReport, getToolGovernanceState, previewToolGovernancePlan, previewToolGovernanceSchemas, startToolGovernance, stopToolGovernance, updateToolGovernanceConfig }
