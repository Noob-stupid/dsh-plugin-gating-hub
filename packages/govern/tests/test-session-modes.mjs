/**
 * [INPUT]: 临时 DSH_HOME + session-modes 纯函数。
 * [OUTPUT]: 同框架沿用 full、换框架回落 compat、容量上限的断言。
 * [POS]: 防止插件重载把打开着的 full 会话误判成 compat。
 * [PROTOCOL]: Update this header on change.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-session-modes-'))
const { readSessionModes, rememberSessionMode, rememberedLegacy } = await import('../lib/server/agent/session-modes.js')

let failed = 0
const check = (label, condition, extra) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}

rememberSessionMode('0.3.0-rc.1', 's-full', false)
rememberSessionMode('0.3.0-rc.1', 's-compat', true)
let record = readSessionModes()
check('same framework keeps a full session full', rememberedLegacy(record, '0.3.0-rc.1', 's-full') === false)
check('same framework keeps a compat session compat', rememberedLegacy(record, '0.3.0-rc.1', 's-compat') === true)
check('unknown session defaults to compat', rememberedLegacy(record, '0.3.0-rc.1', 's-new') === true)
check('framework change resets every session to compat', rememberedLegacy(record, '0.3.1-rc.1', 's-full') === true)
check('record stores the framework version', record.framework === '0.3.0-rc.1', String(record.framework))
rememberSessionMode('0.3.0-rc.1', 's-upgraded', false)
record = readSessionModes()
check('explicit upgrade is remembered', rememberedLegacy(record, '0.3.0-rc.1', 's-upgraded') === false)
rememberSessionMode('0.3.1-rc.1', 's-next', false)
record = readSessionModes()
check('new framework drops old session modes', record.framework === '0.3.1-rc.1' && Object.keys(record.sessions).length === 1, JSON.stringify(Object.keys(record.sessions)))


// ── 子 Agent 继承父会话 legacy 且不写 session-modes.json；根会话持久化不变 ──
{
  const { readFileSync, existsSync: has } = await import('node:fs')
  const childHome = mkdtempSync(join(tmpdir(), 'dsh-session-modes-child-'))
  process.env.DSH_HOME = childHome
  const { rememberSessionMode: rememberChild, rememberedSessionMode } = await import('../lib/server/agent/session-modes.js')
  const modeFilePath = join(childHome, 'plugin-console', 'session-modes.json')
  const beforeFile = has(modeFilePath) ? readFileSync(modeFilePath, 'utf8') : null
  rememberChild('0.3.0-rc.1', 'volatile-child-only', true, { persist: false })
  const afterMem = has(modeFilePath) ? readFileSync(modeFilePath, 'utf8') : null
  check('persist:false updates memory without touching session-modes.json',
    beforeFile === afterMem && rememberedSessionMode('0.3.0-rc.1', 'volatile-child-only') === true, String(afterMem))

  const { startToolGovernance, stopToolGovernance, setSessionGovernanceMode } = await import('../lib/server/agent/runtime.js')
  const listeners = new Map()
  const globals = new Map()
  const tools = {
    register(def) { globals.set(def.name, def); return () => globals.delete(def.name) },
    schemas(agent) { return [...globals.values()].map(({ name, description, parameters }) => ({ name, description, parameters })) },
    get(name) { return globals.get(name) },
    restrict() { return () => {} },
  }
  for (let i = 0; i < 20; i += 1) tools.register({ name: 'tool_' + i, description: 'tool ' + i, parameters: { type: 'object', properties: {} } })
  const rootAgent = { id: 'root-compat-session', session: { header: { id: 'root-compat-session' } }, ctx: { tools: { restrict: () => () => {} } } }
  const agentsService = { roots: () => [rootAgent], list: () => [rootAgent] }
  const ctx = {
    get(name) { return name === 'tools' ? tools : name === 'agents' ? agentsService : undefined },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => listeners.set(event, list.filter((item) => item !== fn))
    },
  }
  try {
    const dispose = startToolGovernance(ctx, { legacyExistingAgents: true, catalogDebounceMs: 5 })
    const runtime = dispose.runtime
    const rootState = runtime.agentStates.get(rootAgent.id)
    check('fresh root session starts in compat and is persisted', rootState?.legacy === true, String(rootState?.legacy))

    const child1 = { id: 'sub-agent-1', session: { header: { id: 'sub-agent-1', parentSession: rootAgent.id, origin: 'subagent' } }, ctx: { tools: { restrict: () => () => {} } } }
    const child2 = { id: 'sub-agent-2', session: { header: { id: 'sub-agent-2', parentSession: rootAgent.id, origin: 'subagent' } }, ctx: { tools: { restrict: () => () => {} } } }
    for (const fn of listeners.get('agent/created') ?? []) { fn({ agent: child1 }); fn({ agent: child2 }) }
    check('children of a compat root inherit compat', runtime.agentStates.get(child1.id)?.legacy === true && runtime.agentStates.get(child2.id)?.legacy === true)
    const onDisk = JSON.parse(readFileSync(join(childHome, 'plugin-console', 'session-modes.json'), 'utf8'))
    check('session-modes.json only records the root session, never child ids',
      Object.hasOwn(onDisk.sessions, rootAgent.id) && !Object.hasOwn(onDisk.sessions, child1.id) && !Object.hasOwn(onDisk.sessions, child2.id), JSON.stringify(Object.keys(onDisk.sessions)))

    const upgraded = setSessionGovernanceMode(rootAgent.id, 'full')
    check('root explicit upgrade to full still persists', upgraded.ok === true && JSON.parse(readFileSync(join(childHome, 'plugin-console', 'session-modes.json'), 'utf8')).sessions[rootAgent.id]?.mode === 'full')
    const child3 = { id: 'sub-agent-3', session: { header: { id: 'sub-agent-3', parentSession: rootAgent.id, origin: 'subagent' } }, ctx: { tools: { restrict: () => () => {} } } }
    for (const fn of listeners.get('agent/created') ?? []) fn({ agent: child3 })
    check('children inherit the parent live full state after upgrade without writing disk',
      runtime.agentStates.get(child3.id)?.legacy === false && !Object.hasOwn(JSON.parse(readFileSync(join(childHome, 'plugin-console', 'session-modes.json'), 'utf8')).sessions, child3.id))
    stopToolGovernance()
  } finally {
    stopToolGovernance()
    process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-session-modes-clean-'))
  }
}
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
