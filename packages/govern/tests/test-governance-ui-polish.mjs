// 第二批客户端收口（2026-12-16）：
//   observed 组来源/依据、反思建议默认 3 条 + 展开 + 「全部采纳」全量口径、i18n 漏键、
//   切会话 await 后守卫、members 非对象防御。
// 自包含 mock react + flatten（沿用 tests/test-tool-governance-ui.mjs 的浅渲染方式），不 import 那套测试。
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..')
const SRC = readFileSync(join(REPO, 'lib', 'client.js'), 'utf8')
const CORE_SRC = readFileSync(join(REPO, '..', 'core', 'lib', 'client.js'), 'utf8')

let passed = 0
const check = (name, fn) => {
  try { fn(); passed += 1; console.log('PASS ' + name) }
  catch (error) { console.log('FAIL ' + name); console.log('     ' + ((error && error.message) || error)); process.exitCode = 1 }
}
const checkAsync = async (name, fn) => {
  try { await fn(); passed += 1; console.log('PASS ' + name) }
  catch (error) { console.log('FAIL ' + name); console.log('     ' + ((error && error.message) || error)); process.exitCode = 1 }
}
const settle = async (ticks = 10) => { for (let i = 0; i < ticks; i += 1) await new Promise((resolve) => setImmediate(resolve)) }

// ---------- 中英词典（从 client.js 源码解析，和服务端无关） ----------
function dictOf(name, source = SRC) {
  const lines = source.split('\n')
  const start = lines.findIndex((line) => new RegExp('^\\s*const ' + name + ' = \\{\\s*$').test(line))
  if (start < 0) return null
  let end = -1
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\s*\};\s*$/u.test(lines[i])) { end = i; break }
  }
  if (end < 0) return null
  const map = {}
  for (let i = start + 1; i < end; i += 1) {
    const m = lines[i].match(/^\s*([A-Za-z_$][\w$]*):\s*"((?:[^"\\]|\\.)*)"/u)
    if (m === null) continue
    let value = m[2]
    try { value = JSON.parse('"' + value + '"') } catch { /* 保留原文即可 */ }
    map[m[1]] = value
  }
  return map
}

// 只取键集合（含嵌套对象值的键，如 aiEmpowerTypeMapping），供「所有字面量 t() 键都有定义」用。
function dictKeySet(name, source = SRC) {
  const lines = source.split('\n')
  const start = lines.findIndex((line) => new RegExp('^\\s*const ' + name + ' = \\{\\s*$').test(line))
  if (start < 0) return new Set()
  const set = new Set()
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\s*\};\s*$/u.test(lines[i])) break
    const m = lines[i].match(/^\s*([A-Za-z_$][\w$]*):/u)
    if (m !== null) set.add(m[1])
  }
  return set
}
// 治理包自己的词典优先；未迁移的通用键仍由 core 的 t 回退提供。
const zh = { ...dictOf('zh', CORE_SRC), ...dictOf('zh') }
const en = { ...dictOf('en', CORE_SRC), ...dictOf('en') }
const t = (key) => (Object.prototype.hasOwnProperty.call(zh, key) ? zh[key] : key)

// ---------- 浅渲染 harness（同 test-tool-governance-ui.mjs） ----------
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
      const index = cursor
      cursor += 1
      if (hooks[index] === undefined) hooks[index] = typeof initial === 'function' ? initial() : initial
      const set = (next) => {
        hooks[index] = typeof next === 'function' ? next(hooks[index]) : next
        if (rerender !== null) rerender()
      }
      return [hooks[index], set]
    },
    useRef: (initial) => { const index = cursor; cursor += 1; if (hooks[index] === undefined) hooks[index] = { current: initial }; return hooks[index] },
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
      while (pendingEffects.length > 0) {
        const cleanup = pendingEffects.shift()()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      }
      await new Promise((resolve) => setImmediate(resolve))
      await new Promise((resolve) => setImmediate(resolve))
      if (pendingEffects.length === 0) break
    }
  }
  return react
}

const flatten = (node, out = { texts: [], buttons: [], nodes: [] }) => {
  if (node === null || node === undefined || node === false || node === true) return out
  if (Array.isArray(node)) { for (const n of node) flatten(n, out); return out }
  if (typeof node === 'string' || typeof node === 'number') { out.texts.push(String(node)); return out }
  if (typeof node.type === 'function') return flatten(node.type(node.props), out)
  const record = { tag: String(node.type), props: node.props ?? {}, disabled: node.props?.disabled === true }
  out.nodes.push(record)
  if (node.type === 'button') out.buttons.push(record)
  flatten(node.props?.children, out)
  return out
}

async function loadClient(cacheKey) {
  const react = makeReact()
  let exports = null
  globalThis.window.__ModuleLoader__.load = ({ factory }) => {
    exports = factory((name) => { if (name === 'react') return react; throw new Error('unexpected require: ' + name) })
  }
  await import(pathToFileURL(join(REPO, 'lib', 'client.js')).href + '?' + cacheKey)
  return { react, exports }
}

// ---------- host mock ----------
const fetchLog = []
let mockState = null
let fetchHook = null
const reply = (data) => ({ ok: true, status: 200, json: async () => data })

function installHost() {
  globalThis.fetch = async (path, options) => {
    const body = options?.body === undefined ? null : JSON.parse(options.body)
    const entry = { path: String(path), body, method: options?.method ?? 'GET' }
    fetchLog.push(entry)
    if (fetchHook !== null) {
      const custom = await fetchHook(entry)
      if (custom !== undefined) return custom
    }
    if (entry.path.split('?')[0] === '/plugin-console/tool-governance/state') return reply(mockState)
    if (entry.path === '/plugin-console/tool-governance/config') return reply(mockState)
    if (entry.path === '/plugin-console/tool-governance/group-adopt') return reply({ ok: true, applied: entry.body?.proposalId, state: mockState })
    if (entry.path === '/plugin-console/tool-governance/schema-report') return reply({ items: [], summary: {} })
    if (entry.path === '/plugin-console/tool-governance/evaluation') return reply({ evaluation: null })
    return reply({ ok: true })
  }
  globalThis.localStorage = { getItem: () => '', setItem: () => {}, removeItem: () => {} }
  globalThis.window = {
    __ModuleLoader__: { load: () => {} }, dispatchEvent: () => true, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail } },
    setTimeout: () => 0, clearInterval: () => {}, setInterval: () => 0, location: { reload: () => {} }, innerWidth: 1280, innerHeight: 800,
  }
  globalThis.document = { querySelector: () => null, createElement: () => ({ dataset: {}, style: {}, appendChild: () => {} }), head: { appendChild: () => {} } }
}

installHost()
const client = await loadClient('governance-ui-polish')
const ctx = {
  effect: (fn) => { try { fn() } catch {} return () => {} },
  locale: { register: () => {}, bind: () => t },
  slots: { inject: () => {}, register: () => {} },
  logger: { debug: () => {} },
}
client.exports.apply(ctx)

const hostStyles = new Proxy({}, { get: (_, key) => 'pc_test_' + String(key) })
const hostCall = async (path, body) => {
  const response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json()
  if (!response.ok || data?.ok === false) throw new Error(data?.error || 'HTTP ' + response.status)
  return data
}
async function mount(react, exports, props = {}) {
  let tree = null
  react.__reset()
  react.__setRerender(() => { tree = react.__render() })
  react.__setCurrent(() => exports.ToolGovernanceSection({ t, styles: hostStyles, call: hostCall, copyToClipboard: () => true, onMarketJump: () => {}, onState: () => {}, ...props }))
  tree = react.__render()
  await react.__flushEffects()
  return { view: () => flatten(tree), tree: () => tree }
}

// fake react 不跑 useEffect：点一下开关，让面板从 config 响应里拿到完整 state（现有 UI 测试同款做法）。
async function loadPanelState(panel) {
  const toggle = panel.view().nodes.find((node) => node.props?.['data-tool-govern-toggle'] === 'true')
  assert.ok(toggle, '缺少治理开关（无法载入 state）')
  toggle.props.onClick()
  await settle()
  return panel.view()
}

// ---------- fixtures ----------
const baseState = {
  ok: true,
  enabled: true,
  status: 'running',
  error: null,
  conflicts: [],
  conflictCount: 0,
  mode: 'full',
  config: {
    enabled: true,
    capabilityGroups: [],
    maxActiveTools: 12,
    maxSharedTools: 8,
    sharedDecayDays: 14,
    baselineTools: [],
    pinnedTools: [],
    hiddenTools: [],
    optimizeDescriptions: true,
    capabilitySemantics: { enabled: true, autoGroup: true, smartSelection: true, stickySelection: true, planningMode: 'suggest', rolloutPercent: 100, autoRollback: false, minConfidence: 0.65, maxGroupTools: 6 },
  },
  catalogCount: 42,
  capabilityGroups: [],
  groupProposals: [],
  sharedPool: [],
  sharedCandidates: [],
  proposalUsage: [],
  summary: { totalEvents: 10, toolCalls: 5, unknownCalls: 0, inactiveCalls: 1, failedCalls: 1, avgDurationMs: 12, lastSchemaBytes: 2048, lastActiveCount: 10 },
  selectedSessionId: null,
  agents: [],
  todos: [],
  schemaUsage: null,
  warnings: [],
}

const observedState = {
  ...baseState,
  capabilityGroups: [
    { id: 'taxonomy:geo', label: '地理建模', kind: 'taxonomy', confidence: 0.9, evidence: '相邻调用 2 个工具成组', members: [{ name: 'water_model_optimizer' }] },
    { id: 'observed:water-grid', label: '轨迹协作：2 个工具', kind: 'observed', confidence: 0.7, members: [{ name: 'water_model_optimizer' }, { name: 'spatial_grid_optimizer' }], evidence: { support: 2, traces: 5 } },
    { id: 'custom:legacy', label: '旧数据组', kind: 'custom', origin: 'custom', confidence: 1, members: ['legacy_tool', null, { name: 'object_tool' }] },
  ],
}

const proposalsFixture = [
  { id: 'p-new-1', label: '建议一', kind: 'new', evidence: '相邻调用 2 个工具成组', members: ['tool_a', 'tool_b'] },
  { id: 'p-new-2', label: '建议二', kind: 'new', evidence: '相邻调用 3 个工具成组', members: ['tool_c', 'tool_d'] },
  { id: 'p-merge-1', label: '建议三', kind: 'merge', evidence: '成员重叠 80%', members: ['tool_e', 'tool_f'] },
  { id: 'p-merge-2', label: '建议四', kind: 'merge', evidence: '成员重叠 60%', members: ['tool_g', 'tool_h'] },
  { id: 'p-remove-1', label: '建议五（移除）', kind: 'remove', evidence: '窗口内 0 次使用', members: ['tool_a'] },
]
const proposalState = { ...baseState, groupProposals: proposalsFixture }

const compatState = {
  ...baseState,
  mode: 'compat',
  selectedSessionId: 's-first',
  agents: [{ id: 's-first', selected: true, mode: 'compat', legacySession: true, activeTools: [], recentTools: [], activatedTools: [], availableCount: 1, activeCount: 1, todos: [] }],
}

// 取 async 函数完整源码（花括号配对；这几个函数体内没有含不平衡花括号的字符串）。
function functionBlock(name) {
  const marker = 'const ' + name + ' = async '
  const start = SRC.indexOf(marker)
  if (start < 0) return ''
  let i = SRC.indexOf('{', start)
  let depth = 0
  for (; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1
    else if (SRC[i] === '}') { depth -= 1; if (depth === 0) return SRC.slice(start, i + 1) }
  }
  return ''
}

// ---------- ① 源码层：observed 来源 + evidence ----------
check('① originKeyOf 有 observed 分支且排在 custom 兜底前；evidenceNodeOf 同时处理 string 与对象', () => {
  const start = SRC.indexOf('const originKeyOf =')
  const end = SRC.indexOf('const enabled = state?.enabled === true;', start)
  assert.ok(start > 0 && end > start, '找不到 originKeyOf 区块')
  const block = SRC.slice(start, end)
  assert.match(block, /group\.kind === 'observed' \? "toolGovernOriginObserved"/u, 'originKeyOf 缺 observed 分支')
  assert.ok(block.indexOf("group.kind === 'observed'") < block.indexOf('"toolGovernOriginCustom"'), 'observed 分支必须排在 custom 兜底之前')
  assert.ok(block.includes('"data-group-evidence": "text"'), '字符串 evidence 分支不应被删')
  assert.ok(block.includes('"data-group-evidence": "observed"'), '对象 evidence 分支缺失')
  assert.ok(block.includes('toolGovernOriginEvidenceObserved'), '对象 evidence 应走新 i18n 键')
  assert.ok(block.includes('formatToolGovern'), '对象 evidence 应使用 formatToolGovern 填 support/traces')
})

// ---------- ② i18n ----------
check('② gateNoAdoptable 中英都有；en 补回 7 个在用键；observed 新键中英都有且是英文', () => {
  assert.ok(zh !== null && en !== null, '无法解析 zh/en 词典')
  const both = ['gateNoAdoptable', 'toolGovernOriginObserved', 'toolGovernOriginEvidenceObserved']
  for (const key of both) {
    assert.ok(typeof zh[key] === 'string' && zh[key].trim() !== '', 'zh 缺少 ' + key)
    assert.ok(typeof en[key] === 'string' && en[key].trim() !== '', 'en 缺少 ' + key)
  }
  const enOnly = ['installBusy', 'groupOpenHint', 'groupAddSearchPlaceholder', 'groupAddOne', 'groupAddNoMatch', 'gateHistoryShow', 'gateHistoryHide']
  for (const key of enOnly) {
    assert.ok(typeof en[key] === 'string' && en[key].trim() !== '', 'en 缺少 ' + key)
    assert.ok(typeof zh[key] === 'string' && zh[key].trim() !== '', 'zh 也应已有 ' + key)
  }
  for (const key of [...both, ...enOnly]) {
    assert.ok(!/\p{Script=Han}/u.test(en[key]), 'en.' + key + ' 仍含中文: ' + en[key])
  }
  assert.ok(en.toolGovernOriginEvidenceObserved.includes('{support}') && en.toolGovernOriginEvidenceObserved.includes('{traces}'), '英文 evidence 模板应保留占位符')
  assert.ok(zh.toolGovernOriginEvidenceObserved.includes('{support}') && zh.toolGovernOriginEvidenceObserved.includes('{traces}'), '中文 evidence 模板应保留占位符')
})

check('②b 源码里所有 t("字面量") 用到的键在中英词典都有', () => {
  const used = new Set([...SRC.matchAll(/\bt\(\s*['"]([A-Za-z_$][\w$]*)['"]\s*\)/gu)].map((m) => m[1]))
  const zhKeys = new Set([...dictKeySet('zh'), ...dictKeySet('zh', CORE_SRC)])
  const enKeys = new Set([...dictKeySet('en'), ...dictKeySet('en', CORE_SRC)])
  const missZh = [...used].filter((key) => !zhKeys.has(key))
  const missEn = [...used].filter((key) => !enKeys.has(key))
  assert.deepEqual(missZh, [], 'zh 缺键: ' + missZh.join(', '))
  assert.deepEqual(missEn, [], 'en 缺键: ' + missEn.join(', '))
})

// ---------- ③ UI：observed 标签 + evidence 对象 + 非对象 members 防御 ----------
await checkAsync('③ observed 组标签是「轨迹观察」（不是自定义），evidence 对象显示 support/traces，字符串分支仍在', async () => {
  mockState = observedState
  fetchHook = null
  const panel = await mount(client.react, client.exports)
  const flat = await loadPanelState(panel)
  const originNode = flat.nodes.find((node) => node.props?.['data-group-origin'] === 'observed')
  assert.ok(originNode, '没有 data-group-origin="observed" 的组标签')
  assert.equal(String(originNode.props.children), zh.toolGovernOriginObserved, 'observed 组标签文字不是「轨迹观察」')
  assert.notEqual(String(originNode.props.children), zh.toolGovernOriginCustom, 'observed 组被显示成自定义了')
  assert.ok(!flat.texts.some((text) => text === 'toolGovernOriginObserved'), 'observed 标签仍在显示原始 i18n key')

  const evidenceNode = flat.nodes.find((node) => node.props?.['data-group-evidence'] === 'observed')
  assert.ok(evidenceNode, 'evidence 对象没有渲染（data-group-evidence="observed" 缺失）')
  const evidenceText = String(evidenceNode.props.children ?? '')
  assert.equal(evidenceText, zh.toolGovernOriginEvidence + '：同现于 2 / 5 条轨迹', 'evidence 对象文案不对: ' + evidenceText)
  assert.ok(evidenceText.includes('2') && evidenceText.includes('5'), 'evidence 应显示 support/traces 数值')
  assert.ok(!evidenceText.includes('{support}') && !evidenceText.includes('{traces}'), 'evidence 占位符没替换')

  const stringEvidence = flat.nodes.find((node) => node.props?.['data-group-evidence'] === 'text')
  assert.ok(stringEvidence, '字符串 evidence 分支被删了')
  assert.ok(String(stringEvidence.props.children ?? '').includes('相邻调用 2 个工具成组'), '字符串 evidence 文案丢了')

  // 旧数据 members 混入 string / null：不应崩，且仍能展示有名字的成员。
  assert.ok(flat.texts.includes('旧数据组'), '非对象 members 的旧组没渲染出来')
  assert.ok(flat.texts.includes('legacy_tool'), '字符串成员 legacy_tool 未显示')
  assert.ok(flat.texts.includes('object_tool'), '对象成员 object_tool 未显示')

  // 关联视图同样不能被字符串/null 成员炸掉。
  const graphBtn = flat.nodes.find((node) => node.props?.children === zh.toolGovernGraph)
  assert.ok(graphBtn, '缺少「关联视图」按钮')
  graphBtn.props.onClick()
  const graph = panel.view()
  assert.equal(graph.nodes.filter((node) => node.props?.['data-connection'] !== undefined).length, 3, '关联视图应渲染 3 个分组')
})

// ---------- ④ UI：建议展开 + 全部采纳计数/覆盖 ----------
await checkAsync('④ 默认 3 条；>3 显示展开；展开后看全；全部采纳（4 条）覆盖全部 new/merge（含未展开的第 4 条）', async () => {
  mockState = proposalState
  fetchHook = null
  const panel = await mount(client.react, client.exports)
  await loadPanelState(panel)
  const fold = panel.view().nodes.find((node) => node.props?.['data-custom-fold'] === 'true')
  assert.ok(fold, '缺少「自定义协作组」折叠区')
  fold.props.onClick()
  let flat = panel.view()

  let adoptButtons = flat.nodes.filter((node) => node.props?.['data-group-adopt'] !== undefined)
  assert.equal(adoptButtons.length, 3, '默认应只显示前 3 条建议')
  assert.equal(flat.texts.includes('建议四'), false, '第 4 条不应在默认视图里')
  const expand = flat.nodes.find((node) => node.props?.['data-proposal-expand'] === 'true')
  assert.ok(expand, '5 条建议时应有展开按钮')
  let adoptAll = flat.nodes.find((node) => node.props?.['data-group-adopt-all'] === 'true')
  assert.ok(adoptAll, '缺少「全部采纳」按钮')
  assert.equal(String(adoptAll.props.children), '全部采纳（4 条）', '按钮计数应为全部 4 条 new/merge（不是仅显示的 3 条）')
  assert.equal(adoptAll.props['data-adoptable-count'], '4')
  assert.equal(adoptAll.disabled, false, '有可采纳建议时按钮不应禁用')

  expand.props.onClick()
  flat = panel.view()
  adoptButtons = flat.nodes.filter((node) => node.props?.['data-group-adopt'] !== undefined)
  assert.equal(adoptButtons.length, 5, '展开后应显示全部 5 条建议（4 条可采纳 + 1 条 remove）')
  assert.ok(flat.texts.includes('建议四'), '展开后缺少第 4 条')
  assert.ok(flat.texts.includes('建议五（移除）'), '展开后缺少 remove 建议')

  const before = fetchLog.length
  adoptAll = flat.nodes.find((node) => node.props?.['data-group-adopt-all'] === 'true')
  adoptAll.props.onClick()
  await settle(40)
  const calls = fetchLog.slice(before).filter((entry) => entry.path === '/plugin-console/tool-governance/group-adopt')
  assert.deepEqual(calls.map((entry) => entry.body.proposalId), ['p-new-1', 'p-new-2', 'p-merge-1', 'p-merge-2'], '全部采纳应覆盖所有 new/merge，跳过 remove')
  const note = panel.view().nodes.find((node) => node.props?.['data-group-adopt-note'] !== undefined)
  assert.ok(note, '缺少全部采纳结果提示')
  assert.equal(String(note.props.children ?? ''), '已采纳 4 条反思建议（失败 0 条）', '结果提示的计数应为 4')
  assert.ok(fetchLog.slice(before).some((entry) => entry.path === '/plugin-console/tool-governance/state'), '采纳后应刷新 state')
})

await checkAsync('④b 只有 remove 建议时「全部采纳（0 条）」计数 0 且禁用（计数/禁用同口径）', async () => {
  mockState = { ...baseState, groupProposals: [proposalsFixture[4]] }
  fetchHook = null
  const panel = await mount(client.react, client.exports)
  await loadPanelState(panel)
  panel.view().nodes.find((node) => node.props?.['data-custom-fold'] === 'true').props.onClick()
  const flat = panel.view()
  const adoptAll = flat.nodes.find((node) => node.props?.['data-group-adopt-all'] === 'true')
  assert.ok(adoptAll, '缺少「全部采纳」按钮')
  assert.equal(String(adoptAll.props.children), '全部采纳（0 条）')
  assert.equal(adoptAll.props['data-adoptable-count'], '0')
  assert.equal(adoptAll.disabled, true, '没有可采纳建议时按钮应禁用')
})

// ---------- ⑤ 源码层：默认 3 条 / >3 展开 / adopt-all 全量 ----------
check('⑤ 默认 3 条、>3 展开、adopt-all 不再引用 shownProposals（源码钉）', () => {
  const shown = SRC.split('\n').find((line) => line.includes('const shownProposals ='))
  assert.ok(shown && shown.includes('proposals.slice(0, 3)'), 'shownProposals 默认应截 3 条')
  assert.ok(!SRC.includes('proposals.length > 6'), '旧的 >6 展开门槛还在')
  const expandAt = SRC.indexOf('"data-proposal-expand"')
  assert.ok(expandAt > 0, '找不到展开按钮')
  assert.ok(SRC.slice(expandAt - 500, expandAt).includes('proposals.length > 3'), '展开按钮条件应为 proposals.length > 3')
  const block = functionBlock('adoptAllProposals')
  assert.ok(block !== '', '找不到 adoptAllProposals')
  assert.ok(!block.includes('shownProposals'), 'adoptAllProposals 仍只采纳 shownProposals')
  assert.ok(block.includes('proposals.filter('), 'adoptAllProposals 应遍历全部 proposals')
  const adoptAt = SRC.indexOf('"data-group-adopt-all"')
  assert.ok(adoptAt > 0)
  const btnEnd = SRC.indexOf('groupAdoptNote === null', adoptAt)
  const btnBlock = SRC.slice(adoptAt, btnEnd)
  assert.ok(btnBlock.includes('adoptableProposals.length'), '按钮计数/禁用应使用 adoptableProposals')
  assert.ok(!btnBlock.includes('shownProposals'), '按钮计数/禁用仍是 shownProposals')
})

// ---------- ⑥ 源码层：切会话守卫 ----------
check('⑥ upgradeSession / reselectTools / adoptAllProposals / todo 写入 都在 await 后检查 selectedId.current !== session', () => {
  for (const name of ['upgradeSession', 'reselectTools', 'adoptAllProposals', 'writePlanTodos', 'markSuggestedTodoDone']) {
    const block = functionBlock(name)
    assert.ok(block !== '', '找不到 ' + name)
    assert.ok(block.includes('selectedId.current !== session'), name + ' 缺少 selectedId 守卫')
    assert.ok(block.includes('await load()'), name + ' 应仍有 await load()')
    const loadAt = block.indexOf('await load()')
    assert.ok(block.slice(0, loadAt).includes('selectedId.current !== session'), name + ' 的守卫应在 await load() 之前')
  }
  for (const name of ['upgradeSession', 'reselectTools', 'adoptAllProposals']) {
    const block = functionBlock(name)
    const loadAt = block.indexOf('await load()')
    assert.ok(block.slice(loadAt).includes('selectedId.current !== session'), name + ' 的 await load() 之后还应有守卫')
  }
})

// ---------- ⑦ 动态：切会话后旧动作不得再次 load / 写 note ----------
async function exerciseStaleSession(actionProp, endpoint) {
  mockState = compatState
  const { react, exports } = client
  let release = null
  fetchHook = async (entry) => {
    if (entry.path === endpoint) return await new Promise((resolve) => { release = () => resolve(reply({ ok: true })) })
    return undefined
  }
  let sessionId = 's-first'
  let tree = null
  react.__reset()
  react.__setRerender(() => { tree = react.__render() })
  react.__setCurrent(() => exports.ToolGovernanceSection({ t, sessionId, styles: hostStyles, call: hostCall, copyToClipboard: () => true, onMarketJump: () => {}, onState: () => {} }))
  tree = react.__render()
  await react.__flushEffects()
  const view = () => flatten(tree)

  const toggle = view().nodes.find((node) => node.props?.['data-tool-govern-toggle'] === 'true')
  assert.ok(toggle, '缺少治理开关')
  toggle.props.onClick()
  await settle(8)
  let button = view().nodes.find((node) => node.props?.[actionProp] === 'true')
  assert.ok(button, '缺少动作按钮 ' + actionProp)

  const action = button.props.onClick()
  await settle(4)
  assert.equal(typeof release, 'function', '动作没有发出请求 ' + endpoint)

  // 切到另一个会话：重渲染让 selectedId.current 变成 s-second。
  sessionId = 's-second'
  react.__render()
  const afterSwitch = fetchLog.length
  release()
  await action
  await settle(8)
  return { late: fetchLog.slice(afterSwitch), view }
}

await checkAsync('⑦a 切会话后 upgradeSession 的晚到结果不得再 load / 写升级提示，busy 正常释放', async () => {
  const { late, view } = await exerciseStaleSession('data-session-upgrade', '/plugin-console/tool-governance/session-mode')
  assert.equal(late.some((entry) => entry.path.includes('/tool-governance/state')), false, '切会话后旧 upgradeSession 仍触发了 state 加载（会顶掉新会话的 token）')
  assert.equal(view().texts.some((text) => text.includes(zh.toolGovernCompatUpgraded)), false, '切会话后旧 upgradeSession 仍写了升级成功提示')
  const button = view().nodes.find((node) => node.props?.['data-session-upgrade'] === 'true')
  assert.ok(button, '切会话后的重渲染应仍有升级按钮')
  assert.equal(button.disabled, false, '旧动作结束后 sessionBusy 应释放')
})

await checkAsync('⑦b 切会话后 reselectTools 的晚到结果不得再 load / 写提示，busy 正常释放', async () => {
  const { late, view } = await exerciseStaleSession('data-tool-reselect', '/plugin-console/tool-governance/reselect')
  assert.equal(late.some((entry) => entry.path.includes('/tool-governance/state')), false, '切会话后旧 reselectTools 仍触发了 state 加载')
  assert.equal(view().texts.some((text) => text.includes(zh.toolGovernReselectDone)), false, '切会话后旧 reselectTools 仍写了提示')
  const button = view().nodes.find((node) => node.props?.['data-tool-reselect'] === 'true')
  assert.ok(button, '切会话后的重渲染应仍有重新选择按钮')
  assert.equal(button.disabled, false, '旧动作结束后 sessionBusy 应释放')
})

await checkAsync('⑦c 切会话后 adoptAllProposals 在第一条 await 后即停手，不再继续调用/刷新/写提示', async () => {
  mockState = proposalState
  const { react, exports } = client
  let release = null
  fetchHook = async (entry) => {
    if (entry.path === '/plugin-console/tool-governance/group-adopt') {
      return await new Promise((resolve) => { release = () => resolve(reply({ ok: true, state: mockState })) })
    }
    return undefined
  }
  let sessionId = 's-first'
  let tree = null
  react.__reset()
  react.__setRerender(() => { tree = react.__render() })
  react.__setCurrent(() => exports.ToolGovernanceSection({ t, sessionId, styles: hostStyles, call: hostCall, copyToClipboard: () => true, onMarketJump: () => {}, onState: () => {} }))
  tree = react.__render()
  await react.__flushEffects()
  const view = () => flatten(tree)
  const toggle = view().nodes.find((node) => node.props?.['data-tool-govern-toggle'] === 'true')
  toggle.props.onClick()
  await settle(8)
  view().nodes.find((node) => node.props?.['data-custom-fold'] === 'true').props.onClick()
  const adoptAll = view().nodes.find((node) => node.props?.['data-group-adopt-all'] === 'true')
  assert.ok(adoptAll, '缺少全部采纳按钮')
  const before = fetchLog.length
  const action = adoptAll.props.onClick()
  await settle(4)
  assert.equal(typeof release, 'function', '没有发出 group-adopt 请求')
  sessionId = 's-second'
  react.__render()
  const afterSwitch = fetchLog.length
  release()
  await action
  await settle(8)
  const late = fetchLog.slice(afterSwitch)
  const lateAdopt = late.filter((entry) => entry.path === '/plugin-console/tool-governance/group-adopt')
  assert.equal(lateAdopt.length, 0, '切会话后仍继续采纳后续建议（应停在第一条 await 后）')
  assert.equal(late.some((entry) => entry.path.includes('/tool-governance/state')), false, '切会话后旧 adoptAll 仍触发了 state 加载')
  assert.equal(view().texts.some((text) => text.includes('已采纳 4 条反思建议')), false, '切会话后旧 adoptAll 仍写了结果提示')
  fetchHook = null
})


await checkAsync('UX 收敛：learned/bridge 行移入高级、去 perm 重复、Help 不暴露 raw 配置名、kind 中文标签', async () => {
  for (const key of ['toolGovernStatusHelp', 'toolGovernGroupsHelp', 'toolGovernAutoHelp', 'toolGovernLimitsHelp']) {
    for (const val of [zh[key], en[key]]) {
      assert.equal(typeof val, 'string')
      assert.ok(!val.includes('原名：') && !val.includes('Formerly:'), key + ' still has Formerly prefix')
      for (const raw of ['capabilitySemantics', 'maxActiveTools', 'hiddenTools', 'pinnedTools']) assert.ok(!val.includes(raw), key + ' exposes ' + raw)
    }
  }
  assert.ok(!zh.toolGovernSessionTag.includes('{perm}'), 'session tag template no longer repeats perm')
  assert.equal(zh.toolGovernApiModeTitle, 'Agent 调用方式说明')
  mockState = { ...proposalState, selectedSessionId: 'session-abcdef123456', hostPermission: 'workspace' }
  fetchHook = null
  const panel = await mount(client.react, client.exports)
  await loadPanelState(panel)
  let flat = panel.view()
  assert.ok(flat.texts.includes(zh.toolGovernHeading), 'first screen heading intact')
  assert.equal(flat.nodes.some((n) => n.props?.['data-learned-aliases'] !== undefined), false, 'learned aliases hidden from first screen')
  assert.equal(flat.nodes.some((n) => n.props?.['data-semantic-bridge'] !== undefined), false, 'semantic bridge hidden from first screen')
  const tagNode = flat.nodes.find((n) => n.props?.['data-session-tag'] === 'true')
  assert.ok(tagNode, 'session tag node kept')
  assert.ok(!String(tagNode.props.children).includes(zh.toolGovernPermWorkspace), 'session tag no longer repeats workspace perm')
  flat.nodes.find((n) => n.props?.['data-custom-fold'] === 'true').props.onClick()
  flat = panel.view()
  assert.ok(!flat.texts.includes('new') && !flat.texts.includes('merge'), 'raw proposal.kind not rendered as text')
  flat.nodes.find((n) => n.props?.['data-proposal-expand'] === 'true')?.props.onClick()
  flat = panel.view()
  assert.ok(flat.texts.includes('新增') && flat.texts.includes('合并') && flat.texts.includes('移出'), 'kind tags mapped via i18n')
  assert.ok(flat.texts.includes('自定义组管理'), 'middle custom group management heading present')
  flat.nodes.find((n) => n.props?.['data-advanced-fold'] === 'true').props.onClick()
  flat = panel.view()
  assert.ok(flat.nodes.some((n) => n.props?.['data-learned-aliases'] !== undefined), 'learned aliases preserved inside advanced')
  assert.ok(flat.nodes.some((n) => n.props?.['data-semantic-bridge'] !== undefined), 'semantic bridge preserved inside advanced')
  assert.ok(flat.texts.includes('Agent 调用方式说明'), 'api mode summary renamed to unique title')
})

await checkAsync('saveComposites 不冲掉未保存草稿；sharedDecayDays 输入存在且 save 提交该值', async () => {
  mockState = { ...baseState, config: { ...baseState.config, composites: [] } }
  fetchHook = null
  const panel = await mount(client.react, client.exports)
  await loadPanelState(panel)
  panel.view().nodes.find((n) => n.props?.['data-advanced-fold'] === 'true').props.onClick()
  const decayInput = panel.view().nodes.find((n) => n.props?.['data-shared-decay-days'] === 'true')
  assert.ok(decayInput && decayInput.props.type === 'number', 'sharedDecayDays number input rendered in advanced')
  decayInput.props.onChange({ target: { value: '30' } })
  panel.view().nodes.find((n) => n.props?.['data-model-naming-enabled'] === 'true').props.onChange({ target: { checked: true } })
  const beforeSave = fetchLog.length
  panel.view().nodes.find((n) => n.props?.children === zh.toolGovernCompositeSave).props.onClick()
  await settle(20)
  const afterComp = fetchLog.slice(beforeSave)
  assert.ok(afterComp.some((e) => e.path === '/plugin-console/tool-governance/config' && Array.isArray(e.body.composites)), 'composite save posted config')
  assert.equal(afterComp.some((e) => e.path.startsWith('/plugin-console/tool-governance/state')), false, 'saveComposites does not trigger full load()')
  let flat = panel.view()
  assert.equal(String(flat.nodes.find((n) => n.props?.['data-shared-decay-days'] === 'true').props.value), '30', 'unsaved decay draft survived saveComposites')
  assert.equal(flat.nodes.find((n) => n.props?.['data-model-naming-enabled'] === 'true').props.checked, true, 'unsaved modelNaming draft survived saveComposites')

  flat.nodes.find((n) => n.tag === 'button' && n.props?.children === zh.toolGovernSave).props.onClick()
  await settle(20)
  const cfgCall = [...fetchLog].reverse().find((e) => e.path === '/plugin-console/tool-governance/config')
  assert.equal(cfgCall.body.sharedDecayDays, 30, 'save() submits edited sharedDecayDays')
  assert.deepEqual(cfgCall.body.modelNaming, { enabled: true, shareDescriptions: false }, 'save() submits modelNaming object')
})

await checkAsync('模型起名建议：只填 draft 不自动写盘，复用现有采纳/改名按钮，开关关闭时禁用', async () => {
  const namingProposals = [
    { id: 'p-name-1', label: '原始建议名', kind: 'new', evidence: 'test', members: ['tool_a', 'tool_b'] },
    { id: 'p-name-rem', label: '移除建议', kind: 'remove', evidence: 'unused', members: ['tool_a'] },
  ]
  const namingGroups = [
    { id: 'custom:g1', label: '自定义组一', kind: 'custom', origin: 'custom', confidence: 1, members: [{ name: 'tool_a' }, { name: 'tool_b' }] },
    { id: 'custom:empty', label: '空组', kind: 'custom', origin: 'custom', confidence: 1, members: [] },
  ]
  const mkState = (enabled) => ({ ...baseState, config: { ...baseState.config, modelNaming: { enabled, shareDescriptions: false }, capabilityGroups: namingGroups.filter((g) => g.id !== 'custom:empty' || enabled) }, capabilityGroups: namingGroups, groupProposals: namingProposals })

  // 关闭开关：提案和改名建议按钮 disabled。
  mockState = mkState(false)
  fetchHook = null
  let panel = await mount(client.react, client.exports)
  await loadPanelState(panel)
  panel.view().nodes.find((n) => n.props?.['data-custom-fold'] === 'true').props.onClick()
  let suggestBtns = panel.view().nodes.filter((n) => n.props?.['data-group-name-suggest'] !== undefined)
  assert.equal(suggestBtns.length, 1, 'remove proposal has no suggest button')
  assert.equal(suggestBtns[0].disabled, true, 'suggest disabled when modelNaming disabled')
  const disabledRenameBtn = panel.view().nodes.find((n) => n.props?.['data-group-name-suggest-rename'] === 'custom:g1')
  assert.ok(disabledRenameBtn && disabledRenameBtn.disabled, 'rename suggest disabled when modelNaming disabled')
  assert.equal(panel.view().nodes.some((n) => n.props?.['data-group-name-suggest-rename'] === 'custom:empty'), false, 'empty group has no rename suggest')

  // 开启开关：点击只更新对应 draft，不发 adopt/rename，随后用户点击现有按钮才写盘。
  mockState = mkState(true)
  const beforeEnable = fetchLog.length
  panel = await mount(client.react, client.exports)
  await loadPanelState(panel)
  panel.view().nodes.find((n) => n.props?.['data-custom-fold'] === 'true').props.onClick()
  const callsBefore = fetchLog.length
  fetchHook = async (entry) => {
    if (entry.path === '/plugin-console/tool-governance/group-name-suggest') {
      return reply({ ok: true, suggestions: [{ key: entry.body.targets[0].key, label: 'AI建议名_' + entry.body.targets[0].key }] })
    }
    if (entry.path === '/plugin-console/tool-governance/group-rename') return reply({ ok: true, state: mockState })
    return undefined
  }
  panel.view().nodes.find((n) => n.props?.['data-group-name-suggest'] === 'p-name-1').props.onClick()
  await settle(15)
  assert.ok(panel.view().nodes.some((n) => n.tag === 'input' && n.props.value === 'AI建议名_p-name-1'), 'proposal draft updated with model suggestion')
  let paths = fetchLog.slice(callsBefore).map((e) => e.path)
  assert.ok(paths.includes('/plugin-console/tool-governance/group-name-suggest'))
  assert.equal(paths.includes('/plugin-console/tool-governance/group-adopt') || paths.includes('/plugin-console/tool-governance/group-rename'), false, 'suggest never auto-adopts or auto-renames')

  panel.view().nodes.find((n) => n.props?.['data-group-adopt'] === 'p-name-1').props.onClick()
  await settle(20)
  const adoptCall = fetchLog.slice(callsBefore).find((e) => e.path === '/plugin-console/tool-governance/group-adopt')
  assert.ok(adoptCall && adoptCall.body.label === 'AI建议名_p-name-1', 'existing adopt button submits the filled draft label')

  const beforeRenameSug = fetchLog.length
  panel.view().nodes.find((n) => n.props?.['data-group-name-suggest-rename'] === 'custom:g1').props.onClick()
  await settle(15)
  assert.ok(panel.view().nodes.some((n) => n.tag === 'input' && n.props.value === 'AI建议名_custom:g1'), 'rename draft updated without touching proposal draft')
  assert.equal(fetchLog.slice(beforeRenameSug).some((e) => e.path === '/plugin-console/tool-governance/group-rename'), false, 'no auto rename on suggest')

  panel.view().nodes.find((n) => n.props?.['data-group-rename'] === 'custom:g1').props.onClick()
  await settle(20)
  const renameCall = fetchLog.slice(beforeRenameSug).find((e) => e.path === '/plugin-console/tool-governance/group-rename')
  assert.ok(renameCall && renameCall.body.id === 'custom:g1' && renameCall.body.label === 'AI建议名_custom:g1', 'existing rename button submits filled draft label')

  // 失败原因文案展示，不弹 alert、不写 draft。
  fetchHook = async (entry) => {
    if (entry.path === '/plugin-console/tool-governance/group-name-suggest') return reply({ ok: false, error: '模型起名失败或超时：HTTP 429' })
    return undefined
  }
  panel.view().nodes.find((n) => n.props?.['data-group-name-suggest'] === 'p-name-1').props.onClick()
  await settle(15)
  const noteNode = panel.view().nodes.find((n) => n.props?.['data-group-naming-note'] !== undefined)
  assert.ok(noteNode && String(noteNode.props.children).includes('模型起名失败或超时'), 'failure reason shown on panel')
  void beforeEnable
})

await checkAsync('导航只显示一个区域，反思建议独立于管理和导入，子任务只读且不会跨主会话', async () => {
  fetchHook = null
  mockState = {
    ...proposalState, selectedSessionId: 'root',
    agents: [
      { id: 'root', selected: true, activeTools: ['mainTool'] },
      { id: 'child', parentSessionId: 'root', activeTools: ['childTool'], mode: 'full' },
      { id: 'grand', parentSessionId: 'child', activeTools: ['grandTool'], capEnforced: false, scopeOwnedCount: 1 },
      { id: 'other', parentSessionId: 'other-root', activeTools: ['foreignTool'] },
    ],
  }
  const panel = await mount(client.react, client.exports, { sessionId: 'root' })
  const by = (key, value = 'true') => panel.view().nodes.find(n => n.props[key] === value)
  const visible = () => panel.view().nodes.filter(n => n.props['data-gov-page'] && !n.props.hidden).map(n => n.props['data-gov-page'])
  assert.deepEqual(visible(), ['overview'])
  for (const key of ['planning', 'advanced', 'groups', 'tools']) {
    by('data-gov-nav', key).props.onClick()
    assert.deepEqual(visible(), [key])
    if (key === 'groups') {
      assert.equal(by('data-custom-fold').props['aria-expanded'], 'false')
      const reflection = flatten(by('data-reflection').props.children)
      assert.ok(reflection.nodes.some(n => n.props['data-group-adopt']))
      assert.ok(!reflection.nodes.some(n => n.props['data-group-import']))
    }
  }
  const select = by('data-agent-inspector')
  assert.deepEqual(flatten(select.props.children).nodes.map(n => n.props.value), ['', 'child', 'grand'])
  const before = fetchLog.length
  select.props.onChange({ target: { value: 'grand' } })
  assert.ok(by('data-agent-detail', 'grand'))
  assert.ok(by('data-active-tool', 'grandTool'))
  assert.ok(!by('data-active-tool', 'mainTool') && !by('data-tool-reselect'))
  assert.equal(fetchLog.length, before)
  mockState = { ...mockState, agents: mockState.agents.slice(0, 1) }
  await by('data-agent-refresh').props.onClick()
  await client.react.__flushEffects()
  assert.ok(by('data-active-tool', 'mainTool') && !by('data-agent-inspector'))
  assert.deepEqual(fetchLog.slice(before).map(row => row.path), ['/plugin-console/tool-governance/state?sessionId=root'])
})

console.log(passed + ' passed')
if (process.exitCode === undefined) process.exitCode = 0
