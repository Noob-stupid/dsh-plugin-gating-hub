// 在线成对 episode 执行器：仅在 --live 下由入口动态 import，负责 HTTP 预算、断点续跑与逐请求统计。
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, rmSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { ALL_SCHEMAS, CORE_TOOLS, GOV_SEARCH_SCHEMA } from './eval-e2e-paired-schemas.mjs'
import { createBaseState, executeDomainTool, executeCoreTool } from './eval-e2e-paired-tools.mjs'
import { TASKS } from './eval-e2e-paired-tasks.mjs'
import { catalog, searchCatalog, runSelectActiveTools, currentCodeSha } from './eval-e2e-paired-gov.mjs'

const MAX_STEPS = 10
const REQ_TIMEOUT_MS = 90000
const SYSTEM_PROMPT = '你是执行插件域任务的 Agent。只使用当前提供的工具，不要向用户提问。涉及领域状态、记忆、对端、看板、插件、技能或 3D 场景的信息与操作必须使用相应领域工具完成，不要凭空编造数值或 ID。工作区就是工具默认目录，结果文件 result.json 写到工作区根目录（path 用 result.json）。完成后简短回复 DONE。'

function aggregateRows(rows, model, budgetState, budgetExceeded, withSearch) {
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
  const arms = {}
  for (const arm of ['baseline', 'governed']) {
    const list = rows.filter((r) => r.arm === arm)
    const n = list.length
    arms[arm] = {
      n,
      successCount: list.filter((r) => r.success).length,
      successRatePct: n ? Number(((list.filter((r) => r.success).length / n) * 100).toFixed(2)) : 0,
      avgSteps: Number(avg(list.map((r) => r.steps)).toFixed(2)),
      avgInitialVisibleTools: Number(avg(list.map((r) => r.initialVisibleCount)).toFixed(2)),
      avgSchemaBytesPerStep: Math.round(avg(list.map((r) => r.avgSchemaBytesPerStep))),
      totalPromptTokens: list.reduce((a, r) => a + r.usage.promptTokens, 0),
      avgPromptTokens: Math.round(avg(list.map((r) => r.usage.promptTokens))),
      totalCompletionTokens: list.reduce((a, r) => a + r.usage.completionTokens, 0),
      avgCompletionTokens: Math.round(avg(list.map((r) => r.usage.completionTokens))),
      cacheHitTokens: list.reduce((a, r) => a + r.usage.cacheHitTokens, 0),
      budgetTruncatedEvents: list.reduce((a, r) => a + r.budgetTruncatedCount, 0),
      searchCalls: list.reduce((a, r) => a + r.searchCalls, 0),
      errorEpisodes: list.filter((r) => r.error !== null).length,
      finishReasons: list.reduce((acc, r) => { for (const f of r.finishReasons) acc[String(f)] = (acc[String(f)] ?? 0) + 1; return acc }, {}),
    }
  }
  const b = arms.baseline.avgPromptTokens
  const g = arms.governed.avgPromptTokens
  return {
    model, withSearch, generatedAt: new Date().toISOString(), httpCount: budgetState.httpCount, budgetExceeded,
    promptTokensSavedPct: b ? Number(((1 - g / b) * 100).toFixed(2)) : 0,
    arms,
  }
}

export async function runLive(opts) {
  const { outDir, model, runs, budget, maxTokens, concurrency, key, smoke, taskFilter, withSearch = true } = opts
  const baseURL = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/u, '')
  const budgetFile = join(outDir, 'http-budget.json')
  const budgetState = existsSync(budgetFile) ? JSON.parse(readFileSync(budgetFile, 'utf8')) : { httpCount: 0 }
  let budgetExceeded = false
  const saveBudget = () => {
    writeFileSync(budgetFile + '.tmp', JSON.stringify(budgetState, null, 2), 'utf8')
    renameSync(budgetFile + '.tmp', budgetFile)
  }
  saveBudget()
  const runsFile = join(outDir, 'runs.jsonl')
  const cached = new Map()
  if (existsSync(runsFile)) {
    for (const line of readFileSync(runsFile, 'utf8').split(/\r?\n/u)) {
      if (!line.trim()) continue
      try { const row = JSON.parse(line); cached.set([row.taskId, row.arm, row.model, row.withSearch !== false, row.run].join('|'), row) } catch {}
    }
  }
  const openAiToolByName = new Map(ALL_SCHEMAS.map((s) => [s.name, { type: 'function', function: { name: s.name, description: s.description, parameters: s.parameters } }]))
  const orderedDomainNames = ALL_SCHEMAS.map((s) => s.name)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  async function askLLM(messages, tools, stat, reqLog) {
    let lastErr = null
    for (let attempt = 0; attempt <= 2; attempt += 1) {
      if (budgetState.httpCount >= budget) {
        budgetExceeded = true
        const err = new Error('HARD_BUDGET_EXCEEDED at ' + budgetState.httpCount)
        err.budget = true
        throw err
      }
      budgetState.httpCount += 1
      stat.httpRequests += 1
      saveBudget()
      try {
        const res = await fetch(baseURL + '/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
          body: JSON.stringify({ model, temperature: 0, max_tokens: maxTokens, tools, tool_choice: 'auto', messages }),
          signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
        })
        stat.httpStatuses[String(res.status)] = (stat.httpStatuses[String(res.status)] ?? 0) + 1
        if (!res.ok) {
          const bodyText = (await res.text()).slice(0, 400)
          lastErr = new Error('HTTP ' + res.status + ' ' + bodyText)
          reqLog.push({ attempt, httpStatus: res.status, error: lastErr.message.slice(0, 200) })
          if (attempt < 2 && !budgetExceeded) { stat.retries += 1; await sleep(1500 * 2 ** attempt); continue }
          throw lastErr
        }
        const data = await res.json()
        stat.successfulResponses += 1
        const u = data.usage ?? {}
        const pt = Number(u.prompt_tokens ?? 0), ct = Number(u.completion_tokens ?? 0)
        const ch = Number(u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0)
        stat.promptTokens += pt; stat.completionTokens += ct
        stat.totalTokens += Number(u.total_tokens ?? pt + ct)
        stat.cacheHitTokens += ch
        stat.cacheMissTokens += Number(u.prompt_cache_miss_tokens ?? Math.max(0, pt - ch))
        const finishReason = data?.choices?.[0]?.finish_reason ?? null
        reqLog.push({ attempt, httpStatus: res.status, finishReason, promptTokens: pt, completionTokens: ct, cacheHitTokens: ch })
        return data
      } catch (e) {
        if (e?.budget) throw e
        lastErr = e
        if (attempt < 2 && !budgetExceeded) { stat.retries += 1; await sleep(1500 * 2 ** attempt); continue }
        throw lastErr
      }
    }
    throw lastErr ?? new Error('askLLM failed')
  }

  async function runEpisode(task, arm, run) {
    const workDir = join(outDir, 'workspaces', `${task.id}-${arm}-r${run}`)
    rmSync(workDir, { recursive: true, force: true })
    mkdirSync(workDir, { recursive: true })
    writeFileSync(join(workDir, 'state.json'), JSON.stringify(createBaseState(), null, 2), 'utf8')
    const codeSha = currentCodeSha()
    const stickyBase = arm === 'governed' ? runSelectActiveTools(task.prompt, []) : []
    const visibleOrder = arm === 'governed' ? [...stickyBase] : orderedDomainNames.slice()
    // 生产 runtime 在 selectActiveTools 之外另行挂载治理工具；--no-search 时不挂载以复现主对照纯首轮口径
    if (arm === 'governed' && withSearch && !visibleOrder.includes('plugin_console_tool_search')) visibleOrder.push('plugin_console_tool_search')
    const activatedSet = new Set()
    const stat = { httpRequests: 0, successfulResponses: 0, retries: 0, httpStatuses: {}, promptTokens: 0, completionTokens: 0, totalTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 }
    const messages = [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: task.prompt }]
    let steps = 0, searchCalls = 0, searchEmpty = 0, toolMisses = 0, domainToolCalls = 0, coreToolCalls = 0
    let hitStepLimit = false, budgetAborted = false, error = null, finalText = ''
    const calledTools = [], finishReasons = [], searchQueries = [], requestLog = [], perStepSchemaBytes = []
    let budgetTruncatedCount = 0, everOfferedSearch = false, initialOfferedCount = 0
    while (steps < MAX_STEPS) {
      if (budgetExceeded) { budgetAborted = true; error = 'budget_exceeded'; break }
      const offeredNames = arm === 'baseline' ? orderedDomainNames.slice() : visibleOrder.slice()
      const tools = offeredNames.map((n) => n === 'plugin_console_tool_search' ? GOV_SEARCH_SCHEMA : openAiToolByName.get(n))
      if (steps === 0) initialOfferedCount = offeredNames.length
      if (offeredNames.includes('plugin_console_tool_search')) everOfferedSearch = true
      perStepSchemaBytes.push(Buffer.byteLength(JSON.stringify(tools), 'utf8'))
      steps += 1
      let data
      try { data = await askLLM(messages, tools, stat, requestLog) } catch (e) {
        error = String(e?.message ?? e).slice(0, 500)
        if (e?.budget || budgetExceeded) { budgetExceeded = true; budgetAborted = true }
        break
      }
      const choice = data?.choices?.[0] ?? {}
      const msg = choice.message ?? {}
      const finishReason = choice.finish_reason ?? null
      finishReasons.push(finishReason)
      if (finishReason === 'length') budgetTruncatedCount += 1
      const tcs = Array.isArray(msg.tool_calls) ? msg.tool_calls : []
      if (tcs.length === 0) { finalText = String(msg.content ?? ''); break }
      messages.push({ role: 'assistant', content: msg.content ?? '', tool_calls: tcs })
      for (const call of tcs) {
        const name = String(call?.function?.name ?? '')
        calledTools.push(name)
        let args = {}
        try { args = JSON.parse(call?.function?.arguments || '{}') } catch { args = { __parse_error: true } }
        let out
        if (name === 'plugin_console_tool_search' && arm === 'governed') {
          searchCalls += 1
          const q = String(args.query ?? '').trim()
          searchQueries.push(q)
          if (!q) out = { text: JSON.stringify({ error: 'query is required and must be non-empty' }) }
          else {
            const found = searchCatalog(catalog, q, args.limit ?? 8)
            if (found.items.length === 0) searchEmpty += 1
            for (const item of found.items) { activatedSet.add(item.name); if (!visibleOrder.includes(item.name)) visibleOrder.push(item.name) }
            const schemas = found.items.map((it) => ({ name: it.name, description: it.description, parameters: openAiToolByName.get(it.name)?.function?.parameters }))
            out = { text: JSON.stringify({ query: q, total: found.total, items: found.items, fullSchemas: schemas, note: '命中工具的完整参数 schema 如上所示，并已加入下一轮工具列表，可直接调用。' }) }
          }
        } else if (!offeredNames.includes(name)) {
          toolMisses += 1
          out = { text: 'Tool "' + name + '" is not currently exposed in the tool list. Use plugin_console_tool_search (if available) or choose from visible tools.' }
        } else if (CORE_TOOLS.includes(name)) { coreToolCalls += 1; out = executeCoreTool(workDir, name, args) }
        else if (catalog.has(name)) { domainToolCalls += 1; out = executeDomainTool(workDir, name, args) }
        else out = { text: 'Unknown tool: ' + name }
        messages.push({ role: 'tool', tool_call_id: call.id, content: String(out.text).slice(0, 14000) })
      }
      if (steps >= MAX_STEPS) hitStepLimit = true
    }
    const grade = task.grade(workDir)
    return {
      key: [task.id, arm, model, withSearch, run].join('|'), taskId: task.id, domain: task.domain, arm, run, model, withSearch, codeSha,
      success: error === null && grade.ok === true, gradeOk: grade.ok,
      failedChecks: grade.checks.filter((c) => !c.pass).map((c) => c.name),
      steps, domainToolCalls, coreToolCalls, calledTools, searchCalls, searchEmpty, searchQueries, toolMisses,
      initialVisibleCount: initialOfferedCount, searchOffered: everOfferedSearch,
      avgSchemaBytesPerStep: perStepSchemaBytes.length ? Math.round(perStepSchemaBytes.reduce((a, b) => a + b, 0) / perStepSchemaBytes.length) : 0,
      hitStepLimit, budgetAborted, budgetTruncatedCount, finishReasons, requestLog, error,
      finalText: finalText.slice(0, 500), usage: { ...stat }, finishedAt: new Date().toISOString(),
    }
  }

  const taskPool = taskFilter?.length ? TASKS.filter((t) => taskFilter.includes(t.id)) : TASKS
  const items = []
  for (const t of (smoke ? taskPool.filter((x) => ['T02', 'T05'].includes(x.id)) : taskPool)) {
    for (const arm of ['baseline', 'governed']) for (let run = 1; run <= (smoke ? 1 : runs); run += 1) items.push({ task: t, arm, run })
  }
  const pending = items.filter((it) => !cached.has([it.task.id, it.arm, model, withSearch, it.run].join('|')))
  console.log(JSON.stringify({ mode: smoke ? 'smoke' : 'full', withSearch, totalItems: items.length, cachedReused: items.length - pending.length, pending: pending.length, httpCountStart: budgetState.httpCount, budget, codeSha: currentCodeSha() }))
  let cursor = 0, doneCount = 0
  async function worker() {
    while (cursor < pending.length && !budgetExceeded) {
      const it = pending[cursor]; cursor += 1
      const row = await runEpisode(it.task, it.arm, it.run)
      appendFileSync(runsFile, JSON.stringify(row) + '\n', 'utf8')
      cached.set(row.key, row)
      doneCount += 1
      console.log(JSON.stringify({ i: doneCount, id: row.taskId, arm: row.arm, run: row.run, ok: row.success, steps: row.steps, searches: row.searchCalls, promptTokens: row.usage.promptTokens, finishReasons: row.finishReasons, budgetTruncatedCount: row.budgetTruncatedCount, error: row.error }))
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  const allRows = [...cached.values()].filter((r) => r.model === model && (r.withSearch !== false) === withSearch)
  const summary = aggregateRows(allRows, model, budgetState, budgetExceeded, withSearch)
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8')
  return summary
}
