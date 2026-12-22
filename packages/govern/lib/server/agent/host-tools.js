/**
 * [INPUT]: 宿主 ctx.tools —— 0.2 的 schemas() 旧面，或 0.3 的根注册表 getAll()/names()。
 * [OUTPUT]: 与旧 schemas() 等价的目录视图，以及按 Agent 收敛的条件工具注册表。
 * [POS]: 工具治理与宿主工具 API 之间唯一的适配层；别的治理模块不再直接摸宿主 API。
 * [PROTOCOL]: Update this header on change.
 */

// 0.3.0 起 @deepseek-ai/dsh-tools 移除 schemas()/register(tool,{when})：
//   · 目录：unscoped getAll() 是全部已注册定义（ToolDefinition 自带 JSON Schema parameters）；
//   · 作用域：names(agent).known 给出该 Agent 能命名的集合（限制前）；
//   · 条件可见：用 include() 引入一个按 Agent 过滤的注册表（等价 AgentToolRegistry）。

function isAgentScope(scope) {
  return scope !== null && typeof scope === 'object' && typeof scope.id === 'string'
}

/** 治理自身工具的条件可见判据：关闭治理或旧会话（compat）时不可见。 */
function governanceToolVisibleTo(runtime, agent) {
  if (runtime === null || runtime === undefined || runtime.config?.enabled !== true) return false
  if (!isAgentScope(agent)) return false
  const state = runtime.agentStates?.get(agent.id)
  return state !== undefined && state.legacy !== true
}

function definitionsOf(list) {
  return list.map((item) => ({ name: item.name, description: item.description, parameters: item.parameters }))
}

/** 全部已注册工具（unscoped 视图）。同名多定义时退化到只有名字的目录，绝不阻断治理。 */
function listAllSchemas(tools) {
  if (typeof tools?.schemas === 'function') {
    try { return tools.schemas() } catch { return [] }
  }
  if (typeof tools?.getAll !== 'function') return []
  try {
    return definitionsOf(tools.getAll())
  } catch {
    try {
      const known = tools.names?.()?.known ?? new Set()
      return [...known].map((name) => ({ name, description: '', parameters: {} }))
    } catch {
      return []
    }
  }
}

/** 某个 Agent 能命名的工具（限制前），自有工具按条件可见判据过滤。 */
function listScopedSchemas(tools, agent, runtime) {
  if (typeof tools?.schemas === 'function') {
    try { return tools.schemas(agent) } catch { return listAllSchemas(tools) }
  }
  const all = listAllSchemas(tools)
  if (!isAgentScope(agent)) return all
  let known = null
  try { known = tools.names?.(agent)?.known ?? null } catch {}
  if (known === null) return all
  const visibleOwn = governanceToolVisibleTo(runtime, agent)
  const allNames = new Set(all.map((item) => item.name))
  const scoped = all.filter((item) => {
    const own = runtime?.governanceToolNames?.has(item.name) === true
      || runtime?.compositeDefinitions?.has(item.name) === true
    return own ? visibleOwn : known.has(item.name)
  })
  // preset/agent 作用域里注册的工具不在 unscoped getAll() 里：补一条只有名字的条目，
  // 让 available / 可见面 / scopeOwned 诊断与旧 schemas(agent) 的口径一致。
  const extras = [...known]
    .filter((name) => !allNames.has(name))
    .map((name) => ({ name, description: '', parameters: {} }))
  return extras.length === 0 ? scoped : [...scoped, ...extras]
}

/**
 * 条件工具注册表：include() 后，每个 Agent 只看到自己该看的治理工具与组合工具。
 * unscoped 视图始终列出全部定义，目录/冲突检查才能提前命名它们。
 */
function createIncludedTools(runtime) {
  const definitions = new Map()
  const provider = {
    getAll(scope) {
      if (scope === undefined) return [...definitions.values()]
      if (!governanceToolVisibleTo(runtime, scope)) return []
      return [...definitions.values()]
    },
    get(name, scope) {
      if (scope !== undefined && !governanceToolVisibleTo(runtime, scope)) return undefined
      return definitions.get(name)
    },
  }
  return {
    provider,
    put(tool) { definitions.set(tool.name, tool) },
    delete(name) { definitions.delete(name) },
    clear() { definitions.clear() },
    has(name) { return definitions.has(name) },
    names() { return [...definitions.keys()] },
  }
}

export { createIncludedTools, governanceToolVisibleTo, isAgentScope, listAllSchemas, listScopedSchemas }