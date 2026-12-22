// 路由 A/B 评测 harness（2026-12-03）
//
// 三个对照臂（同一批任务、同一目录）：
//   A baseline：全部工具可见（现状）；
//   B governed：能力组治理后的选择（我们的方案）；
//   C random  ：与 B 相同数量、随机抽样（分离“少给工具”与“选得准”）。
//
// 指标：覆盖率（该用的工具是否都在）、precision（选中里该用的占比）、
//       schema 字节、可见工具数、需要 search/activate 的额外轮数。
// 说明：这是检索层 A/B，不是模型任务成功率；模型 A/B 用同一任务集另跑。

import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups, matchCapabilityGroups } from '../lib/server/agent/capability.js'
import { detectSharedPool } from '../lib/server/agent/shared-pool.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'

import { SCHEMAS, TASKS, CORE } from './eval-tasks.mjs'

const catalog = buildCatalog(SCHEMAS)
const capabilities = buildCapabilityCatalog(catalog)
const groups = buildCapabilityGroups(capabilities)
const allNames = [...catalog.keys()]
const SHARED_POOL = detectSharedPool({ groups, capabilities, manual: [] })
const SHARED_NAMES = SHARED_POOL.map((item) => item.name)
const tasks = TASKS

function schemaBytesOf(names) {
  return names.reduce((sum, name) => sum + (catalog.get(name)?.schemaBytes ?? 0), 0)
}
function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
function randomSubset(taskId, count) {
  const rand = rng(taskId.split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7))
  const pool = [...allNames]
  for (let i = pool.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]] }
  return pool.slice(0, count)
}

// 共享池：同时出现在 >=2 个组里的工具（跨组共用件），常驻、不占名额。
const groupCount = new Map()
for (const group of groups) for (const member of group.members ?? []) groupCount.set(member.name, (groupCount.get(member.name) ?? 0) + 1)
const SHARED = [...groupCount.entries()].filter(([, n]) => n >= 2).map(([name]) => name)
const arms = { baseline: [], oracle: [], governed: [], expand: [], hybrid: [], shared: [], random: [] }
for (const task of tasks) {
  const governed = selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: CORE, hiddenTools: [],
    maxActiveTools: 8, taskText: task.text, capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
  const random = randomSubset(task.id, Math.max(1, governed.length))
  const matched = matchCapabilityGroups(task.text, groups)
  // 低置信扩组：命中组的所有成员都放进来（不只正分词），宁可多给也不漏。
  const expand = [...new Set([...governed, ...matched.slice(0, 2).flatMap((group) => (group.members ?? []).map((member) => member.name))])].filter((name) => catalog.has(name))
  const hybrid = [...new Set([...governed, ...SHARED])].filter((name) => catalog.has(name))
  const sharedGoverned = [...new Set([...governed, ...SHARED_NAMES])].filter((name) => catalog.has(name))
  const oracle = task.expected
  for (const [arm, selected] of Object.entries({ baseline: allNames, oracle, governed, expand, hybrid, shared: sharedGoverned, random })) {
    const hit = task.expected.filter((name) => selected.includes(name))
    const extraRounds = hit.length === task.expected.length ? 0 : 2
    arms[arm].push({
      covered: hit.length === task.expected.length,
      precision: selected.length === 0 ? 0 : hit.length / selected.length,
      count: selected.length,
      schemaBytes: schemaBytesOf(selected),
      extraRounds,
      missing: task.expected.filter((name) => !selected.includes(name)),
    })
  }
}

function summarize(rows) {
  const n = rows.length
  return {
    coverage: rows.filter((row) => row.covered).length / n,
    precision: rows.reduce((sum, row) => sum + row.precision, 0) / n,
    count: rows.reduce((sum, row) => sum + row.count, 0) / n,
    schemaBytes: rows.reduce((sum, row) => sum + row.schemaBytes, 0) / n,
    extraRounds: rows.reduce((sum, row) => sum + row.extraRounds, 0) / n,
  }
}

const summary = Object.fromEntries(Object.entries(arms).map(([arm, rows]) => [arm, summarize(rows)]))
const base = summary.baseline
console.log('臂          覆盖     precision  工具数   Schema(B)  额外轮数')
for (const [arm, m] of Object.entries(summary)) {
  console.log(arm.padEnd(10), (m.coverage * 100).toFixed(1).padStart(5) + '%', m.precision.toFixed(3).padStart(10), m.count.toFixed(1).padStart(7), Math.round(m.schemaBytes).toString().padStart(10), m.extraRounds.toFixed(2).padStart(9))
}
console.log('')
console.log('schema 降幅（governed vs baseline）:', ((1 - summary.governed.schemaBytes / base.schemaBytes) * 100).toFixed(1) + '%')
console.log('缺工具任务数:', Object.entries(arms).map(([arm, rows]) => arm + '=' + rows.filter((row) => !row.covered).length).join(' '))
console.log('共享池大小:', SHARED_NAMES.length, SHARED_POOL.map((item) => item.name + '(' + item.reasons.join('/') + ')').join(' '))
console.log('旧定义共享池大小:', SHARED.length, '匹配组中位数:', (() => { const c = tasks.map((task) => matchCapabilityGroups(task.text, groups).length).sort((a, b) => a - b); return c[Math.floor(c.length / 2)] })())
for (const task of tasks) {
  const index = tasks.indexOf(task)
  if (!arms.governed[index].covered) console.log('MISS', task.id, 'expected=' + task.expected.join(','), 'missing=' + arms.governed[index].missing.join(','))
}
console.log('')
console.log(JSON.stringify(summary))
