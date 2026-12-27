// 离线工具排序实验，生产策略不读取实验产物。训练、留出集必须来自不同的项目。
import { readFileSync } from 'node:fs'
import { buildCatalog, tokenize } from '../lib/server/agent/catalog.js'
import { scoreTool, selectActiveTools } from '../lib/server/agent/policy.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { CORE, SCHEMAS } from './eval-tasks.mjs'

export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) throw new Error('Vector dimension mismatch')
  let product = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) throw new Error('Invalid vector')
    product += a[i] * b[i]
    aa += a[i] ** 2
    bb += b[i] ** 2
  }
  if (!aa || !bb || !Number.isFinite(aa * bb)) throw new Error('Invalid vector norm')
  return product / Math.sqrt(aa * bb)
}

function measure(rows, select) {
  let covered = 0, precision = 0
  for (const row of rows) {
    const expected = new Set(row.gold)
    const names = select(row)
    const hit = names.filter((name) => expected.has(name)).length
    if (hit === expected.size) covered++
    precision += hit / Math.max(1, names.length)
  }
  return { count: rows.length, covered, precision: precision / rows.length }
}

export function evaluateRouting({ train = [], test, schemas = SCHEMAS, protectedTools = CORE, vectors = null }) {
  if (!Array.isArray(test) || !test.length) throw new Error('Empty evaluation set')
  const catalog = buildCatalog(schemas)
  const capabilities = buildCapabilityCatalog(catalog)
  const capabilityGroups = buildCapabilityGroups(capabilities)
  const always = protectedTools.filter((name) => catalog.has(name))
  const pool = [...catalog.values()].filter((item) => !always.includes(item.name))
  const eligible = train.filter((r) => r.mode === 'baseline' && r.outcome === 'success' && r.project && r.id)
  const heldOutProjects = new Set(test.map((r) => r.project))
  const seen = new Set()
  const taskTexts = new Set(test.map((r) => r.text?.trim()))
  for (const row of [...test, ...eligible]) {
    if (!row.text?.trim() || !row.id || seen.has(row.id) || !Array.isArray(row.gold) || !row.gold.length || row.gold.some((n) => !catalog.has(n)))
      throw new Error('Expected unique ids, task text and known gold tools')
    seen.add(row.id)
  }
  if (eligible.length && (test.some((r) => !r.project) || eligible.some((r) => heldOutProjects.has(r.project) || taskTexts.has(r.text.trim()))))
    throw new Error('Training and test projects and tasks must be disjoint')
  const baseline = (row) => selectActiveTools({
    available: catalog, capabilities, capabilityGroups, taskText: row.text, protectedTools: always, maxActiveTools: 8,
  })
  const report = { eligible: eligible.length, rules: measure(test, baseline), teacher: null, hybrid: null }
  if (eligible.length < 200) return report

  // 只从成功的全量轨迹上学习词和工具的条件频次。比较组保持同一任务的可见名额。
  const table = new Map()
  for (const row of eligible) {
    for (const token of tokenize(row.text)) {
      const bucket = table.get(token) ?? { total: 0, counts: new Map() }
      bucket.total++
      for (const name of new Set(row.gold)) bucket.counts.set(name, (bucket.counts.get(name) ?? 0) + 1)
      table.set(token, bucket)
    }
  }
  const rank = (row, embed) => {
    const budget = Math.max(0, baseline(row).length - always.length)
    const initial = new Set(baseline(row))
    const tokens = tokenize(row.text)
    const scored = pool.map((item) => {
      const weight = tokens.reduce((sum, token) => {
        const bucket = table.get(token)
        return sum + (bucket?.counts.get(item.name) ?? 0) / ((bucket?.total ?? 0) + 4)
      }, 0)
      const semantic = embed ? Math.max(0, cosine(vectors.queries[row.id], vectors.tools[item.name])) : 0
      return { name: item.name, score: Number(initial.has(item.name)) + scoreTool(item, tokens) + 6 * weight + 8 * semantic }
    })
    scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    return [...always, ...scored.slice(0, budget).map((v) => v.name)]
  }
  report.teacher = measure(test, (row) => rank(row, false))
  if (vectors && eligible.length >= 1000) report.hybrid = measure(test, (row) => rank(row, true))
  return report
}

if (import.meta.main) {
  const source = process.argv[2]
  const data = source ? JSON.parse(readFileSync(source, 'utf8'))
    : { test: JSON.parse(readFileSync(new URL('../../core/docs/eval-teacher-gold-20261203.json', import.meta.url), 'utf8')).results }
  console.log(JSON.stringify(evaluateRouting(data), null, 2))
}
