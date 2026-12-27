import { strict as assert } from 'node:assert'
import { createCompositeTool, parametersOf, resolveValue, syncCompositeTools, validateArgs } from '../lib/server/agent/composite.js'
import { mkdtempSync as _mkdtempTop } from 'node:fs'
import { tmpdir as _tmpdirTop } from 'node:os'
import { join as _joinTop } from 'node:path'
process.env.DSH_HOME = _mkdtempTop(_joinTop(_tmpdirTop(), 'dsh-composite-test-home-'))

let passed = 0
const check = (name, fn) => {
  try { fn(); passed += 1; console.log(`PASS ${name}`) }
  catch (error) { console.log(`FAIL ${name}`); console.log(`     ${error?.message ?? error}`); process.exitCode = 1 }
}
const checkAsync = async (name, fn) => {
  try { await fn(); passed += 1; console.log(`PASS ${name}`) }
  catch (error) { console.log(`FAIL ${name}`); console.log(`     ${error?.message ?? error}`); process.exitCode = 1 }
}

const definition = {
  name: 'plugin_console_issue_to_doc',
  description: 'Read an issue and write a document',
  inputs: {
    issue: { type: 'integer', description: 'Issue number', required: true },
    outputPath: { type: 'string', description: 'Output path', required: true },
  },
  steps: [
    { tool: 'read_issue', args: { number: '${issue}' } },
    { tool: 'write_doc', args: { path: '${outputPath}', issue: '${issue}' } },
  ],
  requiresConfirmation: true,
}

function makeRuntime({ failWrite = false, batchApi = false } = {}) {
  const calls = []
  const definitions = new Map([
    ['read_issue', { name: 'read_issue' }],
    ['write_doc', { name: 'write_doc' }],
  ])
  const runtime = {
    calls,
    tools: {
      get: (name) => definitions.get(name),
      schemas: () => [...definitions.values()].map(({ name }) => ({ name })),
      executionMode: () => ({ kind: 'parallel' }),
      ...(batchApi ? { selectExecutor: () => ({}) } : {}),
      register(tool) {
        definitions.set(tool.name, tool)
        return () => definitions.delete(tool.name)
      },
      async execute(input) {
        const call = batchApi ? input.calls[0] : input
        const normalized = batchApi ? { ...input, callId: call.id, name: call.name, arguments: JSON.parse(call.arguments) } : input
        calls.push(normalized)
        const target = definitions.get(normalized.name)
        let result
        if (target !== undefined && typeof target.execute === 'function') {
          result = await target.execute(normalized.arguments, {
            ...normalized,
            token: Symbol('nested'),
            rootCallId: normalized.rootCallId ?? normalized.callId,
          })
        } else if (normalized.name === 'write_doc' && failWrite) {
          result = { isError: true, error: { message: 'write failed' }, content: [{ type: 'text', text: 'write failed' }] }
        } else {
          result = { isError: false, value: { ok: true }, content: [{ type: 'text', text: 'ok' }] }
        }
        return batchApi ? { results: [{ callId: call.id, result }] } : result
      },
    },
    ctx: { on: () => () => {} },
    config: { composites: [] },
    compositeDisposers: [],
    compositePolicyDispose: null,
    compositeDefinitions: new Map(),
    compositeConflicts: [],
    compositeStacks: new Map(),
  }
  return runtime
}

const exec = () => ({
  callId: 'root-call',
  rootCallId: 'root-call',
  token: Symbol('parent'),
  agent: { id: 'agent-1' },
  signal: new AbortController().signal,
})

check('① composite parameters use standard JSON Schema required array', () => {
  const parameters = parametersOf(definition)
  assert.deepEqual(parameters.required, ['issue', 'outputPath'])
  assert.equal(parameters.additionalProperties, false)
})

check('② composite validates required input types', () => {
  validateArgs({ issue: 7, outputPath: 'D:/doc.md' }, definition)
  assert.throws(() => validateArgs({ issue: '7', outputPath: 'D:/doc.md' }, definition), /must be integer/u)
  assert.throws(() => validateArgs({ issue: 7, outputPath: 'D:/doc.md', extra: true }, definition), /does not accept input/u)
})

check('③ placeholders resolve recursively without evaluating code', () => {
  const value = resolveValue({ path: '${outputPath}', nested: ['${issue}'] }, { issue: 7, outputPath: 'D:/doc.md' }, definition)
  assert.deepEqual(value, { path: 'D:/doc.md', nested: [7] })
  assert.throws(() => resolveValue('${missing}', {}, definition), /missing input/u)
})

await checkAsync('④ sequential composite maps inputs and preserves parent token', async () => {
  const runtime = makeRuntime()
  const tool = createCompositeTool(runtime, definition)
  const execution = exec()
  const result = await tool.execute({ issue: 7, outputPath: 'D:/doc.md' }, execution)
  assert.equal(result.ok, true)
  assert.equal(result.completedSteps, 2)
  assert.equal(Number.isInteger(result.durationMs), true)
  assert.deepEqual(runtime.calls[0].arguments, { number: 7 })
  assert.deepEqual(runtime.calls[1].arguments, { path: 'D:/doc.md', issue: 7 })
  assert.equal(runtime.calls[0].parent, execution.token)
})

await checkAsync('⑤ composite supports the 0.2.2 batch executor API', async () => {
  const runtime = makeRuntime({ batchApi: true })
  const tool = createCompositeTool(runtime, definition)
  const result = await tool.execute({ issue: 7, outputPath: 'D:/doc.md' }, exec())
  assert.equal(result.ok, true)
  assert.deepEqual(runtime.calls[0].arguments, { number: 7 })
})

await checkAsync('⑥ recursive composite calls are rejected before execution', async () => {
  const runtime = makeRuntime()
  const recursive = { ...definition, name: 'plugin_console_recursive', steps: [{ tool: 'plugin_console_recursive', args: { issue: '${issue}', outputPath: '${outputPath}' } }] }
  const tool = createCompositeTool(runtime, recursive)
  runtime.tools.register(tool)
  await assert.rejects(() => tool.execute({ issue: 7, outputPath: 'D:/doc.md' }, exec()), /recursive composite/u)
})

await checkAsync('⑥ failed step stops the composite and returns partial results', async () => {
  const runtime = makeRuntime({ failWrite: true })
  const tool = createCompositeTool(runtime, definition)
  const result = await tool.execute({ issue: 7, outputPath: 'D:/doc.md' }, exec())
  assert.equal(result.ok, false)
  assert.equal(result.completedSteps, 2)
  assert.equal(result.results[1].isError, true)
})

await checkAsync('⑥ parallel group only uses concurrency-safe tools', async () => {
  const runtime = makeRuntime()
  const parallelDefinition = {
    ...definition,
    steps: [
      { tool: 'read_issue', args: { number: '${issue}' }, parallel: true },
      { tool: 'write_doc', args: { path: '${outputPath}' }, parallel: true },
    ],
  }
  const tool = createCompositeTool(runtime, parallelDefinition)
  const result = await tool.execute({ issue: 7, outputPath: 'D:/doc.md' }, exec())
  assert.equal(result.ok, true)
  assert.equal(runtime.calls.length, 2)
})

await checkAsync('⑦ parallel sibling calls to the same composite are not recursion', async () => {
  const runtime = makeRuntime()
  const child = createCompositeTool(runtime, {
    name: 'plugin_console_parallel_child',
    description: 'Child',
    inputs: {},
    steps: [{ tool: 'read_issue', args: {} }],
    requiresConfirmation: false,
  })
  runtime.tools.register(child)
  const parent = createCompositeTool(runtime, {
    name: 'plugin_console_parallel_parent',
    description: 'Parent',
    inputs: {},
    steps: [
      { tool: 'plugin_console_parallel_child', args: {}, parallel: true },
      { tool: 'plugin_console_parallel_child', args: {}, parallel: true },
    ],
    requiresConfirmation: false,
  })
  runtime.tools.register(parent)
  const result = await parent.execute({}, exec())
  assert.equal(result.ok, true)
  assert.equal(result.completedSteps, 2)
  assert.equal(Number.isInteger(result.durationMs), true)
})

await checkAsync('⑧ composite registration detects conflicts and installs approval policy', async () => {
  const runtime = makeRuntime()
  runtime.config.composites = [definition]
  const handlers = new Map()
  runtime.ctx.on = (name, fn) => {
    handlers.set(name, fn)
    return () => handlers.delete(name)
  }
  syncCompositeTools(runtime)
  assert.equal(runtime.compositeDefinitions.size, 1)
  assert.equal(runtime.compositeConflicts.length, 0)
  const policy = handlers.get('tools/pre-execute')
  const decision = await policy({ name: definition.name }, async () => ({ kind: 'allow' }))
  assert.equal(decision.kind, 'ask')
  const allowed = await policy({ name: 'read_issue' }, async () => ({ kind: 'allow' }))
  assert.equal(allowed.kind, 'allow')
  runtime.config.composites = [{ ...definition, name: 'read_issue' }]
  syncCompositeTools(runtime)
  assert.deepEqual(runtime.compositeConflicts, ['read_issue'])
})

await checkAsync('⑨ DAG hands structured artifacts to dependent capabilities', async () => {
  const runtime = makeRuntime({ batchApi: true })
  runtime.tools.register({
    name: 'dag_produce',
    execute: async () => ({ isError: false, value: { answer: 42 }, content: [{ type: 'text', text: '{"answer":42}' }] }),
  })
  runtime.tools.register({
    name: 'dag_consume',
    execute: async () => ({ isError: false, value: { accepted: true }, content: [{ type: 'text', text: 'accepted' }] }),
  })
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_handoff',
    description: 'DAG handoff',
    mode: 'dag',
    maxParallel: 2,
    inputs: {},
    steps: [
      { id: 'produce', capability: 'demo.produce', tool: 'dag_produce', args: {}, requires: [], produces: { data: 'value' } },
      { id: 'consume', capability: 'demo.consume', tool: 'dag_consume', args: { data: '${steps.produce.data}' }, requires: ['produce'], produces: {} },
    ],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, true)
  assert.deepEqual(runtime.calls[1].arguments, { data: { answer: 42 } })
  assert.deepEqual(result.results[0].artifacts, [{ name: 'data', bytes: 13 }])
  assert.equal(result.results[0].capability, 'demo.produce')
  assert.equal('result' in result.results[0], false)
})

await checkAsync('⑩ DAG runs independent parallel-safe capabilities concurrently', async () => {
  const runtime = makeRuntime()
  let active = 0
  let maxActive = 0
  const register = (name) => runtime.tools.register({
    name,
    execute: async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setImmediate(resolve))
      active -= 1
      return { isError: false, value: { name }, content: [{ type: 'text', text: name }] }
    },
  })
  register('dag_parallel_a')
  register('dag_parallel_b')
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_parallel',
    description: 'Parallel DAG',
    mode: 'dag',
    inputs: {},
    steps: [
      { id: 'a', tool: 'dag_parallel_a', args: {}, requires: [], produces: {} },
      { id: 'b', tool: 'dag_parallel_b', args: {}, requires: [], produces: {} },
    ],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, true)
  assert.equal(maxActive, 2)
})

await checkAsync('⑪ DAG retries only explicitly retry-safe capabilities', async () => {
  const runtime = makeRuntime()
  let attempts = 0
  runtime.tools.register({
    name: 'dag_retry',
    execute: async () => {
      attempts += 1
      return attempts === 1
        ? { isError: true, error: { message: 'transient' }, content: [{ type: 'text', text: 'transient' }] }
        : { isError: false, value: { ok: true }, content: [{ type: 'text', text: 'ok' }] }
    },
  })
  const definition = {
    name: 'plugin_console_dag_retry',
    description: 'Retry DAG',
    mode: 'dag',
    inputs: {},
    steps: [{ id: 'retry', tool: 'dag_retry', args: {}, requires: [], produces: {}, retries: 1, retrySafe: true }],
  }
  const result = await createCompositeTool(runtime, definition).execute({}, exec())
  assert.equal(result.ok, true)
  assert.equal(result.results[0].attempts, 2)
  assert.notEqual(runtime.calls[0].callId, runtime.calls[1].callId)
  await assert.rejects(
    () => createCompositeTool(runtime, { ...definition, steps: [{ ...definition.steps[0], retrySafe: false }] }).execute({}, exec()),
    /retrySafe=true/u,
  )
})

await checkAsync('⑫ DAG failure aborts parallel siblings and stops later steps', async () => {
  const runtime = makeRuntime()
  let siblingAborted = false
  runtime.tools.register({
    name: 'dag_fail',
    execute: async () => {
      await new Promise((resolve) => setImmediate(resolve))
      return { isError: true, error: { message: 'failed' }, content: [{ type: 'text', text: 'failed' }] }
    },
  })
  runtime.tools.register({
    name: 'dag_slow',
    execute: async (_args, { signal }) => new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ isError: false, value: {}, content: [] }), 1000)
      signal.addEventListener('abort', () => {
        siblingAborted = true
        clearTimeout(timer)
        resolve({ isError: true, error: { message: 'aborted' }, content: [{ type: 'text', text: 'aborted' }] })
      }, { once: true })
    }),
  })
  runtime.tools.register({ name: 'dag_later', execute: async () => ({ isError: false, value: {}, content: [] }) })
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_failure',
    description: 'Failure DAG',
    mode: 'dag',
    inputs: {},
    steps: [
      { id: 'fail', tool: 'dag_fail', args: {}, requires: [], produces: {} },
      { id: 'slow', tool: 'dag_slow', args: {}, requires: [], produces: {} },
      { id: 'later', tool: 'dag_later', args: {}, requires: ['fail'], produces: {} },
    ],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, false)
  assert.equal(siblingAborted, true)
  assert.equal(runtime.calls.some((call) => call.name === 'dag_later'), false)
})

await checkAsync('⑬ DAG rejects oversized artifacts without exposing their values', async () => {
  const runtime = makeRuntime()
  runtime.tools.register({
    name: 'dag_large',
    execute: async () => ({ isError: false, value: 'x'.repeat(1_000_001), content: [{ type: 'text', text: 'large' }] }),
  })
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_large',
    description: 'Large artifact DAG',
    mode: 'dag',
    inputs: {},
    steps: [{ id: 'large', tool: 'dag_large', args: {}, requires: [], produces: { data: 'value' } }],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, false)
  assert.match(result.results[0].error, /exceeds 1000000 bytes/u)
  assert.equal('artifacts' in result.results[0], false)
})

await checkAsync('⑭ DAG artifact references must match declared dependencies and outputs', async () => {
  const runtime = makeRuntime()
  const missing = createCompositeTool(runtime, {
    name: 'plugin_console_dag_missing_artifact',
    description: 'Missing artifact',
    mode: 'dag',
    inputs: {},
    steps: [{ id: 'consumer', tool: 'read_issue', args: { value: '${steps.missing.data}' }, requires: [], produces: {} }],
  })
  await assert.rejects(() => missing.execute({}, exec()), /missing artifact step/u)

  const undeclaredDependency = createCompositeTool(runtime, {
    name: 'plugin_console_dag_undeclared_dependency',
    description: 'Undeclared dependency',
    mode: 'dag',
    inputs: {},
    steps: [
      { id: 'producer', tool: 'read_issue', args: {}, requires: [], produces: { data: 'value' } },
      { id: 'consumer', tool: 'read_issue', args: { value: '${steps.producer.data}' }, requires: [], produces: {} },
    ],
  })
  await assert.rejects(() => undeclaredDependency.execute({}, exec()), /must require artifact producer/u)
})

await checkAsync('⑮ DAG timeout rejects a tool that ignores abort', async () => {
  const runtime = makeRuntime()
  runtime.tools.register({
    name: 'dag_ignores_abort',
    execute: async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      return { isError: false, value: { late: true }, content: [{ type: 'text', text: 'late' }] }
    },
  })
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_timeout',
    description: 'Timeout DAG',
    mode: 'dag',
    inputs: {},
    steps: [{ id: 'slow', tool: 'dag_ignores_abort', args: {}, requires: [], produces: {}, timeoutMs: 5 }],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, false)
  assert.match(result.results[0].error, /timed out/u)
})

await checkAsync('⑯ batch executor results are matched by callId', async () => {
  const runtime = makeRuntime({ batchApi: true })
  runtime.tools.execute = async (input) => {
    const call = input.calls[0]
    return {
      results: [
        { callId: 'wrong-call', result: { isError: true, error: { message: 'wrong result' }, content: [] } },
        { callId: call.id, result: { isError: false, value: { ok: true }, content: [{ type: 'text', text: 'ok' }] } },
      ],
    }
  }
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_batch_match',
    description: 'Batch match DAG',
    mode: 'dag',
    inputs: {},
    steps: [{ id: 'one', tool: 'read_issue', args: {}, requires: [], produces: {} }],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, true)
  runtime.tools.execute = async () => ({ results: [{ callId: 'wrong-call', result: { isError: false, value: { ok: true }, content: [] } }] })
  const mismatch = await tool.execute({}, exec())
  assert.equal(mismatch.ok, false)
  assert.match(mismatch.results[0].error, /no matching result/u)
})

await checkAsync('⑰ full-result artifacts are marked sensitive without exposing values', async () => {
  const runtime = makeRuntime()
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_sensitive',
    description: 'Sensitive artifact DAG',
    mode: 'dag',
    inputs: {},
    steps: [{ id: 'one', tool: 'read_issue', args: {}, requires: [], produces: { data: 'result' } }],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, true)
  assert.equal(result.results[0].artifacts[0].sensitive, true)
  assert.equal('data' in result.results[0], false)
})

await checkAsync('单次 DAG 交接按会话和产物隔离，不导出完整结果', async () => {
  const { mkdtempSync, rmSync, existsSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { armHandoff, receiveHandoff, cancelHandoff } = await import('../lib/server/agent/handoff.js')
  const previous = process.env.DSH_HOME
  const home = mkdtempSync(join(tmpdir(), 'dsh-handoff-'))
  process.env.DSH_HOME = home
  try {
    const runtime = makeRuntime()
    const config = { name: 'plugin_console_transfer', description: 'test', mode: 'dag', inputs: {},
      steps: [{ id: 'one', tool: 'read_issue', args: {}, requires: [], produces: { data: 'value', raw: 'result' } }] }
    const tool = createCompositeTool(runtime, config)
    const input = { from: 'agent-1', to: 'agent-2', composite: config.name, step: 'one', field: 'data', confirmed: true }
    await tool.execute({}, exec())
    assert.equal(existsSync(join(home, 'plugin-console', 'handoffs')), false)
    assert.throws(() => armHandoff({ ...input, confirmed: false }))
    const a = armHandoff(input)
    assert.throws(() => armHandoff(input), /EEXIST/)
    await tool.execute({}, { ...exec(), agent: { id: 'another' } })
    assert.throws(() => receiveHandoff(a.ticket, input.to), /ENOENT/)
    await tool.execute({}, exec())
    assert.throws(() => receiveHandoff(a.ticket, 'another'), /Destination mismatch/)
    assert.deepEqual(receiveHandoff(a.ticket, input.to), { ok: true })
    assert.throws(() => receiveHandoff(a.ticket, input.to), /ENOENT/)
    const b = armHandoff({ ...input, field: 'raw' })
    assert.equal((await tool.execute({}, exec())).ok, true)
    assert.match(runtime.lastError, /Ineligible/)
    assert.throws(() => receiveHandoff(b.ticket, input.to), /ENOENT/)
    cancelHandoff({ ...input, ...b })
    const c = armHandoff(input)
    await tool.execute({}, exec())
    assert.throws(() => receiveHandoff(c.ticket, input.to, Date.now() + 86400001), /Expired/)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    rmSync(home, { recursive: true, force: true })
  }
})

await checkAsync('⑱ DAG cancellation is bounded when a sibling never settles', async () => {
  const runtime = makeRuntime()
  runtime.tools.register({
    name: 'dag_fail_fast',
    execute: async () => {
      await new Promise((resolve) => setImmediate(resolve))
      return { isError: true, error: { message: 'failed' }, content: [] }
    },
  })
  runtime.tools.register({ name: 'dag_never_settles', execute: async () => new Promise(() => {}) })
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_never',
    description: 'Never-settling sibling',
    mode: 'dag',
    inputs: {},
    steps: [
      { id: 'fail', tool: 'dag_fail_fast', args: {}, requires: [], produces: {} },
      { id: 'never', tool: 'dag_never_settles', args: {}, requires: [], produces: {} },
    ],
  })
  const startedAt = Date.now()
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, false)
  assert.ok(Date.now() - startedAt < 1800)
  assert.match(result.results[1].error, /did not quiesce/u)
})

await checkAsync('⑲ late success after cancellation is not accepted as an artifact', async () => {
  const runtime = makeRuntime()
  let lateSideEffect = false
  runtime.tools.register({
    name: 'dag_fail_late',
    execute: async () => {
      await new Promise((resolve) => setImmediate(resolve))
      return { isError: true, error: { message: 'failed' }, content: [] }
    },
  })
  runtime.tools.register({
    name: 'dag_late_success',
    execute: async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      lateSideEffect = true
      return { isError: false, value: { secret: 'late' }, content: [{ type: 'text', text: 'late' }] }
    },
  })
  const tool = createCompositeTool(runtime, {
    name: 'plugin_console_dag_late',
    description: 'Late success DAG',
    mode: 'dag',
    inputs: {},
    steps: [
      { id: 'fail', tool: 'dag_fail_late', args: {}, requires: [], produces: {} },
      { id: 'late', tool: 'dag_late_success', args: {}, requires: [], produces: { data: 'value' } },
    ],
  })
  const result = await tool.execute({}, exec())
  assert.equal(result.ok, false)
  assert.equal(lateSideEffect, true)
  assert.equal(result.results[1].isError, true)
  assert.equal('artifacts' in result.results[1], false)
})


await checkAsync('artifact snapshots: metadata-only list, non-destructive read, size/sensitive/TTL/path guards', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const os = await import('node:os')
  const { publishArtifacts, listArtifacts, readArtifact } = await import('../lib/server/agent/artifact-store.js')
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-artifact-store-'))
  const dir = path.join(home, 'plugin-console', 'artifacts')
  try {
    const secretMarker = 'PRIVATE_SNAPSHOT_VALUE_9f3a'
    const many = Array.from({ length: 35 }, (_, i) => ({
      step: 's' + i, field: i === 0 ? 'body' : 'out',
      value: i === 0 ? secretMarker + ' hello world' : { title: 'JSON_DOC_' + i, idx: i },
    }))
    const res1 = publishArtifacts({ home, from: 'session-a', composite: 'plugin_console_demo', fields: many })
    assert.equal(res1.published, 30)
    assert.equal(res1.skipped, 5, 'items beyond 30 per publish are skipped: ' + JSON.stringify(res1))
    const items = listArtifacts({ home, limit: 50 })
    assert.equal(items.length, 30)
    const listedText = JSON.stringify(items)
    assert.ok(!listedText.includes(secretMarker), 'list must never include artifact values')
    assert.ok(!listedText.includes('JSON_DOC_'), 'list never leaks JSON payloads')
    for (const item of items) {
      for (const k of ['id', 'from', 'composite', 'step', 'field', 'bytes', 'sha256', 'createdAt', 'expiresAt']) assert.ok(k in item, 'meta key ' + k)
      assert.equal('value' in item, false)
      assert.match(item.sha256, /^[0-9a-f]{64}$/u)
    }

    const resBad = publishArtifacts({ home, from: 'session-a', composite: 'plugin_console_demo', fields: [
      { step: 's1', field: 'secret', value: { sensitive: true, token: 'NEVER_EXPORT_ME' } },
      { step: 's1', field: 'huge', value: 'x'.repeat(256 * 1024 + 1) },
      { step: 's1', field: 'hugeJson', value: { data: 'y'.repeat(256 * 1024 + 1) } },
      { step: '../escape', field: 'bad', value: 'nope' },
    ] })
    assert.deepEqual(resBad, { published: 0, skipped: 4 })
    assert.equal(listArtifacts({ home }).length, 30)

    const target = items.find((i) => i.field === 'body')
    const first = readArtifact({ home, id: target.id })
    const second = readArtifact({ home, id: target.id })
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    assert.deepEqual(first.item, second.item)
    assert.ok(first.item.value.includes(secretMarker))
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith(target.id)), 'file still exists after two reads (non-destructive)')

    for (const badId of ['../secret', '..%2f', 'a/b', '..', 'short', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz']) {
      const r = readArtifact({ home, id: badId })
      assert.equal(r.ok, false, 'rejected traversal/invalid id: ' + badId)
    }
    assert.equal(readArtifact({ home, id: '00000000-0000-0000-0000-000000000000' }).ok, false)

    const targetFile = path.join(dir, target.id + '.json')
    const tampered = JSON.parse(fs.readFileSync(targetFile, 'utf8'))
    tampered.value = 'tampered-payload'
    fs.writeFileSync(targetFile, JSON.stringify(tampered), 'utf8')
    assert.equal(readArtifact({ home, id: target.id }).ok, false)

    const ttlHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-artifact-ttl-'))
    publishArtifacts({ home: ttlHome, from: 'a', composite: 'c', fields: [{ step: 's', field: 'f', value: 'ttl-value' }] })
    const ttlDir = path.join(ttlHome, 'plugin-console', 'artifacts')
    const ttlFile = path.join(ttlDir, fs.readdirSync(ttlDir)[0])
    const oldDate = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
    fs.utimesSync(ttlFile, oldDate, oldDate)
    assert.equal(listArtifacts({ home: ttlHome }).length, 0)
    assert.equal(fs.existsSync(ttlFile), false)
    fs.rmSync(ttlHome, { recursive: true, force: true })

    const capHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-artifact-cap-'))
    const capDir = path.join(capHome, 'plugin-console', 'artifacts')
    fs.mkdirSync(capDir, { recursive: true })
    const now = Date.now()
    for (let i = 0; i < 505; i += 1) {
      const id = '00000000-0000-4000-8000-' + String(i).padStart(12, '0')
      fs.writeFileSync(path.join(capDir, id + '.json'), JSON.stringify({ id, from: 'a', composite: 'c', step: 's', field: 'f', bytes: 1, sha256: '0'.repeat(64), createdAt: now - (600 - i) * 1000, expiresAt: now + 100000, value: i }), 'utf8')
    }
    publishArtifacts({ home: capHome, from: 'a', composite: 'c', fields: [{ step: 's', field: 'trigger', value: 'ok' }] })
    const remaining = fs.readdirSync(capDir).filter((n) => n.endsWith('.json')).length
    assert.ok(remaining <= 500, 'artifact file count capped at 500, got ' + remaining)
    fs.rmSync(capHome, { recursive: true, force: true })
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

await checkAsync('composite DAG publishes non-sensitive snapshots and artifact routes enforce read-only contract', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const os = await import('node:os')
  const { listArtifacts } = await import('../lib/server/agent/artifact-store.js')
  const { routeToolGovernanceArtifactsList, routeToolGovernanceArtifactRead } = await import('../lib/server/routes/artifacts.js')
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-artifact-dag-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const callRes = () => ({ status: null, body: null, writeHead(code) { this.status = code }, end(text) { this.body = JSON.parse(text) } })
  try {
    const runtime = makeRuntime()
    runtime.artifactHome = home
    runtime.tools.register({
      name: 'produce_sources',
      execute: async () => ({ isError: false, value: { answer: 'VALUE_ONLY_XYZ' }, content: [{ type: 'text', text: 'TEXT_ART_XYZ' }] }),
    })
    const def = {
      name: 'plugin_console_artifact_dag', description: 'artifact snapshot test', mode: 'dag', inputs: {},
      steps: [{ id: 'one', tool: 'produce_sources', args: {}, requires: [], produces: { val: 'value', txt: 'text', raw: 'result', body: 'content' } }],
    }
    const tool = createCompositeTool(runtime, def)
    const out = await tool.execute({}, exec())
    assert.equal(out.ok, true, JSON.stringify(out))
    const items = listArtifacts({ home })
    assert.deepEqual(items.map((i) => i.field).sort(), ['txt', 'val'], 'only text/value published, result & content excluded')

    const rList = callRes()
    await routeToolGovernanceArtifactsList({}, rList, { body: {} })
    assert.equal(rList.status, 200)
    assert.equal(rList.body.ok, true)
    assert.equal(rList.body.items.length, 2)
    assert.ok(!JSON.stringify(rList.body.items).includes('VALUE_ONLY_XYZ'))

    const rRead = callRes()
    await routeToolGovernanceArtifactRead({}, rRead, { body: { id: items[0].id } })
    assert.equal(rRead.status, 200)
    assert.equal(rRead.body.ok, true)
    assert.ok(rRead.body.item.value !== undefined)

    const rBad = callRes()
    await routeToolGovernanceArtifactRead({}, rBad, { body: { id: '../../etc/passwd' } })
    assert.equal(rBad.status, 400)
    assert.equal(rBad.body.ok, false)

    const rMissing = callRes()
    await routeToolGovernanceArtifactRead({}, rMissing, { body: { id: '11111111-1111-4111-8111-111111111111' } })
    assert.equal(rMissing.status, 200)
    assert.equal(rMissing.body.ok, false)

    // Child composite executions (exec.parent set) never publish snapshots.
    await tool.execute({}, { ...exec(), parent: Symbol('parent-call'), token: Symbol('child-token') })
    assert.equal(listArtifacts({ home }).length, 2)
  } finally {
    process.env.DSH_HOME = prevHome
    fs.rmSync(home, { recursive: true, force: true })
  }
})

console.log(`\n${passed} passed`)
process.exit(process.exitCode ?? 0)