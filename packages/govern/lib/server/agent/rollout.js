function stableHash(value) {
  let hash = 2166136261
  const text = String(value ?? '')
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function rolloutEnabled(agentId, percent) {
  const value = Number(percent)
  if (!Number.isFinite(value) || value >= 100) return true
  if (value <= 0) return false
  return stableHash(agentId) % 100 < value
}

function aggregateToolStats(stats) {
  let total = 0
  let failed = 0
  for (const item of stats.values()) {
    total += item.total
    failed += item.failed
  }
  return { total, failed, failureRate: total === 0 ? 0 : failed / total }
}

function rollbackDecision(stats, { minSamples = 20, maxFailureRate = 0.5 } = {}) {
  const aggregate = aggregateToolStats(stats)
  if (aggregate.total < minSamples || aggregate.failureRate <= maxFailureRate) return { shouldRollback: false, ...aggregate }
  return { shouldRollback: true, reason: `Auto rollback: tool failure rate ${(aggregate.failureRate * 100).toFixed(1)}% exceeded ${(maxFailureRate * 100).toFixed(0)}%.`, ...aggregate }
}

function effectiveCapabilityOptions(config, enabled, rollbackDisabled) {
  if (enabled && !rollbackDisabled) return config
  return { ...config, enabled: false, planningMode: 'suggest' }
}

function evaluateAutoRollback(runtime, applyRestriction) {
  if (runtime.rolloutDisabled || runtime.config.capabilitySemantics?.autoRollback !== true) return false
  const decision = rollbackDecision(runtime.semanticStats ?? runtime.toolStats)
  if (!decision.shouldRollback) return false
  runtime.rolloutDisabled = true
  runtime.rolloutReason = decision.reason
  for (const state of runtime.agentStates.values()) applyRestriction(state)
  return true
}

function resetRollout(runtime, { clear = false } = {}) {
  if (clear) {
    runtime.rolloutDisabled = false
    runtime.rolloutReason = null
  }
  for (const state of runtime.agentStates.values()) {
    state.semanticsEnabled = rolloutEnabled(state.agent.id, runtime.config.capabilitySemantics?.rolloutPercent ?? 100)
  }
}

export { aggregateToolStats, effectiveCapabilityOptions, evaluateAutoRollback, resetRollout, rollbackDecision, rolloutEnabled }
