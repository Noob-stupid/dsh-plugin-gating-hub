import assert from 'node:assert/strict'
import { evaluateRouting, cosine } from '../scripts/routing-lab.mjs'
import { prepareGroups, reviewNames, suggestNames } from '../scripts/suggest-group-names.mjs'
const schemas = ['alpha', 'beta'].map((name) => ({ name, description: name === 'alpha' ? 'search' : 'fallback' }))
const test = [{ id: 'test', project: 'A', text: 'search notes', gold: ['beta'] }]
const train = Array.from({ length: 1000 }, (_, i) => ({
  id: String(i), project: 'B', text: 'search notes archive ' + i, mode: 'baseline', outcome: 'success', gold: ['beta'],
}))
const vectors = { queries: { test: [1, 0] }, tools: { alpha: [0, 1], beta: [1, 0] } }
const run = (rows) => evaluateRouting({ test, schemas, train: rows, vectors, protectedTools: [] })
assert.equal(run(train.slice(0, 199)).teacher, null)
assert.equal(run(train.map((r) => ({ ...r, outcome: 'unknown' }))).eligible, 0)
assert.equal(run(train.slice(0, 200)).teacher.covered, 1)
assert.equal(run(train.slice(0, 999)).hybrid, null)
assert.equal(run(train).hybrid.covered, 1)
assert.equal(run(train).rules.covered, 0)
assert.throws(() => run([...train, train[0]]), /unique/)
assert.throws(() => run([{ ...train[0], project: 'A' }]), /disjoint/)
assert.throws(() => run([{ ...train[0], text: test[0].text }]), /disjoint/)
assert.throws(() => cosine([1], [0, 1]))
assert.throws(() => cosine([0], [1]))
assert.equal(cosine([1, 0], [1, 0]), 1)
console.log('PASS synthetic-only train/test isolation, evidence thresholds and embedding scoring')
const groups = prepareGroups(Array.from({ length: 20 }, (_, i) => ({
  id: 'group-' + i, members: [{ name: 'notes', description: 'Read notes', args: 'private' }],
})))
const proposals = await suggestNames(groups, async (members) => {
  assert.deepEqual(members, [{ name: 'notes', description: 'Read notes' }])
  return { label: '查阅笔记' }
})
assert.equal(reviewNames(proposals).thresholdMet, false)
proposals.forEach((p, i) => { p.accepted = i < 16 })
assert.equal(reviewNames(proposals).thresholdMet, true)
assert.equal(reviewNames(proposals.slice(0, 19)).thresholdMet, false)
await assert.rejects(suggestNames(groups, async () => ({ label: '<script>' })))
console.log('PASS mock group name suggestions, data minimization and review thresholds')

const { createLocalRanker, offlineComparison } = await import('../scripts/eval-local-rerank.mjs')
const rank = createLocalRanker(schemas)
assert.equal(rank('search')[0].name, 'alpha')
assert.deepEqual(rank('search', ['alpha']), [])
assert.deepEqual(rank(''), [])
const report = offlineComparison()
assert.equal(report.fixed.summary.rules.covered, 20)
assert.equal(report.fixed.summary.hybrid.covered, 20)
assert.ok(report.paraphrase.summary.hybrid.covered >= 12)
assert.ok(report.recordedTasks.rows.length > 0)
for (const { summary, rows } of Object.values(report)) {
  for (const row of rows) {
    for (const list of [row.rules, row.hybrid, row.vector]) {
      assert.equal(new Set(list).size, list.length)
      assert.ok(summary.core.every(name => list.includes(name)))
      assert.ok(list.length <= summary.core.length + summary.budget)
    }
  }
}
console.log('PASS rank fusion at fixed and constrained budgets', JSON.stringify(report.recordedTasks.summary))

const { readFileSync } = await import('node:fs')
const { renderReview } = await import('../scripts/review-group-names.mjs')
const sample = JSON.parse(readFileSync(new URL('../eval/naming-review/candidates.json', import.meta.url)))
assert.deepEqual(reviewNames(sample), { accepted: 0, reviewed: 0, thresholdMet: false })
assert.throws(() => renderReview(sample.slice(1)), /at least 20/)
assert.throws(() => renderReview([...sample, sample[0]]), /Duplicate/)
sample[0].members = ['</script><img src=x>']
assert.ok(!renderReview(sample).includes('</script><img'))
console.log('PASS unreviewed sample integrity and HTML escaping')
