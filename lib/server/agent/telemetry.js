import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { isAbsolute, normalize } from 'node:path'
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

function emptyTelemetrySummary() {
  return {
    totalEvents: 0,
    toolCalls: 0,
    unknownCalls: 0,
    inactiveCalls: 0,
    failedCalls: 0,
    avgDurationMs: null,
    lastSchemaBytes: null,
    lastActiveCount: null,
    persistedEvents: 0,
    writeErrors: 0,
  }
}

function createTelemetry({ maxEvents = 500, file = null, maxFileBytes = 1024 * 1024, maxFiles = 3 } = {}) {
  const events = []
  const starts = new Map()
  const episodes = new WeakMap()
  function beginTask(agent, mode) {
    if (agent && typeof agent === 'object') episodes.set(agent, { episodeId: randomUUID(), mode })
  }
  const salt = randomBytes(32)
  // 只在本进程内关联相同工作区，不记录路径，也不将指纹写入日志。
  function projectKey(agent) {
    try {
      const cwd = agent?.session?.header?.cwd
      if (typeof cwd !== 'string' || !isAbsolute(cwd)) return null
      const dir = normalize(cwd).replace(/[\\/]$/u, '')
      return createHmac('sha256', salt).update(process.platform === 'win32' ? dir.toLowerCase() : dir).digest('hex')
    } catch { return null }
  }
  const limit = Math.max(50, Number(maxEvents) || 500)
  const byteLimit = Math.max(4096, Number(maxFileBytes) || 1024 * 1024)
  const rotations = Math.max(1, Number(maxFiles) || 3)
  let persistedEvents = 0
  let writeErrors = 0

  function rotate() {
    if (file === null || !existsSync(file)) return true
    try {
      rmSync(`${file}.${rotations}`, { force: true })
      for (let index = rotations - 1; index >= 1; index -= 1) {
        const from = `${file}.${index}`
        if (existsSync(from)) renameSync(from, `${file}.${index + 1}`)
      }
      renameSync(file, `${file}.1`)
      return true
    } catch {
      return false
    }
  }

  function persist(line) {
    if (file === null) return
    try {
      mkdirSync(dirname(file), { recursive: true })
      const size = existsSync(file) ? statSync(file).size : 0
      if (size > 0 && size + Buffer.byteLength(line, 'utf8') > byteLimit && !rotate()) {
        writeErrors += 1
        return
      }
      appendFileSync(file, line, 'utf8')
      persistedEvents += 1
    } catch {
      writeErrors += 1
    }
  }

  function record(event) {
    if (event === null || typeof event !== 'object') return
    const safe = {
      at: Date.now(),
      kind: typeof event.kind === 'string' ? event.kind : 'unknown',
      tool: typeof event.tool === 'string' ? event.tool : null,
      callId: typeof event.callId === 'string' ? event.callId : null,
      agentId: typeof event.agentId === 'string' ? event.agentId : null,
      durationMs: Number.isFinite(event.durationMs) ? Math.max(0, Math.round(event.durationMs)) : null,
      isError: event.isError === true,
      errorCode: typeof event.errorCode === 'string' ? event.errorCode : null,
      contentBytes: Number.isFinite(event.contentBytes) ? Math.max(0, Math.round(event.contentBytes)) : null,
      activeCount: Number.isFinite(event.activeCount) ? Math.max(0, Math.round(event.activeCount)) : null,
      schemaBytes: Number.isFinite(event.schemaBytes) ? Math.max(0, Math.round(event.schemaBytes)) : null,
      known: event.known === true,
      active: event.active === true,
    }
    if (event.kind === 'execute' && event.projectKey) Object.defineProperty(safe, 'projectKey', { value: event.projectKey })
    if (event.kind === 'execute' && typeof event.episodeId === 'string') {
      safe.episodeId = event.episodeId
      safe.mode = event.mode
    }
    events.push(safe)
    if (events.length > limit) events.splice(0, events.length - limit)
    persist(`${JSON.stringify(safe)}\n`)
  }

  function start(exec) {
    // 被取消的调用可能永远收不到 result，不能无限保留计时器记录。
    if (!starts.has(exec.callId) && starts.size >= limit) starts.delete(starts.keys().next().value)
    starts.set(exec.callId, { at: Date.now(), episode: episodes.get(exec.agent) })
  }

  function finish(exec, result) {
    const start = starts.get(exec.callId)
    starts.delete(exec.callId)
    return {
      projectKey: projectKey(exec.agent),
      ...start?.episode,
      durationMs: start === undefined ? null : Date.now() - start.at,
      isError: result?.isError === true,
      errorCode: result?.error?.info?.code ?? result?.error?.name ?? null,
      contentBytes: Array.isArray(result?.content)
        ? result.content.reduce((sum, block) => sum + (typeof block?.text === 'string' ? Buffer.byteLength(block.text, 'utf8') : 0), 0)
        : 0,
    }
  }

  function summary() {
    const calls = events.filter((event) => event.kind === 'selection')
    const executions = events.filter((event) => event.kind === 'execute')
    const durations = executions.map((event) => event.durationMs).filter((value) => value !== null)
    const errors = events.filter((event) => event.kind === 'result' && event.isError)
    return {
      totalEvents: events.length,
      toolCalls: calls.length,
      unknownCalls: calls.filter((event) => !event.known).length,
      inactiveCalls: calls.filter((event) => event.known && !event.active).length,
      failedCalls: errors.length,
      avgDurationMs: durations.length === 0 ? null : Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length),
      lastSchemaBytes: [...events].reverse().find((event) => event.kind === 'exposure')?.schemaBytes ?? null,
      lastActiveCount: [...events].reverse().find((event) => event.kind === 'exposure')?.activeCount ?? null,
      persistedEvents,
      writeErrors,
    }
  }

  function recent(count = 20) {
    return events.slice(-Math.min(limit, Math.max(1, Number(count) || 20)))
  }

  return { record, start, finish, summary, recent, beginTask }
}

export { createTelemetry, emptyTelemetrySummary }
