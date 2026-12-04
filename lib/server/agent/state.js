/**
 * [INPUT]: 工具治理运行时、目录快照与持久化配置。
 * [OUTPUT]: 工具治理面板与状态接口的状态快照。
 * [POS]: 读取时按目录快照计算冲突数。注册工具时无需生成面板统计。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { detectConflicts } from './catalog.js'
import { buildGroupProposals } from './group-reflect.js'
import { suggestComposites } from './suggest.js'
import { emptyTelemetrySummary } from './telemetry.js'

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

function buildToolGovernanceState(runtime, stored, lastConfigWarnings) {
  const runtimeEnabled = runtime?.config?.enabled === true
  const agents = runtime === null || runtime === undefined ? [] : [...runtime.agentStates.values()]
  const compatCount = runtimeEnabled ? agents.filter((state) => state.legacy === true).length : 0
  const fullCount = runtimeEnabled ? agents.filter((state) => state.legacy !== true).length : 0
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
    descriptionOverridesCodeModeUnsupported: Object.keys(stored.config.descriptionOverrides ?? {}).length > 0,
    warnings: [...(runtime?.configWarnings ?? lastConfigWarnings), ...(runtime?.rolloutReason ? [runtime.rolloutReason] : [])],
    summary: runtime?.telemetry?.summary() ?? emptyTelemetrySummary(),
    agents: agents.map((state) => ({
      id: agentIdOf(state.agent),
      mode: runtimeEnabled ? (state.legacy === true ? 'compat' : 'full') : null,
      availableCount: state.available.size,
      activeCount: state.visibleNames.length,
      activeTools: state.visibleNames,
      bypassed: state.bypassed,
      legacySession: state.legacy === true,
      catalogCount: state.available.size,
      capEnforced: state.capEnforced,
      scopeOwnedCount: state.scopeOwnedCount,
      recentTools: state.recent,
      activatedTools: state.activated,
      semanticsEnabled: state.semanticsEnabled,
    })),
  }
}

export { buildToolGovernanceState }
