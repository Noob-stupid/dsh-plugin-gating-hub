/**
 * [INPUT]: 工具治理运行时、目录快照与持久化配置。
 * [OUTPUT]: 工具治理面板与状态接口的状态快照，含父会话、规划权限和每会话已学别名数。
 * [POS]: 读取时按目录快照计算冲突数和会话工具参数体积。注册工具时无需生成面板统计。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { detectConflicts } from './catalog.js'
import { isHostTool, isGovernanceTool } from './exposure.js'
import { planningModeFor } from './auto-plan.js'
import { planningPermissionOf } from './host-permission.js'
import { parentSessionIdOf } from './session-modes.js'
import { buildGroupProposals } from './group-reflect.js'
import { suggestComposites } from './suggest.js'
import { emptyTelemetrySummary } from './telemetry.js'
import { learnedTermCount } from './learning.js'

const conflictCounts = new WeakMap()

function conflictCount(catalog) {
  if (catalog === undefined) return 0
  const cached = conflictCounts.get(catalog)
  if (cached !== undefined) return cached
  const count = detectConflicts(catalog).length
  conflictCounts.set(catalog, count)
  return count
}

function agentIdOf(agent) {
  return typeof agent?.id === 'string' ? agent.id : null
}

// 同一会话、同一时刻的参数 JSON 字节数。仅测 Schema，不能当作模型 token 节省量。
function schemaUsage(state) {
  if (!(state?.available instanceof Map) || !state.visibleNames) return null
  const visible = new Set(state.visibleNames)
  let fullBytes = 0
  let visibleBytes = 0
  let reservedBytes = 0
  for (const [name, item] of state.available) {
    if (!Number.isFinite(item.schemaBytes)) return null
    fullBytes += item.schemaBytes
    if (visible.delete(name)) {
      visibleBytes += item.schemaBytes
      if (state.runtime && (!state.runtime.catalog.has(name) || isHostTool(state.runtime, name) || isGovernanceTool(state.runtime, name))) {
        reservedBytes += item.schemaBytes
      }
    }
  }
  if (visible.size || !fullBytes) return null
  return { fullBytes, visibleBytes, reservedBytes, reduction: Math.round(1000 * (1 - visibleBytes / fullBytes)) / 10 }
}

// 最近窗口内这些成员的调用情况，不能推断整个任务成功率或因果收益。
function proposalUsage(groups, events) {
  const rows = []
  for (const group of Array.isArray(groups) ? groups : []) {
    if (group === null || typeof group !== 'object' || group.origin !== 'proposal' || !group.adoptedAt) continue
    // 仅接受数组形式的成员列表：旧配置/坏数据里的字符串、对象、null 都不能让 new Set() 抛错或按字符拆开。
    const members = new Set(Array.isArray(group.members) ? group.members.filter((name) => typeof name === 'string') : [])
    const before = { calls: 0, failures: 0 }
    const after = { calls: 0, failures: 0 }
    for (const event of Array.isArray(events) ? events : []) {
      if (event === null || typeof event !== 'object' || event.kind !== 'execute' || !members.has(event.tool)) continue
      const bucket = event.at < group.adoptedAt ? before : after
      bucket.calls++
      if (event.isError) bucket.failures++
    }
    rows.push({ id: group.id, before, after })
  }
  return rows
}

function buildToolGovernanceState(runtime, stored, lastConfigWarnings, sessionId = null) {
  const runtimeEnabled = runtime?.config?.enabled === true
  const agents = runtime === null || runtime === undefined ? [] : [...runtime.agentStates.values()]
  const compatCount = runtimeEnabled ? agents.filter((state) => state.legacy === true).length : 0
  const fullCount = runtimeEnabled ? agents.filter((state) => state.legacy !== true).length : 0
  // 面板按「当前打开的会话」取状态：调用方带 sessionId 时精确匹配对应 Agent；
  // 没带时才退回第一个非 legacy 会话，再退回第一个 Agent。
  const withSession = agents.filter((state) => state.agent?.session !== undefined && state.agent?.session !== null)
  const requested = typeof sessionId === 'string' && sessionId !== ''
    ? agents.find((state) => agentIdOf(state.agent) === sessionId) ?? null
    : null
  const sampleState = sessionId ? requested : withSession.find((state) => state.legacy !== true) ?? withSession[0] ?? agents[0] ?? null
  const sampleAgent = sampleState?.agent ?? null
  const selectedSessionId = agentIdOf(sampleAgent) ?? (typeof sessionId === 'string' && sessionId !== '' ? sessionId : null)
  // 指定了 sessionId 但该会话没有 Agent（空白/未激活）时，权限必须是“未知”，
  // 绝不能退回部署默认值冒充这个会话的档位。
  const hostPermission = sampleAgent === null
    ? { sandbox: null, approval: null, preset: null, level: null }
    : planningPermissionOf(runtime, sampleAgent)
  return {
    ok: true,
    enabled: stored.config.enabled,
    status: runtime?.status ?? (stored.config.enabled ? 'inactive' : 'disabled'),
    // 关闭治理后不返回模式（UI 不显示模式标签）；开启时旧会话=compat，新会话=full。
    mode: runtimeEnabled ? (compatCount > 0 ? 'compat' : fullCount > 0 ? 'full' : null) : null,
    compatCount,
    fullCount,
    error: runtime?.error ?? stored.error,
    lastError: runtime?.lastError ?? null,
    conflicts: runtime?.conflicts ?? [],
    conflictCount: conflictCount(runtime?.catalog),
    config: stored.config,
    catalogCount: runtime?.catalog?.size ?? 0,
    compositeCount: runtime?.compositeDefinitions?.size ?? 0,
    compositeConflicts: runtime?.compositeConflicts ?? [],
    compositeSuggestions: runtime === null || runtime === undefined
      ? []
      : suggestComposites(runtime.telemetry.recent(200), { composites: runtime.config.composites }),
    sharedPool: runtime === null || runtime === undefined ? [] : runtime.sharedPool ?? [],
    sharedPoolMax: runtime === null || runtime === undefined ? 8 : runtime.sharedPoolMax ?? 8,
    sharedPoolTotal: runtime === null || runtime === undefined ? 0 : runtime.sharedPoolTotal ?? 0,
    sharedCandidates: runtime === null || runtime === undefined ? [] : runtime.sharedCandidates ?? [],
    proposalUsage: proposalUsage(stored.config.capabilityGroups, runtime?.telemetry?.recent(500) ?? []),
    groupProposals: runtime === null || runtime === undefined
      ? []
      : buildGroupProposals(runtime.telemetry.recent(500), runtime.capabilityGroups, { minPair: 2, max: 8 }),
    capabilityGroupCount: runtime?.capabilityGroups?.length ?? 0,
    capabilityGroups: runtime?.capabilityGroups ?? [],
    rollout: {
      disabled: runtime?.rolloutDisabled === true,
      reason: runtime?.rolloutReason ?? null,
      percent: stored.config.capabilitySemantics?.rolloutPercent ?? 100,
      autoRollback: stored.config.capabilitySemantics?.autoRollback === true,
    },
    capEnforced: runtime === null || runtime === undefined ? true : [...runtime.agentStates.values()].every((state) => state.capEnforced),
    selectedSessionId,
    // 与官方 todos 投影同源：当前会话的待办清单，面板用来展示并一键载入「试一试」。
    todos: runtime?.sessionTodos?.get(selectedSessionId) ?? [],
    schemaUsage: schemaUsage(sampleState),
    hostPermission: hostPermission.level,
    hostApproval: hostPermission.approval,
    hostSandbox: hostPermission.sandbox,
    hostPreset: hostPermission.preset,
    effectivePlanningMode: planningModeFor(runtime, sampleAgent),
    descriptionOverridesCodeModeUnsupported: Object.keys(stored.config.descriptionOverrides ?? {}).length > 0,
    warnings: [...(runtime?.configWarnings ?? lastConfigWarnings), ...(runtime?.rolloutReason ? [runtime.rolloutReason] : [])],
    summary: runtime?.telemetry?.summary() ?? emptyTelemetrySummary(),
    semanticBridge: runtime?.semanticBridge
      ? {
        enabled: true,
        status: runtime.semanticBridge.status,
        port: runtime.semanticBridge.port,
        error: runtime.semanticBridge.error ?? null,
        clients: runtime.semanticBridge.bridge?.status?.().clients ?? 0,
        events: runtime.semanticBridge.bridge?.status?.().events ?? 0,
      }
      : { enabled: false, status: 'disabled', port: stored.config.semanticBridge?.port ?? null, error: null, clients: 0, events: 0 },
    agents: agents.map((state) => {
      const host = planningPermissionOf(runtime, state.agent)
      return {
        id: agentIdOf(state.agent),
        parentSessionId: parentSessionIdOf(state.agent),
        selected: agentIdOf(state.agent) !== null && agentIdOf(state.agent) === selectedSessionId,
        mode: runtimeEnabled ? (state.legacy === true ? 'compat' : 'full') : null,
        planningMode: planningModeFor(runtime, state.agent),
        hostPermission: host.level,
        hostApproval: host.approval,
        availableCount: state.available.size,
        activeCount: state.visibleNames.length,
        activeTools: state.visibleNames,
        bypassed: state.bypassed,
        legacySession: state.legacy === true,
        catalogCount: state.available.size,
        capEnforced: state.capEnforced,
        scopeOwnedCount: state.scopeOwnedCount,
        todos: runtime?.sessionTodos?.get(agentIdOf(state.agent)) ?? [],
        // 工具执行后只给一条「建议标记完成」，点击才改清单；绝不自动改。
        todoSuggestion: state.todoSuggestion ?? null,
        // #36：本会话可见工具集真正变化的次数（长会话 prompt cache 风险提示）。
        exposureChanges: state.exposureChanges ?? 0,
        stickyActive: state.stickyNames !== null && state.stickyNames !== undefined,
        lastExposureChangeAt: state.lastExposureChangeAt ?? null,
        recentTools: state.recent,
        activatedTools: state.activated,
        semanticsEnabled: state.semanticsEnabled,
        // 从使用中学到的任务词 ↔ 工具别名数量（内存表；冷启动未加载时为 0）。
        learnedAliasCount: learnedTermCount(),
      }
    }),
  }
}

export { buildToolGovernanceState }
