#!/usr/bin/env node
// 第一批数据安全：坏配置拒写 + 语义配置深合并 + 强类型数值 + compat/组形状容错。
// 用法：node tests/test-governance-data-safety.mjs
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HOME = mkdtempSync(join(tmpdir(), 'dsh-governance-data-safety-'))
process.env.DSH_HOME = HOME
process.env.DSH_TEST_SKIP_NETWORK = '1'

const { readToolGovernanceConfig, writeToolGovernanceConfig } = await import('../lib/server/domain/tool-governance-store.js')
const { readCompatPendingWithVerdicts, gatingSummary, SCANNER_VERSION } = await import('../../core/lib/server/domain/compat.js')
const { buildGroupProposals } = await import('../lib/server/agent/group-reflect.js')
const { buildToolGovernanceState } = await import('../lib/server/agent/state.js')
const { scoreCapability } = await import('../lib/server/agent/capability.js')

let passed = 0
let failed = 0
function check(label, condition, detail) {
  if (condition) passed += 1
  else failed += 1
  console.log((condition ? 'PASS ' : 'FAIL ') + label + (detail === undefined ? '' : ' — ' + String(detail)))
}
const errorOf = (fn) => { try { fn(); return null } catch (error) { return String(error?.message ?? error) } }
const listFiles = (dir) => { try { return readdirSync(dir).sort() } catch { return [] } }
const sameBytes = (a, b) => Buffer.compare(a, b) === 0

try {
  // ── 1) 坏配置：读取报 error，写入必须拒绝，原文件逐字节不变、不留 tmp ──────────────
  const corruptHome = join(HOME, 'corrupt-home')
  const corruptDir = join(corruptHome, 'plugin-console')
  const corruptFile = join(corruptDir, 'tool-governance.json')
  mkdirSync(corruptDir, { recursive: true })
  const corruptCases = [
    ['bad-json', '{"enabled": true, "maxActiveTools": '],
    ['empty-file', ''],
    ['json-null', 'null'],
    ['json-array', '[]'],
    ['json-string', '"oops"'],
  ]
  for (const [name, text] of corruptCases) {
    writeFileSync(corruptFile, text, 'utf8')
    const beforeBytes = readFileSync(corruptFile)
    const beforeFiles = listFiles(corruptDir)
    const read = readToolGovernanceConfig({ home: corruptHome })
    check(name + ': 读取返回 error 且不抛', read.exists === true && typeof read.error === 'string' && read.error.length > 0, read.error)
    check(name + ': 读取回退默认配置', read.config.maxActiveTools === 12 && read.config.enabled === true, JSON.stringify({ maxActiveTools: read.config.maxActiveTools, enabled: read.config.enabled }))
    const written = writeToolGovernanceConfig({ maxActiveTools: 8, capabilitySemantics: { stickySelection: false } }, { home: corruptHome })
    check(name + ': 写入被拒绝（ok:false + 中文 error）', written.ok === false && typeof written.error === 'string' && /[\u4e00-\u9fff]/u.test(written.error), written.error)
    check(name + ': 错误指出配置损坏/无法解析/非对象', /损坏|解析|对象/u.test(written.error ?? ''), written.error)
    check(name + ': 原文件字节逐字节不变', sameBytes(readFileSync(corruptFile), beforeBytes))
    check(name + ': 不留 tmp / failed 文件', JSON.stringify(listFiles(corruptDir)) === JSON.stringify(beforeFiles), JSON.stringify(listFiles(corruptDir)))
  }

  // ── 2) 正常首次创建 + 部分 patch 深合并 + 非法语义类型拒绝 ────────────────────────
  const configDir = join(HOME, 'plugin-console')
  const configFile = join(configDir, 'tool-governance.json')
  const beforeCreate = readToolGovernanceConfig()
  check('无配置时 exists:false, error:null（照常可写）', beforeCreate.exists === false && beforeCreate.error === null && beforeCreate.config.maxActiveTools === 12)
  check('首次写入前配置文件确实不存在', !existsSync(configFile))
  const created = writeToolGovernanceConfig({
    maxActiveTools: 16,
    capabilitySemantics: { planningMode: 'auto-safe', smartSelection: false, stickySelection: false, autoGroup: false, maxReplans: 5, rolloutPercent: 40, minConfidence: 0.8, maxGroupTools: 4 },
    semanticBridge: { enabled: true, token: 'keep-me' },
  })
  check('首次正常创建成功', created.ok === true && created.error === null && existsSync(configFile), created.error)
  const rawCreated = JSON.parse(readFileSync(configFile, 'utf8'))
  check('首次写入落盘内容正确且无 tmp 残留', rawCreated.maxActiveTools === 16 && rawCreated.capabilitySemantics.maxReplans === 5 && JSON.stringify(listFiles(configDir)) === JSON.stringify(['tool-governance.json']), JSON.stringify(listFiles(configDir)))
  check('首次部分语义 patch 以默认值补齐其余字段', rawCreated.capabilitySemantics.enabled === true && rawCreated.capabilitySemantics.followHostPermission === true && rawCreated.capabilitySemantics.autoRollback === false && rawCreated.semanticBridge.port === 17890)

  const merged = writeToolGovernanceConfig({ capabilitySemantics: { stickySelection: true } })
  const afterMerge = readToolGovernanceConfig().config
  const sem = afterMerge.capabilitySemantics
  check('capabilitySemantics 局部 patch 保留其它语义字段', merged.ok === true
    && sem.enabled === true && sem.autoGroup === false && sem.smartSelection === false && sem.stickySelection === true
    && sem.planningMode === 'auto-safe' && sem.followHostPermission === true && sem.maxReplans === 5
    && sem.rolloutPercent === 40 && sem.autoRollback === false && sem.minConfidence === 0.8 && sem.maxGroupTools === 4,
  JSON.stringify(sem))
  check('capabilitySemantics 局部 patch 不重置 top-level 数值', afterMerge.maxActiveTools === 16, String(afterMerge.maxActiveTools))
  const bridgeMerged = writeToolGovernanceConfig({ semanticBridge: { port: 19000 } })
  const bridge = readToolGovernanceConfig().config.semanticBridge
  check('semanticBridge 局部 patch 保留 enabled/token', bridgeMerged.ok === true && bridge.enabled === true && bridge.token === 'keep-me' && bridge.port === 19000, JSON.stringify(bridge))
  const emptyPatch = writeToolGovernanceConfig({ capabilitySemantics: {}, semanticBridge: {} })
  check('空对象 patch 不重置任何语义字段', emptyPatch.ok === true && JSON.stringify(emptyPatch.config.capabilitySemantics) === JSON.stringify(afterMerge.capabilitySemantics) && JSON.stringify(emptyPatch.config.semanticBridge) === JSON.stringify(bridge))

  const invalidBase = JSON.stringify(readToolGovernanceConfig().config)
  const invalidBytes = readFileSync(configFile)
  const invalidFiles = listFiles(configDir)
  for (const value of [null, [], 'auto-safe', 42, true]) {
    const w = writeToolGovernanceConfig({ capabilitySemantics: value })
    check('非法 capabilitySemantics=' + JSON.stringify(value) + ' 被拒绝', w.ok === false && typeof w.error === 'string' && w.error.includes('capabilitySemantics') && /[\u4e00-\u9fff]/u.test(w.error), w.error)
  }
  for (const value of [null, [], 'bridge', 99]) {
    const w = writeToolGovernanceConfig({ semanticBridge: value })
    check('非法 semanticBridge=' + JSON.stringify(value) + ' 被拒绝', w.ok === false && typeof w.error === 'string' && w.error.includes('semanticBridge') && /[\u4e00-\u9fff]/u.test(w.error), w.error)
  }
  check('非法语义 patch 之后配置文件字节与内容完全不变', sameBytes(readFileSync(configFile), invalidBytes) && JSON.stringify(readToolGovernanceConfig().config) === invalidBase)
  check('非法语义 patch 之后不留 tmp / failed 文件', JSON.stringify(listFiles(configDir)) === JSON.stringify(invalidFiles), JSON.stringify(listFiles(configDir)))

  // ── 3) null / 非数字数值使用默认值，不再 Number(null)=0 钳到下限 ─────────────────
  const numericHome = join(HOME, 'numeric-home')
  const nulls = writeToolGovernanceConfig({
    maxActiveTools: null, minCatalogTools: null, maxSharedTools: null, sharedDecayDays: null,
    capabilitySemantics: { maxReplans: null, rolloutPercent: null, minConfidence: null, maxGroupTools: null },
  }, { home: numericHome })
  const nc = nulls.config
  const ns = nc.capabilitySemantics
  check('maxActiveTools:null -> 默认 12（不是下限 4）', nc.maxActiveTools === 12, String(nc.maxActiveTools))
  check('minCatalogTools:null -> 默认 10', nc.minCatalogTools === 10, String(nc.minCatalogTools))
  check('maxSharedTools:null -> 默认 8；sharedDecayDays:null -> 默认 14', nc.maxSharedTools === 8 && nc.sharedDecayDays === 14, JSON.stringify([nc.maxSharedTools, nc.sharedDecayDays]))
  check('maxReplans:null -> 默认 3（不是 0）', ns.maxReplans === 3, String(ns.maxReplans))
  check('rolloutPercent:null -> 默认 100；minConfidence:null -> 默认 0.65', ns.rolloutPercent === 100 && ns.minConfidence === 0.65, JSON.stringify([ns.rolloutPercent, ns.minConfidence]))
  check('maxGroupTools:null -> 默认 6（不是下限 2）', ns.maxGroupTools === 6, String(ns.maxGroupTools))

  const strings = writeToolGovernanceConfig({
    maxActiveTools: '8', minCatalogTools: '20', maxSharedTools: '3', sharedDecayDays: '7',
    capabilitySemantics: { maxReplans: '5', rolloutPercent: '50', minConfidence: '0.7', maxGroupTools: '3' },
  }, { home: numericHome })
  const sc = strings.config
  check('非数字（字符串/布尔）数值字段使用默认值（强类型）', sc.maxActiveTools === 12 && sc.minCatalogTools === 10 && sc.maxSharedTools === 8 && sc.sharedDecayDays === 14
    && sc.capabilitySemantics.maxReplans === 3 && sc.capabilitySemantics.rolloutPercent === 100 && sc.capabilitySemantics.minConfidence === 0.65 && sc.capabilitySemantics.maxGroupTools === 6,
  JSON.stringify({ maxActiveTools: sc.maxActiveTools, maxReplans: sc.capabilitySemantics.maxReplans, maxGroupTools: sc.capabilitySemantics.maxGroupTools }))

  const validZero = writeToolGovernanceConfig({
    maxActiveTools: 4, minCatalogTools: 4, maxSharedTools: 0, sharedDecayDays: 1,
    capabilitySemantics: { maxReplans: 0, rolloutPercent: 0, minConfidence: 0.4, maxGroupTools: 2 },
  }, { home: numericHome })
  const vz = validZero.config
  check('合法数值 0 / 边界值仍被接受（0 不被当缺失）', validZero.ok === true && vz.maxActiveTools === 4 && vz.minCatalogTools === 4 && vz.maxSharedTools === 0 && vz.sharedDecayDays === 1
    && vz.capabilitySemantics.maxReplans === 0 && vz.capabilitySemantics.rolloutPercent === 0 && vz.capabilitySemantics.minConfidence === 0.4 && vz.capabilitySemantics.maxGroupTools === 2,
  JSON.stringify({ maxReplans: vz.capabilitySemantics.maxReplans, rolloutPercent: vz.capabilitySemantics.rolloutPercent }))

  const resetNull = writeToolGovernanceConfig({ maxActiveTools: null, capabilitySemantics: { maxReplans: null, maxGroupTools: null, minConfidence: null, rolloutPercent: null } }, { home: numericHome })
  check('已有自定义值时显式 null 仍回到默认值', resetNull.config.maxActiveTools === 12 && resetNull.config.capabilitySemantics.maxReplans === 3 && resetNull.config.capabilitySemantics.maxGroupTools === 6 && resetNull.config.capabilitySemantics.minConfidence === 0.65 && resetNull.config.capabilitySemantics.rolloutPercent === 100)

  const comp = writeToolGovernanceConfig({ composites: [{ name: 'plugin_console_parallel_demo', description: 'demo', inputs: {}, steps: [{ tool: 'tool_a', args: {} }, { tool: 'tool_b', args: {} }], maxParallel: null }] }, { home: numericHome })
  check('composite maxParallel:null -> 默认 4', comp.ok === true && comp.config.composites.length === 1 && comp.config.composites[0].maxParallel === 4, JSON.stringify(comp.config.composites[0]?.maxParallel))

  const rawHome = join(HOME, 'raw-numeric-home')
  mkdirSync(join(rawHome, 'plugin-console'), { recursive: true })
  writeFileSync(join(rawHome, 'plugin-console', 'tool-governance.json'), JSON.stringify({
    maxActiveTools: null, minCatalogTools: null, maxSharedTools: null, sharedDecayDays: null,
    capabilitySemantics: { maxReplans: null, rolloutPercent: null, minConfidence: null, maxGroupTools: null },
  }), 'utf8')
  const rawRead = readToolGovernanceConfig({ home: rawHome })
  check('直接读入含 null 数值的配置也回落默认值', rawRead.error === null && rawRead.config.maxActiveTools === 12 && rawRead.config.minCatalogTools === 10 && rawRead.config.maxSharedTools === 8 && rawRead.config.sharedDecayDays === 14
    && rawRead.config.capabilitySemantics.maxReplans === 3 && rawRead.config.capabilitySemantics.rolloutPercent === 100 && rawRead.config.capabilitySemantics.minConfidence === 0.65 && rawRead.config.capabilitySemantics.maxGroupTools === 6,
  JSON.stringify({ maxActiveTools: rawRead.config.maxActiveTools, maxReplans: rawRead.config.capabilitySemantics.maxReplans }))

  // ── 4) compat-pending：合法 JSON 但结构坏不得抛；过滤坏条目并保留正常行为 ───────────
  const pendingFile = join(HOME, 'plugin-console', 'compat-pending.json')
  const readPendingSafe = () => { try { return { value: readCompatPendingWithVerdicts({ baseDir: null }), error: null } } catch (error) { return { value: null, error: String(error?.message ?? error) } } }
  const brokenShapeCases = [
    ['{}', '{}'],
    ['pending:null', '{"frameworkVersion":"1.2.3","pending":null}'],
    ['pending:字符串', '{"frameworkVersion":"1.2.3","pending":"nope"}'],
    ['pending:对象', '{"frameworkVersion":"1.2.3","pending":{"0":{"rowId":"x"}}}'],
  ]
  for (const [label, text] of brokenShapeCases) {
    writeFileSync(pendingFile, text, 'utf8')
    const r = readPendingSafe()
    const val = r.value
    check('compat ' + label + ' 不抛且归一化为空 pending 数组', r.error === null && val !== null && Array.isArray(val.pending?.pending) && val.pending.pending.length === 0 && val.verdicts?.size === 0, r.error)
    const g = errorOf(() => gatingSummary({}, val?.pending, null, val?.verdicts, new Map()))
    check('compat ' + label + ' 归一化后 gatingSummary 不抛', g === null, g)
  }
  for (const [label, text] of [['顶层数组', '[]'], ['顶层 null', 'null'], ['顶层数字', '42'], ['顶层字符串', '"x"']]) {
    writeFileSync(pendingFile, text, 'utf8')
    const r = readPendingSafe()
    check('compat ' + label + ' 不抛（pending:null）', r.error === null && r.value?.pending === null && r.value?.verdicts?.size === 0, r.error)
  }
  const mixed = {
    frameworkVersion: '1.2.3', upgradeFrom: '1.1.0', lastScan: { at: 123, ok: true },
    pending: [
      null, 42, 'oops', [], {},
      { rowId: 5 }, { rowId: '' }, { rowId: '   ' },
      { rowId: 'ok-1', moduleName: '@fake/one', status: 'pending', check: 'fail', checkNote: 'old verdict' },
      { rowId: 'ok-2', moduleName: '@fake/two', status: 'pending', check: 'pass', scanVerdict: { version: SCANNER_VERSION, decision: 'pass' } },
    ],
  }
  const mixedText = JSON.stringify(mixed)
  writeFileSync(pendingFile, mixedText, 'utf8')
  const mr = readPendingSafe()
  const mv = mr.value
  const mrecs = mv?.pending?.pending
  check('compat 坏条目被过滤，只保留 2 条合法记录', mr.error === null && Array.isArray(mrecs) && mrecs.length === 2 && mrecs.map((r) => r.rowId).join(',') === 'ok-1,ok-2', JSON.stringify(mrecs?.map((r) => r?.rowId)))
  check('compat 过滤后 verdicts 只含合法 rowId', mv?.verdicts?.size === 2 && mv.verdicts.has('ok-1') && mv.verdicts.has('ok-2'))
  check('compat 正常行为保留：fresh / stale 结论照旧', mv?.verdicts?.get('ok-2')?.status === 'fresh' && mv.verdicts.get('ok-2')?.decision === 'pass' && mv.verdicts.get('ok-1')?.status === 'stale' && mv.verdicts.get('ok-1')?.decision === 'fail')
  check('compat 其它字段（frameworkVersion/upgradeFrom/lastScan）原样保留', mv?.pending?.frameworkVersion === '1.2.3' && mv.pending.upgradeFrom === '1.1.0' && mv.pending.lastScan?.at === 123)
  check('compat 读取不修改原文件（字节不变）', readFileSync(pendingFile, 'utf8') === mixedText)
  const mg = errorOf(() => gatingSummary({}, mv?.pending, null, mv?.verdicts, new Map()))
  check('compat 混合坏条目时 gatingSummary 不抛', mg === null, mg)
  const gated = gatingSummary({}, mv?.pending, null, mv?.verdicts, new Map())
  check('compat 混合坏条目时 gating 只统计合法 pending 行', gated.pendingCount === 2 && gated.pending.map((r) => r.rowId).sort().join(',') === 'ok-1,ok-2', JSON.stringify(gated.pending.map((r) => r.rowId)))
  const statePath = errorOf(() => readCompatPendingWithVerdicts({ baseDir: join(HOME, 'profiles', 'web') }))
  check('compat 带 baseDir 的读取代发路径也不抛', statePath === null, statePath)

  // ── 5) group-reflect / state / scoreCapability 形状防御 ───────────────────────────
  const weirdGroups = [
    null,
    { id: 'bad-members', label: 'Bad members', members: 'tool_a' },
    { id: 'bad-features', label: 'Bad features', members: [{ name: 'tool_a', features: 'water' }, { name: 'tool_b', features: [null, 3, 'water'] }, { name: 7 }, null, { name: 'tool_c', features: null }] },
    { id: 'bad-items', label: 'Bad items', members: [{ name: 'tool_a' }, null, 42, 'tool_b'] },
  ]
  check('group-reflect 坏 members/features 形状不抛', errorOf(() => buildGroupProposals([], weirdGroups)) === null)
  const adjacencyEvents = []
  for (let i = 0; i < 2; i += 1) {
    adjacencyEvents.push({ kind: 'execute', agentId: 'a', tool: 'tool_a', isError: false })
    adjacencyEvents.push({ kind: 'execute', agentId: 'a', tool: 'tool_b', isError: false })
  }
  let adjacencyProposals = []
  const adjacencyError = errorOf(() => { adjacencyProposals = buildGroupProposals(adjacencyEvents, weirdGroups) })
  const newProp = adjacencyProposals.find((p) => p.kind === 'new' && p.members.join(',') === 'tool_a,tool_b')
  check('group-reflect 相邻新组不被非数组/坏 features 拖累', adjacencyError === null && newProp !== undefined && newProp.label.includes('water'), adjacencyError ?? JSON.stringify(newProp))
  const mergeGroups = [
    { id: 'm1', label: 'M1', members: [{ name: 'm_a' }, { name: 'm_b' }, { name: 'm_c' }, { name: 7 }, null] },
    { id: 'm2', label: 'M2', members: [{ name: 'm_b' }, { name: 'm_c' }, { name: 'm_d' }, { name: 'm_e' }, { name: null }] },
  ]
  let mergeProposals = []
  const mergeError = errorOf(() => { mergeProposals = buildGroupProposals([], mergeGroups) })
  const mergeProp = mergeProposals.find((p) => p.kind === 'merge')
  check('group-reflect 合并建议仅使用字符串 member.name', mergeError === null && mergeProp !== undefined && mergeProp.members.join(',') === 'm_a,m_b,m_c,m_d,m_e', mergeError ?? JSON.stringify(mergeProp?.members))
  const usageEvents = Array.from({ length: 20 }, () => ({ kind: 'execute', agentId: 'x', tool: 'unused_tool', isError: false }))
  const removeGroups = [{ id: 'rm', label: 'RM', members: [{ name: 'r_a' }, null, { name: 'r_b' }, 42, { name: 'r_c' }, { name: 7 }] }]
  let removeProposals = []
  const removeError = errorOf(() => { removeProposals = buildGroupProposals(usageEvents, removeGroups) })
  check('group-reflect 移出建议过滤非字符串 member.name 且不抛', removeError === null && removeProposals.filter((p) => p.kind === 'remove').map((p) => p.member).sort().join(',') === 'r_a,r_b,r_c', removeError ?? JSON.stringify(removeProposals.map((p) => p.member)))

  const usage = [
    { kind: 'execute', tool: 'tool_a', at: 20, isError: true },
    { kind: 'execute', tool: 'tool_b', at: 5, isError: false },
    { kind: 'execute', tool: 'tool_a', at: 5, isError: false },
  ]
  const runtime = {
    config: { enabled: false, capabilitySemantics: { followHostPermission: false }, composites: [] },
    agentStates: new Map(), catalog: new Map(), compositeDefinitions: new Map(), compositeConflicts: [],
    capabilityGroups: [], sharedPool: [], sharedPoolMax: 8, sharedPoolTotal: 0, sharedCandidates: [],
    telemetry: { recent: () => usage, summary: () => ({}) }, sessionTodos: new Map(), ctx: {},
    rolloutDisabled: true, rolloutReason: null,
  }
  const stored = {
    config: {
      enabled: false,
      capabilityGroups: [
        { id: 'ok', origin: 'proposal', adoptedAt: 10, members: ['tool_a', 'tool_b'] },
        { id: 'null-members', origin: 'proposal', adoptedAt: 10, members: null },
        { id: 'string-members', origin: 'proposal', adoptedAt: 10, members: 'tool_a' },
        { id: 'mixed-members', origin: 'proposal', adoptedAt: 10, members: ['tool_b', 42, null] },
        { id: 'object-members', origin: 'proposal', adoptedAt: 10, members: { tool_a: true } },
        null,
      ],
    },
  }
  let state = null
  const stateError = errorOf(() => { state = buildToolGovernanceState(runtime, stored, []) })
  check('state.proposalUsage 对 null/非数组 members 不抛', stateError === null, stateError)
  const rows = state?.proposalUsage ?? []
  const okRow = rows.find((row) => row.id === 'ok')
  const mixedRow = rows.find((row) => row.id === 'mixed-members')
  check('state.proposalUsage 合法组统计不变', okRow?.before?.calls === 2 && okRow?.before?.failures === 0 && okRow?.after?.calls === 1 && okRow?.after?.failures === 1, JSON.stringify(okRow))
  check('state.proposalUsage 非数组 members 只当空集合，不按字符拆分', rows.find((row) => row.id === 'string-members')?.before?.calls === 0 && rows.find((row) => row.id === 'string-members')?.after?.calls === 0 && rows.find((row) => row.id === 'null-members')?.before?.calls === 0)
  check('state.proposalUsage 混合数组只认字符串成员', mixedRow?.before?.calls === 1 && mixedRow?.after?.calls === 0, JSON.stringify(mixedRow))

  let legalScore = null
  const legalError = errorOf(() => { legalScore = scoreCapability({ name: 'tool_x', description: 'water model helper', aliases: ['水文'], domains: ['hydrology'], features: ['water', 'model'], confidence: 0.8 }, ['water']) })
  check('scoreCapability 合法数据得分不变', legalError === null && legalScore === 5.6, legalError ?? String(legalScore))
  let badScore = null
  const badScoreError = errorOf(() => { badScore = scoreCapability({ name: 'tool_x', description: 'water model helper', aliases: [null, 5, { x: 1 }, '水文'], domains: [null, 3, 'hydrology'], features: 'not-an-array', confidence: 0.8 }, ['water']) })
  check('scoreCapability 过滤非字符串 aliases/domains 且忽略非数组 features', badScoreError === null && badScore === 5.6, badScoreError ?? String(badScore))
  let featureScore = null
  const featureError = errorOf(() => { featureScore = scoreCapability({ name: 'x', description: 'plain', aliases: null, domains: null, features: [null, 9, { a: 1 }, '水建模'], confidence: 0.5 }, ['水建模']) })
  check('scoreCapability 混合数组 features 只保留字符串元素', featureError === null && featureScore === 1, featureError ?? String(featureScore))
  let nullScore = null
  const nullError = errorOf(() => { nullScore = scoreCapability(null, ['x']) })
  check('scoreCapability 非对象参数安全返回 0', nullError === null && nullScore === 0, nullError ?? String(nullScore))

  // ── 模型起名：配置深合并/布尔白名单、domain 隐私与容错、路由校验（全部假 fetch） ──
  {
    const { suggestGroupNames } = await import('../lib/server/agent/group-naming.js')
    const { routeToolGovernanceGroupNameSuggest } = await import('../lib/server/routes/group-name-suggest.js')
    const { handle: govHandle } = await import('../lib/server/routes/index.js')
    const namingHome = join(HOME, 'model-naming-home')
    mkdirSync(namingHome, { recursive: true })
    const prevEnvHome = process.env.DSH_HOME
    process.env.DSH_HOME = namingHome
    const makeRes = () => ({ status: null, body: null, writeHead(code) { this.status = code }, end(text) { this.body = JSON.parse(text) } })

    const w1 = writeToolGovernanceConfig({ modelNaming: { enabled: true, shareDescriptions: true } }, { home: namingHome })
    check('modelNaming default shape and initial write ok', w1.ok === true && w1.config.modelNaming.enabled === true && w1.config.modelNaming.shareDescriptions === true)
    const w2 = writeToolGovernanceConfig({ modelNaming: { enabled: false } }, { home: namingHome })
    check('modelNaming partial patch deep-merges without resetting shareDescriptions', w2.ok === true && w2.config.modelNaming.enabled === false && w2.config.modelNaming.shareDescriptions === true, JSON.stringify(w2.config.modelNaming))
    const w3 = writeToolGovernanceConfig({ modelNaming: { enabled: 'yes', shareDescriptions: 1 } }, { home: namingHome })
    check('modelNaming strict boolean normalization', w3.ok === true && w3.config.modelNaming.enabled === false && w3.config.modelNaming.shareDescriptions === false, JSON.stringify(w3.config.modelNaming))
    const fileBeforeBad = readFileSync(join(namingHome, 'plugin-console', 'tool-governance.json'), 'utf8')
    const w4 = writeToolGovernanceConfig({ modelNaming: 'nope' }, { home: namingHome })
    check('modelNaming non-object patch rejected and file unchanged', w4.ok === false && readFileSync(join(namingHome, 'plugin-console', 'tool-governance.json'), 'utf8') === fileBeforeBad)
    check('readToolGovernanceConfig returns modelNaming defaults on fresh home', readToolGovernanceConfig({ home: join(HOME, 'fresh-mn') }).config.modelNaming?.enabled === false)

    const sentPayloads = []
    const fakeFetch = async (url, options) => {
      const body = JSON.parse(options.body)
      sentPayloads.push({ url, auth: options.headers?.Authorization, body, hasSignal: Boolean(options.signal) })
      const user = JSON.parse(body.messages[1].content)
      const firstTool = user.members[0]?.name
      if (firstTool === 'tool_fail') return { ok: true, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{"label":"被截断' } }] }) }
      if (firstTool === 'tool_bad') return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"label":"<script>bad</script>"}' } }] }) }
      if (firstTool === 'tool_d') return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"label":"第四组"}' } }] }) }
      return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ label: '水文建模方案' }) } }] }) }
    }
    const targets = [
      { key: 'SECRET_TARGET_KEY_NEVER_SENT', label: '原标签', members: ['tool_a', 'tool_b'], descriptions: ['DESC_SECRET_SHOULD_NOT_LEAK', 'd2'] },
      { key: 'k-fail', members: ['tool_fail'] },
      { key: 'k-bad', members: ['tool_bad'] },
    ]
    const noShare = await suggestGroupNames({ targets, apiKey: 'sk-fake-domain-key', model: 'deepseek-flash', fetchImpl: fakeFetch, shareDescriptions: false })
    check('suggestGroupNames returns partial valid suggestions and filters length/label failures',
      noShare.ok === true && JSON.stringify(noShare.suggestions) === JSON.stringify([{ key: 'SECRET_TARGET_KEY_NEVER_SENT', label: '水文建模方案' }]), JSON.stringify(noShare))
    const domainReq = sentPayloads[0]
    check('model request uses json_object + max_tokens 2000 + timeout signal + Bearer auth',
      domainReq.url === 'https://api.deepseek.com/chat/completions' && domainReq.body.max_tokens === 2000 && domainReq.body.response_format?.type === 'json_object' && domainReq.hasSignal === true && domainReq.auth === 'Bearer sk-fake-domain-key')
    const userText = domainReq.body.messages[0].content + '|' + domainReq.body.messages[1].content
    check('privacy default sends neither key nor descriptions to the model',
      !userText.includes('SECRET_TARGET_KEY_NEVER_SENT') && !userText.includes('DESC_SECRET_SHOULD_NOT_LEAK') && userText.includes('tool_a'), userText)

    sentPayloads.length = 0
    const withShare = await suggestGroupNames({ targets: [targets[0]], apiKey: 'sk-fake', shareDescriptions: true, fetchImpl: fakeFetch, model: 'bad model name!' })
    const sharedUserText = JSON.parse(sentPayloads[0].body.messages[1].content)
    check('shareDescriptions:true includes descriptions and invalid model falls back to deepseek-flash',
      withShare.ok === true && sharedUserText.members[0].description === 'DESC_SECRET_SHOULD_NOT_LEAK' && sentPayloads[0].body.model === 'deepseek-flash', JSON.stringify(sharedUserText))

    const allFail = await suggestGroupNames({ targets: [{ key: 'x', members: ['tool_fail'] }], apiKey: 'sk-fake', fetchImpl: async () => { throw new Error('network down') } })
    check('all model calls failing returns ok:false with timeout/failure prefix', allFail.ok === false && allFail.error.startsWith('模型起名失败或超时'), JSON.stringify(allFail))
    let fetchCalledWithoutKey = false
    const noKey = await suggestGroupNames({ targets: [{ key: 'x', members: ['a'] }], apiKey: '', fetchImpl: async () => { fetchCalledWithoutKey = true } })
    check('missing apiKey never calls fetch and returns ok:false', noKey.ok === false && fetchCalledWithoutKey === false)

    // 路由：默认关闭 → 200 + code:'disabled'；开启后非法 body → 400；合法请求走 fake global fetch。
    writeToolGovernanceConfig({ modelNaming: { enabled: false, shareDescriptions: true } }, { home: namingHome })
    const rDisabled = makeRes()
    await routeToolGovernanceGroupNameSuggest({}, rDisabled, { body: { targets: [{ key: 'k', members: ['tool_a'] }] } })
    check('group-name-suggest route disabled returns HTTP 200 + ok:false + code:disabled',
      rDisabled.status === 200 && rDisabled.body.ok === false && rDisabled.body.code === 'disabled' && typeof rDisabled.body.error === 'string', JSON.stringify(rDisabled.body))

    writeToolGovernanceConfig({ modelNaming: { enabled: true, shareDescriptions: true } }, { home: namingHome })
    for (const badBody of [
      { targets: [] },
      { targets: Array.from({ length: 11 }, (_, i) => ({ key: 'k' + i, members: ['a'] })) },
      { targets: [{ key: 'k'.repeat(121), members: ['a'] }] },
      { targets: [{ key: 'k', members: [] }] },
      { targets: [{ key: 'k', members: ['ok', 123] }] },
      { targets: [{ key: 'k', members: ['a'] }], model: 'bad model!!' },
    ]) {
      const rBad = makeRes()
      await routeToolGovernanceGroupNameSuggest({}, rBad, { body: badBody })
      check('group-name-suggest invalid body returns HTTP 400: ' + JSON.stringify(badBody).slice(0, 45), rBad.status === 400 && rBad.body.ok === false)
    }

    const prevFetch = globalThis.fetch
    const prevKey = process.env.DEEPSEEK_API_KEY
    let routeFetchCount = 0
    let routeUserPayload = null
    process.env.DEEPSEEK_API_KEY = 'sk-route-test-secret'
    globalThis.fetch = async (_url, opts) => {
      routeFetchCount += 1
      routeUserPayload = JSON.parse(JSON.parse(opts.body).messages[1].content)
      return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"label":"路由起名结果"}' } }] }) }
    }
    try {
      // 路由经中央 handle 分派：确认注册进 ROUTES（不会 404）。
      const req = { url: '/plugin-console/tool-governance/group-name-suggest', method: 'POST', async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ targets: [{ key: 'route-k', label: '原标签', members: ['tool_a'], descriptions: ['路由描述附带'] }], shareDescriptions: true })) } }
      const rOk = makeRes()
      await govHandle({ get: () => undefined }, req, rOk, new AbortController().signal)
      check('registered group-name-suggest route dispatches via handle and returns suggestion without key',
        rOk.status === 200 && rOk.body.ok === true && rOk.body.suggestions[0]?.key === 'route-k' && rOk.body.suggestions[0]?.label === '路由起名结果'
          && routeFetchCount === 1 && routeUserPayload?.members?.[0]?.description === '路由描述附带' && !JSON.stringify(rOk.body).includes('sk-route-test-secret'), JSON.stringify(rOk.body))
      const savedCfgText = readFileSync(join(namingHome, 'plugin-console', 'tool-governance.json'), 'utf8')
      check('API key never written into config file or response', !savedCfgText.includes('sk-route-test-secret'))

      // 配置 shareDescriptions=false 而 body.shareDescriptions=true：仍不发描述（双开关同时开启才发）。
      writeToolGovernanceConfig({ modelNaming: { shareDescriptions: false } }, { home: namingHome })
      routeFetchCount = 0
      routeUserPayload = null
      const rNoDesc = makeRes()
      await routeToolGovernanceGroupNameSuggest({}, rNoDesc, { body: { targets: [{ key: 'k2', members: ['tool_a'], descriptions: ['MUST_NOT_SEND_DESC'] }], shareDescriptions: true } })
      check('route requires both config and body flags before sending descriptions',
        rNoDesc.status === 200 && rNoDesc.body.ok === true && routeFetchCount === 1 && JSON.stringify(routeUserPayload).includes('tool_a') && !JSON.stringify(routeUserPayload).includes('MUST_NOT_SEND_DESC'), JSON.stringify(routeUserPayload))
    } finally {
      globalThis.fetch = prevFetch
      if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY
      else process.env.DEEPSEEK_API_KEY = prevKey
      process.env.DSH_HOME = prevEnvHome
    }
  }
} catch (error) {
  failed += 1
  console.log('FAIL 未捕获异常：' + String(error?.stack ?? error))
}

rmSync(HOME, { recursive: true, force: true })
console.log('\n' + passed + ' passed, ' + failed + ' failed')
process.exit(failed === 0 ? 0 : 1)
