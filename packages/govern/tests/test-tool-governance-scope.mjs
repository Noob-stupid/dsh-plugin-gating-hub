import { strict as assert } from 'node:assert'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// 真实宿主作用域拓扑回归：官方核心工具注册在 preset 作用域，
// 第三方插件工具注册在全局作用域。治理只能 deny 全局 catalog 里的工具，
// 因此官方工具在结构上不可能被裁掉——这是两次 live 事故的防回归用例。

const candidates = [
  process.env.DSH_HOST_PACKAGE_JSON,
  'D:/dsh/_npx-repair/official-asar/dsh/package.json',
  'D:/dsh/deepseek-harness/package.json',
].filter((value) => typeof value === 'string' && value !== '')
const hostPackage = candidates.find((file) => existsSync(file))
if (hostPackage === undefined) {
  console.log('SKIP tool-governance scope test — set DSH_HOST_PACKAGE_JSON to a DSH host package.json')
  process.exit(0)
}

const requireHost = createRequire(hostPackage)
const loadHost = async (name) => import(pathToFileURL(requireHost.resolve(name)).href)
const { Context } = await loadHost('@deepseek-ai/cordis')
const { default: SystemPrompt } = await loadHost('@deepseek-ai/dsh-system-prompt')
const { default: ToolRuntime } = await loadHost('@deepseek-ai/dsh-tools')
const { createScope } = await loadHost('@deepseek-ai/dsh-scope')

const home = mkdtempSync(join(tmpdir(), 'dsh-tool-governance-scope-'))
process.env.DSH_HOME = home

const {
  TOOL_GOVERN_ACTIVATE,
  TOOL_GOVERN_SEARCH,
  getToolGovernanceState,
  startToolGovernance,
  stopToolGovernance,
  updateToolGovernanceConfig,
} = await import('../lib/server/agent/runtime.js')

const HOST_TOOLS = [
  'read', 'write', 'edit', 'glob', 'grep', 'pwsh', 'bash', 'web_search', 'web_fetch',
  'todo_write', 'present', 'skill', 'job_output', 'job_list', 'job_kill', 'ask_user_question',
  'list_agents', 'send_message', 'interrupt_agent', 'subagent', 'subagent_fork',
  'schedule_create', 'schedule_list', 'schedule_view', 'schedule_edit',
  'get_goal', 'create_goal', 'update_goal', 'exit_plan_mode', 'read_image',
]

function definition(name, description) {
  return {
    name,
    description,
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: { schema: { type: 'string' }, render: () => [{ type: 'text', text: 'ok' }] },
    execute: async () => 'ok',
  }
}

const ctx = new Context()
let preset = null
let agent = null
let agentScope = null
let dispose = null
try {
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  if (typeof ctx.tools.setExecutor === 'function') {
    const native = await loadHost('@deepseek-ai/dsh-tool-executor-native')
    native.apply.inject = native.inject
    await ctx.plugin(native.apply)
  }
  // 全局层：模拟第三方功能插件（40 个）。
  for (let i = 0; i < 40; i += 1) ctx.tools.register(definition(`plugin_tool_${i}`, `Third-party plugin tool ${i}`))
  // preset 层：模拟官方核心工具（30 个）。
  const presetKey = { id: 'preset-main' }
  preset = createScope(ctx, presetKey)
  preset.ctx.plugin({
    name: 'preset-host-tools',
    inject: ['tools'],
    apply(scopeCtx) {
      for (const name of HOST_TOOLS) scopeCtx.tools.register(definition(name, `Official host tool ${name}`))
    },
  })

  agent = { id: 'scope-agent' }
  agentScope = createScope(ctx, agent, { parent: presetKey })
  agent.ctx = agentScope.ctx

  const knownAgents = [agent]
  const wrapper = {
    get(name) {
      if (name === 'tools') return ctx.get('tools')
      if (name === 'agents') return { roots: () => knownAgents, list: () => knownAgents }
      return undefined
    },
    on: (...args) => ctx.on(...args),
  }

  const visibleNames = () => ctx.tools.schemas(agent).map((schema) => schema.name)
  const globalNames = () => ctx.tools.schemas().map((schema) => schema.name)
  const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 20)) }

  updateToolGovernanceConfig({ get: () => undefined, on: () => () => {} }, { pinnedTools: ['plugin_tool_3'] })
  dispose = startToolGovernance(wrapper, { legacyExistingAgents: false, catalogDebounceMs: 5 })
  await settle()

  const state = getToolGovernanceState()
  assert.equal(state.status, 'running')
  assert.equal(state.catalogCount, 43, `global catalog should only see plugin tools + governance tools, got ${state.catalogCount}`)
  assert.ok(globalNames().every((name) => !HOST_TOOLS.includes(name)), 'host tools must live outside the global catalog')

  const after = visibleNames()
  for (const name of HOST_TOOLS) assert.ok(after.includes(name), `official host tool "${name}" must stay visible`)
  assert.ok(after.includes(TOOL_GOVERN_SEARCH) && after.includes(TOOL_GOVERN_ACTIVATE))
  const visiblePlugins = after.filter((name) => name.startsWith('plugin_tool_'))
  assert.ok(visiblePlugins.length <= 12, `plugin tools should be capped, got ${visiblePlugins.length}`)
  assert.ok(visiblePlugins.length >= 1, 'at least one plugin tool should stay visible')

  // 显式 hidden 官方工具也不能真的隐藏它（治理只作用于第三方工具）。
  updateToolGovernanceConfig(wrapper, { hiddenTools: ['pwsh', 'read'] })
  await settle()
  const hiddenAttempt = visibleNames()
  assert.ok(hiddenAttempt.includes('pwsh') && hiddenAttempt.includes('read'), 'hiddenTools must not remove official host tools')

  // 关闭治理：官方工具与第三方工具全部回来。
  updateToolGovernanceConfig(wrapper, { enabled: false, hiddenTools: [] })
  await settle()
  const disabled = visibleNames()
  for (const name of HOST_TOOLS) assert.ok(disabled.includes(name), `host tool "${name}" must stay visible after disabling governance`)
  assert.equal(disabled.filter((name) => name.startsWith('plugin_tool_')).length, 40, 'disabling governance restores every plugin tool')

  // 再开启：官方工具仍然一个都不少（allow-list 事故的回归点）。
  updateToolGovernanceConfig(wrapper, { enabled: true })
  await settle()
  const reenabled = visibleNames()
  for (const name of HOST_TOOLS) assert.ok(reenabled.includes(name), `host tool "${name}" must survive re-enable`)

  dispose()
  dispose = null
  const restored = visibleNames()
  for (const name of HOST_TOOLS) assert.ok(restored.includes(name), `host tool "${name}" must survive unload`)
  assert.equal(restored.filter((name) => name.startsWith('plugin_tool_')).length, 40, 'unload restores every plugin tool')

  // 兼容模式：agent 在治理启动**之前**就存在 ⇒ legacy，不调 restrict，只做调用治理。
  dispose = startToolGovernance(wrapper, { catalogDebounceMs: 5 })
  await settle()
  const compat = getToolGovernanceState()
  assert.equal(compat.mode, 'compat', `compat mode expected, got ${compat.mode}`)
  const compatVisible = visibleNames()
  for (const name of HOST_TOOLS) assert.ok(compatVisible.includes(name), `host tool "${name}" must stay visible in compat`)
  assert.equal(compatVisible.filter((name) => name.startsWith('plugin_tool_')).length, 40, 'compat mode must not hide plugin tools')
  assert.equal(compat.agents[0]?.legacySession, true, 'compat agent must be marked legacy')

  // 子智能体补挂：新 agent 不走 agent/created，只在 agents 服务里出现；
  // 下一次工具面刷新必须把它收进治理（reconcileAgents）。
  const childAgent = { id: 'scope-child-agent' }
  const childScope = createScope(ctx, childAgent, { parent: presetKey })
  childAgent.ctx = childScope.ctx
  knownAgents.push(childAgent)
  ctx.emit('tools/change')
  await settle()
  const reconciled = getToolGovernanceState()
  const childState = reconciled.agents.find((entry) => entry.id === 'scope-child-agent')
  assert.ok(childState !== undefined, 'agents discovered through the agents service must be attached')
  assert.equal(childState.mode, 'full', 'reconciled agent must be governed in full mode')
  await childScope.dispose()

  // 子 Agent 首次 pre-step 时不在服务列表，尚未执行任何工具。
  const early = { id: 'before-first-tool' }
  const earlyScope = createScope(ctx, early, { parent: presetKey })
  early.ctx = earlyScope.ctx
  let continued = 0
  ctx.emit('agent/pre-step', { agent: early, messages: [{ role: 'user', content: 'plugin_tool_18' }] }, async () => { continued++ })
  await settle()
  const beforeTool = getToolGovernanceState(early.id)
  assert.equal(continued, 1)
  assert.equal(beforeTool.agents.find((row) => row.selected)?.mode, 'full')
  const visibleChild = ctx.tools.schemas(early).map((tool) => tool.name)
  assert.ok(visibleChild.includes('plugin_tool_18'))
  assert.ok(visibleChild.filter((n) => n.startsWith('plugin_tool_')).length <= 12)
  assert.ok(HOST_TOOLS.every((n) => visibleChild.includes(n)))
  assert.equal(visibleNames().filter((n) => n.startsWith('plugin_tool_')).length, 40)
  ctx.emit('agent/disposed', { agent: early })
  await settle()
  assert.ok(!getToolGovernanceState().agents.some((row) => row.id === early.id))
  await earlyScope.dispose()
  console.log('PASS first-step child isolation, host preservation and disposal')

  // 子智能体更强的信号：它开始调用工具时，按本次执行的 agent 直接补挂。
  const execAgent = { id: 'scope-exec-agent' }
  const execScope = createScope(ctx, execAgent, { parent: presetKey })
  execAgent.ctx = execScope.ctx
  ctx.emit('tools/execute', { name: 'read', callId: 'x1:ptc:1', agent: execAgent }, async () => 'ok')
  await settle()
  const execState = getToolGovernanceState().agents.find((entry) => entry.id === 'scope-exec-agent')
  assert.ok(execState !== undefined, 'an agent that executes a tool must be attached even if the agents service does not list it')
  assert.equal(execState.mode, 'full', 'execution-discovered agent must be governed in full mode')
  await execScope.dispose()

  dispose()
  dispose = null
  console.log('PASS scoped host topology: 30 preset-scope host tools survive deny-only governance, 40 global plugin tools are capped/restored')
  console.log('PASS compat mode: legacy agent keeps the full tool surface and is reported as compat')
} finally {
  if (typeof dispose === 'function') dispose()
  stopToolGovernance()
  if (agentScope !== null) await agentScope.dispose()
  if (preset !== null) await preset.dispose()
  rmSync(home, { recursive: true, force: true })
}