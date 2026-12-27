// Isolated DSH tool registry. Load official schemas, never invoke their original implementations.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compactForProbe } from './host-schema-descriptions.mjs'
import { hostCatalog, hostTasks } from './eval-host-catalog.mjs'
import { DOMAIN_SCHEMAS } from './eval-e2e-paired-schemas.mjs'

export function budgetReport({ fullBytes, visibleBytes, reservedBytes }) {
  if (![fullBytes, visibleBytes, reservedBytes].every(Number.isSafeInteger) || fullBytes <= 0 ||
    reservedBytes < 0 || reservedBytes > visibleBytes || visibleBytes > fullBytes) throw new Error('Invalid schema byte counts')
  const reduction = n => Math.round((1 - n / fullBytes) * 1000) / 10
  return {
    fullBytes, visibleBytes, reservedBytes, reduction: reduction(visibleBytes),
    maxReduction: reduction(reservedBytes),
    targets: [50, 70].map(percent => {
      const ceiling = Math.floor(fullBytes * (100 - percent) / 100)
      return { percent, reached: visibleBytes <= ceiling, reservedExcess: Math.max(0, reservedBytes - ceiling) }
    }),
  }
}

async function probe(hostPackage, compact) {
  if (!hostPackage) throw new Error('Set DSH_HOST_PACKAGE_JSON to a trusted local DSH installation')
  const host = createRequire(hostPackage)
  const load = name => import(pathToFileURL(host.resolve('@deepseek-ai/' + name)).href)
  const { Context } = await load('cordis')
  const { createScope } = await load('dsh-scope')
  const { default: SystemPrompt } = await load('dsh-system-prompt')
  const { default: Tools } = await load('dsh-tools')
  const { isHostTool } = await import('../lib/server/agent/exposure.js')
  const { startToolGovernance, getToolGovernanceState, TOOL_GOVERN_SEARCH, TOOL_GOVERN_ACTIVATE } = await import('../lib/server/agent/runtime.js')
  const native = await hostCatalog(hostPackage)
  const official = new Set(native.map(s => s.name))
  const domain = DOMAIN_SCHEMAS.filter(s => !official.has(s.name))
  const ctx = new Context()
  const agent = { id: 'budget-probe' }
  let scope, stop
  try {
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(Tools)
    const changed = []
    const copies = native.map(original => {
      const copy = compact ? compactForProbe(original) : original
      if (copy === original) return original
      const strip = x => JSON.stringify(x, (key, v) => key === 'description' && typeof v === 'string' ? undefined : v)
      assert.equal(strip(copy.parameters), strip(original.parameters))
      for (const field of ['sandbox_permissions', 'justification']) {
        assert.deepEqual(copy.parameters.properties?.[field], original.parameters.properties?.[field])
      }
      changed.push(copy.name)
      return copy
    })
    for (const tool of [...copies, ...domain]) {
      ctx.tools.register({
        ...tool, output: { schema: { type: 'string' }, render: () => [] },
        execute: async () => { throw new Error('Business calls are disabled in this probe') },
      })
    }
    scope = createScope(ctx, agent)
    agent.ctx = scope.ctx
    const wrapper = {
      get: name => name === 'tools' ? ctx.get('tools') : name === 'agents' ? { roots: () => [agent], list: () => [agent] } : undefined,
      on: (...args) => ctx.on(...args),
    }
    stop = startToolGovernance(wrapper, { legacyExistingAgents: false })
    const settle = () => new Promise(resolve => setImmediate(resolve))
    await settle()
    const visible = () => ctx.tools.schemas(agent)
    const snapshot = () => {
      const schemas = visible()
      const names = new Set(schemas.map(s => s.name))
      for (const name of official) assert.ok(names.has(name), 'Official tool lost: ' + name)
      for (const row of hostTasks) assert.ok(row.expected.every(name => names.has(name)), row.id)
      const usage = getToolGovernanceState(agent.id).schemaUsage
      assert.equal(usage.visibleBytes, schemas.reduce((sum, s) => sum + Buffer.byteLength(JSON.stringify(s.parameters ?? {})), 0))
      return budgetReport(usage)
    }
    const initial = snapshot()
    const first = domain.find(d => !visible().some(s => s.name === d.name))
    assert.ok(first, 'No deferred plugin tool to exercise')
    const found = await ctx.tools.get(TOOL_GOVERN_SEARCH, agent).execute({ query: first.name }, { agent })
    assert.ok(found.items.some(item => item.name === first.name))
    const result = await ctx.tools.get(TOOL_GOVERN_ACTIVATE, agent).execute({ names: [first.name] }, { agent })
    assert.equal(result.effectiveNextStep, true)
    assert.ok(visible().some(s => s.name === first.name))
    const after = snapshot()
    return {
      official: native.length, extraFixtureSchemas: domain.length, nativeTasks: hostTasks.length,
      unprotectedNative: native.filter(tool => !isHostTool(stop.runtime, tool.name)).map(tool => tool.name),
      initial, changed, recovered: first.name, after,
    }
  } finally {
    stop?.()
    await scope?.dispose()
    await ctx.dispose?.()
  }
}

async function isolated(compact) {
  const home = mkdtempSync(join(tmpdir(), 'dsh-host-budget-'))
  process.env.DSH_HOME = home
  try { return await probe(process.env.DSH_HOST_PACKAGE_JSON, compact) }
  finally { rmSync(home, { recursive: true, force: true }) }
}

if (import.meta.main) {
  const baseline = await isolated(false)
  const compact = await isolated(true)
  assert.equal(baseline.recovered, compact.recovered)
  const againstOriginal = usage => budgetReport({ ...usage, fullBytes: baseline.initial.fullBytes })
  console.log(JSON.stringify({ baseline, compact, againstOriginal: {
    initial: againstOriginal(compact.initial), after: againstOriginal(compact.after),
  } }, null, 2))
}
