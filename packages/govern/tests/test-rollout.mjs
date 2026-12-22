import { strict as assert } from 'node:assert'
import { effectiveCapabilityOptions, evaluateAutoRollback, resetRollout, rollbackDecision, rolloutEnabled } from '../lib/server/agent/rollout.js'

assert.equal(rolloutEnabled('agent-a', 0), false)
assert.equal(rolloutEnabled('agent-a', 100), true)
assert.equal(rolloutEnabled('agent-a', 50), rolloutEnabled('agent-a', 50))
console.log('PASS ① agent rollout is stable and honors 0/100 percent bounds')

const low = new Map([['tool', { total: 20, failed: 5, success: 15 }]])
const high = new Map([['tool', { total: 20, failed: 12, success: 8 }]])
assert.equal(rollbackDecision(low).shouldRollback, false)
assert.equal(rollbackDecision(high).shouldRollback, true)
const unrelatedFailures = { toolStats: high, semanticStats: low, config: { capabilitySemantics: { autoRollback: true } }, rolloutDisabled: false, agentStates: new Map() }
assert.equal(evaluateAutoRollback(unrelatedFailures, () => {}), false)
console.log('PASS ② auto rollback triggers only above the failure-rate threshold')

const config = { enabled: true, planningMode: 'auto-safe' }
assert.deepEqual(effectiveCapabilityOptions(config, true, false), config)
assert.deepEqual(effectiveCapabilityOptions(config, false, false), { enabled: false, planningMode: 'suggest' })
assert.deepEqual(effectiveCapabilityOptions(config, true, true), { enabled: false, planningMode: 'suggest' })
console.log('PASS ③ rollout and rollback disable semantics and automatic execution')

let reapplied = 0
const runtime = {
  rolloutDisabled: false,
  rolloutReason: null,
  config: { capabilitySemantics: { autoRollback: true, rolloutPercent: 100 } },
  toolStats: high,
  semanticStats: high,
  agentStates: new Map([['agent-a', { agent: { id: 'agent-a' }, semanticsEnabled: true }]]),
}
assert.equal(evaluateAutoRollback(runtime, () => { reapplied += 1 }), true)
assert.equal(runtime.rolloutDisabled, true)
assert.equal(reapplied, 1)
resetRollout(runtime)
assert.equal(runtime.rolloutDisabled, true)
resetRollout(runtime, { clear: true })
assert.equal(runtime.rolloutDisabled, false)
assert.equal(runtime.agentStates.get('agent-a').semanticsEnabled, true)
console.log('PASS ④ rollback reapplies restrictions and config reset restores rollout state')
