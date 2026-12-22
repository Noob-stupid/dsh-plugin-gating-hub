// From the repository root, run: node path/to/run.mjs [--verify | --json | --baseline]
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const fixture = read('fixture.json')
const { pairs, hardware, switchIds, recentResults, reverseRequests } = fixture
const cross = switchIds.map(id => pairs.find(t => t.id === id))
const memory = pairs.find(t => t.id === 'mem-search')
assert.equal(new Set(pairs.map(t => t.id)).size, 13)
assert.equal(new Set(cross).size, 8)
assert.ok(cross.every(Boolean))
assert.ok(pairs.every(t => t.expected.length && t.text && t.paraphrase))
const moduleURL = file => pathToFileURL(resolve('lib/server/agent', file)).href

// Each policy runs in a separate process. Only the two experiments intercept policy.js.
const mode = process.argv[2]
if (mode === '--worker') {
  const variant = process.argv[3]
  const scenario = process.argv[4]
  const regression = scenario !== undefined
  assert.ok(!regression || (variant === 'baseline' && ['regression', 'manual-shared'].includes(scenario)), 'Invalid regression scenario')
  const dir = mkdtempSync(join(tmpdir(), 'dsh-routing-repro-'))
  process.env.DSH_HOME = dir
  try {
    // Production defaults remain untouched; only the historical control opts into sharing.
    if (scenario === 'manual-shared') {
      const { writeToolGovernanceConfig } = await import(moduleURL('../domain/tool-governance-store.js'))
      const stored = writeToolGovernanceConfig({ sharedTools: ['hw_run_simulation'] }, { home: dir })
      assert.equal(stored.ok, true, stored.error)
    }
    if (variant !== 'baseline') {
      const { registerHooks } = await import('node:module')
      const target = moduleURL('policy.js')
      let patched = false
      registerHooks({
        load(url, ctx, next) {
          const result = next(url, ctx)
          if (url !== target) return result
          let source = String(result.source).replaceAll('\r\n', '\n')
          const activated = '  for (const name of activatedTools) addWithDependencies(name)'
          const recent = '  for (const name of recentTools) add(name)'
          const end = '  return items.filter((item) => selected.has(item.name))'
          const old = activated + '\n' + recent
          assert.ok(source.includes(old) && source.includes(end), 'Policy changed. Run --baseline or review the experiment.')
          if (variant === 'recent2') {
            source = source.replace(recent, '  for (const name of recentTools.slice(0, 2)) add(name)')
          } else {
            assert.equal(variant, 'pdf')
            // Historical prototype kept the LAST two distinct entries of the merged list.
            source = source.replace(old, [
              '  const prior = [...new Set([...activatedTools, ...recentTools])]',
              '  for (const name of prior.slice(-2)) addWithDependencies(name)',
            ].join('\n')).replace(end, '  for (const name of prior) addWithDependencies(name)\n' + end)
          }
          patched = true
          return { ...result, source }
        },
      })
      await import(moduleURL('runtime.js'))
      assert.ok(patched, 'Experiment was not applied')
    }
    const runtime = await import(moduleURL('runtime.js'))
    console.log(JSON.stringify(await measure(runtime, { regression })))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
} else {
  assert.ok([undefined, '--verify', '--json', '--baseline'].includes(mode), 'Invalid option')
  const report = {}
  for (const variant of mode === '--baseline' ? ['baseline'] : ['baseline', 'recent2', 'pdf']) {
    const args = [fileURLToPath(import.meta.url), '--worker', variant]
    const data = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }))
    report[variant] = data
    if (mode === '--json') continue
    const score = rows => rows.filter(r => !r.missing.length).length + '/' + rows.length
    console.log(variant, 'original', score(data.original), 'paraphrase', score(data.paraphrase),
      'requested 0/3/6/9', data.switches.map(s => score(s.rows)).join(' '),
      'recent only', score(data.recentOnly.rows))
    console.log('  hardware available immediately after each request:',
      data.switches.filter(s => s.result).map(s => s.result.activated.length + '/' + s.count).join(' '))
    console.log('  deferred on hardware re-request / memory request:', data.reverse.map(r => r.deferred))
  }
  if (mode === '--json') console.log(JSON.stringify(report, null, 2))
  if (mode === '--verify') {
    assert.deepEqual(report, read('reference.json'))
    console.log('MATCH', fixture.source)
  }
}

async function measure({ startToolGovernance, stopToolGovernance, getToolGovernanceState }, { regression }) {
  const agent = { id: 'test', ctx: {} }
  const defs = new Map(fixture.schemas.filter(s => !fixture.governance.includes(s.name)).map(s => [s.name, s]))
  const rules = new Set()
  const events = new Map()
  const register = d => { defs.set(d.name, d); return () => defs.delete(d.name) }
  const restrict = r => { rules.add(r); return () => rules.delete(r) }
  const schemas = a => [...defs.values()]
    .filter(t => !a || [...rules].every(r => !r.deny?.includes(t.name)))
    .map(({ name, description, parameters }) => ({ name, description, parameters }))
  agent.ctx.tools = { restrict }
  const host = { tools: { schemas, get: n => defs.get(n), register, restrict }, agents: { roots: () => [agent] } }
  const ctx = { get: k => host[k], on(k, fn) { events.set(k, fn); return () => events.delete(k) } }
  const send = content => events.get('agent/inbox/inserted')({ agent, message: { role: 'user', content } })
  const activate = names => defs.get('plugin_console_tool_activate').execute({ names }, { agent })
  const readExposure = () => {
    const names = schemas(agent).map(s => s.name)
    const visible = names.filter(n => !fixture.core.includes(n))
    if (!regression) return { visible }
    const state = getToolGovernanceState()
    return {
      visible, governance: names.filter(n => fixture.governance.includes(n)),
      shared: state.sharedPool.map(s => s.name), capEnforced: state.capEnforced,
    }
  }
  const probe = (tasks, key = 'text') => tasks.map(t => {
    send(t[key])
    const exposure = readExposure()
    return { id: t.id, ...exposure, missing: t.expected.filter(n => !exposure.visible.includes(n)) }
  })
  const snapshot = () => {
    const { activatedTools, recentTools } = getToolGovernanceState().agents[0]
    return { activated: [...activatedTools], recent: [...recentTools] }
  }
  const start = () => startToolGovernance(ctx, { legacyExistingAgents: false })
  try {
    start()
    const state = getToolGovernanceState()
    assert.equal(state.mode, 'full')
    const report = {
      maxActiveTools: state.config.maxActiveTools, shared: state.sharedPool.map(s => s.name),
      original: probe(pairs), paraphrase: probe(pairs, 'paraphrase'), switches: [],
    }
    if (regression) {
      report.sharedEntries = state.sharedPool
      report.simulationNegatives = probe([
        { id: 'android-ordering', text: '帮我做个安卓订餐界面', expected: [] },
        { id: 'simulation-only', text: '模拟圆桌会议', expected: [] },
        { id: 'circuit-only', text: '看看电路原理图', expected: [] },
        { id: 'memory', text: '把这段结论写进记忆文件并记住', expected: [] },
      ])
    }
    send(memory.text)
    for (const count of fixture.activateFirst) {
      const result = count ? await activate(hardware.slice(0, count)) : null
      const immediate = regression && count ? { immediate: readExposure() } : {}
      report.switches.push({ count, result, ...immediate, ...snapshot(), rows: probe(cross) })
    }
    stopToolGovernance()
    start()
    send('让我看看当前硬件装配有哪些器件和连线')
    for (const [i, name] of recentResults.entries()) {
      events.get('tools/result')({ agent, name, callId: 't' + i }, { isError: false })
    }
    report.recentOnly = { ...snapshot(), rows: probe(cross) }
    stopToolGovernance()
    start()
    const initialActivation = await activate(hardware)
    if (regression) report.reverseInitial = { result: initialActivation, ...readExposure() }
    send(memory.text)
    report.reverse = []
    if (regression) report.reverseExposures = []
    for (const request of reverseRequests) {
      report.reverse.push(await activate(request))
      if (regression) report.reverseExposures.push(readExposure())
    }
    return report
  } finally {
    stopToolGovernance()
  }
}
