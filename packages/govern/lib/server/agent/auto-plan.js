import { hostNeverAsks, planningPermissionOf, planningModeForHost } from './host-permission.js'
import { previewRuntimePlan } from './planner.js'

const AUTO_PLAN_TOOL = 'plugin_console_auto_plan'

function text(value) {
  return [{ type: 'text', text: String(value) }]
}

function executionDecision(plan, mode, capabilities) {
  if (!plan.ok) return { allowed: false, reason: plan.compatibility?.issues?.join(' ') ?? 'No executable plan.' }
  if (mode === 'suggest') return { allowed: false, reason: 'Planning mode is suggest-only.' }
  const writes = plan.composite.steps.filter((step) => {
    const capability = capabilities instanceof Map ? capabilities.get(step.tool) : capabilities.find((item) => item.name === step.tool)
    const risk = capability?.riskHints ?? ['unknown']
    return risk.includes('write') || /^(write|edit|delete|remove|install|deploy|execute|run|bash)$/iu.test(step.tool)
  })
  const unknown = plan.composite.steps.filter((step) => {
    const capability = capabilities instanceof Map ? capabilities.get(step.tool) : capabilities.find((item) => item.name === step.tool)
    return capability === undefined || (capability.riskHints ?? []).includes('unknown')
  })
  if (mode === 'auto-read' && writes.length > 0) {
    return { allowed: false, reason: `auto-read cannot execute write-capable steps: ${writes.map((step) => step.tool).join(', ')}` }
  }
  if (mode === 'auto-read' && unknown.length > 0) {
    return { allowed: false, reason: `auto-read cannot execute unknown-risk steps: ${unknown.map((step) => step.tool).join(', ')}` }
  }
  return { allowed: true, writes: writes.map((step) => step.tool) }
}

function hostOf(runtime, agent) {
  return planningPermissionOf(runtime, agent)
}

function planningModeFor(runtime, agent) {
  if (runtime === null || runtime === undefined) return 'suggest'
  const agentState = runtime.agentStates?.get(agent?.id)
  if (agentState?.semanticsEnabled === false || runtime.rolloutDisabled === true) return 'suggest'
  const configured = runtime.config.capabilitySemantics?.planningMode ?? 'suggest'
  const host = hostOf(runtime, agent)
  if (host.child && host.level === null) return 'suggest'
  if (runtime.config.capabilitySemantics?.followHostPermission === true) return planningModeForHost(host) ?? configured
  if (host.child && host.level === 'read-only' && configured === 'auto-safe') return 'auto-read'
  return configured
}

function installAutoPlanPolicy(runtime) {
  if (typeof runtime.ctx?.on !== 'function') return
  runtime.toolDisposers.push(runtime.ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.name !== AUTO_PLAN_TOOL || planningModeFor(runtime, exec.agent) !== 'auto-safe') return next()
    const taskText = typeof exec.arguments?.taskText === 'string' ? exec.arguments.taskText.trim() : ''
    const plan = previewRuntimePlan(runtime, taskText)
    // 宿主已经是「完全权限」（审批策略 never）时不再自己弹审批，直接交给宿主。
    if (plan.ok && plan.composite.requiresConfirmation === true && !hostNeverAsks(hostOf(runtime, exec.agent))) {
      return { kind: 'ask', reason: `Run auto-planned task with write capability: ${plan.composite.name}` }
    }
    return next()
  }))
}

async function runPlan(runtime, plan, outputPath, exec, applyPlan, options = {}) {
  const applied = applyPlan(plan.taskText, options)
  if (!applied.ok) return { applied: false, error: applied.error ?? 'Unable to apply plan.' }
  const definition = runtime.compositeDefinitions.get(plan.composite.name)
  if (definition === undefined) return { applied: false, error: 'Planned composite was not registered.' }
  try {
    const args = outputPath === undefined ? {} : { outputPath }
    const value = await definition.execute(args, exec)
    const content = definition.output.render(args, value)
    const summary = content.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
    return { applied: true, result: { isError: false, value, content }, summary }
  } catch (error) {
    const message = String(error?.message ?? error)
    return { applied: true, result: { isError: true, error: { message }, content: [{ type: 'text', text: message }] }, summary: message }
  }
}

function createAutoPlanTool(runtime, { applyPlan }) {
  return {
    name: AUTO_PLAN_TOOL,
    description: 'Plan a task from capability groups and task templates. In suggest mode it only returns a plan; auto-read executes read-only plans; auto-safe may execute write plans through the normal host approval pipeline.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        taskText: { type: 'string', description: 'Task to plan and optionally execute.' },
        outputPath: { type: 'string', description: 'Output document path when the plan writes a document.' },
      },
      required: ['taskText'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          executed: { type: 'boolean' },
          attempts: { type: 'integer' },
          replanned: { type: 'boolean' },
          initialError: { type: 'string' },
          templateId: { type: 'string' },
          composite: { type: 'string' },
          summary: { type: 'string' },
          error: { type: 'string' },
          plan: { type: 'object', additionalProperties: true },
        },
        required: ['ok', 'executed'],
      },
      render: (_args, value) => text(value.ok
        ? `${value.executed ? 'Auto plan executed' : 'Auto plan preview'} (${value.templateId ?? 'none'})${value.composite === undefined ? '' : `\n${value.composite}`}${value.summary === undefined ? '' : `\n${value.summary}`}`
        : `Auto plan failed: ${value.error ?? 'unknown error'}`),
    },
    presentCall: (args) => ({ card: 'generic', title: 'Auto plan', kind: 'execute', rawInput: args }),
    presentResult: (_args, result) => ({ card: 'generic', title: 'Auto plan', content: result.content }),
    async execute(args, exec) {
      const taskText = typeof args?.taskText === 'string' ? args.taskText.trim() : ''
      const mode = planningModeFor(runtime, exec.agent)
      const plan = previewRuntimePlan(runtime, taskText, { readOnly: mode === 'auto-read' })
      if (mode === 'suggest') {
        return {
          ok: plan.ok,
          executed: false,
          ...(plan.ok ? { templateId: plan.templateId, composite: plan.composite.name } : { error: plan.compatibility?.issues?.join(' ') ?? 'No plan.' }),
          plan,
        }
      }
      const decision = executionDecision(plan, mode, runtime.capabilities)
      if (!decision.allowed) return { ok: false, executed: false, plan, error: decision.reason }
      const needsOutputPath = Object.hasOwn(plan.composite.inputs ?? {}, 'outputPath')
      if (needsOutputPath && (typeof args?.outputPath !== 'string' || args.outputPath.trim() === '')) {
        return { ok: false, executed: false, plan, error: 'outputPath is required to execute this plan.' }
      }
      const outputPath = needsOutputPath ? args.outputPath.trim() : undefined
      // readOnly must travel with the apply call: applyToolGovernancePlan re-plans
      // internally, and a read-only replan widens maxGroupTools, so dropping the
      // flag registers a differently-named composite the lookup below cannot find.
      const readOnly = mode === 'auto-read'
      const maxAttempts = 1 + Math.min(10, Math.max(0, Number(runtime.config.capabilitySemantics?.maxReplans ?? 3)))
      const excluded = []
      let current = plan
      let attempt = 0
      let initialError = null
      let last = null
      // 失败后剔除出错工具重新规划，直到成功、换不出新方案或用完重试次数。
      while (attempt < maxAttempts) {
        attempt += 1
        const result = await runPlan(runtime, current, outputPath, exec, applyPlan, { attempt, excludeTools: excluded, readOnly })
        last = result
        if (!result.applied) return { ok: false, executed: false, attempts: attempt, plan: current, error: result.error }
        const failed = result.result.isError === true || result.result.value?.ok === false
        if (!failed) {
          return {
            ok: true,
            executed: true,
            attempts: attempt,
            replanned: attempt > 1,
            ...(initialError === null ? {} : { initialError }),
            templateId: current.templateId,
            composite: current.composite.name,
            summary: result.summary.slice(0, 4000),
            plan: current,
          }
        }
        if (initialError === null) initialError = result.summary.slice(0, 500)
        const failedTools = [...new Set((result.result.value?.results ?? []).filter((item) => item.isError).map((item) => item.tool))]
        const nextExcluded = [...new Set([...excluded, ...failedTools])]
        const fallback = previewRuntimePlan(runtime, taskText, { excludeTools: nextExcluded, readOnly })
        if (!fallback.ok || fallback.composite.name === current.composite.name || !executionDecision(fallback, mode, runtime.capabilities).allowed) break
        excluded.length = 0
        excluded.push(...nextExcluded)
        current = fallback
      }
      return {
        ok: false,
        executed: true,
        attempts: attempt,
        replanned: attempt > 1,
        ...(initialError === null ? {} : { initialError }),
        templateId: current.templateId,
        composite: current.composite.name,
        summary: last.summary.slice(0, 4000),
        error: last.summary.slice(0, 500),
        plan: current,
      }
    },
  }
}

export { AUTO_PLAN_TOOL, createAutoPlanTool, executionDecision, installAutoPlanPolicy, planningModeFor }
