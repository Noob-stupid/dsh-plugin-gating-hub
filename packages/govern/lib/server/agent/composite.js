import { offerHandoff } from './handoff.js'
import { collectPublishableFields, publishArtifacts } from './artifact-store.js'

const ARTIFACT_SOURCES = new Set(['value', 'content', 'text', 'json', 'result'])
const MAX_ARTIFACT_BYTES = 1_000_000
const MAX_TOTAL_ARTIFACT_BYTES = 4_000_000

function text(value) {
  return [{ type: 'text', text: String(value) }]
}

function parametersOf(definition) {
  const properties = {}
  const required = []
  for (const [name, schema] of Object.entries(definition.inputs ?? {})) {
    properties[name] = { type: schema.type, description: schema.description ?? '' }
    if (schema.required === true) required.push(name)
  }
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

function validateArgs(args, definition) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error(`${definition.name} expects an object`)
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(definition.inputs ?? {}, key)) throw new Error(`${definition.name} does not accept input "${key}"`)
  }
  for (const [name, schema] of Object.entries(definition.inputs ?? {})) {
    const value = args[name]
    if (schema.required === true && value === undefined) throw new Error(`${definition.name} requires "${name}"`)
    if (value === undefined) continue
    const valid = schema.type === 'array'
      ? Array.isArray(value)
      : schema.type === 'object'
        ? value !== null && typeof value === 'object' && !Array.isArray(value)
        : schema.type === 'integer'
          ? Number.isInteger(value)
          : schema.type === 'number'
            ? typeof value === 'number' && Number.isFinite(value)
            : typeof value === schema.type
    if (!valid) throw new Error(`${definition.name} input "${name}" must be ${schema.type}`)
  }
}

function resolveReference(name, args, definition, artifacts) {
  if (name.startsWith('steps.')) {
    const parts = name.split('.')
    if (parts.length !== 3 || parts[1] === '' || parts[2] === '') throw new Error(`${definition.name} references invalid artifact "${name}"`)
    const [, stepId, artifactName] = parts
    const stepArtifacts = artifacts?.[stepId]
    if (stepArtifacts === undefined || !Object.hasOwn(stepArtifacts, artifactName)) {
      throw new Error(`${definition.name} references missing artifact "${name}"`)
    }
    return stepArtifacts[artifactName]
  }
  if (!Object.hasOwn(args, name)) throw new Error(`${definition.name} references missing input "${name}"`)
  return args[name]
}

function resolveValue(value, args, definition, artifacts = undefined) {
  if (typeof value === 'string') {
    const exact = /^\$\{([A-Za-z0-9_.-]+)\}$/u.exec(value)
    if (exact !== null) return resolveReference(exact[1], args, definition, artifacts)
    return value.replace(/\$\{([A-Za-z0-9_.-]+)\}/gu, (_match, name) => {
      const resolved = resolveReference(name, args, definition, artifacts)
      return typeof resolved === 'object' && resolved !== null ? JSON.stringify(resolved) : String(resolved)
    })
  }
  if (Array.isArray(value)) return value.map((item) => resolveValue(item, args, definition, artifacts))
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveValue(item, args, definition, artifacts)]))
  }
  return value
}

function artifactReferences(value, out = []) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\$\{steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\}/gu)) out.push([match[1], match[2]])
    return out
  }
  if (Array.isArray(value)) {
    for (const item of value) artifactReferences(item, out)
    return out
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) artifactReferences(item, out)
  }
  return out
}

function errorMessage(result) {
  if (typeof result?.error?.message === 'string') return result.error.message
  const block = Array.isArray(result?.content) ? result.content.find((item) => item?.type === 'text') : null
  return typeof block?.text === 'string' ? block.text : 'tool failed'
}

function resultText(result) {
  if (!Array.isArray(result?.content)) return ''
  return result.content.filter((item) => item?.type === 'text' && typeof item.text === 'string').map((item) => item.text).join('\n')
}

function extractArtifact(result, source) {
  if (source === 'value') {
    if (result?.value === undefined) throw new Error('tool result has no value artifact')
    return result.value
  }
  if (source === 'content') {
    if (!Array.isArray(result?.content)) throw new Error('tool result has no content artifact')
    return result.content
  }
  if (source === 'text') return resultText(result)
  if (source === 'json') {
    const text = resultText(result)
    if (text === '') throw new Error('tool result has no JSON text artifact')
    try { return JSON.parse(text) } catch { throw new Error('tool result text is not valid JSON') }
  }
  if (source === 'result') return result
  throw new Error(`unsupported artifact source "${source}"`)
}

function artifactBytes(value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value)
  return Buffer.byteLength(serialized ?? String(value), 'utf8')
}

function publicStepResult(result) {
  const out = {
    index: result.index,
    tool: result.tool,
    isError: result.isError,
  }
  for (const key of ['id', 'capability', 'artifacts', 'attempts', 'durationMs', 'error']) {
    if (result[key] !== undefined) out[key] = result[key]
  }
  return out
}

async function settleGroup(promises, signal, quiescenceMs = 1000) {
  const values = new Array(promises.length).fill(undefined)
  const wrapped = promises.map((promise, index) => Promise.resolve(promise).then((value) => {
    values[index] = value
    return value
  }))
  let timer = null
  const aborted = new Promise((resolve) => {
    if (signal.aborted) resolve(true)
    else signal.addEventListener('abort', () => resolve(true), { once: true })
  })
  const bounded = aborted.then(() => new Promise((resolve) => {
    timer = setTimeout(() => resolve(true), quiescenceMs)
  }))
  await Promise.race([Promise.all(wrapped), bounded])
  if (timer !== null) clearTimeout(timer)
  return values
}

async function executeToolCall(runtime, input) {
  if (typeof runtime.tools.selectExecutor === 'function') {
    const batch = await runtime.tools.execute({
      calls: [{ id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments) }],
      agent: input.agent,
      signal: input.signal,
      ...(input.toolSet === undefined ? {} : { toolSet: input.toolSet }),
    })
    const results = batch?.results
    const entry = Array.isArray(results)
      ? results.find((item) => item.callId === input.callId || item.id === input.callId)
      : undefined
    const result = entry?.result
    if (result === undefined) throw new Error('tool executor returned no matching result for composite step')
    return result
  }
  return runtime.tools.execute(input)
}

async function runStep(runtime, definition, step, index, args, exec, artifacts = undefined, attempt = 1) {
  exec.signal?.throwIfAborted?.()
  const tool = runtime.tools.get(step.tool, exec.agent)
  if (tool === undefined) throw new Error(`${definition.name} dependency "${step.tool}" is not visible`)
  const result = await executeToolCall(runtime, {
    callId: `${exec.callId}:composite:${index}:${attempt}`,
    rootCallId: exec.rootCallId ?? exec.callId,
    name: step.tool,
    arguments: resolveValue(step.args, args, definition, artifacts),
    agent: exec.agent,
    parent: exec.token,
    signal: exec.signal,
    ...(exec.toolSet === undefined ? {} : { toolSet: exec.toolSet }),
  })
  return {
    index,
    tool: step.tool,
    isError: result.isError === true,
    ...(result.isError === true ? { error: errorMessage(result).slice(0, 500) } : {}),
    result,
  }
}

function validateDagDefinition(definition) {
  if (!Array.isArray(definition.steps) || definition.steps.length === 0) throw new Error(`${definition.name} DAG requires steps`)
  const ids = new Set()
  for (const step of definition.steps) {
    if (typeof step.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/u.test(step.id)) throw new Error(`${definition.name} DAG step requires a valid id`)
    if (ids.has(step.id)) throw new Error(`${definition.name} DAG has duplicate step id "${step.id}"`)
    ids.add(step.id)
    if (!Array.isArray(step.requires)) throw new Error(`${definition.name} DAG step "${step.id}" requires a requires array`)
    if (step.produces !== undefined && (step.produces === null || typeof step.produces !== 'object' || Array.isArray(step.produces))) throw new Error(`${definition.name} DAG step "${step.id}" has invalid produces`)
    if (Number.isInteger(step.retries) && step.retries > 0 && step.retrySafe !== true) {
      throw new Error(`${definition.name} DAG step "${step.id}" retries require retrySafe=true`)
    }
  }
  const byId = new Map(definition.steps.map((step) => [step.id, step]))
  for (const step of definition.steps) {
    for (const [producerId, artifactName] of artifactReferences(step.args)) {
      const producer = byId.get(producerId)
      if (producer === undefined) throw new Error(`${definition.name} DAG step "${step.id}" references missing artifact step "${producerId}"`)
      if (!step.requires.includes(producerId)) throw new Error(`${definition.name} DAG step "${step.id}" must require artifact producer "${producerId}"`)
      if (!Object.hasOwn(producer.produces ?? {}, artifactName)) {
        throw new Error(`${definition.name} DAG step "${producerId}" does not produce artifact "${artifactName}"`)
      }
    }
  }
  for (const step of definition.steps) {
    for (const dependency of step.requires) {
      if (!ids.has(dependency)) throw new Error(`${definition.name} DAG step "${step.id}" references missing dependency "${dependency}"`)
      if (dependency === step.id) throw new Error(`${definition.name} DAG step "${step.id}" depends on itself`)
    }
    for (const [name, source] of Object.entries(step.produces ?? {})) {
      if (!/^[A-Za-z0-9_-]{1,64}$/u.test(name) || !ARTIFACT_SOURCES.has(source)) {
        throw new Error(`${definition.name} DAG step "${step.id}" has invalid artifact "${name}"`)
      }
    }
  }
  const visiting = new Set()
  const visited = new Set()
  const visit = (id) => {
    if (visiting.has(id)) throw new Error(`${definition.name} DAG contains a cycle at "${id}"`)
    if (visited.has(id)) return
    visiting.add(id)
    const step = definition.steps.find((item) => item.id === id)
    for (const dependency of step.requires) visit(dependency)
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of ids) visit(id)
}

async function runDagStep(runtime, definition, step, index, args, exec, artifactState) {
  const startedAt = Date.now()
  const maxAttempts = 1 + (Number.isInteger(step.retries) ? Math.max(0, Math.min(3, step.retries)) : 0)
  const failure = (error, attempts) => ({
    index,
    tool: step.tool,
    isError: true,
    error: String(error?.message ?? error ?? 'composite aborted').slice(0, 500),
    attempts,
    durationMs: Date.now() - startedAt,
  })
  if (exec.signal?.aborted === true) return failure(exec.signal.reason, 0)
  let result = null
  let attempts = 0
  let timedOut = false
  while (attempts < maxAttempts) {
    if (exec.signal?.aborted === true) {
      result = failure(exec.signal.reason, attempts)
      break
    }
    attempts += 1
    timedOut = false
    const controller = new AbortController()
    const abortFromParent = () => controller.abort(exec.signal?.reason)
    if (exec.signal?.aborted === true) abortFromParent()
    else exec.signal?.addEventListener('abort', abortFromParent, { once: true })
    const timeoutMs = Number.isInteger(step.timeoutMs) ? Math.max(0, Math.min(300_000, step.timeoutMs)) : 0
    let resolveTimeout = null
    const timeoutPromise = timeoutMs > 0 ? new Promise((resolve) => { resolveTimeout = resolve }) : null
    const timer = timeoutMs > 0 ? setTimeout(() => {
      timedOut = true
      const error = new Error(`step "${step.id}" timed out after ${timeoutMs}ms`)
      controller.abort(error)
      resolveTimeout({ timeout: true })
    }, timeoutMs) : null
    try {
      const execution = runStep(runtime, definition, step, index, args, { ...exec, signal: controller.signal }, artifactState.values, attempts)
        .then((value) => ({ value }), (error) => ({ error }))
      const outcome = timeoutPromise === null ? await execution : await Promise.race([execution, timeoutPromise])
      if (outcome.timeout === true || timedOut) {
        result = failure(controller.signal.reason, attempts)
      } else if (outcome.error !== undefined) {
        result = failure(outcome.error, attempts)
      } else {
        result = outcome.value
        if (controller.signal.aborted) result = { ...result, isError: true, error: String(controller.signal.reason?.message ?? controller.signal.reason ?? 'composite aborted').slice(0, 500) }
      }
    } finally {
      if (timer !== null) clearTimeout(timer)
      exec.signal?.removeEventListener('abort', abortFromParent)
    }
    if (!result.isError || timedOut || exec.signal?.aborted === true) break
  }
  const produced = {}
  const producedMeta = []
  if (!result.isError) {
    try {
      for (const [name, source] of Object.entries(step.produces ?? {})) {
        const value = extractArtifact(result.result, source)
        const bytes = artifactBytes(value)
        if (bytes > MAX_ARTIFACT_BYTES) throw new Error(`artifact "${name}" exceeds ${MAX_ARTIFACT_BYTES} bytes`)
        if (artifactState.bytes + producedMeta.reduce((total, item) => total + item.bytes, 0) + bytes > MAX_TOTAL_ARTIFACT_BYTES) {
          throw new Error(`composite artifacts exceed ${MAX_TOTAL_ARTIFACT_BYTES} bytes`)
        }
        produced[name] = value
        producedMeta.push({ name, bytes, ...(source === 'result' ? { sensitive: true } : {}) })
      }
    } catch (error) {
      result = { ...result, isError: true, error: String(error?.message ?? error).slice(0, 500) }
      producedMeta.length = 0
    }
  }
  if (!result.isError && producedMeta.length > 0) {
    artifactState.values[step.id] = produced
    artifactState.bytes += producedMeta.reduce((total, item) => total + item.bytes, 0)
  }
  return {
    ...result,
    id: step.id,
    ...(typeof step.capability === 'string' && step.capability !== '' ? { capability: step.capability } : {}),
    ...(producedMeta.length > 0 ? { artifacts: producedMeta } : {}),
    attempts,
    durationMs: Date.now() - startedAt,
  }
}

function canRunDagStepInParallel(runtime, definition, step, args, exec, artifacts) {
  if (typeof runtime.tools.executionMode !== 'function') return false
  try {
    const resolved = resolveValue(step.args, args, definition, artifacts)
    return runtime.tools.get(step.tool, exec.agent) !== undefined
      && runtime.tools.executionMode({ name: step.tool, arguments: resolved, agent: exec.agent }).kind === 'parallel'
  } catch {
    return false
  }
}

async function runDag(runtime, definition, args, exec) {
  validateDagDefinition(definition)
  const pending = new Map(definition.steps.map((step, index) => [step.id, { step, index }]))
  const completed = new Set()
  const artifactState = { values: Object.create(null), bytes: 0 }
  const results = []
  const maxParallel = Number.isInteger(definition.maxParallel) ? Math.max(1, Math.min(8, definition.maxParallel)) : 4
  while (pending.size > 0) {
    const ready = [...pending.values()].filter(({ step }) => step.requires.every((dependency) => completed.has(dependency)))
    if (ready.length === 0) throw new Error(`${definition.name} DAG cannot make progress`)
    const exclusive = ready.find(({ step }) => !canRunDagStepInParallel(runtime, definition, step, args, exec, artifactState.values))
    const group = exclusive === undefined ? ready.slice(0, maxParallel) : [exclusive]
    for (const { step } of group) pending.delete(step.id)
    const controller = new AbortController()
    const abortFromParent = () => controller.abort(exec.signal?.reason)
    if (exec.signal?.aborted === true) abortFromParent()
    else exec.signal?.addEventListener('abort', abortFromParent, { once: true })
    const groupExec = { ...exec, signal: controller.signal }
    let groupResults
    try {
      const groupPromises = group.map(async ({ step, index }) => {
        let result
        try {
          result = await runDagStep(runtime, definition, step, index, args, groupExec, artifactState)
        } catch (error) {
          result = { index, tool: step.tool, isError: true, error: String(error?.message ?? error).slice(0, 500) }
        }
        if (result.isError) controller.abort(result.error ?? `step "${step.id}" failed`)
        return result
      })
      const settled = await settleGroup(groupPromises, controller.signal)
      groupResults = settled.map((result, index) => result ?? {
        index: group[index].index,
        tool: group[index].step.tool,
        isError: true,
        error: 'parallel sibling did not quiesce after cancellation',
      })
    } finally {
      exec.signal?.removeEventListener('abort', abortFromParent)
    }
    results.push(...groupResults.map(publicStepResult))
    const failed = groupResults.find((item) => item.isError)
    if (failed !== undefined) {
      return { ok: false, completedSteps: results.length, totalSteps: definition.steps.length, results }
    }
    for (const { step } of group) completed.add(step.id)
  }
  if (!exec.signal?.aborted && !exec.parent) {
    try { offerHandoff(exec.agent?.id, definition, artifactState.values) }
    catch (error) { runtime.lastError = 'Handoff failed: ' + error.message }
    try { publishArtifacts({ home: runtime.artifactHome, from: exec.agent?.id ?? null, composite: definition.name, fields: collectPublishableFields(definition, artifactState.values) }) }
    catch (error) { runtime.lastError = 'Artifact snapshot failed: ' + String(error?.message ?? error).slice(0, 200) }
  }
  return { ok: true, completedSteps: results.length, totalSteps: definition.steps.length, results }
}

function createCompositeTool(runtime, definition) {
  return {
    name: definition.name,
    description: definition.description,
    parameters: parametersOf(definition),
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          completedSteps: { type: 'integer' },
          totalSteps: { type: 'integer' },
          durationMs: { type: 'integer' },
          results: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                index: { type: 'integer' },
                id: { type: 'string' },
                tool: { type: 'string' },
                capability: { type: 'string' },
                isError: { type: 'boolean' },
                error: { type: 'string' },
                attempts: { type: 'integer' },
                durationMs: { type: 'integer' },
                artifacts: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      name: { type: 'string' },
                      bytes: { type: 'integer' },
                      sensitive: { type: 'boolean' },
                    },
                    required: ['name', 'bytes'],
                  },
                },
              },
              required: ['index', 'tool', 'isError'],
            },
          },
        },
        required: ['ok', 'completedSteps', 'totalSteps', 'results'],
      },
      render: (_args, value) => {
        const lines = value.results.map((item) => {
          const label = item.id === undefined ? item.tool : `${item.id}${item.capability === undefined ? '' : ` (${item.capability})`}`
          const artifacts = Array.isArray(item.artifacts) && item.artifacts.length > 0 ? ` · artifacts: ${item.artifacts.map((artifact) => `${artifact.name} ${artifact.bytes}B`).join(', ')}` : ''
          return `${item.index + 1}. ${label} — ${item.isError ? `FAILED: ${item.error}` : 'ok'}${artifacts}`
        })
        return text(`${value.ok ? 'Composite completed' : 'Composite stopped'} (${value.completedSteps}/${value.totalSteps}, ${value.durationMs}ms)\n${lines.join('\n')}`)
      },
    },
    presentCall: (args) => ({ card: 'generic', title: definition.name, kind: 'execute', rawInput: args }),
    presentResult: (_args, result) => ({ card: 'generic', title: definition.name, content: result.content }),
    async execute(args, exec) {
      validateArgs(args, definition)
      const parentStack = exec.parent === undefined ? [] : runtime.compositeStacks?.get(exec.parent) ?? []
      if (parentStack.includes(definition.name)) throw new Error(`recursive composite call detected: ${definition.name}`)
      if (parentStack.length >= 8) throw new Error('composite nesting limit exceeded')
      const stack = [...parentStack, definition.name]
      const startedAt = Date.now()
      runtime.compositeStacks?.set(exec.token, stack)
      try {
        if (definition.mode === 'dag') {
          const result = await runDag(runtime, definition, args, exec)
          return { ...result, durationMs: Date.now() - startedAt }
        }
        const results = []
        const steps = definition.steps
        let index = 0
        while (index < steps.length) {
          const group = []
          if (steps[index].parallel === true) {
            while (index < steps.length && steps[index].parallel === true) group.push({ step: steps[index], index: index++ })
          } else {
            group.push({ step: steps[index], index: index++ })
          }
          const canParallel = group.length > 1 && typeof runtime.tools.executionMode === 'function' && group.every(({ step }) => {
            const resolved = resolveValue(step.args, args, definition)
            return runtime.tools.get(step.tool, exec.agent) !== undefined
              && runtime.tools.executionMode({ name: step.tool, arguments: resolved, agent: exec.agent }).kind === 'parallel'
          })
          let groupResults = []
          if (canParallel) {
            const controller = new AbortController()
            const abortFromParent = () => controller.abort(exec.signal?.reason)
            if (exec.signal?.aborted === true) abortFromParent()
            else exec.signal?.addEventListener('abort', abortFromParent, { once: true })
            const groupExec = { ...exec, signal: controller.signal }
            try {
              const promises = group.map(async ({ step, index: stepIndex }) => {
                let result
                try {
                  result = await runStep(runtime, definition, step, stepIndex, args, groupExec)
                } catch (error) {
                  result = { index: stepIndex, tool: step.tool, isError: true, error: String(error?.message ?? error).slice(0, 500) }
                }
                if (result.isError) controller.abort(result.error ?? `step "${step.tool}" failed`)
                return result
              })
              const settled = await settleGroup(promises, controller.signal)
              groupResults = settled.map((result, index) => result ?? {
                index: group[index].index,
                tool: group[index].step.tool,
                isError: true,
                error: 'parallel sibling did not quiesce after cancellation',
              })
            } finally {
              exec.signal?.removeEventListener('abort', abortFromParent)
            }
          } else {
            for (const { step, index: stepIndex } of group) groupResults.push(await runStep(runtime, definition, step, stepIndex, args, exec))
          }
          results.push(...groupResults.map(publicStepResult))
          const failed = groupResults.find((item) => item.isError)
          if (failed !== undefined) {
            return { ok: false, completedSteps: results.length, totalSteps: steps.length, results, durationMs: Date.now() - startedAt }
          }
        }
        return { ok: true, completedSteps: results.length, totalSteps: steps.length, results, durationMs: Date.now() - startedAt }
      } finally {
        runtime.compositeStacks?.delete(exec.token)
      }
    },
  }
}

function syncCompositeTools(runtime) {
  for (const dispose of runtime.compositeDisposers ?? []) {
    try { dispose() } catch {}
  }
  for (const name of runtime.compositeDefinitions?.keys() ?? []) runtime.includedTools?.delete(name)
  if (typeof runtime.compositePolicyDispose === 'function') {
    try { runtime.compositePolicyDispose() } catch {}
  }
  runtime.compositeDisposers = []
  runtime.compositePolicyDispose = null
  runtime.compositeDefinitions = new Map()
  runtime.compositeConflicts = []
  const existing = new Set((typeof runtime.listAll === 'function' ? runtime.listAll() : runtime.tools.schemas()).map((schema) => schema.name))
  for (const definition of runtime.config.composites ?? []) {
    if (existing.has(definition.name)) {
      runtime.compositeConflicts.push(definition.name)
      continue
    }
    try {
      const tool = createCompositeTool(runtime, definition)
      // 条件可见：0.3 用 include 注册表按 Agent 过滤；旧宿主退回 register(tool,{when})。
      if (runtime.includedTools !== undefined) runtime.includedTools.put(tool)
      else runtime.compositeDisposers.push(runtime.tools.register(tool, { when: runtime.toolVisibility }))
      runtime.compositeDefinitions.set(definition.name, { ...definition, execute: tool.execute, output: tool.output })
      existing.add(definition.name)
    } catch (error) {
      runtime.compositeConflicts.push(definition.name)
      runtime.lastError = String(error?.message ?? error)
    }
  }
  if (runtime.compositeDefinitions.size > 0 && typeof runtime.ctx.on === 'function') {
    runtime.compositePolicyDispose = runtime.ctx.on('tools/pre-execute', async (exec, next) => {
      const definition = runtime.compositeDefinitions.get(exec.name)
      if (definition?.requiresConfirmation === true) {
        return { kind: 'ask', reason: `Run composite tool "${definition.name}"?` }
      }
      return next()
    })
  }
}

export { createCompositeTool, executeToolCall, parametersOf, resolveValue, syncCompositeTools, validateArgs }