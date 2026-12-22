// 项目簇聚类（2026-12-03）
//
// 目的：把“同一个项目的多个会话”归为一簇，避免大项目多开几个会话就把特化工具
// 顶进共享池。优先使用项目标识，缺失时按特征工具集合聚类。
//
// 输出：
//   clusters       每个簇包含的 trace 下标
//   projectCounts  工具名 -> 出现在多少个不同项目簇里

function jaccard(a, b) {
  const left = new Set(a)
  const right = new Set(b)
  if (left.size === 0 || right.size === 0) return 0
  let intersection = 0
  for (const value of left) if (right.has(value)) intersection += 1
  return intersection / (left.size + right.size - intersection)
}

function clusterTraces(traces, { threshold = 0.5, maxDfRatio = 0.5 } = {}) {
  const source = Array.isArray(traces) ? traces : []
  const list = source.map((trace) => [...new Set(Array.isArray(trace) ? trace : trace?.tools ?? [])])
  // 去掉“几乎每个会话都出现”的通用工具（read/web_search 之类），否则它们会把所有项目黏成一簇。
  const df = new Map()
  for (const tools of list) for (const tool of tools) df.set(tool, (df.get(tool) ?? 0) + 1)
  const distinctive = list.map((tools) => tools.filter((tool) => (df.get(tool) ?? 0) <= Math.max(1, Math.floor(list.length * maxDfRatio))))
  // 单链接 + overlap 系数：子集关系（{search} 与 {search,read}）也算同项目，
  // 但只共享通用词不会再粘连（通用词已被 df 过滤）。
  const sets = distinctive.map((tools) => new Set(tools))
  const overlap = (left, right) => {
    if (left.size === 0 || right.size === 0) return 0
    let hit = 0
    for (const value of left) if (right.has(value)) hit += 1
    // 单个交集容易成为单链接的桥。保留真正的子集，其他情况须有足够的并集占比。
    if (hit === 1 && Math.min(left.size, right.size) > 1) return hit / (left.size + right.size - hit)
    return hit / Math.min(left.size, right.size)
  }
  const parent = new Map()
  const find = (i) => {
    let root = parent.get(i) ?? i
    while (root !== (parent.get(root) ?? root)) root = parent.get(root) ?? root
    return root
  }
  const union = (a, b) => {
    const left = find(a)
    const right = find(b)
    if (left !== right) parent.set(right, left)
  }
  for (let i = 0; i < distinctive.length; i += 1) {
    for (let j = i + 1; j < distinctive.length; j += 1) {
      const a = source[i]?.projectKey
      const b = source[j]?.projectKey
      // 未知项目不能充当桥梁，把两个已有明确身份的项目合并。
      if (a || b) {
        if (a === b) union(i, j)
      } else if (overlap(sets[i], sets[j]) >= threshold) union(i, j)
    }
  }
  const groups = new Map()
  for (let i = 0; i < distinctive.length; i += 1) {
    const root = find(i)
    const list2 = groups.get(root) ?? []
    list2.push(i)
    groups.set(root, list2)
  }
  return { traces: list, clusters: [...groups.values()] }
}

function projectCountsForTools(traces, clusters) {
  const counts = new Map()
  for (const cluster of Array.isArray(clusters) ? clusters : []) {
    const seen = new Set()
    for (const index of cluster) for (const tool of traces[index] ?? []) seen.add(tool)
    for (const tool of seen) counts.set(tool, (counts.get(tool) ?? 0) + 1)
  }
  return counts
}

export { clusterTraces, jaccard, projectCountsForTools }
