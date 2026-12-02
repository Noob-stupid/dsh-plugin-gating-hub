// M3 · 从会话推荐 composite（2026-12-02）
//
// 输入是治理遥测里已经脱敏的 execute 事件（只有工具名/成败/耗时），
// 输出是"在真实会话里反复连续出现"的工具对，供 UI/配置一键采纳成 composite。
// 不猜测模型意图，只看可观测的调用顺序；同 Agent 内相邻两条成功调用才算一次。
//
// 明确边界：
// - 只在同一 Agent 的连续调用之间配对（跨会话不配对）；
// - 失败调用不参与（失败路径不适合固化）；
// - 已存在的 composite 名字会被过滤，避免重复建议；
// - 纯数据建议，不自动写配置、不自动执行。

function safeName(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 40) || 'tool'
}

function suggestComposites(events, options = {}) {
  const minCount = Math.max(2, Number(options.minCount) || 2)
  const limit = Math.min(20, Math.max(1, Number(options.limit) || 5))
  const existing = new Set((options.composites ?? []).map((item) => item?.name).filter((name) => typeof name === 'string'))
  const pairCounts = new Map()
  const lastToolByAgent = new Map()
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.kind !== 'execute') continue
    if (event.isError === true) { lastToolByAgent.delete(event.agentId ?? 'unknown'); continue }
    const tool = event.tool
    if (typeof tool !== 'string' || tool === '') continue
    const agent = typeof event.agentId === 'string' && event.agentId !== '' ? event.agentId : 'unknown'
    const previous = lastToolByAgent.get(agent)
    if (previous !== undefined && previous !== tool) {
      const key = `${previous}\u0000${tool}`
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1)
    }
    lastToolByAgent.set(agent, tool)
  }
  const suggestions = []
  for (const [key, count] of pairCounts) {
    if (count < minCount) continue
    const [first, second] = key.split('\u0000')
    const name = `plugin_console_flow_${safeName(first)}_${safeName(second)}`
    if (existing.has(name)) continue
    suggestions.push({
      name,
      tools: [first, second],
      count,
      reason: `同一会话里连续调用 ${count} 次：${first} → ${second}`,
    })
  }
  suggestions.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return suggestions.slice(0, limit)
}

export { suggestComposites }
