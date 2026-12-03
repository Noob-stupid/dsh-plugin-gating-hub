// 共享池（2026-12-03）
//
// 为什么需要：未来面对大量未知项目时，有些工具是跨项目/跨能力组共用的（记忆检索、
// 连接卡、文件/搜索等）。如果把它们藏进某一个特化组，别的组要用就得补搜两轮。
// 共享池把这些工具**常驻**，且不占 active 名额。
//
// 来源（任一命中即入选，去重，记录理由）：
//   manual   ：用户在配置里显式列出
//   groups   ：同时出现在 >= 2 个能力组（多对多组成员）
//   domains  ：能力卡覆盖 >= 2 个领域（跨域工具）
//   telemetry：在 >= 2 个不同 agent/会话里被调用过（跨任务复用）

function detectSharedPool({ groups = [], capabilities = new Map(), manual = [], events = [], minGroups = 2, minDomains = 2, minAgents = 2, max = 8 } = {}) {
  const reasons = new Map()
  const add = (name, reason) => {
    if (typeof name !== 'string' || name === '') return
    const list = reasons.get(name) ?? []
    if (!list.includes(reason)) list.push(reason)
    reasons.set(name, list)
  }
  for (const name of Array.isArray(manual) ? manual : []) add(name, 'manual')

  const groupCount = new Map()
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const member of group?.members ?? []) {
      if (typeof member?.name !== 'string') continue
      groupCount.set(member.name, (groupCount.get(member.name) ?? 0) + 1)
    }
  }
  for (const [name, count] of groupCount) if (count >= minGroups) add(name, 'groups:' + count)

  const capabilityList = capabilities instanceof Map ? [...capabilities.values()] : (Array.isArray(capabilities) ? capabilities : [])
  for (const capability of capabilityList) {
    const domains = Array.isArray(capability?.domains) ? capability.domains.filter((domain) => domain !== 'general') : []
    if (domains.length >= minDomains) add(capability.name, 'domains:' + domains.length)
  }

  const agentsByTool = new Map()
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.kind !== 'execute' || event.isError === true) continue
    if (typeof event.tool !== 'string') continue
    const agent = typeof event.agentId === 'string' && event.agentId !== '' ? event.agentId : 'unknown'
    const set = agentsByTool.get(event.tool) ?? new Set()
    set.add(agent)
    agentsByTool.set(event.tool, set)
  }
  for (const [name, agents] of agentsByTool) if (agents.size >= minAgents) add(name, 'agents:' + agents.size)

  const known = capabilityList.length === 0 ? null : new Set(capabilityList.map((capability) => capability.name))
  const scored = [...reasons.entries()]
    .filter(([name, reasonList]) => reasonList.includes('manual') || known === null || known.has(name))
    .map(([name, reasonList]) => {
      const groupHits = reasonList.filter((reason) => reason.startsWith('groups:')).reduce((sum, reason) => sum + Number(reason.split(':')[1] ?? 0), 0)
      const domainHits = reasonList.filter((reason) => reason.startsWith('domains:')).reduce((sum, reason) => sum + Number(reason.split(':')[1] ?? 0), 0)
      const agentHits = reasonList.filter((reason) => reason.startsWith('agents:')).reduce((sum, reason) => sum + Number(reason.split(':')[1] ?? 0), 0)
      const score = (reasonList.includes('manual') ? 1000 : 0) + groupHits * 10 + domainHits * 3 + agentHits * 2
      return { name, reasons: reasonList, score }
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : scored.length
  return scored.slice(0, limit).map(({ name, reasons: reasonList, score }) => ({ name, reasons: reasonList, score }))
}

function sharedNames(pool) {
  return (Array.isArray(pool) ? pool : []).map((item) => typeof item === 'string' ? item : item?.name).filter((name) => typeof name === 'string')
}

export { detectSharedPool, sharedNames }
