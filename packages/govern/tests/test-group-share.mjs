// 能力协作组「组合分享 — 安装缺失 — 补齐」闭环测试（纯函数 + 真路由 + 面板交互）。
import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'dsh-group-share-'))
process.env.DSH_HOME = home

let passed = 0
let failed = 0
const check = (name, fn) => Promise.resolve().then(fn).then(() => { passed += 1; console.log('PASS ' + name) }, (error) => { failed += 1; console.log('FAIL ' + name); console.log(error?.stack ?? String(error)) })
const settle = async (ms = 0) => { await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); if (ms > 0) await new Promise((r) => setTimeout(r, ms)) }

const {
  hintOf,
  normalizeGroupInput,
  resolveGroupImport,
  searchQueryOf,
} = await import('../lib/server/agent/group-import.js')
const {
  buildImportManifest,
  buildShareGroup,
  collectRuntimeToolPackages,
} = await import('../lib/server/agent/group-share.js')
const {
  isValidPackageName,
  normalizeDeclaredPlugins,
  normalizeImportManifest,
} = await import('../lib/server/domain/group-manifest.js')
const { writeToolGovernanceConfig, readToolGovernanceConfig } = await import('../lib/server/domain/tool-governance-store.js')

// ── ① 纯函数：来源优先级、搜索词与上限校验 ──────────────────────────────
await check('① 老格式兼容 + hint/search 来源 + blender 搜索词提炼', () => {
  const r = resolveGroupImport(new Set(['hw_get_assembly', 'web_search']), {
    id: 'legacy-flow', label: '老格式', members: ['hw_get_assembly', 'web_search', 'mcp__openviking__write', 'blender_rt_plan'],
  })
  assert.equal(r.ok, true)
  assert.deepEqual(r.group.members, ['hw_get_assembly', 'web_search'])
  const ov = r.missing.find((m) => m.name === 'mcp__openviking__write')
  assert.equal(ov.packageName, '@openviking/dsh-memory-plugin')
  assert.equal(ov.source, 'hint')
  assert.equal(ov.query, 'openviking')
  const blender = r.missing.find((m) => m.name === 'blender_rt_plan')
  assert.equal(blender.packageName, null, '未知包名绝不瞎编')
  assert.equal(blender.source, 'search')
  assert.equal(blender.query, 'blender')
  assert.equal(searchQueryOf('mcp__other_srv__do'), 'other_srv')
  assert.deepEqual(hintOf('hw_x'), { packageName: '@noob-stupid/dsh-breadboard', query: 'breadboard' })
})

await check('①b declared > runtime > hint > search；version/repo 只来自真实声明或元数据', () => {
  const input = {
    id: 'declared-flow',
    members: ['hw_declared', 'runtime_only_tool', 'mcp__openviking__find', 'blender_rt_plan'],
    plugins: [
      { packageName: '@declared/override-hw', version: '1.2.3', repo: 'owner/override-hw', tools: ['hw_declared'] },
      { packageName: '@declared/beats-runtime', tools: ['runtime_only_tool'] },
      { packageName: 'INVALID NAME', version: 'latest', tools: ['blender_rt_plan'] },
    ],
  }
  const runtimePackages = new Map([
    ['runtime_only_tool', { packageName: '@runtime/wins-less', version: '9.0.0' }],
    ['blender_rt_plan', { packageName: '@runtime/blender-tools' }],
  ])
  const r = resolveGroupImport(new Set(), input, { runtimePackages })
  const byName = new Map(r.missing.map((m) => [m.name, m]))
  assert.equal(byName.get('hw_declared').packageName, '@declared/override-hw')
  assert.equal(byName.get('hw_declared').source, 'declared')
  assert.equal(byName.get('hw_declared').version, '1.2.3')
  assert.equal(byName.get('hw_declared').repo, 'owner/override-hw')
  // runtime_only_tool 同时被声明与运行时命中：declared 优先
  assert.equal(byName.get('runtime_only_tool').packageName, '@declared/beats-runtime')
  assert.equal(byName.get('runtime_only_tool').source, 'declared')
  assert.equal(byName.get('runtime_only_tool').version, undefined)
  // 去掉对它的 declared 后再验证纯 runtime 来源
  const r2 = resolveGroupImport(new Set(), { id: 'rt', members: ['runtime_only_tool', 'mcp__openviking__find'] }, { runtimePackages: new Map([['runtime_only_tool', { packageName: '@runtime/pkg', version: '2.0.1' }], ['mcp__openviking__find', 'not-a-valid-package!!']]) })
  assert.equal(r2.missing.find((m) => m.name === 'runtime_only_tool').source, 'runtime')
  assert.equal(r2.missing.find((m) => m.name === 'runtime_only_tool').version, '2.0.1')
  assert.equal(r2.missing.find((m) => m.name === 'mcp__openviking__find').source, 'hint', '非法 runtime 包名被忽略后回落 hint')
  // blender_rt_plan 声明包名非法 -> 回落 runtime 合法包名；若 runtime 也没有则 search 且 packageName=null
  assert.equal(byName.get('blender_rt_plan').source, 'runtime')
})

await check('①c 非对象/非法 id/空 members/超 50 上限拒绝；多余或畸形 plugins 不报错', () => {
  const bad = [null, undefined, [], 'str', 42, { members: ['a'] }, { id: '', members: ['a'] }, { id: 'bad id!', members: ['a'] }, { id: 'x'.repeat(81), members: ['a'] }, { id: 'g', members: [] }, { id: 'g', members: ['', '  ', 12, null] }, { id: 'g', members: 'a' }, { id: 'g', members: Array.from({ length: 51 }, (_, i) => 't' + i) }]
  for (const item of bad) {
    assert.equal(normalizeGroupInput(item), null, JSON.stringify(item)?.slice(0, 60))
    assert.equal(resolveGroupImport(new Set(['a']), item).ok, false)
  }
  const extra = resolveGroupImport(new Set(['a']), { id: 'ok', label: 'ok', members: ['a', 'mystery_tool'], plugins: [null, { packageName: 'bad name', tools: ['mystery_tool'] }, 'junk'], note: 'hi', unknown: { deep: true } })
  assert.equal(extra.ok, true)
  assert.equal(extra.missing[0].packageName, null)
  assert.equal(isValidPackageName('@scope/pkg-name_1'), true)
  assert.equal(isValidPackageName('@scope/../bad'), false)
})

await check('①d collectRuntimeToolPackages 只认工具对象真实字段，getAll 抛错可降级', () => {
  const tools = {
    getAll: () => [
      { name: 't1', packageName: '@real/one', version: '1.0.0' },
      { name: 't2', plugin: { name: '@real/two', version: '2.0.0-beta.1' } },
      { name: 't3', package: 'bad name!!', packageName: 123 },
      { name: 't4' },
    ],
  }
  const map = collectRuntimeToolPackages(tools, ['t1', 't2', 't3', 't4', 't5'])
  assert.equal(map.size, 2)
  assert.deepEqual(map.get('t1'), { packageName: '@real/one', version: '1.0.0' })
  assert.deepEqual(map.get('t2'), { packageName: '@real/two', version: '2.0.0-beta.1' })
  const fallback = collectRuntimeToolPackages({ getAll() { throw new Error('boom') }, get(name) { return name === 't9' ? { name: 't9', meta: { package: '@meta/nine' } } : undefined } }, ['t9'])
  assert.equal(fallback.get('t9').packageName, '@meta/nine')
})

await check('①e buildShareGroup 输出分享格式：映射不到的不进 plugins，version 无来源不写', () => {
  const share = buildShareGroup({ id: 's1', label: '组合', members: ['rt_tool', 'mcp__openviking__find', 'blender_rt_plan'], note: ' 建模+记忆 ' }, {
    runtimePackages: new Map([['rt_tool', { packageName: '@vendor/rt', version: '3.1.4' }]]),
  })
  assert.deepEqual(share.members, ['rt_tool', 'mcp__openviking__find', 'blender_rt_plan'])
  assert.equal(share.note, '建模+记忆')
  assert.deepEqual(share.plugins.map((p) => p.packageName).sort(), ['@openviking/dsh-memory-plugin', '@vendor/rt'])
  const ov = share.plugins.find((p) => p.packageName === '@openviking/dsh-memory-plugin')
  assert.equal('version' in ov, false, 'hint 来源没有真实 version 字段就不写 version')
  assert.ok(!share.plugins.some((p) => p.tools.includes('blender_rt_plan')))
  assert.deepEqual(buildImportManifest(share.members, share.plugins).sourceMembers, share.members)
})

await check('①f importManifest 规范化限大小（50 成员 / 20 包）且写盘重读保留', () => {
  const manyTools = Array.from({ length: 60 }, (_, i) => 'tool_' + i)
  const manyPlugins = manyTools.slice(0, 25).map((t, i) => ({ packageName: '@pkg/p' + i, tools: [t] }))
  const norm = normalizeImportManifest({ sourceMembers: manyTools, declaredPlugins: manyPlugins })
  assert.equal(norm.sourceMembers.length, 50)
  assert.ok(norm.declaredPlugins.length <= 20)
  assert.deepEqual(normalizeDeclaredPlugins([{ packageName: '@a/b', tools: ['x', 'y'] }]), [{ packageName: '@a/b', tools: ['x', 'y'] }])
  writeToolGovernanceConfig({ capabilityGroups: [
    { id: 'm1', label: 'M1', members: ['tool_0'], origin: 'import', importManifest: { sourceMembers: manyTools, declaredPlugins: manyPlugins } },
    { id: 'legacy', label: 'L', members: ['tool_1'] },
  ] })
  const disk = readToolGovernanceConfig()
  const g1 = disk.config.capabilityGroups.find((g) => g.id === 'm1')
  const g2 = disk.config.capabilityGroups.find((g) => g.id === 'legacy')
  assert.equal(g1.importManifest.sourceMembers.length, 50)
  assert.equal(g2.importManifest, undefined, '老数据没有 importManifest 不强塞')
  writeToolGovernanceConfig({ capabilityGroups: [] })
})

// ── ② 真路由集成：导出 / 导入落盘 / 补齐回流 ─────────────────────────────
const runtimeMod = await import('../lib/server/agent/runtime.js')
const { handle } = await import('../lib/server/routes/index.js')

function makeRouteHost() {
  const globals = new Map()
  const listeners = new Map()
  const add = (name, extra = {}) => globals.set(name, { name, description: extra.description ?? ('Tool ' + name), parameters: { type: 'object', properties: {} }, ...extra })
  add('water_model_a', { description: 'Optimize water modeling parameters for basin simulation' })
  add('water_model_b', { description: 'Optimize water modeling flow for river basin' })
  add('tool_a', { packageName: '@vendor/runtime-tools', version: '1.5.0' })
  add('tool_b')
  const tools = {
    register(def) { globals.set(def.name, def); return () => globals.delete(def.name) },
    schemas() { return [...globals.values()].map(({ name, description, parameters }) => ({ name, description, parameters })) },
    getAll() { return [...globals.values()] },
    get(name) { return globals.get(name) },
    restrict() { throw new Error('no scoped restrict needed') },
  }
  const ctx = {
    get(name) { return name === 'tools' ? tools : (name === 'agents' ? { roots: () => [] } : undefined) },
    on(event, fn) { const arr = listeners.get(event) ?? []; arr.push(fn); listeners.set(event, arr); return () => {} },
  }
  return { ctx, globals, tools, add }
}

async function callHttp(ctx, method, path, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = {
    url: path,
    method,
    async *[Symbol.asyncIterator]() { if (payload !== '') yield Buffer.from(payload) },
  }
  let status = 0
  let text = ''
  const res = { writeHead(code) { status = code }, end(chunk) { if (chunk !== undefined) text += chunk } }
  await handle(ctx, req, res, undefined)
  return { status, body: text === '' ? null : JSON.parse(text) }
}

{
  const host = makeRouteHost()
  const dispose = runtimeMod.startToolGovernance(host.ctx, { legacyExistingAgents: false })
  const base = '/plugin-console/tool-governance'

  await check('② 真路由 group-import 落盘 importManifest，内置内部工具仍在原始配置里', async () => {
    const r = await callHttp(host.ctx, 'POST', base + '/group-import', {
      apply: true,
      group: {
        id: 'share:flow', label: 'Blender 建模组合',
        members: ['tool_a', 'plugin_console_tool_search', 'blender_rt_plan', 'hw_later_tool'],
        plugins: [{ packageName: '@acme/blender-rt', version: '2.1.0', tools: ['blender_rt_plan'] }],
        extraField: 'ignored',
      },
    })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.ok, true)
    assert.deepEqual(r.body.group.members.sort(), ['plugin_console_tool_search', 'tool_a'])
    assert.equal(r.body.missing.length, 2)
    assert.equal(r.body.missing.find((m) => m.name === 'blender_rt_plan').source, 'declared')
    const stored = runtimeMod.getToolGovernanceState().config.capabilityGroups.find((g) => g.id === 'share:flow')
    assert.equal(stored.origin, 'import')
    assert.equal(stored.importManifest.sourceMembers.length, 4)
    assert.equal(stored.importManifest.declaredPlugins[0].packageName, '@acme/blender-rt')
    const rtGroup = runtimeMod.getToolGovernanceState().capabilityGroups.find((g) => g.id === 'share:flow')
    assert.ok(rtGroup && rtGroup.kind === 'custom', '导入组立即出现在 runtime.capabilityGroups')
    assert.ok(!rtGroup.members.some((m) => m.name === 'plugin_console_tool_search'), '治理内部工具不在能力视图 members 中')
    assert.ok(stored.members.includes('plugin_console_tool_search'), '但完整配置 members 保留内部工具')
  })

  await check('②b group-export 导全量原始成员与可确认包；查不到/非法 id 400', async () => {
    const r = await callHttp(host.ctx, 'POST', base + '/group-export', { id: 'share:flow' })
    assert.equal(r.status, 200)
    assert.equal(r.body.ok, true)
    assert.equal(r.body.group.members.length, 4, '导出不能用裁剪后的 present members')
    assert.deepEqual(JSON.parse(r.body.text), r.body.group)
    const pkgs = new Map(r.body.group.plugins.map((p) => [p.packageName, p]))
    assert.ok(pkgs.has('@acme/blender-rt'), '声明过的包即使工具还缺失也进导出 plugins')
    assert.equal(pkgs.get('@acme/blender-rt').version, '2.1.0')
    assert.ok(pkgs.has('@vendor/runtime-tools'), '宿主运行时元数据映射进导出 plugins')
    assert.ok(!r.body.group.plugins.some((p) => p.packageName === null))

    const tax = runtimeMod.getToolGovernanceState().capabilityGroups.find((g) => g.kind === 'taxonomy')
    if (tax) {
      const rt = await callHttp(host.ctx, 'POST', base + '/group-export', { id: tax.id })
      assert.equal(rt.status, 200)
      assert.ok(Array.isArray(rt.body.group.members) && rt.body.group.members.every((m) => typeof m === 'string'))
    }
    assert.equal((await callHttp(host.ctx, 'POST', base + '/group-export', { id: 'nope' })).status, 400)
    assert.equal((await callHttp(host.ctx, 'POST', base + '/group-export', { id: 'bad id' })).status, 400)
    assert.equal((await callHttp(host.ctx, 'POST', base + '/group-export', {})).status, 400)
    assert.equal((await callHttp(host.ctx, 'GET', base + '/group-export')).status, 405)
  })

  await check('②c 新插件装好（进宿主注册表）后 group-recheck 补齐且不重复，缺声明旧组 fallback', async () => {
    host.add('blender_rt_plan', { packageName: '@acme/blender-rt', version: '2.1.0' })
    host.add('hw_later_tool')
    const r1 = await callHttp(host.ctx, 'POST', base + '/group-recheck', { id: 'share:flow' })
    assert.equal(r1.status, 200, JSON.stringify(r1.body))
    assert.deepEqual(r1.body.added.sort(), ['blender_rt_plan', 'hw_later_tool'])
    assert.deepEqual(r1.body.missing, [])
    assert.equal(r1.body.group.members.length, 4)
    const stored = runtimeMod.getToolGovernanceState().config.capabilityGroups.find((g) => g.id === 'share:flow')
    assert.equal(stored.members.length, 4)
    const r2 = await callHttp(host.ctx, 'POST', base + '/group-recheck', { id: 'share:flow' })
    assert.deepEqual(r2.body.added, [])
    assert.equal(r2.body.group.members.length, 4)
    assert.equal(new Set(r2.body.group.members).size, 4)

    runtimeMod.updateToolGovernanceConfig(host.ctx, { capabilityGroups: [...stored ? runtimeMod.getToolGovernanceState().config.capabilityGroups : [], { id: 'legacy:imp', label: 'L', members: ['tool_a'], origin: 'import' }] })
    host.add('tool_late_legacy')
    const legacy = await callHttp(host.ctx, 'POST', base + '/group-recheck', { id: 'legacy:imp' })
    assert.equal(legacy.status, 200)
    assert.deepEqual(legacy.body.group.members, ['tool_a'], '无 manifest 时用 group.members fallback，不报错')
    assert.equal(legacy.body.group.importManifest.sourceMembers[0], 'tool_a')
    assert.equal((await callHttp(host.ctx, 'POST', base + '/group-recheck', { id: 'nope' })).status, 400)
    assert.equal((await callHttp(host.ctx, 'POST', base + '/group-recheck', {})).status, 400)
  })

  await check('②d 路由负例：非法 id / 空 members / 超 50 / 非对象 group 全 400 且不污染配置', async () => {
    const before = JSON.stringify(runtimeMod.getToolGovernanceState().config.capabilityGroups)
    for (const group of [null, [], 'x', 5, { id: '', members: ['tool_a'] }, { id: 'bad id', members: ['tool_a'] }, { id: 'empty', members: [] }, { id: 'too-many', members: Array.from({ length: 51 }, (_, i) => 'm_' + i) }]) {
      const r = await callHttp(host.ctx, 'POST', base + '/group-import', { group, apply: true })
      assert.equal(r.status, 400, JSON.stringify(group))
      assert.equal(r.body.ok, false)
    }
    const after = JSON.stringify(runtimeMod.getToolGovernanceState().config.capabilityGroups)
    assert.equal(after, before)
  })

  dispose()
}

// ── ③ 面板 UI：计数、标注、导出、市场跳转、安装确认与失败、补齐 ───────────────
const makeReact = () => {
  let hooks = []
  let cursor = 0
  let current = null
  let rerender = null
  let effectHooks = []
  let effectCursor = 0
  let pendingEffects = []
  let cleanups = []
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.length <= 1 ? children[0] : children } }),
    useState: (initial) => {
      const index = cursor++
      if (hooks[index] === undefined) hooks[index] = typeof initial === 'function' ? initial() : initial
      const set = (next) => { hooks[index] = typeof next === 'function' ? next(hooks[index]) : next; if (rerender !== null) rerender() }
      return [hooks[index], set]
    },
    useRef: (initial) => { const index = cursor++; if (hooks[index] === undefined) hooks[index] = { current: initial }; return hooks[index] },
    useEffect: (fn, deps) => {
      const index = effectCursor++
      const prev = effectHooks[index]
      const changed = prev === undefined || deps === undefined || deps.some((dep, at) => !Object.is(dep, prev.deps[at]))
      effectHooks[index] = { deps }
      if (changed) pendingEffects.push(fn)
    },
    useLayoutEffect: () => {}, useMemo: (fn) => fn(), useCallback: (fn) => fn, useReducer: (r, i) => [i, () => {}],
  }
  react.__setCurrent = (fn) => { current = fn }
  react.__reset = () => { for (const cleanup of cleanups) { try { cleanup() } catch {} } hooks = []; cursor = 0; effectHooks = []; effectCursor = 0; pendingEffects = []; cleanups = [] }
  react.__render = () => { cursor = 0; effectCursor = 0; return current() }
  react.__setRerender = (fn) => { rerender = fn }
  react.__flushEffects = async () => {
    for (let round = 0; round < 8; round += 1) {
      while (pendingEffects.length > 0) { const cleanup = pendingEffects.shift()(); if (typeof cleanup === 'function') cleanups.push(cleanup) }
      await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r))
      if (pendingEffects.length === 0) break
    }
  }
  return react
}

const flatten = (node, out = { texts: [], nodes: [], buttons: [] }) => {
  if (node === null || node === undefined || node === false || node === true) return out
  if (Array.isArray(node)) { for (const n of node) flatten(n, out); return out }
  if (typeof node === 'string' || typeof node === 'number') { out.texts.push(String(node)); return out }
  if (typeof node.type === 'function') return flatten(node.type(node.props), out)
  const record = { tag: String(node.type), props: node.props ?? {} }
  out.nodes.push(record)
  if (node.type === 'button') out.buttons.push(record)
  flatten(node.props?.children, out)
  return out
}

const clientSource = readFileSync(join(HERE, '..', 'lib', 'client.js'), 'utf8')
assert.ok(clientSource.includes('data-group-export') && clientSource.includes('data-group-recheck'))
const zhLocaleJson = JSON.parse(readFileSync(join(HERE, '..', 'locale', 'zh.json'), 'utf8'))
const enLocaleJson = JSON.parse(readFileSync(join(HERE, '..', 'locale', 'en.json'), 'utf8'))

let uiDicts = null
{
  const react = makeReact()
  let exportsObj = null
  const events = []
  globalThis.localStorage = { getItem: () => '', setItem: () => {}, removeItem: () => {} }
  globalThis.window = {
    __ModuleLoader__: { load: ({ factory }) => { exportsObj = factory((name) => { if (name === 'react') return react; throw new Error(name) }) } },
    dispatchEvent: (ev) => { events.push(ev); return true },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail } },
    addEventListener: () => {}, removeEventListener: () => {},
    location: { reload: () => {} },
  }
  globalThis.CustomEvent = globalThis.window.CustomEvent
  globalThis.document = { querySelector: () => null, createElement: () => ({ style: {} }), head: { appendChild: () => {} } }
  await import(pathToFileURL(join(HERE, '..', 'lib', 'client.js')).href + '?group-share-test')
  exportsObj.apply({
    effect: (fn) => { try { fn() } catch {} return () => {} },
    locale: { register: (_ns, dict) => { uiDicts = dict } },
    slots: { inject: () => {}, register: () => {} },
    logger: { debug: () => {} },
  })

  const zh = uiDicts.zh
  const en = uiDicts.en
  const t = (key) => (typeof zh[key] === 'string' ? zh[key] : key)
  const styles = new Proxy({}, { get: (_, k) => 'st_' + String(k) })

  const tenNames = ['tool_1', 'tool_2', 'tool_3', 'tool_4', 'tool_5', 'tool_6', 'tool_7', 'blender_rt_plan', 'mystery_member', 'plugin_console_tool_search']
  const makeUiState = () => ({
    ok: true, enabled: true, status: 'running', error: null, conflicts: [], catalogCount: 20,
    config: {
      enabled: true, maxActiveTools: 12, baselineTools: [], pinnedTools: [], hiddenTools: [], optimizeDescriptions: true, capabilitySemantics: {},
      capabilityGroups: [{
        id: 'custom:share', label: '建模组合', members: tenNames.filter((n) => !['blender_rt_plan', 'mystery_member'].includes(n)), origin: 'import',
        importManifest: { sourceMembers: tenNames, declaredPlugins: [{ packageName: '@acme/blender-rt', version: '2.1.0', repo: 'acme/blender-rt', tools: ['blender_rt_plan'] }] },
      }],
    },
    capabilityGroups: [
      { id: 'tax:geo', label: '地理建模', kind: 'taxonomy', confidence: 0.9, members: [{ name: 'water_a' }, { name: 'water_b' }] },
      { id: 'custom:share', label: '建模组合', kind: 'custom', origin: 'import', confidence: 1, members: ['tool_1', 'tool_2', 'tool_3', 'tool_4', 'tool_5', 'tool_6', 'tool_7'].map((name) => ({ name })) },
      { id: 'custom:full', label: '全可用组', kind: 'custom', confidence: 1, members: [{ name: 'tool_1' }, { name: 'tool_2' }] },
    ],
    summary: {}, agents: [],
  })

  const mountPanel = async (overrides = {}, extraProps = {}) => {
    const uiState = makeUiState()
    const calls = []
    const copiedTexts = []
    let clipboardShouldWork = true
    const baseCall = async (path, body) => {
      calls.push({ path, body })
      if (overrides[path]) {
        const out = await overrides[path](body, calls)
        if (out?.__httpError) throw new Error(out.error || ('HTTP ' + out.__httpError))
        return out
      }
      if (path === '/plugin-console/tool-governance/state') return uiState
      if (path === '/plugin-console/tool-governance/schema-report') return { ok: true, items: [], summary: {} }
      if (path === '/plugin-console/tool-governance/evaluation') return { ok: true, evaluation: null }
      if (path === '/plugin-console/tool-governance/group-export') {
        const share = { id: body.id, label: '建模组合', members: tenNames, plugins: [{ packageName: '@acme/blender-rt', tools: ['blender_rt_plan'] }, { packageName: '@vendor/rt', tools: ['tool_1'] }] }
        return { ok: true, group: share, text: JSON.stringify(share) }
      }
      if (path === '/plugin-console/tool-governance/group-recheck') {
        const next = JSON.parse(JSON.stringify(uiState))
        next.capabilityGroups = next.capabilityGroups.map((g) => g.id === body.id ? { ...g, members: [...g.members, { name: 'blender_rt_plan' }] } : g)
        return { ok: true, group: { id: body.id, members: tenNames }, added: ['blender_rt_plan'], missing: [], state: next }
      }
      return { ok: true }
    }
    react.__reset()
    let tree = null
    react.__setRerender(() => { tree = react.__render() })
    react.__setCurrent(() => exportsObj.ToolGovernanceSection({
      t, styles, sessionId: null, call: baseCall,
      copyToClipboard: (text) => { if (!clipboardShouldWork) return false; copiedTexts.push(text); return true },
      onMarketJump: (query) => { extraProps.marketQueries?.push(query) },
      onState: () => {}, ...extraProps,
    }))
    tree = react.__render()
    await react.__flushEffects()
    const findNode = (prop, value) => {
      const found = flatten(tree).nodes.find((n) => value === undefined ? n.props?.[prop] !== undefined : n.props?.[prop] === value)
      assert.ok(found, 'missing node ' + prop + '=' + value)
      return found
    }
    return {
      calls, copiedTexts, uiState,
      setClipboardWorks: (v) => { clipboardShouldWork = v },
      view: () => flatten(tree),
      node: findNode,
      maybeNode: (prop, value) => flatten(tree).nodes.find((n) => value === undefined ? n.props?.[prop] !== undefined : n.props?.[prop] === value),
      clickNode: async (node, ms = 0) => { node.props.onClick(); await settle(ms) },
      async importJson(json) {
        const btnOpen = flatten(tree).nodes.find((n) => n.props?.['data-custom-fold'] === 'true')
        if (btnOpen.props['aria-expanded'] !== 'true') btnOpen.props.onClick()
        findNode('data-group-import-input').props.onChange({ target: { value: JSON.stringify(json) } })
        await settle()
      },
    }
  }

  await check('③ 新 i18n 键在 client 中英词典与 locale/*.json 同步齐全且英文无中文', () => {
    const keys = ['toolGovernGroupExport', 'toolGovernGroupExportDone', 'toolGovernGroupMemberCount', 'toolGovernMemberUnavailable', 'toolGovernInternalTool', 'toolGovernGroupRecheck', 'toolGovernGroupInstallBtn', 'toolGovernGroupInstallConfirm', 'toolGovernGroupInstallCancelled', 'toolGovernGroupInstallDone', 'toolGovernGroupInstallFailed']
    for (const key of keys) {
      assert.equal(typeof zh[key], 'string', 'zh.' + key)
      assert.equal(typeof en[key], 'string', 'en.' + key)
      assert.ok(!/\p{Script=Han}/u.test(en[key]), 'en 含中文: ' + key)
      assert.equal(zhLocaleJson[key], zh[key], 'locale/zh 同步 ' + key)
      assert.equal(enLocaleJson[key], en[key], 'locale/en 同步 ' + key)
    }
  })

  await check('③b 卡片计数诚实：自定义 10 成员当前可用 7 个（展开含不可用与内部工具标注），taxonomy 不变', async () => {
    const p = await mountPanel()
    const tag = p.node('data-group-member-total', '10')
    assert.equal(tag.props['data-group-available-count'], '7')
    assert.equal(tag.props.children, formatCount(10, 7))
    const fullGroupCardTag = p.view().nodes.filter((n) => n.props?.className === 'st_tag' && typeof n.props?.children === 'string' && n.props.children.includes('个能力'))
    assert.ok(fullGroupCardTag.some((n) => n.props.children === '2 个能力'), '全部可用组仍显示「N 个能力」')
    // taxonomy 卡片：用 toolGovernGroupCount 文案（2 个能力），无 recheck 按钮但有导出按钮
    assert.ok(p.view().texts.includes('2 个能力'))
    assert.ok(p.maybeNode('data-group-recheck', 'tax:geo') === undefined)
    p.node('data-group-expand', 'custom:share').props.onClick()
    await settle()
    const v = p.view()
    const unavailablePill = v.nodes.find((n) => n.props?.['data-member-state'] === 'unavailable')
    assert.ok(unavailablePill, '存在当前不可用成员标注')
    assert.ok(flatten(unavailablePill).texts.join(' ').includes('当前不可用'))
    const internalPill = v.nodes.find((n) => n.props?.['data-member-state'] === 'internal')
    assert.ok(internalPill, '存在治理内部工具标注')
    assert.ok(flatten(internalPill).texts.join(' ').includes('治理内部工具'))
  })

  function formatCount(total, available) { return zh.toolGovernGroupMemberCount.replace('{total}', String(total)).replace('{available}', String(available)) }

  await check('③c 导出按钮：复制成功提示成员数与包数；剪贴板不可用时展示可复制的 JSON textarea 且不弹 alert', async () => {
    globalThis.window.alert = () => { throw new Error('不允许弹阻塞 alert') }
    const p = await mountPanel()
    await p.clickNode(p.node('data-group-export', 'custom:share'))
    const note = p.node('data-group-export-note', 'ok')
    assert.ok(String(note.props.children).includes('10 个成员'), String(note.props.children))
    assert.ok(String(note.props.children).includes('2 个'), String(note.props.children))
    assert.ok(String(note.props.children).includes('已复制到剪贴板'))
    assert.equal(p.copiedTexts.length, 1)
    assert.equal(p.node('data-group-export-output', 'true').tag, 'textarea')
    assert.deepEqual(JSON.parse(p.node('data-group-export-output', 'true').props.value).members.length, 10)

    // 剪贴板不可用 + 宿主 copyToClipboard 也失败 -> 诚实提示手动复制
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    try {
      Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
      const p2 = await mountPanel()
      p2.setClipboardWorks(false)
      await p2.clickNode(p2.node('data-group-export', 'tax:geo'))
      const note2 = p2.node('data-group-export-note', 'ok')
      assert.ok(String(note2.props.children).includes('剪贴板不可用'))
      assert.ok(p2.node('data-group-export-output', 'true'))
    } finally { if (desc) Object.defineProperty(globalThis, 'navigator', desc) }
  })

  await check('③d 导入缺包成员：declared/search 来源标签 + 去市场预填 + 只有确定包名才给一键安装', async () => {
    const marketQueries = []
    const p = await mountPanel({
      '/plugin-console/tool-governance/group-import': (body) => ({
        ok: true, group: { id: body.group.id, label: body.group.label, members: ['hw_ok'] },
        missing: [
          { name: 'blender_rt_plan', packageName: '@acme/blender-rt', version: '2.1.0', repo: 'acme/blender-rt', query: 'blender', source: 'declared' },
          { name: 'blender_rt_headless', packageName: null, query: 'blender', source: 'search' },
        ],
        state: pStateAfterImport(),
      }),
    }, { marketQueries })
    await p.importJson({ id: 'imp:mix', members: ['hw_ok', 'blender_rt_plan', 'blender_rt_headless'] })
    const btn = p.view().buttons.find((b) => b.props?.children === zh.toolGovernGroupImportBtn)
    btn.props.onClick()
    await settle()
    const sources = p.view().nodes.filter((n) => n.props?.['data-missing-source']).map((n) => n.props['data-missing-source'])
    assert.ok(sources.includes('declared') && sources.includes('search'), 'declared 与 search 来源都展示：' + sources.join(','))
    const installBtns = p.view().buttons.filter((b) => b.props?.['data-install-missing'] !== undefined)
    assert.ok(installBtns.length >= 1 && installBtns.every((b) => typeof b.props['data-install-missing'] === 'string' && b.props['data-install-missing'].length > 0), '安装按钮只挂在已知 packageName 上')
    assert.ok(installBtns.some((b) => b.props['data-install-missing'] === '@acme/blender-rt'))
    const marketBtns = p.view().buttons.filter((b) => b.props?.['data-market-jump'] === 'blender')
    assert.ok(marketBtns.length >= 2)
    marketBtns[0].props.onClick()
    assert.ok(marketQueries.includes('blender'), '复用 onMarketJump 预填市场搜索词')
    assert.ok(p.view().buttons.some((b) => b.props?.['data-group-recheck'] === 'imp:mix'), '导入缺失区也有补齐入口')
  })

  function pStateAfterImport() { return null }

  await check('③e confirm 取消绝不装包；confirm 确认后带 version/repo 调 /install 并轮询到完成', async () => {
    let confirmReply = false
    let confirmMessage = ''
    globalThis.window.confirm = (msg) => { confirmMessage = msg; return confirmReply }
    let statusCalls = 0
    const p = await mountPanel({
      '/plugin-console/tool-governance/group-import': (body) => ({
        ok: true, group: { id: body.group.id, label: body.group.label, members: ['tool_1'] },
        missing: [
          { name: 'blender_rt_plan', packageName: '@acme/blender-rt', version: '2.1.0', repo: 'acme/blender-rt', query: 'blender', source: 'declared' },
          { name: 'mcp__openviking__find', packageName: '@openviking/dsh-memory-plugin', query: 'openviking', source: 'hint' },
        ],
      }),
      '/plugin-console/install': () => ({ ok: true, jobId: 'job-100' }),
      '/plugin-console/install-status': () => { statusCalls += 1; return statusCalls === 1 ? { ok: true, status: 'installing', stage: 'pnpm' } : { ok: true, status: 'done' } },
    })
    await p.importJson({ id: 'imp:install', members: ['tool_1', 'blender_rt_plan', 'mcp__openviking__find'] })
    p.view().buttons.find((b) => b.props?.children === zh.toolGovernGroupImportBtn).props.onClick()
    await settle()
    const installBtn = p.node('data-install-missing', '@acme/blender-rt')
    await p.clickNode(installBtn)
    assert.ok(confirmMessage.includes('@acme/blender-rt'), 'confirm 文案明确列出包名')
    assert.equal(p.calls.filter((c) => c.path === '/plugin-console/install').length, 0, 'confirm 取消没有发 /install')
    assert.ok(String(p.node('data-group-install-note').props.children).includes('已取消安装'))

    confirmReply = true
    await p.clickNode(p.node('data-install-missing', '@acme/blender-rt'), 500)
    const installs = p.calls.filter((c) => c.path === '/plugin-console/install')
    assert.equal(installs.length, 1)
    assert.deepEqual(installs[0].body, { packageName: '@acme/blender-rt', version: '2.1.0', repo: 'acme/blender-rt' })
    assert.ok(statusCalls >= 2, 'installing 后轮询到 done')
    assert.ok(String(p.node('data-group-install-note').props.children).includes('补齐协作组成员'), '完成后提示刷新或补齐')

    // hint 来源安装不带 version / repo
    await p.clickNode(p.node('data-install-missing', '@openviking/dsh-memory-plugin'))
    const hintInstall = p.calls.filter((c) => c.path === '/plugin-console/install')[1]
    assert.deepEqual(hintInstall.body, { packageName: '@openviking/dsh-memory-plugin' })
    delete globalThis.window.confirm
  })

  await check('③f /install 接口报错与 install-status failed 都如实显示且绝不重试轰炸', async () => {
    globalThis.window.confirm = () => true
    let statusPolls = 0
    const p = await mountPanel({
      '/plugin-console/tool-governance/group-import': (body) => ({
        ok: true, group: { id: 'x', label: 'x', members: ['tool_1'] },
        missing: [
          { name: 'bad1', packageName: '@bad/not-found', query: '@bad/not-found', source: 'declared' },
          { name: 'bad2', packageName: '@bad/job-fail', query: '@bad/job-fail', source: 'declared' },
        ],
      }),
      '/plugin-console/install': (body) => body.packageName === '@bad/not-found' ? { ok: false, error: 'npm E404 package not found' } : { ok: true, jobId: 'job-fail-1' },
      '/plugin-console/install-status': () => { statusPolls += 1; return { ok: true, status: 'failed', error: 'registry connection reset' } },
    })
    await p.importJson({ id: 'imp:err', members: ['tool_1', 'bad1', 'bad2'] })
    p.view().buttons.find((b) => b.props?.children === zh.toolGovernGroupImportBtn).props.onClick()
    await settle()
    await p.clickNode(p.node('data-install-missing', '@bad/not-found'))
    const failNote1 = p.node('data-group-install-note', 'error')
    assert.ok(String(failNote1.props.children).includes('npm E404 package not found'), String(failNote1.props.children))
    assert.equal(statusPolls, 0)
    await p.clickNode(p.node('data-install-missing', '@bad/job-fail'))
    const failNote2 = p.node('data-group-install-note', 'error')
    assert.ok(String(failNote2.props.children).includes('registry connection reset'))
    assert.equal(p.calls.filter((c) => c.path === '/plugin-console/install').length, 2, '失败绝不自动重试 /install')
    assert.equal(statusPolls, 1, 'failed 后立即停止轮询')
    delete globalThis.window.confirm
  })

  await check('③g 点卡片「补齐协作组成员」调 group-recheck 并刷新面板状态', async () => {
    const p = await mountPanel()
    await p.clickNode(p.node('data-group-recheck', 'custom:share'))
    const recheckCalls = p.calls.filter((c) => c.path === '/plugin-console/tool-governance/group-recheck')
    assert.equal(recheckCalls.length, 1)
    assert.deepEqual(recheckCalls[0].body, { id: 'custom:share' })
    assert.ok(p.view().texts.some((text) => text.includes('已补齐 1 个成员')), '刷新后展示补齐结果提示')
  })
}

rmSync(home, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
process.exitCode = failed === 0 ? 0 : 1