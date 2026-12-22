// 轨迹驱动的协作组（2026-12-03）
//
// 来源：真实会话/teacher 轨迹里“一起出现”的工具。与 taxonomy/auto 组不同，
// observed 组**允许与已有组重叠**（同一工具可同时属于 taxonomy 组和 observed 组），
// 这正是多对多组成员的数据来源；共享池再据此把跨组工具常驻。
//
// 只做聚类，不写配置：runtime 每次 refetch 时按遥测重算，稳定可复现。

function slug(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 40) || 'observed'
}

function tracesFromEvents(events, { withProjects = false } = {}) {
  const byAgent = new Map()
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.kind !== 'execute' || event.isError === true) continue
    if (typeof event.tool !== 'string' || event.tool === '') continue
    const agent = typeof event.agentId === 'string' && event.agentId !== '' ? event.agentId : 'unknown'
    const list = byAgent.get(agent) ?? { tools: new Set(), projectKey: null }
    list.tools.add(event.tool)
    if (withProjects && event.projectKey) list.projectKey = event.projectKey
    byAgent.set(agent, list)
  }
  return [...byAgent.values()].map(({ tools, projectKey }) => withProjects ? { tools: [...tools], projectKey } : [...tools])
}

function buildObservedGroups({ traces = [], capabilities = new Map(), minSupport = 2, maxGroups = 8, minSize = 2, maxSize = 8 } = {}) {
  const known = capabilities instanceof Map ? new Set(capabilities.keys()) : new Set((Array.isArray(capabilities) ? capabilities : []).map((item) => item.name))
  const capabilityOf = (name) => capabilities instanceof Map
    ? capabilities.get(name)
    : (Array.isArray(capabilities) ? capabilities.find((item) => item?.name === name) : undefined)
  const list = (Array.isArray(traces) ? traces : []).map((trace) => (Array.isArray(trace) ? trace : trace?.tools ?? []).filter((name) => known.size === 0 || known.has(name)))
  const pairSupport = new Map()
  for (const tools of list) {
    const unique = [...new Set(tools)].sort()
    for (let i = 0; i < unique.length; i += 1) {
      for (let j = i + 1; j < unique.length; j += 1) {
        const key = unique[i] + '\u0000' + unique[j]
        pairSupport.set(key, (pairSupport.get(key) ?? 0) + 1)
      }
    }
  }
  const parent = new Map()
  const find = (name) => {
    let root = parent.get(name)
    while (root !== undefined && root !== parent.get(root)) root = parent.get(root)
    return root === undefined ? name : root
  }
  const union = (a, b) => {
    if (!parent.has(a)) parent.set(a, a)
    if (!parent.has(b)) parent.set(b, b)
    const left = find(a)
    const right = find(b)
    if (left !== right) parent.set(right, left)
  }
  for (const entry of pairSupport) {
    if (entry[1] < minSupport) continue
    const parts = entry[0].split('\u0000')
    union(parts[0], parts[1])
  }
  const clusters = new Map()
  for (const name of parent.keys()) {
    const root = find(name)
    const set = clusters.get(root) ?? new Set()
    set.add(name)
    clusters.set(root, set)
  }
  const groups = []
  for (const members of clusters.values()) {
    if (members.size < minSize || members.size > maxSize) continue
    const sorted = [...members].sort()
    let support = 0
    for (const tools of list) if (sorted.every((name) => tools.includes(name))) support += 1
    if (support < minSupport) continue
    groups.push({
      id: 'observed:' + slug(sorted.join('-')),
      label: '轨迹协作：' + sorted.length + ' 个工具',
      kind: 'observed',
      confidence: Math.min(0.9, 0.5 + support * 0.1),
      // issue #37：成员不能只有 name。匹配器会把 aliases/domains/features 展平进 haystack；
      // 缺字段会让 ...member.aliases 抛 TypeError，整轮 applyExposure 失败。
      members: sorted.map((name) => {
        const item = capabilityOf(name)
        return {
          name,
          domains: Array.isArray(item?.domains) ? item.domains : [],
          aliases: Array.isArray(item?.aliases) ? item.aliases : [],
          features: Array.isArray(item?.features) ? item.features : [],
          confidence: typeof item?.confidence === 'number' ? item.confidence : 0.5,
        }
      }),
      evidence: { support, traces: list.length },
    })
  }
  groups.sort((a, b) => b.evidence.support - a.evidence.support || a.id.localeCompare(b.id))
  return groups.slice(0, maxGroups)
}

export { buildObservedGroups, tracesFromEvents }
