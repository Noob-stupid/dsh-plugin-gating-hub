/**
 * [INPUT]: 治理运行时（catalog / agentStates / config）。
 * [OUTPUT]: 模型可调用的三个治理工具（搜索 / 激活 / 规划）与名称常量。
 * [POS]: 从 runtime.js 抽出的工具定义，控制单文件行数；不持有生命周期。
 * [PROTOCOL]: Update this header on change.
 */
import { searchCatalog } from './catalog.js'
import { applyExposure } from './exposure.js'
import { AUTO_PLAN_TOOL } from './auto-plan.js'

const TOOL_GOVERN_SEARCH = 'plugin_console_tool_search'
const TOOL_GOVERN_ACTIVATE = 'plugin_console_tool_activate'
const GOVERNANCE_TOOLS = [TOOL_GOVERN_SEARCH, TOOL_GOVERN_ACTIVATE, AUTO_PLAN_TOOL]

function text(value) {
  return [{ type: 'text', text: String(value) }]
}


function agentIdOf(agent) {
  return typeof agent?.id === 'string' ? agent.id : null
}

function createSearchTool(runtime) {
  return {
    name: TOOL_GOVERN_SEARCH,
    description: 'Search the complete tool catalog when the current task needs a tool that is not currently exposed. Returns compact summaries; activate a result with plugin_console_tool_activate.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Keywords describing the needed capability.' },
        limit: { type: 'integer', description: 'Maximum results, 1-20. Default 10.' },
      },
      required: ['query'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string' },
          total: { type: 'integer' },
          truncated: { type: 'boolean' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
                sourceKind: { type: 'string' },
                riskHints: { type: 'array', items: { type: 'string' } },
                schemaBytes: { type: 'integer' },
              },
              required: ['name', 'description', 'sourceKind', 'riskHints', 'schemaBytes'],
            },
          },
        },
        required: ['query', 'total', 'truncated', 'items'],
      },
      render: (_args, value) => {
        const lines = value.items.map((item) => `${item.name} — ${item.description} [${item.sourceKind}, ${item.schemaBytes}B]`)
        return text(`Tool search: ${value.query}\n${lines.join('\n') || '(no matches)'}${value.truncated ? '\n(results truncated)' : ''}`)
      },
    },
    presentCall: (args) => ({ card: 'generic', title: 'Tool search', kind: 'search', rawInput: args }),
    presentResult: (_args, result) => ({ card: 'generic', title: 'Tool search', content: result.content }),
    async execute(args, exec) {
      exec.signal?.throwIfAborted?.()
      const query = typeof args?.query === 'string' ? args.query.trim() : ''
      if (query === '') throw new Error('plugin_console_tool_search requires a non-empty query')
      const state = runtime.agentStates.get(agentIdOf(exec.agent))
      if (state === undefined) throw new Error('tool governance is not active for this agent')
      const found = searchCatalog(state.available, query, args?.limit)
      return { query, ...found }
    },
  }
}

function createActivateTool(runtime) {
  return {
    name: TOOL_GOVERN_ACTIVATE,
    description: 'Activate one or more tools found with plugin_console_tool_search. Activated tools become visible to the model on the next step.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        names: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exact tool names to activate.',
        },
      },
      required: ['names'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          activated: { type: 'array', items: { type: 'string' } },
          unavailable: { type: 'array', items: { type: 'string' } },
          hidden: { type: 'array', items: { type: 'string' } },
          deferred: { type: 'array', items: { type: 'string' } },
          effectiveNextStep: { type: 'boolean' },
        },
        required: ['activated', 'unavailable', 'hidden', 'deferred', 'effectiveNextStep'],
      },
      render: (_args, value) => text([
        `Activated: ${value.activated.join(', ') || '(none)'}`,
        value.unavailable.length > 0 ? `Unavailable: ${value.unavailable.join(', ')}` : '',
        value.hidden.length > 0 ? `Hidden by policy: ${value.hidden.join(', ')}` : '',
        value.deferred.length > 0 ? `Deferred by active-tool limit: ${value.deferred.join(', ')}` : '',
        'Changes take effect on the next step.',
      ].filter(Boolean).join('\n')),
    },
    presentCall: (args) => ({ card: 'generic', title: 'Activate tools', kind: 'other', rawInput: args }),
    presentResult: (_args, result) => ({ card: 'generic', title: 'Activate tools', content: result.content }),
    async execute(args, exec) {
      exec.signal?.throwIfAborted?.()
      const names = Array.isArray(args?.names) ? args.names.filter((name) => typeof name === 'string').slice(0, 20) : []
      if (names.length === 0) throw new Error('plugin_console_tool_activate requires at least one tool name')
      const state = runtime.agentStates.get(agentIdOf(exec.agent))
      if (state === undefined) throw new Error('tool governance is not active for this agent')
      const activated = []
      const unavailable = []
      const hidden = []
      const hiddenSet = new Set(runtime.config.hiddenTools)
      const previousActivated = [...state.activated]
      for (const name of names) {
        if (!state.available.has(name)) unavailable.push(name)
        else if (hiddenSet.has(name) && !GOVERNANCE_TOOLS.includes(name)) hidden.push(name)
        else {
          activated.push(name)
          if (!state.activated.includes(name)) state.activated.push(name)
        }
      }
      if (!applyExposure(state)) {
        state.activated = previousActivated
        throw new Error('unable to update the active tool set')
      }
      const active = new Set(state.activeNames)
      const deferred = activated.filter((name) => !active.has(name))
      const effectiveNextStep = activated.length > 0 && deferred.length === 0 && unavailable.length === 0 && hidden.length === 0
      return { activated: activated.filter((name) => active.has(name)), unavailable, hidden, deferred, effectiveNextStep }
    },
  }
}

export { GOVERNANCE_TOOLS, TOOL_GOVERN_ACTIVATE, TOOL_GOVERN_SEARCH, agentIdOf, createActivateTool, createSearchTool }