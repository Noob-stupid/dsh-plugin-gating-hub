/**
 * [INPUT]: 可控假宿主工具注册表（30 工具 + read）+ 会抛的 capability/hiddenTools 注入 + 假 HTTP 请求。
 * [OUTPUT]: 验证 applyExposure 失败不阻断消息（记 lastError、保留旧 restriction、下一轮可重试），
 *           以及 JSON null/数组/原始值请求体不会 500（归一化为 {}）。
 * [POS]: 钉住 #37 之后的两条热路径兜底：工具治理暴露面隔离 + 中央入口 body 归一化。
 * [PROTOCOL]: Update this header on change.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'dsh-exposure-isolation-'))
process.env.DSH_HOME = home

const { applyExposure } = await import('../lib/server/agent/exposure.js')
const { startToolGovernance } = await import('../lib/server/agent/runtime.js')
// /toggle 的请求体归一化仍属于 core 的入口；治理暴露面测试只借用该路由做混合验证。
const { handle } = await import('../../core/lib/server/routes/index.js')

let failed = 0
function check(label, condition, extra) {
  console.log((condition ? 'PASS ' : 'FAIL ') + label + (extra === undefined ? '' : ' — ' + extra))
  if (!condition) failed += 1
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function createHarness({ size = 30, agentId = 'agent-1' } = {}) {
  const globals = new Map()
  const scoped = new Map()
  const listeners = new Map()
  const emit = (event, ...args) => {
    for (const fn of listeners.get(event) ?? []) fn(...args)
  }
  const registry = {
    register(definition) {
      globals.set(definition.name, definition)
      return () => globals.delete(definition.name)
    },
    schemas(agent) {
      let defs = [...globals.values()]
      if (agent !== undefined) {
        const restrictions = scoped.get(agent.id)?.restrictions ?? []
        defs = defs.filter((definition) => restrictions.every((restriction) =>
          (restriction.allow === undefined || restriction.allow.includes(definition.name))
          && (restriction.deny === undefined || !restriction.deny.includes(definition.name))))
      }
      return defs.map(({ name, description, parameters }) => ({ name, description, parameters }))
    },
    get(name, agent) {
      const found = registry.schemas(agent).find((schema) => schema.name === name)
      return found === undefined ? undefined : globals.get(name)
    },
    restrict() { throw new Error('restrict requires scoped context') },
  }
  const agent = { id: agentId, ctx: {} }
  scoped.set(agentId, { restrictions: [], own: [] })
  agent.ctx.tools = {
    restrict(filter) {
      const restrictions = scoped.get(agentId).restrictions
      const entry = { allow: filter.allow, deny: filter.deny }
      restrictions.push(entry)
      emit('tools/change')
      return () => { const index = restrictions.indexOf(entry); if (index >= 0) restrictions.splice(index, 1) }
    },
  }
  for (let i = 0; i < size; i += 1) {
    registry.register({
      name: 'tool_' + i,
      description: i === 7 ? 'Query a database and return rows' : 'Generic tool number ' + i,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'string' }, render: () => [] },
      execute: async () => 'ok',
    })
  }
  registry.register({
    name: 'read',
    description: 'Read a file from disk',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: { type: 'string' }, render: () => [] },
    execute: async () => 'ok',
  })
  const services = { tools: registry, agents: { roots: () => [agent] } }
  const ctx = {
    get(name) { return services[name] },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => { listeners.set(event, (listeners.get(event) ?? []).filter((item) => item !== fn)) }
    },
  }
  return { agent, ctx, listeners, scoped, globals, registry, emit }
}

// ── ① applyExposure（full 路径）失败不抛、不释放旧 restriction、下一轮可恢复 ───────────
{
  const agentId = 'agent-full-1'
  const host = createHarness({ size: 30, agentId })
  const dispose = startToolGovernance(host.ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  await sleep(40)
  const runtime = dispose.runtime
  const state = runtime.agentStates.get(agentId)
  check('full fixture: governance running with attached state', runtime.status === 'running' && state !== undefined, runtime.status)

  const beforeDispose = state.restrictionDispose
  const beforeHidden = JSON.stringify(state.restrictionHidden)
  const beforeRestrictions = JSON.stringify(host.scoped.get(agentId).restrictions)
  check('full fixture: initial deny restriction installed', typeof beforeDispose === 'function' && Array.isArray(state.restrictionHidden) && state.restrictionHidden.length > 0)

  // 选型只在有任务 token 时才会取 capabilities 打分：先给状态一个非空任务文本。
  state.taskText = 'query the database'
  // 可控故障：选型会调用 runtime.capabilities.find(...)；让它抛错（#37 同类 TypeError）。
  const savedCapabilities = runtime.capabilities
  runtime.capabilities = { find() { throw new Error('capability descriptor exploded') } }

  let threw = null
  let returned
  try { returned = applyExposure(state) } catch (error) { threw = error }
  check('fail-open: applyExposure does not throw', threw === null, threw === null ? undefined : String(threw?.message ?? threw))
  check('fail-open: returns false on failure', returned === false, String(returned))
  check('fail-open: runtime.lastError keeps the original message', String(runtime.lastError).includes('capability descriptor exploded'), String(runtime.lastError))
  check('fail-open: old restriction handle retained (not released)', state.restrictionDispose === beforeDispose && JSON.stringify(state.restrictionHidden) === beforeHidden)
  check('fail-open: host-side deny is still installed', JSON.stringify(host.scoped.get(agentId).restrictions) === beforeRestrictions, JSON.stringify(host.scoped.get(agentId).restrictions)?.slice(0, 120))
  check('fail-open: applying flag not stuck', runtime.applying === false)

  // 故障未修复时，下一条用户消息（agent/pre-step）仍必须继续：next() 要被调用，不能抛。
  const preStep = host.listeners.get('agent/pre-step')[0]
  check('full fixture: pre-step listener registered', typeof preStep === 'function')
  let nextCalls = 0
  let rejected = null
  try {
    await preStep(
      { agent: host.agent, messages: [{ role: 'user', content: 'query the database' }] },
      async () => { nextCalls += 1; return { kind: 'continue' } },
    )
  } catch (error) { rejected = error }
  check('fail-open: next pre-step resolves while exposure still fails', rejected === null, rejected === null ? undefined : String(rejected?.message ?? rejected))
  check('fail-open: next() still runs, user message not blocked', nextCalls === 1, String(nextCalls))
  check('fail-open: failed pre-step did not release old restriction', state.restrictionDispose === beforeDispose && JSON.stringify(host.scoped.get(agentId).restrictions) === beforeRestrictions)

  // 恢复能力目录后，下一次 pre-step 正常重算，任务相关工具被暴露。
  runtime.capabilities = savedCapabilities
  let nextAfter = 0
  let rejectedAfter = null
  try {
    await preStep(
      { agent: host.agent, messages: [{ role: 'user', content: 'query the database now and return rows' }] },
      async () => { nextAfter += 1; return { kind: 'continue' } },
    )
  } catch (error) { rejectedAfter = error }
  check('recovery: next pre-step after fixing input resolves', rejectedAfter === null, rejectedAfter === null ? undefined : String(rejectedAfter?.message ?? rejectedAfter))
  check('recovery: next() runs again', nextAfter === 1, String(nextAfter))
  const visible = Array.isArray(state.visibleNames) ? state.visibleNames : []
  check('recovery: exposure applied a fresh working restriction', typeof state.restrictionDispose === 'function' && host.scoped.get(agentId).restrictions.length >= 1, JSON.stringify({ visible: visible.length, restrictions: host.scoped.get(agentId).restrictions.length }))
  check('recovery: task-matching tool is exposed again', visible.includes('tool_7'), visible.join(',').slice(0, 200))
  await sleep(30)
  dispose()
  await sleep(10)
}

// ── ② 换 restriction 窗口里抛错：清掉孤儿候选、按旧 deny 重建旧 restriction ────────────
{
  const agentId = 'agent-rebuild-1'
  const host = createHarness({ size: 30, agentId })
  const dispose = startToolGovernance(host.ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  await sleep(40)
  const runtime = dispose.runtime
  const state = runtime.agentStates.get(agentId)
  state.taskText = 'query the database'
  applyExposure(state)
  await sleep(10)
  const oldHidden = [...state.restrictionHidden].sort()
  check('rebuild fixture: restriction installed for first task', host.scoped.get(agentId).restrictions.length === 1, JSON.stringify(host.scoped.get(agentId).restrictions.map((entry) => entry.deny?.length)))

  // 让 hostBaseline 的迭代抛错：抛点落在旧 restriction 已被释放/清空、新句柄尚未登记的窗口里。
  class BadBaseline extends Set { *[Symbol.iterator]() { throw new Error('baseline iterator exploded') } }
  state.hostBaseline = new BadBaseline(['read'])
  state.taskText = 'query the database now and return rows'
  let threw = null
  let returned
  try { returned = applyExposure(state) } catch (error) { threw = error }
  check('rebuild: applyExposure does not throw', threw === null, threw === null ? undefined : String(threw?.message ?? threw))
  check('rebuild: returns false and records lastError', returned === false && String(runtime.lastError).includes('baseline iterator exploded'), JSON.stringify({ returned, lastError: runtime.lastError }))
  const after = host.scoped.get(agentId).restrictions
  check('rebuild: no orphan deny handle is leaked', after.length === 1, JSON.stringify(after.map((entry) => entry.deny?.length)))
  check('rebuild: previous hidden list is re-established', JSON.stringify([...(after[0]?.deny ?? [])].sort()) === JSON.stringify(oldHidden) && JSON.stringify([...(state.restrictionHidden ?? [])].sort()) === JSON.stringify(oldHidden), JSON.stringify({ deny: after[0]?.deny?.length, hidden: state.restrictionHidden?.length }))
  // 修好宿主对象后下一轮恢复。
  state.hostBaseline = new Set(['read'])
  let returned2 = null
  let threw2 = null
  try { returned2 = applyExposure(state) } catch (error) { threw2 = error }
  check('rebuild: next exposure after fixing the input succeeds', threw2 === null && returned2 === true, JSON.stringify({ returned2, threw2: String(threw2?.message ?? threw2) }))
  check('rebuild: state still owns a callable restriction handle', typeof state.restrictionDispose === 'function' && host.scoped.get(agentId).restrictions.length === 1)
  dispose()
  await sleep(10)
}

// ── ③ applyExposure（compat / legacy 路径）失败同样不抛、不阻断消息 ──────────────────
{
  const agentId = 'agent-legacy-1'
  const host = createHarness({ size: 30, agentId })
  const dispose = startToolGovernance(host.ctx, { legacyExistingAgents: true, catalogDebounceMs: 5 })
  await sleep(40)
  const runtime = dispose.runtime
  const state = runtime.agentStates.get(agentId)
  check('compat fixture: legacy state attached', state !== undefined && state.legacy === true, JSON.stringify({ legacy: state?.legacy }))
  check('compat fixture: legacy state holds no restriction', state.restrictionDispose === null && host.scoped.get(agentId).restrictions.length === 0)

  const savedHidden = runtime.config.hiddenTools
  runtime.config.hiddenTools = { [Symbol.iterator]() { throw new Error('hiddenTools iterator exploded') } }
  let threw = null
  let returned
  try { returned = applyExposure(state) } catch (error) { threw = error }
  check('compat fail-open: applyExposure does not throw', threw === null, threw === null ? undefined : String(threw?.message ?? threw))
  check('compat fail-open: returns false', returned === false, String(returned))
  check('compat fail-open: runtime.lastError records the message', String(runtime.lastError).includes('hiddenTools iterator exploded'), String(runtime.lastError))

  const preStep = host.listeners.get('agent/pre-step')[0]
  let nextCalls = 0
  let rejected = null
  try {
    await preStep(
      { agent: host.agent, messages: [{ role: 'user', content: 'query the database' }] },
      async () => { nextCalls += 1; return { kind: 'continue' } },
    )
  } catch (error) { rejected = error }
  check('compat fail-open: next pre-step resolves', rejected === null, rejected === null ? undefined : String(rejected?.message ?? rejected))
  check('compat fail-open: next() still runs', nextCalls === 1, String(nextCalls))
  check('compat fail-open: no restriction is fabricated on failure', state.restrictionDispose === null && host.scoped.get(agentId).restrictions.length === 0)

  runtime.config.hiddenTools = savedHidden
  let nextAfter = 0
  let rejectedAfter = null
  try {
    await preStep(
      { agent: host.agent, messages: [{ role: 'user', content: 'query the database now and return rows' }] },
      async () => { nextAfter += 1; return { kind: 'continue' } },
    )
  } catch (error) { rejectedAfter = error }
  check('compat recovery: next pre-step resolves after restoring config', rejectedAfter === null && nextAfter === 1, rejectedAfter === null ? undefined : String(rejectedAfter?.message ?? rejectedAfter))
  check('compat recovery: allowedNames recomputed from the working catalog', state.allowedNames instanceof Set && state.allowedNames.size > 0, String(state.allowedNames?.size))
  dispose()
  await sleep(10)
}

// ── ④ 中央入口 body 归一化：JSON null / 数组 / 原始值不再让 handler 解构炸 TypeError→500 ──
{
  // POST /plugin-console/toggle 直接 const { entryId, enabled } = body；null 在旧代码会 500。
  const httpCtx = { loader: { entries: () => [] } }
  const fakeReq = (method, pathname, rawBody) => ({
    method,
    url: pathname,
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:3080' },
    signal: { aborted: false, addEventListener: () => {} },
    [Symbol.asyncIterator]() {
      const chunks = rawBody === undefined ? [] : [Buffer.from(rawBody, 'utf8')]
      let index = 0
      return { next: async () => (index < chunks.length ? { value: chunks[index++], done: false } : { value: undefined, done: true }) }
    },
  })
  const call = async (rawBody) => {
    const res = { status: 0, body: null, writeHead(s) { this.status = s }, end(p) { this.body = p } }
    let error = null
    try { await handle(httpCtx, fakeReq('POST', '/plugin-console/toggle', rawBody), res) } catch (caught) { error = caught }
    let json = null
    try { json = res.body === null ? null : JSON.parse(res.body) } catch {}
    return { status: res.status, json, error }
  }

  for (const raw of ['null', '[]', '[1,2]', '"text"', '42', 'true', 'false']) {
    const r = await call(raw)
    check('body ' + raw + ': no TypeError, structured 400 (not 500)', r.error === null && r.status === 400 && r.json?.ok === false && typeof r.json?.error === 'string', JSON.stringify({ status: r.status, error: r.error?.message, json: r.json }))
  }
  // 合法对象 body 不受影响：通过 entryId 校验后走到条目查找（夹具 loader 无此条目 → 404）。
  const valid = await call(JSON.stringify({ entryId: 'valid_entry', enabled: true }))
  check('object body still reaches handler semantics (404 unknown entry, not 400)', valid.error === null && valid.status === 404 && String(valid.json?.error).includes('valid_entry'), JSON.stringify({ status: valid.status, json: valid.json }))
  // 缺字段 / 类型不对的对象照旧 400（归一化没有改变对象分支）。
  const badShape = await call(JSON.stringify({ entryId: 'valid_entry', enabled: 'yes' }))
  check('object body with bad enabled still gets 400', badShape.error === null && badShape.status === 400 && String(badShape.json?.error).includes('enabled'), JSON.stringify({ status: badShape.status, json: badShape.json }))

  try { rmSync(home, { recursive: true, force: true }) } catch {}
  console.log(failed === 0 ? '\nALL PASS' : '\n' + failed + ' FAILED')
  process.exit(failed === 0 ? 0 : 1)
}
