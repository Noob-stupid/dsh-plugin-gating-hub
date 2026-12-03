// 项目簇聚类（2026-12-03）
//
// 目的：把“同一个项目的多个会话”归为一簇，避免大项目多开几个会话就把特化工具
// 顶进共享池。判据是轨迹工具集合的 Jaccard 相似度（默认 0.5），贪心聚类。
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

function clusterTraces(traces, { threshold = 0.5 } = {}) {
  const list = (Array.isArray(traces) ? traces : []).map((trace) => [...new Set(Array.isArray(trace) ? trace : trace?.tools ?? [])])
  const clusters = []
  for (let i = 0; i < list.length; i += 1) {
    let placed = false
    for (const cluster of clusters) {
      if (jaccard(list[i], list[cluster[0]]) >= threshold) {
        cluster.push(i)
        placed = true
        break
      }
    }
    if (!placed) clusters.push([i])
  }
  return { traces: list, clusters }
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
