// 共享池（2026-12-03）
//
// 为什么需要：未来面对大量未知项目时，有些工具是跨项目/跨能力组共用的（记忆检索、
// 连接卡、文件/搜索等）。如果把它们藏进某一个特化组，别的组要用就得补搜两轮。
// 共享池把这些工具**常驻**，且不占 active 名额。
//
// 来源（2026-12-16 收紧）：
//   manual   ：用户在配置里显式列出 —— 直接常驻；
//   telemetry：真实使用证据（跨 ≥2 项目簇，或 ≥3 会话且 ≥5 次调用）—— 可常驻/进观察区；
//   groups / domains：只作为已入选工具的佐证与排序加分，**默认不再单独让工具常驻**。
//     过去 groups>=2 或 domains>=2 任一命中就常驻，导致 blender_rt_* 被自定义合并组 +
//     taxonomy 弱命中误带入无关会话（2026-12-16 审计）。旧判据仅在 allowGroupDomainOnly=true 时保留。

function detectSharedPool({ groups = [], capabilities = new Map(), manual = [], events = [], projectCounts = null, minProjects = 2, minGroups = 2, minDomains = 2, minAgents = 3, minAgentCalls = 5, decayDays = 14, now = Date.now(), max = 8, allowGroupDomainOnly = false } = {}) {
  const reasons = new Map()
  const states = new Map()
  const add = (name, reason, state = 'shared') => {
    if (typeof name !== 'string' || name === '') return
    const list = reasons.get(name) ?? []
    if (!list.includes(reason)) list.push(reason)
    reasons.set(name, list)
    if (state === 'shared' || !states.has(name)) states.set(name, state)
  }
  const projectCountOf = (name) => {
    if (projectCounts === null || projectCounts === undefined) return null
    if (projectCounts instanceof Map) return projectCounts.get(name) ?? 0
    return Number(projectCounts[name] ?? 0)
  }
  for (const name of Array.isArray(manual) ? manual : []) add(name, 'manual')

  const groupCount = new Map()
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const member of group?.members ?? []) {
      if (typeof member?.name !== 'string') continue
      groupCount.set(member.name, (groupCount.get(member.name) ?? 0) + 1)
    }
  }
  const capabilityList = capabilities instanceof Map ? [...capabilities.values()] : (Array.isArray(capabilities) ? capabilities : [])
  const domainCount = new Map()
  for (const capability of capabilityList) {
    const domains = Array.isArray(capability?.domains) ? capability.domains.filter((domain) => domain !== 'general') : []
    if (domains.length >= minDomains) domainCount.set(capability.name, domains.length)
  }
  // 默认：groups/domains 不再单独把工具塞进共享池；仅作为已入选工具的佐证（见下方 enrich）。
  // 旧判据只在显式 allowGroupDomainOnly=true 时启用（兼容实验/外部调用），运行时默认不启用。
  if (allowGroupDomainOnly) {
    for (const [name, count] of groupCount) if (count >= minGroups) add(name, 'groups:' + count)
    for (const [name, count] of domainCount) add(name, 'domains:' + count)
  }

  const usageByTool = new Map()
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.kind !== 'execute' || event.isError === true) continue
    if (typeof event.tool !== 'string') continue
    const agent = typeof event.agentId === 'string' && event.agentId !== '' ? event.agentId : 'unknown'
    const entry = usageByTool.get(event.tool) ?? { agents: new Set(), calls: 0, lastAt: 0 }
    entry.agents.add(agent)
    entry.calls += 1
    const at = Number(event.at ?? event.time ?? event.timestamp ?? 0)
    if (Number.isFinite(at) && at > entry.lastAt) entry.lastAt = at
    usageByTool.set(event.tool, entry)
  }
  for (const [name, usage] of usageByTool) {
    if (usage.agents.size < 2 || usage.calls < minAgentCalls) continue
    const projects = projectCountOf(name)
    if (projects === null) {
      // 兼容旧调用：没有项目簇信息时，退化为“≥3 会话 + ≥5 次”
      if (usage.agents.size >= minAgents) add(name, 'agents:' + usage.agents.size)
      continue
    }
    if (projects >= minProjects) add(name, 'projects:' + projects)
    else add(name, 'probation:projects=' + projects, 'candidate')
  }
  // 已凭 manual / telemetry 入选的工具，再补上 groups/domains 佐证与排序加分（不新增入选）。
  for (const name of [...reasons.keys()]) {
    const list = reasons.get(name)
    const g = groupCount.get(name) ?? 0
    if (g >= minGroups && !list.includes('groups:' + g)) list.push('groups:' + g)
    const d = domainCount.get(name) ?? 0
    if (d >= minDomains && !list.includes('domains:' + d)) list.push('domains:' + d)
  }
  // 回收：非 manual、且最后一次使用早于 decayDays 的，移出共享池（回落到它所属的特化组）。
  const decayMs = Math.max(1, Number(decayDays) || 14) * 24 * 60 * 60 * 1000
  const stale = new Set()
  for (const [name, usage] of usageByTool) {
    if (!reasons.has(name)) continue
    if (reasons.get(name).includes('manual')) continue
    if (usage.lastAt > 0 && Number(now) - usage.lastAt > decayMs) stale.add(name)
  }
  for (const name of stale) {
    reasons.delete(name)
    states.delete(name)
  }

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
  return scored.slice(0, limit).map(({ name, reasons: reasonList, score }) => ({ name, reasons: reasonList, score, state: states.get(name) ?? 'shared' }))
}

function sharedNames(pool) {
  return (Array.isArray(pool) ? pool : []).map((item) => typeof item === 'string' ? item : item?.name).filter((name) => typeof name === 'string')
}

export { detectSharedPool, sharedNames }