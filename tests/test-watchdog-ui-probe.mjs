import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createUiMonitor, detectUiFailure } from '../scripts/watchdog-ui-probe.mjs'

let now = 0
const monitor = createUiMonitor({ now: () => now, interval: 100 })
let probes = 0
const reports = []
const poll = (port, failed) => monitor.poll(async () => { probes++; return { port, failed } }, (hit) => reports.push(hit.port))
await poll(1, true)
assert.equal(probes, 0)
now = 100
await poll(1, true)
await poll(2, true)
await poll(2, false)
assert.deepEqual(reports, [])
now = 200
await poll(2, true)
await poll(2, true)
await poll(2, true)
assert.deepEqual(reports, [2])
now = 300
await poll(2, true)
monitor.reset()
now = 400
await poll(2, true)
assert.deepEqual(reports, [2])
console.log('PASS no startup probe, consecutive failures, port changes, reset and cooldown')
let page = 'Failed to load plugins — private details'
const server = createServer((req, res) => { if (page !== null) res.end(page) })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
try {
  const port = server.address().port
  assert.deepEqual(await detectUiFailure(port), { port, failed: true, snippet: 'Failed to load plugins' })
  page = 'x'.repeat(2048) + '插件加载失败'
  assert.equal((await detectUiFailure(port, { maxBytes: 128 })).failed, false)
  assert.equal((await detectUiFailure(port)).failed, true)
  page = null
  assert.equal((await detectUiFailure(port, { timeout: 30 })).failed, false)
  console.log('PASS bounded responses, redacted match and absolute timeout')
} finally { server.closeAllConnections(); server.close() }
