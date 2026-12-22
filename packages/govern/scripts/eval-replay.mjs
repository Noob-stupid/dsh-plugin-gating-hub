// 共享池回放实验（2026-12-03，合成 34 条会话 / 4 个项目）
//
// 两件事分开测：
//   ① 缓冲池逻辑（用“项目真值”喂 projectCounts）：单项目多会话必须留观察区，跨项目才晋升；
//   ② 项目簇聚类质量（用工具集自动聚类）：报告簇纯度，作为后续调参依据。
// 这是受控合成实验，不是真实用户数据。
import { clusterTraces } from '../lib/server/agent/project-clusters.js'
import { detectSharedPool } from '../lib/server/agent/shared-pool.js'

const now = Date.now()
const vocab = {
  A: ['hw_get_assembly', 'hw_edit_assembly', 'hw_run_simulation', 'read', 'web_search'],
  B: ['mcp__openviking__search', 'mcp__openviking__read', 'read', 'web_search'],
  C: ['connection_send', 'connection_peer_work', 'read'],
  D: ['grep', 'glob', 'edit', 'read', 'web_search'],
}
const plans = { A: 10, B: 10, C: 8, D: 6 }
const traces = []
const labels = []
const events = []
let seq = 0
for (const [project, sessions] of Object.entries(plans)) {
  for (let s = 0; s < sessions; s += 1) {
    seq += 1
    const agentId = project + '-' + seq
    const tools = vocab[project].filter((_, i) => i === 0 || (s + i) % 3 !== 0)
    traces.push(tools)
    labels.push(project)
    for (const tool of tools) for (let i = 0; i < 2; i += 1) events.push({ kind: 'execute', tool, agentId, isError: false, at: now - 1000 * (s + 1) })
  }
}

// ① 项目真值：工具出现在几个不同项目
const truth = new Map()
for (let i = 0; i < traces.length; i += 1) {
  for (const tool of traces[i]) {
    const set = truth.get(tool) ?? new Set()
    set.add(labels[i])
    truth.set(tool, set)
  }
}
const truthCounts = new Map([...truth.entries()].map(([name, set]) => [name, set.size]))
const pool = detectSharedPool({ events, projectCounts: truthCounts, max: 20, now })
const shared = pool.filter((item) => item.state === 'shared').map((item) => item.name)
const candidates = pool.filter((item) => item.state === 'candidate').map((item) => item.name)

// ② 自动聚类质量
const { clusters } = clusterTraces(traces)
let weighted = 0
for (const cluster of clusters) {
  const counts = new Map()
  for (const index of cluster) counts.set(labels[index], (counts.get(labels[index]) ?? 0) + 1)
  weighted += Math.max(...counts.values())
}
const purity = traces.length === 0 ? 0 : weighted / traces.length

console.log('会话数           :', traces.length)
console.log('项目簇（真值）   :', new Set(labels).size)
console.log('自动聚类簇数     :', clusters.length)
console.log('聚类纯度         :', (purity * 100).toFixed(1) + '%')
console.log('共享池           :', shared.join(',') || '(空)')
console.log('观察区           :', candidates.join(',') || '(空)')

const checks = [
  ['自动聚类纯度达到 70% 且没有拆成大量单会话簇', purity >= 0.7 && clusters.length === new Set(labels).size],
  ['read 跨 4 项目入池', shared.includes('read')],
  ['web_search 跨 3 项目入池', shared.includes('web_search')],
  ['hw_edit_assembly 只在 A：留观察区', candidates.includes('hw_edit_assembly')],
  ['mcp__openviking__search 只在 B：留观察区', candidates.includes('mcp__openviking__search')],
]
let failed = 0
for (const [label, ok] of checks) { if (!ok) failed += 1; console.log((ok ? 'PASS ' : 'FAIL ') + label) }
console.log('')
console.log(failed === 0 ? '缓冲池逻辑全部符合预期（聚类质量单独看纯度）' : failed + ' 条不符合预期')
if (failed > 0) process.exitCode = 1
