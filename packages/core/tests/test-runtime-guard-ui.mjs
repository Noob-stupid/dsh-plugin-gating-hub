// 客户端 WebSocket 空转哨兵（0.5.111 加法）
//
// 钉住：
//   ① 守卫装好、WebSocket 被替换，同源 URL 永远直连；
//   ② 「运行模式 = observer」时，同一非同源 URL 失败达到阈值 → 熔断，下一次返回不触网的占位 socket；
//   ③ 「运行模式 = managed」时只记录、不熔断（第 21 次仍是真实 socket）；
//   ④ 熔断事件上报 /runtime-health，body 含 url/count/windowMs/source；
//   ⑤ clear() 和模式切换只复位本页守护；服务端报告冷却仍适用于模式切换。
//   ⑥ 调试覆盖仅本页显式开启；⑦ 短轮询守护；⑧ renderer-growth 采样与实际降载。
//
// 全离线：假 window / 假 WebSocket / 假 fetch / 假时钟；不启动浏览器。
import { strict as assert } from 'node:assert'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..')

class FakeWS extends EventTarget {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  constructor(url, protocols) {
    super()
    this.url = String(url)
    this.protocols = protocols
    this.readyState = FakeWS.CONNECTING
    this.sent = []
    FakeWS.instances.push(this)
  }
  send(value) { this.sent.push(value) }
  close() { this.readyState = FakeWS.CLOSED }
  fail() {
    this.readyState = FakeWS.CLOSED
    this.dispatchEvent(new Event('error'))
    this.dispatchEvent(new Event('close'))
  }
  open() {
    this.readyState = FakeWS.OPEN
    this.dispatchEvent(new Event('open'))
  }
}
FakeWS.instances = []

const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.length <= 1 ? children[0] : children } }),
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useEffect: () => {},
  useRef: (init) => ({ current: init }),
  useCallback: (fn) => fn,
}
const fetchCalls = []
function makeFetch(bootResponse) {
  return (url, options = {}) => {
    fetchCalls.push({ url: String(url), options })
    if (String(url).endsWith('/runtime-guard')) {
      return Promise.resolve(bootResponse).then((data) => ({ ok: data !== null, json: async () => data }))
    }
    assert.equal(String(url), '/plugin-console/runtime-health', '没有实际网络请求')
    return Promise.resolve({ ok: true, json: async () => ({ ok: true }) })
  }
}
function fakeWindow(bootResponse) {
  const intervals = new Map()
  let nextIntervalId = 1
  return {
    __ModuleLoader__: { load: ({ factory }) => { globalThis.__guardExports = factory((name) => { if (name === 'react') return fakeReact; throw new Error(`unexpected require: ${name}`) }) } },
    location: { href: 'http://127.0.0.1:3080/plugins/@noob-stupid/dsh-plugin-console/client.js', host: '127.0.0.1:3080', hostname: '127.0.0.1', port: '3080' },
    WebSocket: FakeWS,
    fetch: makeFetch(bootResponse),
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: (fn, delay, ...args) => { const id = nextIntervalId++; intervals.set(id, { fn, delay, args }); return id },
    clearInterval: (id) => { intervals.delete(id) },
    __intervals: intervals,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail } },
  }
}

const originalWindow = globalThis.window
const originalDocument = globalThis.document
const originalFetch = globalThis.fetch
const originalDateNow = Date.now
let now = 1_000_000
let loadId = 0
let passed = 0
const check = (name, fn) => {
  try { assert.notEqual(fn(), false, name); passed += 1; console.log(`PASS ${name}`) }
  catch (error) { console.log(`FAIL ${name}`); console.log(`     ${error?.stack ?? error}`); process.exitCode = 1 }
}
const checkAsync = async (name, fn) => {
  try { assert.notEqual(await fn(), false, name); passed += 1; console.log(`PASS ${name}`) }
  catch (error) { console.log(`FAIL ${name}`); console.log(`     ${error?.stack ?? error}`); process.exitCode = 1 }
}
const reports = (kind) => fetchCalls.filter((c) => c.url.endsWith('/runtime-health'))
  .map((c) => JSON.parse(c.options.body)).filter((b) => b.kind === kind)
const shortPoll = (w, fn = () => {}) => w.setInterval(fn, 400)
function tick(w, id, count) {
  for (let i = 0; i < count; i += 1) {
    const timer = w.__intervals.get(id)
    assert.ok(timer, `定时器 ${id} 在第 ${i + 1} 次触发前已被清除`)
    now += timer.delay
    timer.fn(...timer.args)
  }
}
async function openTestPage(bootResponse = null) {
  globalThis.window = fakeWindow(bootResponse)
  globalThis.document = { querySelector: () => null, createElement: () => ({ dataset: {}, style: {}, appendChild: () => {} }), head: { appendChild: () => {} } }
  globalThis.fetch = globalThis.window.fetch
  FakeWS.instances.length = 0
  fetchCalls.length = 0
  await import(`${pathToFileURL(join(REPO, 'lib', 'client.js')).href}?guard-test=${++loadId}`)
  await new Promise((resolve) => setImmediate(resolve))
  return window.__dshPcRuntimeGuard
}

try {
  Date.now = () => now
  await openTestPage()

  const guard = globalThis.window.__dshPcRuntimeGuard
  check('① 守卫已安装且替换了 WebSocket', () => guard !== undefined && globalThis.window.WebSocket !== FakeWS)
  check('① 默认模式未知 → active=false', () => guard.status().active === false && guard.status().mode === null)

  // ② 同源 URL 永远直连（即使失败 100 次）
  check('② 同源 URL 直连、不参与统计', () => {
    const before = FakeWS.instances.length
    for (let i = 0; i < 100; i += 1) {
      const ws = new globalThis.window.WebSocket('ws://127.0.0.1:3080/ingest')
      ws.fail()
    }
    return FakeWS.instances.length === before + 100 && guard.status().urls.every((x) => !x.url.includes('3080'))
  })

  // ③ managed：只记录、不熔断
  await checkAsync('③ managed 模式：达到阈值也不熔断（第 21 次仍是真实 socket）', async () => {
    guard.clear()
    guard.setMode('managed')
    FakeWS.instances.length = 0
    fetchCalls.length = 0
    for (let i = 0; i < 20; i += 1) new globalThis.window.WebSocket('ws://127.0.0.1:9230/ingest').fail()
    const before = FakeWS.instances.length
    const next = new globalThis.window.WebSocket('ws://127.0.0.1:9230/ingest')
    assert.equal(next instanceof FakeWS, true, 'managed 下不应返回占位 socket')
    assert.equal(FakeWS.instances.length, before + 1)
    assert.equal(guard.status().tripped.length, 0)
    const reports = fetchCalls.filter((c) => c.url.includes('/runtime-health'))
    assert.equal(reports.length >= 1, true, 'managed 也要记录（上报）')
    const body = JSON.parse(reports[0].options.body)
    assert.equal(body.url, 'ws://127.0.0.1:9230/ingest')
    assert.equal(body.count >= 20, true)
    assert.equal(body.windowMs > 0, true)
    assert.equal(typeof body.source, 'string')
    next.fail()
  })

  // ④ observer：熔断
  await checkAsync('④ observer 模式：20 次后熔断，第 21 次返回占位 socket', async () => {
    guard.clear()
    guard.setMode('observer')
    FakeWS.instances.length = 0
    fetchCalls.length = 0
    for (let i = 0; i < 20; i += 1) new globalThis.window.WebSocket('ws://127.0.0.1:9230/ingest').fail()
    const before = FakeWS.instances.length
    const stub = new globalThis.window.WebSocket('ws://127.0.0.1:9230/ingest')
    assert.equal(FakeWS.instances.length, before, '熔断后不应再构造真实 socket')
    assert.equal(stub.readyState, 3)
    assert.equal(typeof stub.send, 'function')
    assert.equal(guard.status().tripped.length, 1)
    const reports = fetchCalls.filter((c) => c.url.includes('/runtime-health'))
    assert.equal(reports.length >= 1, true)
    const body = JSON.parse(reports[0].options.body)
    assert.equal(body.source.includes('client') || body.source.includes('test-runtime'), true, String(body.source))
  })

  // ⑤ clear 后恢复直连
  await checkAsync('⑤ clear() 解除熔断后重新直连', async () => {
    guard.clear()
    const before = FakeWS.instances.length
    const ws = new globalThis.window.WebSocket('ws://127.0.0.1:9230/ingest')
    assert.equal(ws instanceof FakeWS, true)
    assert.equal(FakeWS.instances.length, before + 1)
  })

  // ⑦ 轮询空转：observer 下跑到阈值清掉 interval；managed 下只记录
  await checkAsync('⑦ 轮询空转：observer 下清掉 interval 并上报 polling-storm', async () => {
    guard.clear()
    guard.setMode('observer')
    fetchCalls.length = 0
    const w = globalThis.window
    const id = w.setInterval(() => {}, 50)
    const rec = w.__intervals.get(id)
    assert.ok(rec !== undefined, 'setInterval 没有被 guard 记录')
    tick(w, id, 120)
    assert.equal(w.__intervals.has(id), false, 'observer 下到阈值应 clearInterval')
    const reports = fetchCalls.filter((c) => c.url.includes('/runtime-health')).map((c) => JSON.parse(c.options.body))
    assert.equal(reports.some((b) => b.kind === 'polling-storm' && b.detail?.delayMs === 50), true, JSON.stringify(reports))
    assert.equal(guard.status().tripped.some((x) => x.kind === 'polling-storm'), true)
  })

  await checkAsync('⑦-b 400ms 短轮询：120 次即熔断（真机 ~80% CPU 的 400ms DOM 测量）', async () => {
    guard.clear()
    guard.setMode('observer')
    fetchCalls.length = 0
    const w = globalThis.window
    const id = w.setInterval(() => {}, 400)
    tick(w, id, 120)
    assert.equal(w.__intervals.has(id), false, '400ms 短轮询到 120 次应 clearInterval')
    const reports = fetchCalls.filter((c) => c.url.includes('/runtime-health')).map((c) => JSON.parse(c.options.body))
    const hit = reports.find((b) => b.kind === 'polling-storm' && b.detail?.delayMs === 400)
    assert.ok(hit !== undefined, JSON.stringify(reports))
    assert.equal(hit.detail.threshold, 120)
  })

  await checkAsync('⑧ 轮询空转：managed 下只记录、不清 interval', async () => {
    guard.clear()
    guard.setMode('managed')
    fetchCalls.length = 0
    const w = globalThis.window
    const id = w.setInterval(() => {}, 40)
    tick(w, id, 300)
    assert.ok(w.__intervals.has(id), 'managed 不应清掉 interval')
    const reports = fetchCalls.filter((c) => c.url.includes('/runtime-health')).map((c) => JSON.parse(c.options.body))
    assert.equal(reports.some((b) => b.kind === 'polling-storm'), true, JSON.stringify(reports))
    assert.equal(guard.status().tripped.some((x) => x.kind === 'polling-storm'), false)
  })

  // ⑥ 调试覆盖 enabled=true：managed 下也强制熔断（仅调试用；面板不提供这个开关）
  await checkAsync('⑥ 调试覆盖 enabled=true 时 managed 也强制熔断', async () => {
    guard.clear()
    guard.setMode('managed')
    guard.setEnabled(true)
    FakeWS.instances.length = 0
    for (let i = 0; i < 20; i += 1) new globalThis.window.WebSocket('ws://127.0.0.1:9231/ingest').fail()
    const before = FakeWS.instances.length
    const ws = new globalThis.window.WebSocket('ws://127.0.0.1:9231/ingest')
    assert.equal(ws instanceof FakeWS, false)
    assert.equal(FakeWS.instances.length, before)
    guard.setEnabled(false)
    assert.equal(guard.status().active, false)
    assert.equal(guard.status().tripped.length, 0)
    assert.ok(new window.WebSocket('ws://127.0.0.1:9231/ingest') instanceof FakeWS)
  })

  check('⑦ observer 旧轮询熔断不能拦 managed，切回 observer 从新窗口计数', () => {
    guard.clear()
    guard.setMode('observer')
    const w = window
    const oldId = shortPoll(w)
    tick(w, oldId, 120)
    assert.equal(shortPoll(w), 0, '负控：相同调用点确实处于熔断')
    guard.setMode('managed')
    assert.equal(guard.status().tripped.some((x) => x.kind === 'polling-storm'), false)
    assert.equal(guard.status().polls.some((x) => x.blockedUntil > now), false)
    let fired = 0
    const managedId = shortPoll(w, () => { fired += 1 })
    assert.ok(w.__intervals.has(managedId), '旧熔断不能影响托管下新建轮询')
    assert.equal(w.__intervals.has(oldId), false, '不擅自重建已清除的 interval')
    tick(w, managedId, 120)
    assert.equal(fired, 120, '托管下达到阈值仍运行原函数')
    guard.setMode('observer')
    assert.equal(guard.status().tripped.length, 0)
    tick(w, managedId, 119)
    assert.equal(fired, 239, '不复用上个模式的计数')
    tick(w, managedId, 1)
    assert.equal(w.__intervals.has(managedId), false)
    assert.equal(shortPoll(w), 0, '新的 observer 阈值确实能熔断')
    now += guard.status().limits.poll.cooldownMs
    assert.ok(w.__intervals.has(shortPoll(w)), '当前 observer 的熔断自然到期后放行')
  })

  check('⑦ 模式切换不复用旧 WebSocket 熔断或阈值，报告冷却不影响新拦截', () => {
    guard.clear()
    guard.setMode('observer')
    fetchCalls.length = 0
    const url = 'ws://127.0.0.1:9232/ingest'
    const maxFails = guard.status().limits.maxFails
    for (let i = 0; i < maxFails; i += 1) new window.WebSocket(url).fail()
    assert.equal(new window.WebSocket(url) instanceof FakeWS, false, '负控：WS 已熔断')
    guard.setMode('managed')
    assert.equal(guard.status().tripped.length, 0)
    assert.equal(guard.status().urls.find((x) => x.url === url).trippedUntil, 0)
    assert.equal(guard.status().urls.find((x) => x.url === url).trips, 1, '保留历史计数')
    for (let i = 0; i < maxFails - 1; i += 1) new window.WebSocket(url).fail()
    guard.setMode('observer')
    for (let i = 0; i < maxFails; i += 1) new window.WebSocket(url).fail()
    assert.equal(new window.WebSocket(url) instanceof FakeWS, false, '冷却只限制报告，不限制新的熔断')
    assert.equal(reports('ws-fail').length, 1, '模式切换不轰炸上报')
  })

  check('⑦ clear() 重置仍在运行的短轮询计数', () => {
    guard.clear()
    guard.setMode('observer')
    const w = window
    const id = shortPoll(w)
    tick(w, id, 119)
    guard.clear()
    tick(w, id, 119)
    assert.ok(w.__intervals.has(id), '解除熔断后不能沿用旧闭包里的计数')
    tick(w, id, 1)
    assert.equal(w.__intervals.has(id), false)
    assert.equal(guard.status().tripped.some((x) => x.kind === 'polling-storm'), true)
  })

  await checkAsync('⑥ 启动时服务端 enabled=true 不覆盖托管，阈值仍生效', async () => {
    const fresh = await openTestPage({ mode: 'managed', guard: { enabled: true, maxFails: 3 } })
    assert.equal(fresh.status().mode, 'managed')
    assert.equal(fresh.status().limits.maxFails, 3)
    assert.equal(fresh.status().debugEnabled, false)
    const url = 'ws://127.0.0.1:9233/ingest'
    for (let i = 0; i < 3; i += 1) new window.WebSocket(url).fail()
    assert.ok(new window.WebSocket(url) instanceof FakeWS)
    assert.equal(reports('ws-fail').length, 1)
    fresh.setEnabled(true)
    assert.equal(fresh.status().active, true, '仍保留显式页面调试')
    fresh.setMode('observer')
    fresh.setMode('managed')
    assert.equal(fresh.status().active, false, '运行模式实际切换会结束调试覆盖')
  })

  await checkAsync('⑥ 迟到的启动结果只补阈值，不覆盖最新运行模式', async () => {
    let finishBoot
    const pending = new Promise((resolve) => { finishBoot = resolve })
    const fresh = await openTestPage(pending)
    assert.equal(fresh.status().mode, null)
    fresh.setMode('managed')
    finishBoot({ mode: 'observer', guard: { maxFails: 5 } })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(fresh.status().mode, 'managed')
    assert.equal(fresh.status().active, false)
    assert.equal(fresh.status().limits.maxFails, 5)
  })

  await checkAsync('⑧ renderer-growth：托管只上报，观察者只暂停真正运行的无限动画', async () => {
    const fresh = await openTestPage()
    const w = window
    const timer = [...w.__intervals].find(([, entry]) => entry.delay === 30_000)?.[0]
    assert.ok(timer, '没有增长采样器')
    let nodes = 10_000
    const finite = { effect: { getTiming: () => ({ iterations: 1 }) }, playState: 'running', pause() { this.playState = 'paused' } }
    const infinite = {
      effect: { getTiming: () => ({ iterations: Infinity }) },
      playState: 'running',
      pause() { this.playState = 'paused' },
      play() { this.playState = 'running' },
    }
    const broken = { ...infinite, pause() { throw new Error('test pause failed') } }
    let animations = [finite, broken]
    w.document = { visibilityState: 'visible', querySelectorAll: () => ({ length: nodes }), getAnimations: () => animations }
    const grow = () => {
      nodes = 10_000
      tick(w, timer, 3)
      nodes = 16_000
      tick(w, timer, 1)
    }
    fresh.setMode('managed')
    animations = [finite, infinite]
    grow()
    const [managed] = reports('renderer-growth')
    assert.equal(managed.source, 'renderer')
    assert.equal(managed.url, undefined, '渲染增长不需要伪造 WebSocket URL')
    assert.equal(managed.count, 16_000)
    assert.deepEqual(managed.detail, { nodes: 16_000, baseNodes: 10_000, nodeDelta: 6_000, heapMb: null, animations: 2, paused: false })
    assert.equal(infinite.playState, 'running')
    tick(w, timer, 1)
    assert.equal(reports('renderer-growth').length, 1, '重复采样不绕过报告冷却')

    fresh.clear()
    fresh.setMode('observer')
    animations = [finite, broken]
    grow()
    assert.equal(reports('renderer-growth').at(-1).detail.paused, false, '没有成功暂停动画不能报已降载')
    assert.equal(fresh.status().growth.paused, false)
    assert.equal(finite.playState, 'running')

    fresh.clear()
    animations = [finite, infinite]
    grow()
    assert.equal(reports('renderer-growth').at(-1).detail.paused, true)
    assert.equal(fresh.status().growth.paused, true)
    assert.equal(infinite.playState, 'paused')
    assert.equal(finite.playState, 'running')
    fresh.setMode('managed')
    assert.equal(infinite.playState, 'running')
    assert.equal(fresh.status().growth.paused, false)
    assert.equal(fresh.status().growth.samples, 0)
  })
} finally {
  Date.now = originalDateNow
  globalThis.window = originalWindow
  globalThis.document = originalDocument
  globalThis.fetch = originalFetch
}

console.log(passed > 0 && process.exitCode !== 1 ? `\n${passed} PASS / 全绿` : `\n${passed} PASS / 有失败`)
