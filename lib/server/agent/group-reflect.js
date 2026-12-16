// 协作组反思（2026-12-02）
//
// 只从**已脱敏的遥测**（工具名、成败、时间序列）和当前分组推导候选变更：
//   - new    ：同一会话里反复相邻出现的工具 → 提议新建组；
//   - merge  ：两个组成员高度重叠 → 提议合并；
//   - remove ：组内成员在观察窗口内从未被调用，且组足够大 → 提议移出。
//
// 原则：
//   1) 只提议、不自动改生效配置；
//   2) 每条提议都带证据（次数/重叠率），面板可读；
//   3) 提议 id 稳定，采纳后不会重复出现。

function slug(value) {
  return String(value === null || value === undefined ? '' : value).toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 40) || 'group'
}

const SEP = String.fromCharCode(0)

// 协作组可能来自旧配置 / observed 轨迹：members/features 非数组、成员缺 name 或 name 非字符串时一律按空处理。
function groupMembers(group) {
  if (group === null || typeof group !== 'object' || !Array.isArray(group.members)) return []
  return group.members.filter((member) => member !== null && typeof member === 'object' && typeof member.name === 'string' && member.name !== '')
}

function groupMemberNames(group) {
  return groupMembers(group).map((member) => member.name)
}

function adjacencyCounts(events) {
  const pairs = new Map()
  const lastByAgent = new Map()
  for (const event of Array.isArray(events) ? events : []) {
    if (event === null || event === undefined || event.kind !== 'execute') continue
    if (event.isError === true) { lastByAgent.delete(event.agentId || 'unknown'); continue }
    const tool = event.tool
    if (typeof tool !== 'string' || tool === '') continue
    const agent = typeof event.agentId === 'string' && event.agentId !== '' ? event.agentId : 'unknown'
    const previous = lastByAgent.get(agent)
    if (previous !== undefined && previous !== tool) {
      const key = previous + SEP + tool
      pairs.set(key, (pairs.get(key) || 0) + 1)
    }
    lastByAgent.set(agent, tool)
  }
  return pairs
}

function usageCounts(events) {
  const counts = new Map()
  let total = 0
  for (const event of Array.isArray(events) ? events : []) {
    if (event === null || event === undefined || event.kind !== 'execute' || event.isError === true) continue
    if (typeof event.tool !== 'string' || event.tool === '') continue
    counts.set(event.tool, (counts.get(event.tool) || 0) + 1)
    total += 1
  }
  return { counts: counts, total: total }
}

function connectedComponents(pairs, minPair) {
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
  for (const entry of pairs) {
    const key = entry[0]
    const count = entry[1]
    if (count < minPair) continue
    const parts = key.split(SEP)
    union(parts[0], parts[1])
  }
  const clusters = new Map()
  for (const name of parent.keys()) {
    const root = find(name)
    const list = clusters.get(root) || new Set()
    list.add(name)
    clusters.set(root, list)
  }
  return [...clusters.values()].map((set) => [...set]).filter((members) => members.length >= 2 && members.length <= 8)
}

function sharedToken(members, groups) {
  const counts = new Map()
  const allMembers = (Array.isArray(groups) ? groups : []).flatMap(groupMembers)
  for (const member of members) {
    const entry = allMembers.find((item) => item.name === member)
    const features = Array.isArray(entry?.features) ? entry.features.filter((token) => typeof token === 'string') : []
    for (const token of features) counts.set(token, (counts.get(token) || 0) + 1)
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
  return top === undefined ? null : top[0]
}

function buildGroupProposals(events, groups, options = {}) {
  const minPair = Math.max(2, Number(options.minPair) || 2)
  const max = Math.min(20, Math.max(1, Number(options.max) || 8))
  const list = (Array.isArray(groups) ? groups : []).filter((group) => group !== null && typeof group === 'object')
  const existing = new Set(list.map((group) => groupMemberNames(group).slice().sort().join(SEP)))
  const proposals = []

  // 1) 新建：高频相邻对 → 连通块
  for (const members of connectedComponents(adjacencyCounts(events), minPair)) {
    const sorted = [...members].sort()
    if (existing.has(sorted.join(SEP))) continue
    const token = sharedToken(sorted, list)
    proposals.push({
      id: 'new:' + slug(sorted.join('+')),
      kind: 'new',
      label: token === null ? '候选协作组' : '候选协作组：' + token,
      members: sorted,
      evidence: '相邻调用 ' + sorted.length + ' 个工具成组',
    })
  }

  // 2) 合并：组间成员重叠 >= 60%（但包含关系不提议，避免“采纳后再合并自己”无限套娃）
  const stripMerge = (label) => String(label ?? '').replace(/^(?:\s*合并：\s*)+/u, '')
  const mergeSeen = new Set()
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = new Set(groupMemberNames(list[i]))
      const b = new Set(groupMemberNames(list[j]))
      if (a.size === 0 || b.size === 0) continue
      let overlap = 0
      for (const name of a) if (b.has(name)) overlap += 1
      const ratio = overlap / Math.min(a.size, b.size)
      if (ratio < 0.6) continue
      // 包含关系（一方是另一方的子集）没有合并价值；采纳过的并集组会包含原组，必须跳过。
      const subset = overlap === Math.min(a.size, b.size)
      if (subset) continue
      const members = [...new Set([...a, ...b])].sort()
      // 已经被第三个组完全包含（通常是采纳后的并集组）⇒ 不需要再合并。
      const subsumed = list.some((other) => {
        if (other === list[i] || other === list[j]) return false
        const otherMembers = new Set(groupMemberNames(other))
        return members.every((name) => otherMembers.has(name))
      })
      if (subsumed) continue
      const signature = members.join('\u0000')
      if (mergeSeen.has(signature)) continue
      mergeSeen.add(signature)
      proposals.push({
        id: 'merge:' + slug(list[i].id) + '+' + slug(list[j].id),
        kind: 'merge',
        label: '合并：' + stripMerge(list[i].label) + ' + ' + stripMerge(list[j].label),
        members,
        groups: [list[i].id, list[j].id],
        evidence: '成员重叠 ' + Math.round(ratio * 100) + '%',
      })
    }
  }

  // 3) 移出：组内成员在观察窗口内从未被调用（样本足够、组够大时）
  const usage = usageCounts(events)
  if (usage.total >= 20) {
    for (const group of list) {
      const members = groupMemberNames(group)
      if (members.length < 3) continue
      for (const name of members) {
        if ((usage.counts.get(name) || 0) > 0) continue
        proposals.push({
          id: 'remove:' + slug(group.id) + ':' + slug(name),
          kind: 'remove',
          label: '移出：' + name + '（来自 ' + group.label + '）',
          groupId: group.id,
          member: name,
          members: members.filter((item) => item !== name),
          evidence: '窗口内 ' + usage.total + ' 次调用中 0 次使用',
        })
      }
    }
  }

  proposals.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
  return proposals.slice(0, max)
}

export { buildGroupProposals }
