import { governanceToolVisibleTo, listScopedSchemas } from './host-tools.js'
import { schemaKey } from './catalog-refresh.js'
import { schemaBytes } from './catalog.js'
import { selectActiveTools } from './policy.js'
import { effectiveCapabilityOptions } from './rollout.js'

// 工具治理的“暴露面”层。
//
// 设计要点（2026-12-02 修订）：
// 1. 只用 deny（黑名单）收窄可见工具，绝不使用 allow（白名单）。
//    原因：DSH 的官方核心工具（read/write/edit/pwsh/glob/grep/todo_write…）
//    注册在 preset/agent 作用域，而插件能读到的 `tools.schemas()` 只是全局视图。
//    allow 白名单一旦漏掉这些名字，它们会被整体裁掉——这是两次 live 事故的根因。
//    deny 只能移除“被点名”的工具，且只点名全局 catalog 里的工具，因此官方工具
//    在结构上不可能被裁。
// 2. 可治理集合（governable）只取全局 catalog 中非 host、非治理自身的工具；
//    host 判据 = 内置官方名单 ∪ protectedTools ∪ baselineTools ∪ pinnedTools。
// 3. 应用后做一次不变量校验：attach 时看到的 host 工具必须仍然可见，
//    否则回滚本次 restriction 并标记 bypassed。
// 4. 兼容模式（旧会话）不调 restrict，只登记 allowed 供 pre-execute 做调用治理。

function agentIdOf(agent) {
  return typeof agent?.id === 'string' ? agent.id : null
}

const HOST_TOOL_NAMES = new Set([
  'read', 'write', 'edit', 'str_replace_editor', 'glob', 'grep', 'bash', 'pwsh',
  'web_search', 'web_fetch', 'read_image', 'working_directory', 'present', 'skill',
  'job_output', 'job_list', 'job_kill', 'ask_user_question', 'todo_write',
  'get_goal', 'create_goal', 'update_goal', 'workflow', 'list_agents',
  'send_message', 'interrupt_agent', 'exit_plan_mode', 'list_subagent_models',
  'subagent', 'subagent_fork', 'schedule_create', 'schedule_list', 'schedule_view',
  'schedule_edit', 'plugin_manager', 'list_mcp_resources',
  'list_mcp_resource_templates', 'read_mcp_resource', 'run_code',
  'workspace_dependencies', 'terminal', 'ralph', 'spec_write', 'spec_read',
])

// applyFullExposure 换 restriction 的同步窗口里暂存候选句柄（Symbol 键，不参与序列化）。
const PENDING_EXPOSURE_RESTRICTION = Symbol('exposurePendingRestriction')

function isHostTool(runtime, name) {
  if (HOST_TOOL_NAMES.has(name)) return true
  return runtime.config?.baselineTools?.includes(name) === true
    || runtime.config?.protectedTools?.includes(name) === true
    || runtime.config?.pinnedTools?.includes(name) === true
}

function isGovernanceTool(runtime, name) {
  if (typeof name !== 'string' || name === '') return false
  if (runtime.governanceToolNames?.has(name) === true) return true
  return runtime.compositeDefinitions?.has(name) === true
}

// 0.3 根注册表下不能再用 get()/schemas() 读“限制后的可见面”（PTC 根只认 run_code），
// 因此可见面 = 该 Agent 能命名的工具 − 本轮我们自己 deny 的名字。
function visibleNamesOf(runtime, state) {
  try {
    const hidden = new Set(state.restrictionHidden ?? [])
    return listScopedSchemas(runtime.tools, state.agent, runtime)
      .map((schema) => schema.name)
      .filter((name) => !hidden.has(name))
  } catch (error) {
    runtime.lastError = String(error?.message ?? error)
    return []
  }
}

// 只对“当前作用域里可命名的全局工具”做 deny。未知名字（例如宿主后来才裁掉的
// 工具）会被剔除，宁可少隐藏一个，也不让 restrict() 抛错导致整轮暴露面失效。
function restrictHiddenTools(state, hidden) {
  let next = [...hidden]
  // 0.3.0 起 restrict() 只接受 Agent 作用域；拿不到 scoped ctx 时宁可不收窄，也不抛错。
  if (state.scopedTools === null || state.scopedTools === undefined) return null
  if (state.scopedTools === state.runtime?.tools) return null
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (next.length === 0) return null
    try {
      return { dispose: state.scopedTools.restrict({ deny: next }), hidden: next }
    } catch (error) {
      const message = String(error?.message ?? error)
      // 0.3.0 把措辞改成 "unknown inherited tool"；两代都认，避免一次改名就整轮失效。
      if (!/names unknown (global|inherited) tool/u.test(message)) throw error
      const unknownPart = message.split(/; known (?:global|inherited) tools:/u)[0]
      const unknown = new Set([...unknownPart.matchAll(/"([^"]+)"/gu)].map((match) => match[1]))
      if (unknown.size === 0) throw error
      const filtered = next.filter((name) => !unknown.has(name))
      if (filtered.length === next.length) throw error
      next = filtered
    }
  }
  return null
}

function releaseRestriction(state) {
  const previous = state.restrictionDispose
  state.restrictionDispose = null
  state.restrictionHidden = null
  if (typeof previous === 'function') {
    try { previous() } catch {}
  }
}

function compatAllowedNames(runtime, state) {
  const hidden = new Set(runtime.config.hiddenTools ?? [])
  const allowed = new Set()
  for (const name of state.available.keys()) {
    if (hidden.has(name) || isGovernanceTool(runtime, name)) continue
    allowed.add(name)
  }
  return allowed
}

// 兼容模式下 allowed 与 full 共用同一份隐藏名单/治理工具判据；allow 时返回 null，
// 让后续监听器（组合工具审批、auto-plan、宿主审批流水线）继续按原规则决定。
function governancePreExecuteDecision(runtime, exec) {
  if (runtime.config.enabled !== true) return null
  const state = runtime.agentStates.get(agentIdOf(exec?.agent))
  if (state === undefined) return null
  const name = exec?.name
  if (typeof name !== 'string' || name === '') return null
  // 旧会话只观测，不做任何拦截：run_code / 核心 / 第三方一律放行。
  // （2026-12-03 事故：compat 白名单把 run_code 挡掉，治理自己把 Agent 锁死。）
  if (state.legacy === true) return null
  // PTC 入口是 Agent 的“手”，任何模式下都不允许被治理策略拦掉。
  if (name === 'run_code') return null
  // 显式隐藏只作用于可治理工具；把 host 工具写进 hiddenTools 也不会真的拦掉它。
  if ((runtime.config.hiddenTools ?? []).includes(name) && !isHostTool(runtime, name)) {
    return { kind: 'deny', reason: `Tool "${name}" is hidden by tool governance policy.` }
  }
  return null
}

function applyCompatExposure(runtime, state) {
  releaseRestriction(state)
  state.allowedNames = compatAllowedNames(runtime, state)
  state.activeNames = [...state.allowedNames]
  state.visibleNames = visibleNamesOf(runtime, state).filter((name) => !isGovernanceTool(runtime, name))
  state.bypassed = false
  state.capEnforced = true
  state.scopeOwnedCount = 0
  return true
}

function applyDisabledExposure(runtime, state) {
  releaseRestriction(state)
  state.allowedNames = null
  state.activeNames = [...state.available.keys()].filter((name) => !isGovernanceTool(runtime, name))
  state.visibleNames = visibleNamesOf(runtime, state).filter((name) => !isGovernanceTool(runtime, name))
  state.bypassed = false
  state.capEnforced = true
  state.scopeOwnedCount = 0
  return true
}

// 可治理集合：只从全局 catalog 取，且必须是 host/治理自身以外的工具。
// 全局 catalog 是 restrict() 唯一能命名的范围，因此这个集合天然不会包含
// preset 作用域里的官方核心工具。
function governableCatalog(runtime) {
  const governable = new Map()
  for (const [name, item] of runtime.catalog ?? []) {
    if (isHostTool(runtime, name)) continue
    if (isGovernanceTool(runtime, name)) continue
    governable.set(name, item)
  }
  return governable
}

function stickyConfigKey(runtime) {
  const c = runtime.config ?? {}
  return JSON.stringify([
    c.maxActiveTools,
    c.hiddenTools ?? [],
    c.pinnedTools ?? [],
    c.sharedTools ?? [],
    c.capabilityGroups ?? [],
    c.capabilitySemantics ?? {},
  ])
}

function applyFullExposure(runtime, state) {
  const governable = governableCatalog(runtime)
  const governanceTools = [...(runtime.governanceToolNames ?? [])]
  // 工具很少时不值得走 search/activation 的额外往返，直接全量可见。
  const minCatalog = Number(runtime.config.minCatalogTools) || 10
  if (governable.size < minCatalog && (runtime.config.hiddenTools?.length ?? 0) === 0) {
    releaseRestriction(state)
    state.allowedNames = null
    state.bypassed = true
    state.activeNames = [...state.available.keys()].filter((name) => !isGovernanceTool(runtime, name))
    state.visibleNames = visibleNamesOf(runtime, state).filter((name) => !isGovernanceTool(runtime, name))
    state.capEnforced = true
    state.scopeOwnedCount = 0
    runtime.telemetry.record({
      kind: 'exposure',
      agentId: agentIdOf(state.agent),
      activeCount: state.visibleNames.length,
      schemaBytes: listScopedSchemas(runtime.tools, state.agent, runtime).reduce((sum, schema) => sum + schemaBytes(schema.parameters), 0),
    })
    return true
  }
  // 选择池 = 可治理工具 + 组合工具：组合工具有依赖，必须参与选择，
  // 依赖才会被一起放出来（否则 pinned 组合会因为依赖被隐藏而必然失败）。
  const selectionPool = new Map(governable)
  for (const name of runtime.compositeDefinitions?.keys() ?? []) {
    if (selectionPool.has(name)) continue
    const item = runtime.catalog?.get(name)
    if (item !== undefined) selectionPool.set(name, item)
  }
  // #36：长会话下每一步重算可见工具集，会让宿主追加 tool-addition/removal，
  // 把整段 prompt cache 作废。默认启用"粘住选择"：首次按任务选出后，只在
  // 显式 activate / 配置变化 / 重新选择时重算；任务措辞与 recent 变化不再改动可见集。
  const stickyEnabled = runtime.config.capabilitySemantics?.stickySelection !== false && process.env.PLUGIN_CONSOLE_STICKY_SELECTION !== '0'
  const activationKey = [...(state.activated ?? [])].sort().join('\u0000')
  const configKey = stickyConfigKey(runtime)
  const canStick = stickyEnabled && Array.isArray(state.stickyNames) && state.stickyNames.length > 0
    && state.stickyActivationKey === activationKey && state.stickyConfigKey === configKey
  let selected
  if (canStick) {
    selected = state.stickyNames.filter((name) => selectionPool.has(name) || governanceTools.includes(name))
    for (const name of governanceTools) if (!selected.includes(name)) selected.push(name)
  } else {
    selected = selectActiveTools({
      available: selectionPool,
      governanceTools,
      baselineTools: [],
      protectedTools: [],
      sharedTools: (runtime.sharedPool ?? []).map((item) => item.name),
      pinnedTools: runtime.config.pinnedTools,
      hiddenTools: runtime.config.hiddenTools,
      recentTools: state.recent,
      activatedTools: state.activated,
      composites: runtime.config.composites,
      capabilities: runtime.capabilities,
      capabilityGroups: runtime.capabilityGroups,
      capabilityOptions: effectiveCapabilityOptions(runtime.config.capabilitySemantics, state.semanticsEnabled, runtime.rolloutDisabled),
      toolStats: runtime.toolStats,
      maxActiveTools: runtime.config.maxActiveTools,
      taskText: state.taskText,
    })
    if (stickyEnabled && (state.taskText !== '' || activationKey !== '')) {
      state.stickyNames = [...selected]
      state.stickyActivationKey = activationKey
      state.stickyConfigKey = configKey
    } else {
      state.stickyNames = null
    }
  }
  const selectedSet = new Set(selected)
  const hidden = new Set()
  for (const name of governable.keys()) if (!selectedSet.has(name)) hidden.add(name)
  for (const name of runtime.config.hiddenTools ?? []) if (governable.has(name)) hidden.add(name)
  // 组合工具的依赖若被隐藏，组合本身也必须隐藏；否则模型会看到并调用一个注定失败的组合。
  const compositeDependencies = (name, seen = new Set()) => {
    const out = []
    for (const step of runtime.compositeDefinitions?.get(name)?.steps ?? []) {
      const tool = step?.tool
      if (typeof tool !== 'string') continue
      out.push(tool)
      if (runtime.compositeDefinitions?.has(tool) === true && !seen.has(tool)) {
        seen.add(tool)
        out.push(...compositeDependencies(tool, seen))
      }
    }
    return out
  }
  let expanded = true
  while (expanded) {
    expanded = false
    for (const name of runtime.compositeDefinitions?.keys() ?? []) {
      if (hidden.has(name)) continue
      if (compositeDependencies(name).some((dependency) => hidden.has(dependency))) {
        hidden.add(name)
        expanded = true
      }
    }
  }

  // 作用域内增删工具时，deny 未变且仍生效，复用现有句柄，不再触发宿主重注册。
  const reuse = state.restrictionDispose && state.restrictionHidden?.length === hidden.size
    && state.restrictionHidden.every((name) => hidden.has(name))
    && !visibleNamesOf(runtime, state).some((name) => hidden.has(name))
  let nextRestriction = null
  const previousHidden = state.restrictionHidden
  runtime.applying = true
  try {
    nextRestriction = reuse
      ? { dispose: state.restrictionDispose, hidden: state.restrictionHidden }
      : restrictHiddenTools(state, [...hidden])
  } catch (error) {
    const message = String(error?.message ?? error)
    runtime.lastError = message
    runtime.applying = false
    // ctx 已销毁的 agent（子智能体退出后仍被遍历到）无法建 restriction：直接摘掉状态，避免每轮重复报错。
    if (message.includes('inactive context')) runtime.agentStates.delete(agentIdOf(state.agent))
    return false
  }
  // 记录候选句柄：若接下来在「撤旧 → 登记新」的窗口里抛错，applyExposure 的失败边界
  // 会先撤掉未登记的候选（避免留下孤儿 deny），再按旧 hidden 重建上一轮 restriction。
  state[PENDING_EXPOSURE_RESTRICTION] = nextRestriction
  // 先撤掉上一轮 restriction 再读可见集：否则读到的是旧 deny 的结果，
  // 新放出来的工具会被误判成“本应可见却缺失”。
  if (!reuse) { try { state.restrictionDispose?.() } catch {} }
  state.restrictionDispose = null
  state.restrictionHidden = null
  // 不再回读宿主：0.3 的 PTC 根读不到程序绑定，回读只会得到 [run_code]。
  // 可见面 = 作用域可命名集合 − 本轮 deny（宿主自身的限制已在 known 里体现）。
  // 没有 scoped ctx 时 restrict 不会真的生效：如实回退为未收窄，不谎报可见面。
  const narrowed = hidden.size === 0 || nextRestriction !== null
  let visibleSchemas = null
  try {
    visibleSchemas = listScopedSchemas(runtime.tools, state.agent, runtime)
      .filter((schema) => (narrowed ? !hidden.has(schema.name) : true))
  } catch (error) {
    runtime.lastError = String(error?.message ?? error)
  }
  runtime.applying = false
  const visibleSet = new Set((visibleSchemas ?? []).map((schema) => schema.name))
  // 不变量：attach 时看到的 host 工具一个都不能少。deny 语义下这不该发生；
  // 一旦发生（宿主语义变化/名字冲突），宁可回退本次收窄也不能把官方工具弄丢。
  const lostHostTools = state.hostBaseline instanceof Set
    ? [...state.hostBaseline].filter((name) => !visibleSet.has(name))
    : []
  if (visibleSchemas === null || lostHostTools.length > 0) {
    try { nextRestriction?.dispose() } catch {}
    // 回滚到上一份 deny，避免“失败反而放得更开”。
    let restored = null
    if (previousHidden !== null && previousHidden !== undefined && previousHidden.length > 0) {
      try { restored = restrictHiddenTools(state, previousHidden) } catch { restored = null }
    }
    state.bypassed = true
    state.capEnforced = false
    state.restrictionDispose = restored === null ? null : restored.dispose
    state.restrictionHidden = restored === null ? null : restored.hidden
    if (lostHostTools.length > 0) runtime.lastError = `Tool governance aborted: host tools would be hidden (${lostHostTools.join(', ')})`
    state[PENDING_EXPOSURE_RESTRICTION] = null
    return false
  }
  state.restrictionDispose = nextRestriction === null ? null : nextRestriction.dispose
  state.restrictionHidden = nextRestriction === null ? null : nextRestriction.hidden
  state.allowedNames = null
  // #36 可观测性：记录本会话可见工具集真正发生变化的次数（首次建立不算）。
  const previousVisible = Array.isArray(state.visibleNames) && state.visibleNames.length > 0
    ? [...state.visibleNames].sort().join('|')
    : null
  const nextVisible = [...visibleSet].sort().join('|')
  if (previousVisible !== null && previousVisible !== nextVisible) {
    state.exposureChanges = (state.exposureChanges ?? 0) + 1
    state.lastExposureChangeAt = Date.now()
  } else if (state.exposureChanges === undefined) {
    state.exposureChanges = 0
  }
  state.activeNames = [...visibleSet].filter((name) => !isGovernanceTool(runtime, name))
  state.visibleNames = [...visibleSet]
  state.viewKey = schemaKey(visibleSchemas)
  state.bypassed = !narrowed
  state.scopeOwnedCount = 0
  const limit = Math.max(governanceTools.length, Number(runtime.config.maxActiveTools) || 12)
  const governableVisible = [...visibleSet].filter((name) => governable.has(name) || isGovernanceTool(runtime, name))
  // scope-owned 工具（注册在 agent 自己作用域里的工具）不受 restrict 约束，
  // 它们是“治理管不到”的可见面，必须如实报出来，并视为 cap 无法完全保证。
  const scopeOwned = [...visibleSet].filter((name) => !runtime.catalog?.has(name) && !isHostTool(runtime, name) && !isGovernanceTool(runtime, name))
  state.scopeOwnedCount = scopeOwned.length
  state.capEnforced = narrowed && governableVisible.length <= limit && scopeOwned.length === 0
  if (!state.capEnforced) {
    runtime.lastError = `Active tool cap cannot be enforced for agent ${agentIdOf(state.agent)}: ${governableVisible.length} governed tool(s) remain visible (limit ${limit}), ${scopeOwned.length} scope-owned tool(s) are outside governance.`
  }
  runtime.telemetry.record({
    kind: 'exposure',
    agentId: agentIdOf(state.agent),
    activeCount: visibleSchemas.length,
    schemaBytes: visibleSchemas.reduce((sum, schema) => sum + schemaBytes(schema.parameters), 0),
  })
  state[PENDING_EXPOSURE_RESTRICTION] = null
  return true
}

// 失败边界：清掉“已创建但未登记到 state”的候选 restriction 句柄，避免它作为孤儿 deny 留在宿主。
// 若该句柄已登记为 state.restrictionDispose（错误发生在提交之后），它是当前生效状态，不动。
function cleanupPendingExposureRestriction(state) {
  if (state === null || typeof state !== 'object') return
  const pending = state[PENDING_EXPOSURE_RESTRICTION] ?? null
  state[PENDING_EXPOSURE_RESTRICTION] = null
  if (pending === null || pending.dispose === state.restrictionDispose) return
  try { pending.dispose() } catch {}
}
// 安全边界：applyExposure 被 agent/pre-step、agent/inbox/inserted、tools/result 等
// 热路径直接调用，任何从这里冒出去的异常都会阻断用户消息（#37 就是选型段 TypeError）。
// 失败时记录 lastError 并返回 false，绝不 rethrow；上一轮仍生效的 restriction 保持不动，
// 不调用 releaseRestriction —— 一次失败不能变成“放开全部工具”的理由。
function applyExposure(state) {
  const runtime = state?.runtime
  const previousDispose = state?.restrictionDispose ?? null
  const previousHidden = Array.isArray(state?.restrictionHidden) ? [...state.restrictionHidden] : null
  try {
    state.viewKey = null
    if (runtime.status !== 'running' && runtime.status !== 'disabled') return false
    if (state.scopedTools === null || state.scopedTools === undefined) return false
    if (runtime.config.enabled !== true) return applyDisabledExposure(runtime, state)
    if (state.legacy === true) return applyCompatExposure(runtime, state)
    return applyFullExposure(runtime, state)
  } catch (error) {
    if (runtime !== null && runtime !== undefined) {
      runtime.applying = false
      runtime.lastError = String(error?.message ?? error)
      cleanupPendingExposureRestriction(state)
      recoverRestrictionAfterExposureError(runtime, state, previousDispose, previousHidden)
    }
    return false
  }
}

// applyFullExposure 换 restriction 的窗口里如果抛错，旧句柄可能已被释放、新句柄还没登记。
// 此时按旧 hidden 名单重建一份 deny（不是 releaseRestriction，也不复用已释放的句柄）；
// 重建不了就如实标成 bypassed，后续 pre-step 会从头重试。
function recoverRestrictionAfterExposureError(runtime, state, previousDispose, previousHidden) {
  if (state === null || typeof state !== 'object') return
  // 旧句柄仍在、或新句柄已登记：状态还是完整的，保留现状即可。
  if (previousDispose === null || state.restrictionDispose === previousDispose) return
  if (state.restrictionDispose !== null && state.restrictionDispose !== undefined) return
  // legacy/compat 模式本就不该有 restriction；disabled 时已释放也不重建。
  if (runtime?.config?.enabled === true && state.legacy !== true && Array.isArray(previousHidden) && previousHidden.length > 0) {
    try {
      const restored = restrictHiddenTools(state, previousHidden)
      if (restored !== null) {
        state.restrictionDispose = restored.dispose
        state.restrictionHidden = restored.hidden
        return
      }
    } catch {}
  }
  state.restrictionDispose = null
  state.restrictionHidden = null
  state.bypassed = true
  state.capEnforced = false
}

function disableGovernanceRuntime(runtime, config) {
  runtime.config = config
  runtime.status = 'disabled'
  for (const state of runtime.agentStates.values()) applyExposure(state)
}

function enableGovernanceRuntime(runtime, config) {
  runtime.config = config
  runtime.status = 'running'
}

export {
  applyExposure,
  compatAllowedNames,
  disableGovernanceRuntime,
  enableGovernanceRuntime,
  governancePreExecuteDecision,
  governanceToolVisibleTo,
  isHostTool,
  isGovernanceTool,
  releaseRestriction,
  restrictHiddenTools,
}