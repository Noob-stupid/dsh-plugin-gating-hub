// 本地语义桥（占位）真链路测试：真起 HTTP 服务（port:0），不 mock 网络。
// 覆盖：/health、/explain 501 + ring、404、token 鉴权、SSE 推送与断开、不落盘。
import { request } from 'node:http'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSemanticBridge } from '../lib/server/agent/semantic-bridge.js'

let pass = 0
let fail = 0
function check(name, ok, info = '') {
  if (ok) { pass += 1; console.log(`PASS ${name}${info === '' ? '' : ` — ${info}`}`) } else { fail += 1; console.log(`FAIL ${name}${info === '' ? '' : ` — ${info}`}`) }
}

/** 最小 HTTP 客户端：只连 127.0.0.1；agent:false 确保请求结束即断开，close() 不会被空闲连接拖住。 */
function requestRaw(port, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  const payload = body === null ? null : typeof body === 'string' ? body : JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1',
      port,
      path,
      method,
      agent: false,
      headers: { ...(payload === null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }), ...headers },
    })
    req.on('response', (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch { /* 非 JSON 响应保持 null，交给断言判断 */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
    if (payload !== null) req.write(payload)
    req.end()
  })
}

function connectSse(port, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/events', agent: false, headers: { accept: 'text/event-stream', ...headers } })
    req.on('response', (res) => {
      const state = { req, res, text: '', ended: false }
      res.setEncoding('utf8')
      res.on('data', (chunk) => { state.text += chunk })
      res.on('end', () => { state.ended = true })
      res.on('error', () => { state.ended = true })
      resolve(state)
    })
    req.on('error', reject)
    req.end()
  })
}

function waitFor(predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = () => {
      let value = null
      try { value = predicate() } catch { value = null }
      if (value) { resolve(value); return }
      if (Date.now() - started > timeoutMs) { reject(new Error('等待超时')); return }
      setTimeout(tick, 10)
    }
    tick()
  })
}

function lastEventData(text) {
  const lines = text.split('\n').filter((line) => line.startsWith('data: '))
  if (lines.length === 0) return null
  try { return JSON.parse(lines.at(-1).slice(6)) } catch { return null }
}

const workDir = mkdtempSync(join(tmpdir(), 'dsh-semantic-bridge-'))
const originCwd = process.cwd()
let primary = null
let tokenBridge = null
try {
  primary = await createSemanticBridge({ port: 0 })
  check('port=0 返回系统分配的实际端口', Number.isInteger(primary.port) && primary.port > 0, String(primary.port))
  check('默认只绑定 127.0.0.1', primary.host === '127.0.0.1', primary.host)

  const health = await requestRaw(primary.port, { path: '/health' })
  check('/health 200 且 status=placeholder', health.status === 200 && health.json?.ok === true && health.json?.status === 'placeholder', health.text)
  check('/health 带 service/version/uptimeMs/events/clients',
    health.json?.service === 'plugin-console-semantic' && typeof health.json?.version === 'string' && typeof health.json?.uptimeMs === 'number' && health.json?.events === 0 && health.json?.clients === 0, health.text)

  const explain = await requestRaw(primary.port, { method: 'POST', path: '/explain', body: { taskText: '为什么选 tool_a', tools: ['tool_a'] } })
  check('/explain 返回 501 + semantic-model-not-connected',
    explain.status === 501 && explain.json?.ok === false && explain.json?.code === 'semantic-model-not-connected' && explain.json?.note.includes('尚未接入'), explain.text)
  check('/explain 后 ring 记录 +1', primary.status().events === 1, String(primary.status().events))

  // 连续 55 次：ring 上限 50，超出只丢最旧、不增长。
  for (let i = 0; i < 55; i += 1) await requestRaw(primary.port, { method: 'POST', path: '/explain', body: { taskText: `task-${i}`, tools: [] } })
  check('ring 最多 50 条', primary.status().events === 50, String(primary.status().events))

  const wrongMethod = await requestRaw(primary.port, { method: 'POST', path: '/health' })
  check('方法不匹配 → 404 JSON', wrongMethod.status === 404 && wrongMethod.json?.ok === false, wrongMethod.text)
  const wrongPath = await requestRaw(primary.port, { path: '/nope' })
  check('路径不匹配 → 404 JSON', wrongPath.status === 404 && wrongPath.json?.ok === false, wrongPath.text)
  const getExplain = await requestRaw(primary.port, { path: '/explain' })
  check('GET /explain → 404（只允许 POST）', getExplain.status === 404, String(getExplain.status))

  const sse = await connectSse(primary.port)
  await waitFor(() => sse.text.includes('retry: 2000'))
  check('SSE 先发 retry: 2000 且 content-type 为 text/event-stream',
    sse.text.includes('retry: 2000') && String(sse.res.headers['content-type']).startsWith('text/event-stream'), String(sse.res.headers['content-type']))
  check('SSE 连接计入 clients', primary.status().clients === 1, String(primary.status().clients))
  primary.publish({ taskText: '为什么选 tool_a', tools: ['tool_a'], learnedAliases: [{ alias: '别名', tool: 'tool_a' }], token: 'leak-me' })
  const event = await waitFor(() => lastEventData(sse.text))
  check('publish → SSE 收到 selection 事件且字段齐全',
    event?.type === 'selection' && event?.taskText === '为什么选 tool_a' && event?.tools?.[0] === 'tool_a' && event?.learnedAliases?.[0]?.alias === '别名' && typeof event?.at === 'number',
    JSON.stringify(event))
  check('事件不携带密钥字段', !JSON.stringify(event).includes('leak-me') && !JSON.stringify(event).toLowerCase().includes('token'))
  await primary.close()
  primary = null
  await waitFor(() => sse.ended)
  check('close 后 SSE 连接断开', sse.ended === true)

  tokenBridge = await createSemanticBridge({ port: 0, token: 's3cret-token' })
  const noAuth = await requestRaw(tokenBridge.port, { path: '/health' })
  check('配置 token 后无 Authorization → 401', noAuth.status === 401 && noAuth.json?.ok === false, noAuth.text)
  const badAuth = await requestRaw(tokenBridge.port, { path: '/health', headers: { authorization: 'Bearer wrong-token' } })
  check('配置 token 后错 token → 401', badAuth.status === 401, badAuth.text)
  const goodAuth = await requestRaw(tokenBridge.port, { path: '/health', headers: { authorization: 'Bearer s3cret-token' } })
  check('配置 token 后正确 token → 200 且 status=placeholder', goodAuth.status === 200 && goodAuth.json?.status === 'placeholder', goodAuth.text)
  const tokenSse = await connectSse(tokenBridge.port, { authorization: 'Bearer s3cret-token' })
  await waitFor(() => tokenSse.text.includes('retry: 2000'))
  check('SSE 也受 token 保护（带对 token 可连）', tokenSse.text.includes('retry: 2000'))
  await tokenBridge.close()
  tokenBridge = null
  await waitFor(() => tokenSse.ended)
  check('带 token 的 SSE 在 close 后断开', tokenSse.ended === true)

  // 不落盘：切到空临时目录后走一遍读写接口，目录必须仍然为空。
  process.chdir(workDir)
  const probe = await createSemanticBridge({ port: 0 })
  await requestRaw(probe.port, { method: 'POST', path: '/explain', body: { taskText: 'x', tools: ['y'] } })
  await requestRaw(probe.port, { path: '/health' })
  await probe.close()
  check('不落盘：临时工作目录仍为空', readdirSync(workDir).length === 0, readdirSync(workDir).join(',') || undefined)
} catch (error) {
  fail += 1
  console.log(`FAIL 测试异常 — ${error?.stack ?? error}`)
} finally {
  process.chdir(originCwd)
  try { await primary?.close() } catch { /* 已关闭 */ }
  try { await tokenBridge?.close() } catch { /* 已关闭 */ }
  try { rmSync(workDir, { recursive: true, force: true }) } catch { /* 清理失败不影响断言 */ }
}
console.log(`\n${fail === 0 ? 'ALL PASS' : `${fail} FAILED`}（PASS ${pass} / FAIL ${fail}）`)
process.exitCode = fail === 0 ? 0 : 1
