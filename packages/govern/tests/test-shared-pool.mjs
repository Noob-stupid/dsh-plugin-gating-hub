import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'
import { detectSharedPool, sharedNames } from '../lib/server/agent/shared-pool.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'
import { buildObservedGroups, tracesFromEvents } from '../lib/server/agent/observed-groups.js'
import { clusterTraces, projectCountsForTools } from '../lib/server/agent/project-clusters.js'

// ① 跨组计数：同一工具出现在 >=2 个组 ⇒ 共享（旧判据，仅 allowGroupDomainOnly 显式开启时）
{
  const pool = detectSharedPool({
    allowGroupDomainOnly: true,
    groups: [
      { id: 'g1', members: [{ name: 'mcp__x__search' }, { name: 'hw_a' }] },
      { id: 'g2', members: [{ name: 'mcp__x__search' }, { name: 'hw_b' }] },
    ],
  })
  assert.deepEqual(sharedNames(pool), ['mcp__x__search'])
  assert.ok(pool[0].reasons.includes('groups:2'))
  console.log('PASS ① a tool in two groups enters the shared pool')
}

// ①b 收紧（2026-12-16）：只有 groups/domains、没有真实使用证据，不再自动常驻共享池。
// 回归现场：blender_rt_plan / blender_rt_worker 被自定义合并组 + taxonomy 弱命中带进无关会话。
{
  const groups = [
    { id: 'tax-a', kind: 'taxonomy', members: [{ name: 'blender_rt_plan' }, { name: 'other_tool' }] },
    { id: 'tax-b', kind: 'taxonomy', members: [{ name: 'blender_rt_plan' }] },
    { id: 'custom:merge:x', kind: 'custom', members: [{ name: 'blender_rt_plan' }, { name: 'blender_rt_worker' }] },
  ]
  const capabilities = [
    { name: 'blender_rt_plan', domains: ['hardware-simulation', 'repository', 'simulation'] },
    { name: 'blender_rt_worker', domains: ['hardware-simulation', 'automation-operations', 'repository'] },
  ]
  const tightened = detectSharedPool({ groups, capabilities })
  assert.deepEqual(sharedNames(tightened), [], 'groups/domains alone must not auto-share')
  const legacy = detectSharedPool({ groups, capabilities, allowGroupDomainOnly: true })
  assert.ok(sharedNames(legacy).includes('blender_rt_plan'), 'legacy opt-in should still reproduce the old behavior')
  const now = Date.now()
  const events = []
  for (const agentId of ['a1', 'a2', 'a3']) for (let i = 0; i < 2; i += 1) events.push({ kind: 'execute', tool: 'blender_rt_plan', agentId, isError: false, at: now - 1000 })
  const used = detectSharedPool({ groups, capabilities, events, now })
  assert.deepEqual(sharedNames(used), ['blender_rt_plan'], 'real cross-session usage should still promote')
  assert.ok(used[0].reasons.includes('agents:3') && used[0].reasons.includes('groups:3') && used[0].reasons.includes('domains:3'), JSON.stringify(used[0].reasons))
  console.log('PASS ①b group/domain-only signals no longer auto-share; real cross-session usage still does')
}

// ② 手动配置 + 跨领域能力卡（旧 groups/domains 判据由 allowGroupDomainOnly 显式开启）
{
  const pool = detectSharedPool({
    allowGroupDomainOnly: true,
    manual: ['connection_card_tool'],
    capabilities: [{ name: 'openviking_search', domains: ['memory', 'research'] }, { name: 'hw_get_assembly', domains: ['hardware'] }],
  })
  assert.deepEqual(sharedNames(pool).sort(), ['connection_card_tool', 'openviking_search'])
  assert.ok(pool.find((item) => item.name === 'openviking_search').reasons.includes('domains:2'))
  console.log('PASS ② manual list and multi-domain capabilities are shared')
}

// ③ 遥测：至少 3 个会话 + 5 次调用才算跨会话复用（2 个会话不再误判）
{
  const now = Date.now()
  const events = []
  for (const agentId of ['a1', 'a2', 'a3']) {
    for (let i = 0; i < 2; i += 1) events.push({ kind: 'execute', tool: 'mcp__x__find', agentId, isError: false, at: now - 1000 })
  }
  const pool = detectSharedPool({ events, now })
  assert.deepEqual(sharedNames(pool), ['mcp__x__find'])
  assert.ok(pool[0].reasons.includes('agents:3'))
  const twoSessions = detectSharedPool({ events: events.filter((event) => event.agentId !== 'a3'), now })
  assert.deepEqual(sharedNames(twoSessions), [], '2 个会话不足以进共享池')
  console.log('PASS ③ cross-session reuse requires >=3 sessions and >=5 calls')
}

// ③b 回收：最后一次使用超过 decayDays 的非 manual 工具移出共享池
{
  const now = Date.now()
  const staleAt = now - 30 * 24 * 60 * 60 * 1000
  const stale = detectSharedPool({
    events: [
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a1', isError: false, at: staleAt },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a2', isError: false, at: staleAt },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a3', isError: false, at: staleAt },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a4', isError: false, at: staleAt },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a5', isError: false, at: staleAt },
    ],
    now,
    decayDays: 14,
  })
  assert.deepEqual(sharedNames(stale), [], '30 天未用应回收')
  const fresh = detectSharedPool({
    events: [
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a1', isError: false, at: now - 1000 },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a2', isError: false, at: now - 1000 },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a3', isError: false, at: now - 1000 },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a1', isError: false, at: now - 1000 },
      { kind: 'execute', tool: 'mcp__x__find', agentId: 'a2', isError: false, at: now - 1000 },
    ],
    now,
  })
  assert.deepEqual(sharedNames(fresh), ['mcp__x__find'])
  assert.deepEqual(sharedNames(detectSharedPool({ manual: ['pinned'], events: [], now })), ['pinned'], 'manual 不参与回收')
  console.log('PASS ③b stale shared tools are reclaimed; manual entries never decay')
}

// ④ policy：共享工具常驻且不占名额；hidden 仍然优先
{
  const catalog = buildCatalog([
    { name: 'shared_tool', description: 'used across projects', parameters: { type: 'object', properties: {} } },
    { name: 'task_tool_a', description: 'task specific alpha', parameters: { type: 'object', properties: {} } },
    { name: 'task_tool_b', description: 'task specific beta', parameters: { type: 'object', properties: {} } },
  ])
  const capabilities = buildCapabilityCatalog(catalog)
  const groups = buildCapabilityGroups(capabilities)
  const active = selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: [], sharedTools: ['shared_tool'],
    hiddenTools: [], maxActiveTools: 1, taskText: 'task specific alpha', capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
  assert.ok(active.includes('shared_tool'), '共享工具必须常驻')
  assert.ok(active.includes('task_tool_a'), '任务工具仍应选中')
  assert.ok(active.length <= 2, '共享工具不应挤掉任务工具的名额：' + active.join(','))
  const hidden = selectActiveTools({
    available: catalog, governanceTools: [], baselineTools: [], protectedTools: [], sharedTools: ['shared_tool'],
    hiddenTools: ['shared_tool'], maxActiveTools: 1, taskText: 'task specific alpha', capabilities, capabilityGroups: groups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 6 },
  })
  assert.equal(hidden.includes('shared_tool'), false, '显式 hidden 必须优先于共享池')
  console.log('PASS ④ shared tools stay visible without consuming the active cap; hidden still wins')
}

// ⑥ 轨迹组：同一工具可同时属于 taxonomy 组与 observed 组（多对多）→ 进共享池
{
  const events = [
    { kind: 'execute', agentId: 's1', tool: 'hw_get_assembly', isError: false },
    { kind: 'execute', agentId: 's1', tool: 'hw_run_simulation', isError: false },
    { kind: 'execute', agentId: 's2', tool: 'hw_get_assembly', isError: false },
    { kind: 'execute', agentId: 's2', tool: 'hw_run_simulation', isError: false },
    { kind: 'execute', agentId: 's2', tool: 'read', isError: false },
  ]
  const traces = tracesFromEvents(events)
  const capabilities = [{ name: 'hw_get_assembly' }, { name: 'hw_run_simulation' }, { name: 'read' }]
  const observed = buildObservedGroups({ traces, capabilities })
  assert.equal(observed.length, 1)
  assert.deepEqual(observed[0].members.map((m) => m.name).sort(), ['hw_get_assembly', 'hw_run_simulation'])
  assert.equal(observed[0].kind, 'observed')
  const taxonomy = [{ id: 'tax', kind: 'taxonomy', members: [{ name: 'hw_get_assembly' }, { name: 'hw_run_simulation' }, { name: 'hw_x' }] }]
  const pool = detectSharedPool({ groups: [...taxonomy, ...observed], capabilities, allowGroupDomainOnly: true })
  assert.deepEqual(sharedNames(pool).sort(), ['hw_get_assembly', 'hw_run_simulation'])
  assert.ok(pool.every((item) => item.reasons.some((reason) => reason.startsWith('groups:'))))
  console.log('PASS ⑥ observed groups overlap taxonomy (many-to-many) and feed the shared pool')
}

// ⑥b 上限：最多保留 max 个，manual 优先，其余按跨组/领域/会话得分
{
  const capabilities = Array.from({ length: 10 }, (_, i) => ({ name: 't' + i }))
  const groups = capabilities.flatMap((item) => [
    { id: 'g1-' + item.name, members: [{ name: item.name }, { name: 't0' }] },
    { id: 'g2-' + item.name, members: [{ name: item.name }, { name: 't0' }] },
  ])
  const pool = detectSharedPool({ groups, capabilities, manual: ['t9'], max: 3, allowGroupDomainOnly: true })
  assert.equal(pool.length, 3)
  assert.equal(pool[0].name, 't9', 'manual 优先级最高')
  assert.equal(pool[1].name, 't0', '跨组命中最多的排第二')
  assert.ok(pool.every((item) => Number.isFinite(item.score)))
  const unlimited = detectSharedPool({ groups, capabilities, max: Number.POSITIVE_INFINITY, allowGroupDomainOnly: true })
  assert.equal(unlimited.length, 10)
  console.log('PASS ⑥b shared pool cap keeps the highest-signal tools (manual first)')
}

// ⑧ 项目簇：同一项目的多个会话归为一簇，跨项目才计数
{
  const traces = [
    ['hw_a', 'hw_b'],
    ['hw_a', 'hw_b'],
    ['mem_x'],
    ['mem_x'],
  ]
  const { clusters } = clusterTraces(traces, { threshold: 0.5 })
  assert.equal(clusters.length, 2, '应归为两个项目簇：' + JSON.stringify(clusters))
  const counts = projectCountsForTools(traces, clusters)
  assert.equal(counts.get('hw_a'), 1, 'hw_a 只在一个项目簇')
  assert.equal(counts.get('mem_x'), 1)
  console.log('PASS ⑧ project clustering groups same-project sessions together')
}

// ⑨ 观察区：工具只在一个项目簇里 → candidate，不直接进共享池
{
  const now = Date.now()
  const events = []
  for (const agentId of ['s1', 's2', 's3']) {
    for (let i = 0; i < 2; i += 1) events.push({ kind: 'execute', tool: 'hw_a', agentId, isError: false, at: now - 1000 })
  }
  const single = detectSharedPool({ events, projectCounts: new Map([['hw_a', 1]]), now })
  assert.equal(single.length, 1)
  assert.equal(single[0].state, 'candidate', '单项目多会话只进观察区')
  const cross = detectSharedPool({ events, projectCounts: new Map([['hw_a', 2]]), now })
  assert.equal(cross[0].state, 'shared', '跨两个项目才进共享池')
  console.log('PASS ⑨ probation: one project stays candidate; two projects promote to shared')
}

// ⑦ 只出现一次的轨迹不成组（support 门槛）与空输入不炸
{
  const once = buildObservedGroups({ traces: [['a', 'b']], capabilities: [{ name: 'a' }, { name: 'b' }] })
  assert.deepEqual(once, [], 'support < 2 不成组')
  assert.deepEqual(detectSharedPool({}), [])
  assert.deepEqual(sharedNames(null), [])
  console.log('PASS ⑦ single-occurrence trace does not form a group; empty input is safe')
}

{
  const { createTelemetry } = await import('../lib/server/agent/telemetry.js')
  const telemetry = createTelemetry({ maxEvents: 300 })
  const agent = { id: 'fixture' }
  telemetry.beginTask(agent, 'baseline')
  telemetry.start({ agent, callId: 'a' })
  telemetry.beginTask(agent, 'governed')
  telemetry.start({ agent, callId: 'b' })
  const b = telemetry.finish({ agent, callId: 'b' }, {})
  const a = telemetry.finish({ agent, callId: 'a' }, {})
  assert.equal(a.mode, 'baseline')
  assert.equal(b.mode, 'governed')
  assert.notEqual(a.episodeId, b.episodeId)
  for (let id = 0; id < 450; id++) telemetry.start({ callId: id })
  assert.equal(telemetry.finish({ callId: 0 }, {}).durationMs, null)
  for (let i = 0; i < 310; i++) {
    const cwd = process.cwd() + '/private-' + (i % 2)
    const agent = { session: { header: { cwd } } }
    telemetry.record({ kind: 'execute', tool: 'shared', agentId: 'id-' + i % 4, ...telemetry.finish({ agent, callId: i }, {}) })
  }
  const events = telemetry.recent(500)
  assert.equal(events.length, 300)
  assert.ok(!JSON.stringify(events).includes('private-') && !JSON.stringify(events).includes('projectKey'))
  const traces = tracesFromEvents(events, { withProjects: true })
  assert.equal(traces[0].projectKey, traces[2].projectKey)
  assert.notEqual(traces[0].projectKey, traces[1].projectKey)
  assert.deepEqual(clusterTraces(traces).clusters, [[0, 2], [1, 3]])
  assert.equal(clusterTraces([['mail', 'search'], ['calendar', 'search'], ['z'], ['w']]).clusters.length, 4)
  console.log('PASS bounded telemetry and private session fingerprints')
}

{
  // ⑩ projectKey 盐持久化：同一 DSH_HOME 下两次独立 Node 进程得到同一 projectKey，且不泄露路径。
  const { spawnSync } = await import('node:child_process')
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const saltHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-project-salt-'))
  const saltDir = path.join(saltHome, 'plugin-console', 'project-salt')
  const telemetryUrl = new URL('../lib/server/agent/telemetry.js', import.meta.url).href
  const runOnce = (homeEnv, cwdPath, otherPath) => {
    const script = [
      'const { createTelemetry } = await import(' + JSON.stringify(telemetryUrl) + ')',
      'const t = createTelemetry({ maxEvents: 10 })',
      'const key1 = t.finish({ agent: { session: { header: { cwd: ' + JSON.stringify(cwdPath) + ' } } }, callId: "a" }, {}).projectKey',
      'const key2 = t.finish({ agent: { session: { header: { cwd: ' + JSON.stringify(otherPath) + ' } } }, callId: "b" }, {}).projectKey',
      'process.stdout.write(JSON.stringify({ key1, key2 }))',
    ].join('\n')
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, DSH_HOME: homeEnv }, encoding: 'utf8', timeout: 20000,
    })
    assert.equal(r.status, 0, 'telemetry subprocess failed: ' + r.stderr)
    return JSON.parse(r.stdout)
  }
  try {
    const projA = path.resolve('D:/projects/private-alpha-workspace')
    const projB = path.resolve('D:/projects/private-beta-workspace')
    const first = runOnce(saltHome, projA, projB)
    const second = runOnce(saltHome, projA, projB)
    assert.ok(first.key1 && /^[0-9a-f]{64}$/u.test(first.key1), 'projectKey is sha256 hex')
    assert.equal(first.key1, second.key1, 'same project cwd across two fresh processes produces identical projectKey')
    assert.equal(first.key2, second.key2, 'second project also stable across restarts')
    assert.notEqual(first.key1, first.key2, 'different project cwds still differ')
    const saltText = fs.readFileSync(saltDir, 'utf8').trim()
    assert.match(saltText, /^[0-9a-f]{64}$/u, 'salt file persisted as 32-byte hex')
    assert.ok(!saltText.includes('private-alpha') && !first.key1.includes('alpha'), 'no plaintext path in salt or key')

    // 盐路径被目录占用（读取失败）时退回内存盐，绝不抛错阻塞。
    const badHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-project-salt-bad-'))
    fs.mkdirSync(path.join(badHome, 'plugin-console', 'project-salt'), { recursive: true })
    const fallback = runOnce(badHome, projA, projB)
    assert.ok(fallback.key1 && /^[0-9a-f]{64}$/u.test(fallback.key1), 'fallback in-memory salt still yields projectKey')
    fs.rmSync(badHome, { recursive: true, force: true })
    console.log('PASS projectKey salt persists across processes without leaking paths')
  } finally {
    fs.rmSync(saltHome, { recursive: true, force: true })
  }
}

{
  // ⑪ inactiveCalls 不把治理自身的搜索/激活/规划工具算作「已知未激活」用户工具。
  const { createTelemetry } = await import('../lib/server/agent/telemetry.js')
  const t = createTelemetry({ maxEvents: 50 })
  for (const tool of ['plugin_console_tool_search', 'plugin_console_tool_activate', 'plugin_console_auto_plan']) {
    t.record({ kind: 'selection', tool, known: true, active: false })
  }
  t.record({ kind: 'selection', tool: 'user_real_tool', known: true, active: false })
  t.record({ kind: 'selection', tool: 'user_real_tool', known: true, active: true })
  t.record({ kind: 'selection', tool: 'not_in_catalog_tool', known: false, active: false })
  const s = t.summary()
  assert.equal(s.inactiveCalls, 1, 'only user_real_tool is an inactive known call: ' + JSON.stringify(s))
  assert.equal(s.unknownCalls, 1, 'unknownCalls behavior unchanged')
  console.log('PASS inactiveCalls excludes governance self tools')
}
