// Offline only. No network requests, model weights, profiles or runtime policy changes.
import { readFileSync } from 'node:fs'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'
import { TASKS, SCHEMAS, CORE } from './eval-tasks.mjs'
import { TASKS as paired } from './eval-e2e-paired-tasks.mjs'
import { ALL_SCHEMAS, CORE_TOOLS } from './eval-e2e-paired-schemas.mjs'

// IDF is fitted to tool descriptions only. Never embed task IDs, answers or model results.
function terms(text) {
  const words = text.normalize('NFKC').toLowerCase().match(/[a-z0-9]+|\p{Script=Han}+/gu) ?? []
  return new Set(words.flatMap(w => {
    if (!/^\p{Script=Han}/u.test(w)) return [w]
    const letters = [...w]
    return letters.slice(1).map((c, i) => letters[i] + c)
  }))
}

export function createLocalRanker(schemas) {
  const catalog = buildCatalog(schemas)
  if (!catalog.size || catalog.size !== schemas.length) throw new Error('Expected nonempty, unique schemas')
  const capabilities = buildCapabilityCatalog(catalog)
  const docs = new Map(), df = new Map()
  for (const [name, tool] of catalog) {
    const tokens = terms([name, tool.description, ...(capabilities.get(name)?.aliases ?? [])].join(' '))
    docs.set(name, tokens)
    for (const term of tokens) df.set(term, (df.get(term) ?? 0) + 1)
  }
  const vector = tokens => {
    const weights = new Map()
    let norm = 0
    for (const t of tokens) {
      if (!df.has(t)) continue
      const weight = 1 + Math.log((1 + docs.size) / (1 + df.get(t)))
      weights.set(t, weight)
      norm += weight ** 2
    }
    for (const [t, w] of weights) weights.set(t, w / Math.sqrt(norm))
    return weights
  }
  const index = new Map([...docs].map(([name, tokens]) => [name, vector(tokens)]))
  return (text, excluded = []) => {
    const blocked = new Set(excluded)
    const query = vector(terms(text))
    const ranked = []
    for (const [name, doc] of index) {
      if (blocked.has(name)) continue
      let score = 0
      for (const [k, w] of query) score += w * (doc.get(k) ?? 0)
      if (score > 0) ranked.push({ name, score })
    }
    return ranked.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'en'))
  }
}

export function compareSelection(schemas, core, tasks, budget = 8) {
  if (!Number.isInteger(budget) || budget < 1) throw new Error('Invalid budget')
  const available = buildCatalog(schemas)
  const capabilities = buildCapabilityCatalog(available)
  const capabilityGroups = buildCapabilityGroups(capabilities)
  if (new Set(core).size !== core.length || core.some(name => !available.has(name))) throw new Error('Invalid protected list')
  const rank = createLocalRanker(schemas)
  const rows = tasks.map(({ id, text, expected }) => {
    if (!text || !expected?.length || expected.some(name => !available.has(name))) throw new Error('Invalid case ' + id)
    const select = n => selectActiveTools({ available, protectedTools: core, maxActiveTools: n, taskText: text, capabilities, capabilityGroups })
    const rules = select(budget)
    const ranked = rank(text, core)
    // The selector returns catalogue order. Recover the rule preference via smaller budgets
    // on this stateless fixture, then fuse ranks (not incomparable raw scores).
    const ordered = new Set()
    for (let k = 1; k <= budget; k++) {
      for (const name of select(k)) if (!core.includes(name)) ordered.add(name)
    }
    const scores = new Map()
    for (const [i, name] of [...ordered].entries()) scores.set(name, 1 / (4 + i))
    for (const [i, { name, score }] of ranked.entries()) {
      if (score < 0.1) continue
      scores.set(name, (scores.get(name) ?? 0) + 1 / (4 + i))
    }
    const fused = [...scores].sort((a, b) => b[1] - a[1])
    const hybrid = [...core, ...fused.slice(0, budget).map(([name]) => name)]
    const vector = [...core, ...ranked.slice(0, budget).map(r => r.name)]
    const covered = names => expected.every(name => names.includes(name))
    return { id, rules, vector, hybrid, hit: { rules: covered(rules), vector: covered(vector), hybrid: covered(hybrid) } }
  })
  const summary = { count: rows.length, budget, core }
  for (const arm of ['rules', 'vector', 'hybrid']) {
    summary[arm] = {
      covered: rows.filter(r => r.hit[arm]).length,
      totalTools: rows.reduce((s, r) => s + r[arm].length, 0),
      misses: rows.filter(r => !r.hit[arm]).map(r => r.id),
    }
  }
  return { summary, rows }
}

export function offlineComparison() {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
  const fixture = read('../eval/routing-repro/fixture.json')
  const records = read('../../core/docs/eval-p01-e2e-v4pro-20261227-runs.json')
  const successful = new Set(records.filter(r => r.success && r.arm === 'governed').map(r => r.taskId))
  const subset = paired.filter(t => successful.has(t.id)).map(t => ({ ...t, text: t.prompt }))
  return {
    fixed: compareSelection(SCHEMAS, CORE, TASKS),
    paraphrase: compareSelection(fixture.schemas, fixture.core, fixture.pairs.map(t => ({ ...t, text: t.paraphrase }))),
    recordedTasks: compareSelection(ALL_SCHEMAS, CORE_TOOLS, subset, 3),
  }
}

if (import.meta.main) {
  const report = offlineComparison()
  console.log(JSON.stringify(process.argv.includes('--details') ? report :
    Object.fromEntries(Object.entries(report).map(([key, value]) => [key, value.summary])), null, 2))
}
