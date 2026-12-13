// 本地语义桥（占位）：为「本地小模型实时解释工具选择」预留本地端口。
// 当前不做任何理解/推理：/explain 只登记请求、不处理；/events 只转发 bridge.publish()。
// 安全边界：默认只绑 127.0.0.1；配置 token 后所有接口都要 Bearer；数据只在内存、不落盘。
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pluginRoot } from '../infra/paths.js'
import { readBody, sendJson } from '../infra/httpd.js'

// 服务名、端口默认值、内存上限都集中在这里，后续接线只改调用点。
const SERVICE = 'plugin-console-semantic'
const DEFAULT_PORT = 17890
const MAX_BODY_BYTES = 64 * 1024
const MAX_RING = 50
const HEARTBEAT_MS = 15000
const SENSITIVE_KEYWORDS = ['token', 'secret', 'password', 'passwd', 'authorization', 'cookie', 'apikey', 'api_key', 'api-key']

const clip = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '')

function isSensitiveKey(key) {
  const text = key.toLowerCase()
  return SENSITIVE_KEYWORDS.some((word) => text.includes(word))
}

/** 本插件版本：只读 package.json，读不到就返回 null（不落盘、不抛错）。 */
function readVersion() {
  try { return JSON.parse(readFileSync(join(pluginRoot(), 'package.json'), 'utf8')).version ?? null } catch { return null }
}

/** 只保留字符串与「扁平原语对象」；对象里命中敏感键名的值一律替换成 [redacted]。 */
function safeList(value, max) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value.slice(0, max)) {
    if (typeof item === 'string') { out.push(item.slice(0, 200)); continue }
    if (item === null || typeof item !== 'object') continue
    const flat = {}
    for (const [key, raw] of Object.entries(item)) {
      if (isSensitiveKey(key)) flat[key] = '[redacted]'
      else if (typeof raw === 'string') flat[key] = raw.slice(0, 200)
      else if (typeof raw === 'number' || typeof raw === 'boolean' || raw === null) flat[key] = raw
    }
    out.push(flat)
  }
  return out
}

/** 事件只暴露这五个字段（type/at/taskText/tools/learnedAliases），caller 传别的字段进不来。 */
function normalizeSelection(event) {
  const source = event !== null && typeof event === 'object' ? event : {}
  return {
    type: 'selection',
    at: Number.isFinite(source.at) ? source.at : Date.now(),
    taskText: clip(source.taskText, 2000),
    tools: safeList(source.tools, 64),
    learnedAliases: safeList(source.learnedAliases, 50),
  }
}

function pathnameOf(rawUrl) {
  try { return new URL(typeof rawUrl === 'string' ? rawUrl : '/', 'http://127.0.0.1').pathname } catch { return '' }
}

/** 定长比较 Bearer token（长度不同直接拒绝；不做子串/包含判断）。 */
function bearerMatches(header, expected) {
  if (typeof header !== 'string') return false
  const trimmed = header.trim()
  if (trimmed.length <= 7 || trimmed.slice(0, 7).toLowerCase() !== 'bearer ') return false
  const given = Buffer.from(trimmed.slice(7).trim(), 'utf8')
  const want = Buffer.from(expected, 'utf8')
  return given.length === want.length && timingSafeEqual(given, want)
}

/**
 * 创建占位语义桥（async：await 返回时 server 已 listen，port 是真实的监听端口）。
 * @param {{host?: string, port?: number, token?: string, version?: string, heartbeatMs?: number}} options
 */
export async function createSemanticBridge({ host = '127.0.0.1', port = DEFAULT_PORT, token = '', version = readVersion(), heartbeatMs = HEARTBEAT_MS } = {}) {
  const startedAt = Date.now()
  const ring = []
  const clients = new Map()
  const listenHost = typeof host === 'string' && host !== '' ? host : '127.0.0.1'
  const secret = typeof token === 'string' ? token : ''
  const stamp = typeof version === 'string' && version !== '' ? version : readVersion()

  function status() {
    return {
      ok: true,
      service: SERVICE,
      status: 'placeholder',
      version: stamp,
      uptimeMs: Date.now() - startedAt,
      events: ring.length,
      clients: clients.size,
    }
  }

  function authorized(req) {
    if (secret === '') return true
    return bearerMatches(req.headers?.authorization, secret)
  }

  function closeClient(res) {
    const timer = clients.get(res)
    if (timer === undefined) return
    clients.delete(res)
    clearInterval(timer)
    try { res.end() } catch { /* 对端可能已断开 */ }
  }

  function publish(event) {
    const payload = normalizeSelection(event)
    const frame = `data: ${JSON.stringify(payload)}\n\n`
    for (const res of [...clients.keys()]) {
      try { res.write(frame) } catch { closeClient(res) }
    }
    return payload
  }

  function openEvents(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write('retry: 2000\n\n')
    const timer = setInterval(() => {
      try { res.write(': ping\n\n') } catch { closeClient(res) }
    }, heartbeatMs)
    timer.unref?.()
    clients.set(res, timer)
    const cleanup = () => closeClient(res)
    req.on('close', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)
  }

  async function handleExplain(req, res) {
    let body
    try {
      body = await readBody(req, MAX_BODY_BYTES)
    } catch (error) {
      sendJson(res, 400, { ok: false, code: 'invalid-body', note: error instanceof Error ? error.message : '请求体无法解析' })
      return
    }
    // 只登记最小字段（taskText/tools/at），不处理、不推断、不落盘。
    ring.push({ taskText: clip(body?.taskText, 2000), tools: safeList(body?.tools, 64), at: Date.now() })
    if (ring.length > MAX_RING) ring.splice(0, ring.length - MAX_RING)
    sendJson(res, 501, {
      ok: false,
      code: 'semantic-model-not-connected',
      note: '本地小模型尚未接入；接口已预留',
    })
  }

  async function handle(req, res) {
    const path = pathnameOf(req.url)
    if (!authorized(req)) {
      sendJson(res, 401, { ok: false, code: 'unauthorized', note: '需要在 Authorization 头携带 Bearer token' })
      return
    }
    if (req.method === 'GET' && path === '/health') { sendJson(res, 200, status()); return }
    if (req.method === 'POST' && path === '/explain') { await handleExplain(req, res); return }
    if (req.method === 'GET' && path === '/events') { openEvents(req, res); return }
    sendJson(res, 404, { ok: false, code: 'not-found', note: '支持 GET /health、POST /explain、GET /events' })
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      try {
        if (res.headersSent) res.end()
        else sendJson(res, 500, { ok: false, code: 'internal-error', note: error instanceof Error ? error.message : '未知错误' })
      } catch { /* 连接已断开，忽略 */ }
    })
  })

  await new Promise((resolve, reject) => {
    const onError = (error) => { server.off('listening', onListening); reject(error) }
    const onListening = () => { server.off('error', onError); resolve() }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, listenHost)
  })
  // 监听建立后的 socket 级错误不再有 listen 的 reject 兜底；吞掉避免进程被个别连接掀翻。
  server.on('error', () => {})

  const address = server.address()
  const actualPort = address !== null && typeof address === 'object' ? address.port : port

  async function close() {
    for (const res of [...clients.keys()]) closeClient(res)
    await new Promise((resolve) => {
      if (!server.listening) { resolve(); return }
      const timer = setTimeout(() => { server.closeAllConnections?.(); resolve() }, 2000)
      timer.unref?.()
      server.close(() => { clearTimeout(timer); resolve() })
      server.closeIdleConnections?.()
    })
  }

  return { server, host: listenHost, port: actualPort, status, publish, close }
}

// ── 与治理运行时接线 ───────────────────────────────────────────────────────────
// runtime 只调用这三行：启动时 attach、停止时 detach、任务/激活变化时 publish。
// 配置关闭（默认）时完全不建服务；端口被占只把 holder.status 标成 error，不影响治理主流程。

/** 按 runtime.config.semanticBridge 启动占位桥（异步 listen，失败降级）。 */
export function attachSemanticBridge(runtime) {
  const config = runtime?.config?.semanticBridge
  if (config?.enabled !== true) return null
  const holder = { status: 'starting', port: config.port, error: null, bridge: null, createdAt: Date.now() }
  runtime.semanticBridge = holder
  createSemanticBridge({ port: config.port, token: config.token }).then((bridge) => {
    if (runtime.semanticBridge !== holder) { bridge.close().catch(() => {}); return }
    holder.bridge = bridge
    holder.status = 'running'
    holder.port = bridge.port
  }).catch((error) => {
    holder.status = 'error'
    holder.error = String(error?.message ?? error)
  })
  return holder
}

/** 停止治理时关闭监听；重复调用安全。 */
export function detachSemanticBridge(runtime) {
  const holder = runtime?.semanticBridge
  runtime.semanticBridge = null
  try { holder?.bridge?.close?.().catch?.(() => {}) } catch { /* 已关闭/关闭中 */ }
}

/** 把一次选择（任务文本 + 可见工具）推给已连接的本地模型；400ms 节流，未启用时零开销。 */
export function publishSemanticSelection(runtime, state, learnedAliases = []) {
  const bridge = runtime?.semanticBridge?.bridge
  if (bridge === null || bridge === undefined) return false
  const now = Date.now()
  if (now - (state?.semanticBridgeAt ?? 0) < 400) return false
  if (state !== null && state !== undefined) state.semanticBridgeAt = now
  try {
    bridge.publish({ at: now, taskText: state?.taskText ?? '', tools: state?.visibleNames ?? [], learnedAliases })
    return true
  } catch { return false }
}
