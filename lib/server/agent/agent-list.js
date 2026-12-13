// 根 Agent 与宿主发现的子 Agent 可能重叠。只读遍历已有对象，按 id 去重。
export function listAgents(agents) {
  const out = []
  const seen = new Set()
  for (const fn of [() => agents?.roots?.(), () => agents?.list?.()]) {
    try {
      const list = fn()
      if (!Array.isArray(list)) continue
      for (const agent of list) {
        if (agent === null || agent === undefined || seen.has(agent.id)) continue
        seen.add(agent.id)
        out.push(agent)
      }
    } catch {}
  }
  return out
}
