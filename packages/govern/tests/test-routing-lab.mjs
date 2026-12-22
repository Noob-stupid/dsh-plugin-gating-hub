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
