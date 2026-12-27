// 工具治理生命周期：注册表变更时刷新目录与策略；冲突统计由 state 按需计算（PR #33）。
import { randomUUID } from 'node:crypto'
import { takeTransfer } from './artifact-transfer.js'
import { appendToolGovernanceAudit, eventsFile, readToolGovernanceConfig, writeToolGovernanceConfig } from '../domain/tool-governance-store.js'
import { buildCatalog, buildSchemaReport, optimizeDescription, searchCatalog } from './catalog.js'
import { onCatalogChange, schemaKey, updateCatalog, visibleSchemaKey } from './catalog-refresh.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from './capability.js'
import { detectSharedPool } from './shared-pool.js'
import { buildObservedGroups, tracesFromEvents } from './observed-groups.js'
import { clusterTraces, projectCountsForTools } from './project-clusters.js'
import { AUTO_PLAN_TOOL, createAutoPlanTool, installAutoPlanPolicy } from './auto-plan.js'
import { GOVERNANCE_TOOLS, TOOL_GOVERN_ACTIVATE, TOOL_GOVERN_SEARCH, agentIdOf, createActivateTool, createSearchTool } from './governance-tools.js'
import { planConfigPatch, previewRuntimePlan } from './planner.js'
import { evaluateAutoRollback, resetRollout, rolloutEnabled } from './rollout.js'
import { disableGovernanceRuntime, enableGovernanceRuntime, applyExposure, governancePreExecuteDecision, isHostTool, releaseRestriction } from './exposure.js'
import { createIncludedTools, governanceToolVisibleTo, listAllSchemas, listScopedSchemas } from './host-tools.js'
import { syncCompositeTools } from './composite.js'
import { extractMessageText, updateToolStats } from './policy.js'
import { flushLearnedAliases, learnActivation, learnToolSuccess, loadLearnedAliases } from './learning.js'
import { listAgents } from './agent-list.js'
import { createTelemetry } from './telemetry.js'
import { buildToolGovernanceState } from './state.js'
import { findTodoSuggestion, governanceTodoNoticeText, seedTodos, taskContext } from './todo-link.js'
import { currentFrameworkVersion } from '../domain/framework.js'
import { readSessionModes, rememberSessionMode, rememberedLegacy, resolveAttachPolicy } from './session-modes.js'
import { attachSemanticBridge, detachSemanticBridge, publishSemanticSelection } from './semantic-bridge.js'

export { TOOL_GOVERN_ACTIVATE, TOOL_GOVERN_SEARCH }
let activeRuntime = null
let lastConfigWarnings = []

// 面板写入任务清单后的一次性提醒：按会话 id 排队，agent/pre-step 消费一次即清（无运行时退回模块级队列）。
const pendingTodoNotices = new Map()

function todoNoticeStore() {
  if (activeRuntime === null) return pendingTodoNotices
  if (!(activeRuntime.pendingTodoNotices instanceof Map)) activeRuntime.pendingTodoNotices = new Map()
  return activeRuntime.pendingTodoNotices
}

function noteGovernanceTodoWrite(sessionId, todos) {
  try {
    if (typeof sessionId !== 'string' || sessionId === '') return
    if (!Array.isArray(todos) || todos.length === 0) return
    todoNoticeStore().set(sessionId, { count: todos.length, at: Date.now() })
  } catch { /* 提醒只是锦上添花，任何异常都不能影响面板写入结果 */ }
}

function takePendingTodoNotice(sessionId) {
  const store = todoNoticeStore()
  const notice = store.get(sessionId)
  if (notice !== undefined) store.delete(sessionId)
  return notice ?? null
}

// 子智能体由子上下文创建，不一定触发本插件收到的 agent/created；每次刷新按 agents 服务补挂。
function reconcileAgents(runtime) {
  if (runtime === null || runtime === undefined || runtime.agents === undefined) return
  for (const agent of listAgents(runtime.agents)) {
    if (typeof agent?.id !== 'string' || runtime.agentStates.has(agent.id)) continue
    attachAgent(runtime, agent)
  }
}

function refreshAgent(state, force = true) {
  const runtime = state.runtime
  const previousAvailable = state.available
  try {
    const agentSchemas = runtime.listScoped(state.agent)
    if (!force && state.viewKey && visibleSchemaKey(agentSchemas, state.restrictionHidden) === state.viewKey) return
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
  const policy = resolveAttachPolicy(runtime, agent, options)
  const state = {
    runtime,
    agent,
    legacy: policy.legacy,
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
    baseTask: '',
    // 学习别名只关联用户自己的说法（原始最近一条 user 消息），不关联拼装后的 todo 上下文。
    learningTask: '',
    // 面板上的「建议标记完成」：{ index, tool, at }，只在用户点击后才真的改清单。
    todoSuggestion: null,
    semanticsEnabled: rolloutEnabled(agent.id, runtime.config.capabilitySemantics?.rolloutPercent ?? 100),
  }
  runtime.agentStates.set(agent.id, state)
  rememberSessionMode(runtime.frameworkVersion ?? null, agent.id, state.legacy === true, { persist: policy.persist })
  seedTodos(runtime, agent?.session)
  if (typeof agent?.ctx?.inject === 'function') {
    try {
      state.toolsFiber = agent.ctx.inject(['tools'], (toolsCtx) => {
        if (activeRuntime !== runtime || runtime.agentStates.get(agent.id) !== state) return
        state.scopedTools = toolsCtx.tools
        refreshAgent(state)
      })
      return
    } catch (error) {
      // agent 的 ctx 已销毁：不挂、不冒泡、不写 lastError（当成治理错误会被误读成故障）。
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
  releaseRestriction(state)
  // 注入归 agent.ctx 所有；治理子包可先于会话卸载，不能只等 Agent 自行回收。
  try { state.toolsFiber?.dispose?.()?.catch?.(() => {}) } catch {}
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
  runtime.refreshCount = (runtime.refreshCount ?? 0) + 1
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
  detachSemanticBridge(runtime)
  for (const dispose of runtime.disposers ?? []) {
    try { dispose() } catch {}
  }
  for (const state of runtime.agentStates.values()) detachAgent(runtime, state.agent)
  flushLearnedAliases() // 清防抖定时器，并在重载读取之前落盘。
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
    sessionTodos: new Map(),
    pendingTodoNotices: new Map(),
    compositeConflicts: [],
    compositeStacks: new Map(),
    configWarnings: lastConfigWarnings,
    telemetry: createTelemetry({ file: eventsFile() }),
    applying: false,
    refreshing: false,
    refreshCount: 0,
    catalogDebounceMs: Number.isFinite(Number(options.catalogDebounceMs)) ? Number(options.catalogDebounceMs) : 300,
    lastError: null,
  }
  activeRuntime = runtime
  const dispose = Object.assign(() => { if (activeRuntime?.ctx === ctx) stopToolGovernance() }, { runtime })
  // 治理工具用条件注册决定模型可见面；注册一直保留，仅 stop/unload 注销，反复开关不抖动。
  runtime.governanceToolNames = new Set(GOVERNANCE_TOOLS)
  runtime.toolVisibility = (context) => governanceToolVisibleTo(runtime, context?.agent)

  const tools = typeof ctx.get === 'function' ? ctx.get('tools') : undefined
  const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
  // 0.3.0 移除 schemas()：目录改由 getAll()（unscoped）+ names(agent) 拼出，见 host-tools.js。
  const canReadCatalog = typeof tools?.schemas === 'function'
    || (typeof tools?.getAll === 'function' && typeof tools?.names === 'function')
  if (tools === undefined || agents === undefined || typeof tools.register !== 'function' || typeof tools.restrict !== 'function' || !canReadCatalog) {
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
  runtime.listAll = () => listAllSchemas(tools)
  runtime.listScoped = (agent) => listScopedSchemas(tools, agent, runtime)

  const existing = new Set()
  try {
    for (const schema of runtime.listAll()) existing.add(schema.name)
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

  const ownTools = [
    createSearchTool(runtime),
    createActivateTool(runtime),
    createAutoPlanTool(runtime, { applyPlan: (taskText, options) => applyToolGovernancePlan(ctx, taskText, options) }),
  ]
  try {
    if (typeof tools.include === 'function') {
      // 0.3：用 include 引入按 Agent 过滤的注册表（等价 AgentToolRegistry），不再有 register(tool,{when})。
      runtime.includedTools = createIncludedTools(runtime)
      for (const tool of ownTools) runtime.includedTools.put(tool)
      runtime.toolDisposers.push(tools.include(runtime.includedTools.provider))
    } else {
      for (const tool of ownTools) runtime.toolDisposers.push(tools.register(tool, { when: runtime.toolVisibility }))
    }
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
    const combined = taskContext(runtime, agent, task)
    if (state && combined && state.taskText !== combined) {
      runtime.telemetry.beginTask(agent, !runtime.config.enabled ? 'baseline' : state.legacy ? 'compat' : 'governed')
      state.baseTask = task
      if (task !== '') state.learningTask = task
      state.taskText = combined
      applyExposure(state)
      publishSemanticSelection(runtime, state)
    }
    const decision = await next()
    // 面板刚写过任务清单时补一条一次性 user 消息：todo/write 事件模型看不到。
    try {
      if (decision?.kind !== 'enter' || !Array.isArray(decision.messages)) return decision
      const transfer = state && runtime.config.enabled && task.startsWith('[[dsh-artifact:')
        ? takeTransfer(agentIdOf(agent), task) : null
      const notice = takePendingTodoNotice(agentIdOf(agent))
      if (notice === null && !transfer) return decision
      const messages = transfer ? [...decision.messages, transfer] : decision.messages
      if (notice === null) return { ...decision, messages }
      return {
        ...decision,
        messages: [...messages, {
          // 真实宿主的 UserMessage 要求带 id（官方 createUserMessage 用 randomUUID 生成）。
          id: 'plugin-console-todo-' + randomUUID(),
          role: 'user',
          content: [{ type: 'text', text: governanceTodoNoticeText(notice.count) }],
          source: { kind: 'plugin-console-todo' },
        }],
      }
    } catch { return decision } // 提醒失败绝不能影响正常回合
  })
  listen('agent/inbox/inserted', ({ agent, message }) => {
    const state = ensureScopedAgent(runtime, agent)
    if (state === undefined) return
    if (message?.role === 'user') runtime.telemetry.beginTask(agent, !runtime.config.enabled ? 'baseline' : state.legacy ? 'compat' : 'governed')
    state.baseTask = extractMessageText(message)
    if (message?.role === 'user') state.learningTask = state.baseTask
    state.taskText = taskContext(runtime, agent, state.baseTask)
    applyExposure(state)
  })
  listen('tools/change', onCatalogChange(runtime, refreshAll))
  listen('tools/execute', async (exec, next) => {
    ensureScopedAgent(runtime, exec?.agent)
    reconcileAgents(runtime)
    runtime.telemetry.start(exec)
    // PTC/Code Mode：真正的工具调用以 "<callId>:ptc:N" 出现，遥测必须按这些子调用归因。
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
    // 从使用中学习别名：只学成功/显式信号，失败不学；只改内存，落盘防抖，绝不影响工具结果。
    try {
      const learningState = runtime.agentStates.get(agentIdOf(exec.agent))
      const learningTask = learningState?.learningTask ?? ''
      if (result.isError !== true) {
        if (exec.name === TOOL_GOVERN_ACTIVATE) learnActivation(learningTask, result.value?.activated ?? exec.arguments)
        else if (!GOVERNANCE_TOOLS.includes(exec.name) && !isHostTool(runtime, exec.name)) learnToolSuccess(learningTask, exec.name)
      }
    } catch { /* 学习是增益，异常不得影响工具结果 */ }
    if (evaluateAutoRollback(runtime, applyExposure)) appendToolGovernanceAudit({ action: 'auto-rollback', reason: runtime.rollbackReason })
    const state = runtime.agentStates.get(agentIdOf(exec.agent))
    if (state !== undefined && !GOVERNANCE_TOOLS.includes(exec.name) && result.isError !== true) {
      // 状态回写只做建议：记一条「这条未完成 TODO 可能已完成」，绝不自动改清单。
      try {
        const description = runtime.catalog?.get(exec.name)?.description ?? ''
        const suggestion = findTodoSuggestion(runtime, state.agent?.session, exec.name, description)
        if (suggestion !== null && state.todoSuggestion?.tool !== suggestion.tool) {
          state.todoSuggestion = { index: suggestion.index, tool: suggestion.tool, at: Date.now() }
        }
      } catch { /* 匹配失败不影响工具结果 */ }
      if (!state.recent.includes(exec.name)) {
        state.recent.unshift(exec.name)
        state.recent = state.recent.slice(0, 8)
        applyExposure(state)
        publishSemanticSelection(runtime, state)
      }
    }
  })
  listen('session/event', (session, event) => {
    // 树状 TODO：与官方 todos 投影同口径（todo/write 覆盖，turn/start 清空）。
    if (event?.type === 'todo/write') {
      runtime.sessionTodos.set(session?.id, Array.isArray(event.data?.todos) ? event.data.todos : [])
      const todoState = runtime.agentStates.get(agentIdOf(session))
      if (todoState !== undefined) {
        // 清单被整份覆盖：旧建议的 index 已失效，直接清掉。
        todoState.todoSuggestion = null
        if (typeof todoState.baseTask === 'string') {
          todoState.taskText = taskContext(runtime, todoState.agent, todoState.baseTask)
          applyExposure(todoState)
        }
      }
      return
    }
    if (event?.type === 'turn/start') {
      runtime.sessionTodos.delete(session?.id)
      const turnState = runtime.agentStates.get(agentIdOf(session))
      if (turnState !== undefined) turnState.todoSuggestion = null
      return
    }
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
  runtime.catalog = buildCatalog(runtime.listAll())
  loadLearnedAliases() // 启动时读一次（加载即裁剪）；之后事件路径只读内存，不再读文件
  attachSemanticBridge(runtime) // 本地语义桥（默认关闭；失败只降级，不影响治理）
  syncCompositeTools(runtime)
  updateCatalog(runtime, true)
  refreshCapabilitySemantics(runtime)
  const frameworkVersion = currentFrameworkVersion(ctx)
  runtime.frameworkVersion = frameworkVersion
  const savedModes = readSessionModes()
  const defaultLegacy = options.legacyExistingAgents !== false
  for (const agent of listAgents(agents)) {
    // 框架没变时沿用该会话上次的模式：插件重载不再把打开着的 full 会话打回 compat。
    const legacy = defaultLegacy ? rememberedLegacy(savedModes, frameworkVersion, agent.id) : false
    attachAgent(runtime, agent, { legacy })
  }
  appendToolGovernanceAudit({ action: 'start', toolCount: runtime.catalog.size, agentCount: runtime.agentStates.size })
  return dispose
}

function updateToolGovernanceConfig(ctx, patch = {}) {
  const written = writeToolGovernanceConfig(patch)
  if (!written.ok) return { ok: false, error: written.error, state: getToolGovernanceState() }
  lastConfigWarnings = written.warnings ?? []
  // 关闭/开启治理都是 in-place：停策略/释放 restriction；注册与路由保留，仅 stop/unload 注销。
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
    refreshAll(activeRuntime); refreshCapabilitySemantics(activeRuntime) // 组配置变了但目录未变时也立即重建分组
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

// 手动把某个 compat 会话升级为完整治理（用户显式点击；不改别的会话）。
function setSessionGovernanceMode(sessionId, mode) {
  const runtime = activeRuntime
  if (runtime === null) return { ok: false, error: 'tool governance is not running' }
  const state = runtime.agentStates.get(sessionId)
  if (state === undefined) return { ok: false, error: 'session not found or not live' }
  if (mode !== 'full') return { ok: false, error: 'only mode=full is supported' }
  state.legacy = false
  state.allowedNames = null
  state.activated = []
  rememberSessionMode(runtime.frameworkVersion ?? null, sessionId, false)
  refreshAgent(state)
  appendToolGovernanceAudit({ action: 'session-mode', mode: 'full' })
  return { ok: true, state: getToolGovernanceState(sessionId) }
}

function getToolGovernanceState(sessionId = null) {
  return buildToolGovernanceState(activeRuntime, readToolGovernanceConfig(), lastConfigWarnings, sessionId)
}

// #36：面板"重新选择工具"——只清当前会话的粘住选择并重算（显式动作，不是自动）。
function reselectToolGovernance(sessionId) {
  const state = activeRuntime?.agentStates?.get(sessionId)
  if (state === undefined) return false
  state.stickyNames = null; applyExposure(state); return true
}

export { applyToolGovernancePlan, noteGovernanceTodoWrite, takePendingTodoNotice, setSessionGovernanceMode, reselectToolGovernance, getToolGovernanceSchemaReport, getToolGovernanceState, previewToolGovernancePlan, previewToolGovernanceSchemas, startToolGovernance, stopToolGovernance, updateToolGovernanceConfig }
