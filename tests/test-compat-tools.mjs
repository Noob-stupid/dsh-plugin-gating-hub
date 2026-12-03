import { strict as assert } from 'node:assert'
import { governancePreExecuteDecision } from '../lib/server/agent/exposure.js'

const runtime = {
  config: { enabled: true, hiddenTools: [] },
  agentStates: new Map(),
  catalog: new Map(),
  hostBaseline: new Set(['run_code', 'read']),
}

runtime.agentStates.set('legacy-agent', { legacy: true, allowedNames: new Set(['read']) })
const legacy = (name) => governancePreExecuteDecision(runtime, { agent: { id: 'legacy-agent' }, name })

assert.equal(legacy('run_code'), null, 'compat 旧会话必须放行 run_code')
assert.equal(legacy('plugin_third_party_tool'), null, 'compat 旧会话不再 deny 第三方工具（只观测）')
assert.equal(legacy('write'), null)

runtime.agentStates.set('full-agent', { legacy: false, allowedNames: null })
const full = (name) => governancePreExecuteDecision(runtime, { agent: { id: 'full-agent' }, name })
assert.equal(full('run_code'), null, 'run_code 任何模式都不得被拦')
runtime.config.hiddenTools = ['plugin_hidden_tool']
const hidden = governancePreExecuteDecision(runtime, { agent: { id: 'full-agent' }, name: 'plugin_hidden_tool' })
assert.equal(hidden?.kind, 'deny', '新会话的显式 hidden 仍然生效')

console.log('PASS ① compat 旧会话不 deny（run_code / 第三方都放行）')
console.log('PASS ② run_code 在任何模式都不被治理拦掉')
console.log('PASS ③ 新会话的 hiddenTools 仍然生效')
