/**
 * [INPUT]: 临时配置目录 + 模拟 0.3.0 根注册表（无 schemas()/register(tool,{when})）。
 * [OUTPUT]: 治理在 0.3 API 上的启动、条件可见、deny 收窄与还原断言。
 * [POS]: 钉住 host-tools.js 的适配层，防止宿主 API 换代后治理静默停摆。
 * [PROTOCOL]: Update this header on change.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'dsh-tool-governance-03-'))
process.env.DSH_HOME = home

const {
  TOOL_GOVERN_ACTIVATE,
  TOOL_GOVERN_SEARCH,
  getToolGovernanceState,
  startToolGovernance,
  stopToolGovernance,
} = await import('../lib/server/agent/runtime.js')

let failed = 0
function check(label, condition, extra) {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}

function createHost03(size = 30) {
  const globals = new Map()
  const includes = []
  const listeners = new Map()
  const restrictions = new Map()
  const emit = (event, ...args) => { for (const fn of listeners.get(event) ?? []) fn(...args) }
  const admits = (agent, name) => (restrictions.get(agent?.id) ?? []).every((entry) =>
    (entry.allow === undefined || entry.allow.includes(name)) && (entry.deny === undefined || !entry.deny.includes(name)))
  const all = (scope) => {
    const defs = [...globals.values()].filter((definition) => scope === undefined || admits(scope, definition.name))
    for (const source of includes) {
      for (const definition of source.getAll(scope)) {
        if (scope === undefined || admits(scope, definition.name)) defs.push(definition)
      }
    }
    return defs
  }
  const registry = {
    register(definition) {
      if (globals.has(definition.name)) throw new Error(`duplicate ${definition.name}`)
      globals.set(definition.name, definition)
      emit('tools/change')
      return () => { globals.delete(definition.name); emit('tools/change') }
    },
    include(source) {
      includes.push(source)
      emit('tools/change')
      return () => {
        const index = includes.indexOf(source)
        if (index >= 0) includes.splice(index, 1)
        emit('tools/change')
      }
    },
    getAll(scope) {
      if (scope === undefined) return all(undefined)
      return all(scope)
    },
    names(scope) {
      const known = new Set(all(undefined).map((definition) => definition.name))
      return { restrictable: known, known }
    },
    get(name, scope) {
      return all(scope).find((definition) => definition.name === name)
    },
    // 0.3 的 ctx.tools 同时提供 restrict()；作用域调用走 agent.ctx.tools。
    restrict() {
      throw new Error('tools.restrict() requires a scoped context (agent.ctx)')
    },
  }
  const scopedTools = (agent) => ({
    restrict(filter) {
      const entry = {
        ...filter.allow === undefined ? {} : { allow: [...filter.allow] },
        ...filter.deny === undefined ? {} : { deny: [...filter.deny] },
      }
      const own = new Set((globals.keys()))
      const unknown = (filter.allow ?? []).filter((name) => !own.has(name))
      if (unknown.length > 0) {
        throw new Error(`tools.restrict() names unknown inherited tool${unknown.length > 1 ? 's' : ''} ${unknown.map((name) => JSON.stringify(name)).join(', ')}; known inherited tools: ${[...own].join(', ')}`)
      }
      const list = restrictions.get(agent.id) ?? []
      list.push(entry)
      restrictions.set(agent.id, list)
      emit('tools/change')
      return () => { const index = list.indexOf(entry); if (index >= 0) list.splice(index, 1) }
    },
  })
  const agent = { id: 'agent-full', ctx: {} }
  agent.ctx.tools = scopedTools(agent)
  restrictions.set(agent.id, [])
  for (let i = 0; i < size; i += 1) {
    registry.register({
      name: `tool_${i}`,
      description: `Generic tool number ${i}`,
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
  const services = { tools: registry, agents: { list: () => [agent] } }
  const ctx = {
    get(name) { return services[name] },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => listeners.set(event, (listeners.get(event) ?? []).filter((item) => item !== fn))
    },
  }
  return { registry, agent, ctx, globals, includes, emit, restrictions }
}

const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve)) }

// ① 0.3 API：没有 schemas()/when，治理仍必须真正启动。
{
  const host = createHost03()
  const dispose = startToolGovernance(host.ctx, { legacyExistingAgents: false })
  await settle()
  const state = getToolGovernanceState()
  check('0.3: runtime starts (no schemas gate)', state.status === 'running', state.status)
  check('0.3: catalog sees every tool', state.catalogCount >= 30, String(state.catalogCount))
  const names = host.registry.getAll(host.agent).map((definition) => definition.name)
  check('0.3: governance tools visible to a full agent', names.includes(TOOL_GOVERN_SEARCH) && names.includes(TOOL_GOVERN_ACTIVATE))
  check('0.3: included registry is unscoped-visible (catalog/conflict)', host.includes.length === 1 && host.includes[0].getAll(undefined).some((definition) => definition.name === TOOL_GOVERN_SEARCH))
  check('0.3: deny restriction actually narrows the surface', names.length < 33, String(names.length))
  check('0.3: host tool is never hidden by deny', names.includes('read'))
  host.emit('agent/pre-step', { agent: host.agent, messages: [{ role: 'user', content: 'query the database and return rows from tool_7' }] }, async () => ({ kind: 'continue' }))
  await settle()
  const afterTask = host.registry.getAll(host.agent).map((definition) => definition.name)
  check('0.3: a matching task exposes the relevant tool next step', afterTask.some((name) => /^tool_/.test(name)), afterTask.join(','))
  check('0.3: every tool name still resolves in the catalog', host.registry.getAll(undefined).length >= 33)
  dispose()
  await settle()
  check('0.3: stop removes the inclusion', host.includes.length === 0)
}

// ② 旧会话（compat）：治理工具不可见，也不做任何 restriction。
{
  const host = createHost03()
  const dispose = startToolGovernance(host.ctx, { legacyExistingAgents: true })
  await settle()
  const names = host.registry.getAll(host.agent).map((definition) => definition.name)
  check('0.3 compat: governance tools hidden from a legacy agent', !names.includes(TOOL_GOVERN_SEARCH))
  check('0.3 compat: legacy surface stays unrestricted', names.length === 31, String(names.length))
  dispose()
}

// ③ #35 追加：0.3 的 names(agent).known 是限制前全集，refreshAgent 的 viewKey 必须
// 先按 restrictionHidden 过滤再比，否则每个 tools/change 都会重跑 applyExposure。
{
  const host = createHost03(60)
  let restrictCalls = 0
  const originalRestrict = host.agent.ctx.tools.restrict
  host.agent.ctx.tools.restrict = (filter) => { restrictCalls += 1; return originalRestrict(filter) }
  const dispose = startToolGovernance(host.ctx, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await sleep(30)
  const eventsAfterStart = getToolGovernanceState().summary.totalEvents
  check('0.3 loop: first exposure writes one restriction', restrictCalls === 1, String(restrictCalls))
  for (let i = 0; i < 5; i += 1) host.emit('tools/change')
  await sleep(30)
  check('0.3 loop: unchanged tools/change does not re-run exposure', getToolGovernanceState().summary.totalEvents === eventsAfterStart && restrictCalls === 1, JSON.stringify({ events: getToolGovernanceState().summary.totalEvents, before: eventsAfterStart, restrictCalls }))
  host.emit('agent/inbox/inserted', { agent: host.agent, message: { role: 'user', content: 'query the database and return rows from tool_7' } })
  await sleep(30)
  const taskNames = host.registry.getAll(host.agent).map((definition) => definition.name)
  check('0.3 loop: a real task still changes the visible set', restrictCalls === 2 && taskNames.some((name) => /^tool_\d+$/.test(name)), JSON.stringify({ restrictCalls, taskNames }))
  const afterTaskEvents = getToolGovernanceState().summary.totalEvents
  for (let i = 0; i < 5; i += 1) host.emit('tools/change')
  await sleep(30)
  check('0.3 loop: post-task tools/change also settles without new exposure', getToolGovernanceState().summary.totalEvents === afterTaskEvents && restrictCalls === 2, JSON.stringify({ events: getToolGovernanceState().summary.totalEvents, before: afterTaskEvents, restrictCalls }))
  dispose()
  await sleep(10)
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)