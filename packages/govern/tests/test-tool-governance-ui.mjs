import { strict as assert } from 'node:assert'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..')
let passed = 0
const check = (name, fn) => {
  try { fn(); passed += 1; console.log(`PASS ${name}`) }
  catch (error) { console.log(`FAIL ${name}`); console.log(`     ${error?.message ?? error}`); process.exitCode = 1 }
}
const checkAsync = async (name, fn) => {
  try { await fn(); passed += 1; console.log(`PASS ${name}`) }
  catch (error) { console.log(`FAIL ${name}`); console.log(`     ${error?.message ?? error}`); process.exitCode = 1 }
}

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

const t = (key) => key === 'toolGovernLabel' ? '[tool govern]' : key
const state = {
  ok: true,
  enabled: true,
  status: 'running',
  error: null,
  conflicts: [],
  conflictCount: 0,
  config: { enabled: true, capabilityGroups: [{ id: 'custom:my-flow', label: '我的流程', members: ['one', 'two'] }], maxActiveTools: 12, baselineTools: [], pinnedTools: [], hiddenTools: [], optimizeDescriptions: true, capabilitySemantics: { enabled: true, autoGroup: true, smartSelection: true, planningMode: 'auto-safe', rolloutPercent: 100, autoRollback: false, minConfidence: 0.65, maxGroupTools: 6 } },
  catalogCount: 42,
  capabilityGroups: [
    { id: 'geoscience-modeling', label: '地球科学建模', confidence: 0.9, members: [{ name: 'water_model_optimizer' }, { name: 'spatial_grid_optimizer' }] },
    { id: 'custom:my-flow', label: '我的流程', kind: 'custom', confidence: 1, members: [{ name: 'water_model_optimizer' }] },
  ],
  summary: { totalEvents: 10, toolCalls: 5, unknownCalls: 0, inactiveCalls: 1, failedCalls: 1, avgDurationMs: 12, lastSchemaBytes: 2048, lastActiveCount: 10 },
  // task 2/3 的联动字段：面板写的清单、工具执行后的「建议标记完成」（建议挂在会话行上）。
  selectedSessionId: 's-live',
  todos: [
    { content: '建白模', status: 'in_progress' },
    { content: '导出 GLB', status: 'pending' },
  ],
  agents: [{
    id: 's-live',
    selected: true,
    activeTools: [],
    recentTools: [],
    activatedTools: [],
    availableCount: 1,
    activeCount: 0,
    todoSuggestion: { index: 1, tool: 'blender_export_glb', at: 1 },
  }],
}

const samplePlan = {
  ok: true,
  templateId: 'research_to_doc',
  groups: [{ id: 'web-research', label: '网页研究' }],
  capabilities: ['web_search', 'write', 'plugin_console_auto_research_to_doc_demo'],
  compatibility: { ok: true, issues: [], warnings: [] },
  composite: { name: 'plugin_console_auto_research_to_doc_demo', mode: 'dag', inputs: {}, steps: [], requiresConfirmation: true },
}

function installHost() {
  const fetchLog = []
  globalThis.fetch = async (path, options) => {
    const body = options?.body === undefined ? null : JSON.parse(options.body)
    fetchLog.push({ path: String(path), body, method: options?.method ?? 'GET' })
    const reply = (data) => ({ ok: true, status: 200, json: async () => data })
    if (path === '/plugin-console/tool-governance/state') return reply(state)
    if (path === '/plugin-console/tool-governance/plan') return reply({ ok: true, plan: samplePlan, state })
    if (path === '/plugin-console/tool-governance/config') return reply({ ...state, enabled: body.enabled, config: { ...state.config, ...body } })
    if (path === '/plugin-console/tool-governance/group-rename') return reply({ ok: true, state })
    if (path === '/plugin-console/tool-governance/group-delete') {
      return reply({ ok: true, deleted: body.id, state })
    }
    if (path === '/plugin-console/tool-governance/group-import') {
      return reply({
        ok: true,
        group: { id: body.group.id, label: body.group.label, members: ['hw_get_assembly'] },
        missing: body.group.members.includes('mcp__openviking__write')
          ? [{ name: 'mcp__openviking__write', packageName: '@openviking/dsh-memory-plugin', query: 'openviking' }]
          : [],
        state,
      })
    }
    return reply({ ok: true })
  }
  globalThis.localStorage = { getItem: (key) => (String(key).includes('toolbar-open') ? '1' : ''), setItem: () => {}, removeItem: () => {} }
  globalThis.window = {
    __ModuleLoader__: { load: () => {} }, dispatchEvent: () => true, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail } },
    setTimeout: () => 0, clearInterval: () => {}, setInterval: () => 0, location: { reload: () => {} }, innerWidth: 1280, innerHeight: 800,
  }
  globalThis.document = { querySelector: () => null, createElement: () => ({ dataset: {}, style: {}, appendChild: () => {} }), head: { appendChild: () => {} } }
  return fetchLog
}

async function loadClient(cacheKey) {
  const react = makeReact()
  let exports = null
  globalThis.window.__ModuleLoader__.load = ({ factory }) => {
    exports = factory((name) => { if (name === 'react') return react; throw new Error(`unexpected require: ${name}`) })
  }
  await import(`${pathToFileURL(join(REPO, 'lib', 'client.js')).href}?${cacheKey}`)
  return { react, exports }
}

async function mount(react, exports, component, extraProps = {}) {
  let tree = null
  react.__reset()
  react.__setRerender(() => { tree = react.__render() })
  react.__setCurrent(() => component({ t, sessionId: null, styles: hostStyles, call: hostCall, copyToClipboard: () => true, onMarketJump: () => {}, onState: () => {}, ...extraProps }))
  tree = react.__render()
  await react.__flushEffects()
  return {
    view: () => flatten(tree),
    click: (label) => {
      const button = flatten(tree).buttons.find((item) => String(item.props?.children ?? '') === label)
      if (button === undefined) throw new Error(`missing button ${label}`)
      button.props.onClick()
      return flatten(tree)
    },
    clickProp: (prop) => {
      const node = flatten(tree).nodes.find((item) => item.props?.[prop] !== undefined)
      if (node === undefined) throw new Error(`missing node with ${prop}`)
      node.props.onClick()
      return flatten(tree)
    },
  }
}

const fetchLog = installHost()
const hostStyles = new Proxy({}, { get: (_, key) => 'pc_test_' + String(key) })
const hostCall = async (path, body) => {
  const response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json()
  if (!response.ok || data?.ok === false) throw new Error(data?.error || 'HTTP ' + response.status)
  return data
}
const client = await loadClient('tool-governance-ui')
const ctx = {
  effect: (fn) => { try { fn() } catch {} return () => {} },
  locale: { register: () => {}, bind: () => t },
  slots: { inject: () => {}, register: () => {} },
  logger: { debug: () => {} },
}
client.exports.apply(ctx)
const descriptor = globalThis.window[Symbol.for('dsh.console.extensions.v1')].get('govern')
assert.ok(descriptor && descriptor.id === 'govern' && typeof descriptor.Toolbar === 'function' && typeof descriptor.Inline === 'function', '治理包应注册功能包与安全页描述符')
const loadToolbar = async () => {
  const effects = []
  const original = client.react.useEffect
  client.react.useEffect = (fn, deps) => { if (deps?.length === 1) effects.push(fn) }
  const panel = await mount(client.react, client.exports, descriptor.Toolbar)
  client.react.useEffect = original
  for (const effect of effects) effect()
  await new Promise((resolve) => setImmediate(resolve)); await new Promise((resolve) => setImmediate(resolve))
  return panel
}

await checkAsync('① 扩展描述符的功能包入口真实渲染 [tool govern]，默认开启', async () => {
  const panel = await loadToolbar()
  const chip = panel.view().buttons.find((button) => String(button.props?.children ?? '') === '[tool govern] ✓')
  assert.ok(chip, '从注册表取得的 Toolbar 没有 [tool govern] 按钮')
  assert.equal(chip.props?.style?.boxShadow, undefined, '入口不再高亮（2026-12-03 关闭）')
})

await checkAsync('② 点击 [tool govern] 打开面板，开关在面板里', async () => {
  const before = fetchLog.length
  const panel = await loadToolbar()
  panel.click('[tool govern] ✓')
  await client.react.__flushEffects()
  const flat = panel.view()
  const toggle = flat.nodes.find((node) => node.props?.['data-tool-govern-toggle'] === 'true')
  assert.ok(toggle, '点击菜单没有打开治理面板')
  assert.ok(toggle, '面板里没有开关')
  assert.equal(fetchLog.slice(before).filter((item) => item.path === '/plugin-console/tool-governance/config').length, 0, '点菜单不应直接改配置')
  toggle.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const call = [...fetchLog].slice(before).find((item) => item.path === '/plugin-console/tool-governance/config')
  assert.ok(call, '面板开关没有调用配置路由')
  assert.deepEqual(call.body, { enabled: toggle.props['data-on'] !== 'true' })
})

await checkAsync('③ 原生配置区渲染设置并真的保存', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  const flat = panel.view()
  assert.ok(flat.texts.includes('[tool govern]'))
  assert.ok(flat.texts.includes('toolGovernHeading'), '缺少人话标题')
  assert.ok(flat.texts.includes('toolGovernSchemaTitle'))
  assert.ok(flat.texts.includes('toolGovernGroupsTitle'))
  assert.ok(flat.texts.includes('toolGovernTryTitle'))
  assert.ok(flat.nodes.some((node) => node.tag === 'textarea'), '首屏应有任务输入框')
  // 组合工具 / 数值输入 / 保存按钮都在默认收起的「高级设置」里
  assert.ok(!flat.texts.includes('toolGovernCompositeTitle'), '高级设置应默认收起')
  panel.clickProp('data-advanced-fold')
  const opened = panel.view()
  assert.ok(opened.texts.includes('toolGovernCompositeTitle'))
  assert.ok(opened.nodes.some((node) => node.tag === 'input' && node.props.type === 'number'))
  panel.click('toolGovernSave')
  await new Promise((resolve) => setImmediate(resolve))
  const call = [...fetchLog].reverse().find((item) => item.path === '/plugin-console/tool-governance/config')
  assert.ok(call, '保存按钮没有调用配置路由')
  assert.deepEqual(call.body, {
    enabled: true,
    maxActiveTools: 12,
  maxSharedTools: 8,
  sharedDecayDays: 14,
    modelNaming: { enabled: false, shareDescriptions: false },
    hiddenTools: [],
    pinnedTools: [],
    optimizeDescriptions: true,
        capabilitySemantics: { enabled: true, autoGroup: true, smartSelection: true, stickySelection: true, planningMode: 'auto-safe', followHostPermission: true, maxReplans: 3, rolloutPercent: 100, autoRollback: false, minConfidence: 0.65, maxGroupTools: 6 },
  })
})

await checkAsync('④ 任务规划可预览并应用 DAG', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  const input = panel.view().nodes.find((node) => node.props['data-plan-input'] === 'true')
  assert.ok(input, '缺少任务规划输入框')
  input.props.onChange({ target: { value: '对比水建模和联网资料，生成调研报告' } })
  panel.click('toolGovernPlanPreview')
  await new Promise((resolve) => setImmediate(resolve))
  const previewCall = [...fetchLog].reverse().find((item) => item.path === '/plugin-console/tool-governance/plan')
  assert.deepEqual(previewCall.body, { taskText: '对比水建模和联网资料，生成调研报告', apply: false })
  assert.ok(panel.view().texts.includes('research_to_doc'))
  panel.click('toolGovernPlanApply')
  await new Promise((resolve) => setImmediate(resolve))
  const applyCall = [...fetchLog].reverse().find((item) => item.path === '/plugin-console/tool-governance/plan')
  assert.deepEqual(applyCall.body, { taskText: '对比水建模和联网资料，生成调研报告', apply: true })
})

await checkAsync('④b 同一个注册项提供安全页 Inline 入口并能展开同一治理面板', async () => {
  const closed = flatten(descriptor.Inline({ t, styles: hostStyles, call: hostCall, copyToClipboard: () => true, onMarketJump: () => {}, onState: () => {}, open: false, toggle: () => {} }))
  assert.ok(closed.buttons.some((button) => String(button.props?.children ?? '') === '[tool govern]'), 'Inline 缺少 [tool govern] 入口')
  assert.ok(!closed.nodes.some((node) => node.props?.['data-tool-govern-toggle'] === 'true'), '未展开时不应渲染正文')
  const openedPanel = await mount(client.react, client.exports, descriptor.Inline, { open: true, toggle: () => {} })
  openedPanel.view() // flatten 子组件后才会排入其初始 load effect
  await client.react.__flushEffects()
  const opened = openedPanel.view()
  assert.ok(opened.nodes.some((node) => node.props?.['data-tool-govern-toggle'] === 'true'), '安全页 Inline 展开后没有渲染治理面板')
  assert.ok(opened.buttons.some((button) => button.props?.['data-tool-govern-toggle'] === 'true'), '安全页 Inline 展开后没有开关')
})

await checkAsync('④c 自定义协作组可导入，缺失成员给出包名', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  panel.clickProp('data-custom-fold')
  const input = panel.view().nodes.find((node) => node.props?.['data-group-import-input'] === 'true')
  assert.ok(input, '缺少协作组导入输入框')
  input.props.onChange({ target: { value: JSON.stringify({ id: 'my-flow', label: '我的流程', members: ['hw_get_assembly', 'mcp__openviking__write'] }) } })
  panel.click('toolGovernGroupImportBtn')
  await new Promise((resolve) => setImmediate(resolve))
  const call = [...fetchLog].reverse().find((item) => item.path === '/plugin-console/tool-governance/group-import')
  assert.ok(call, '导入按钮没有调用 group-import 路由')
  assert.equal(call.body.apply, true)
  assert.equal(call.body.group.id, 'my-flow')
  const flat = panel.view()
  const note = flat.nodes.find((node) => node.props?.['data-group-import-note'] === 'true')
  assert.ok(note, '没有渲染导入结果')
  // fake 词典返回 key 本身（不含占位符），所以这里只钉"走了缺失分支"；包名映射由 group-import 单测覆盖。
  assert.ok(String(note.props?.children ?? '').includes('toolGovernGroupImportMissing'), '缺失分支没有生效')
  assert.ok(panel.view().buttons.some((button) => button.props?.['data-market-jump'] !== undefined), '缺失成员没有「去市场」按钮')
})

await checkAsync('关联视图单击分组只显示该组，清空后恢复', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  panel.clickProp('data-tool-govern-toggle')
  await new Promise((resolve) => setImmediate(resolve))
  panel.click('toolGovernGraph')
  assert.equal(panel.view().nodes.filter((node) => node.props['data-connection']).length, 2)
  panel.click('我的流程')
  assert.ok(!panel.view().texts.includes('地球科学建模'))
  panel.click('toolGovernAll')
  assert.ok(panel.view().texts.includes('地球科学建模'))
})

await checkAsync('编辑协作组成员须明确保存', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  panel.clickProp('data-tool-govern-toggle')
  await new Promise((resolve) => setImmediate(resolve))
  panel.clickProp('data-custom-fold')
  panel.view().buttons.find((b) => b.props['data-edit-members']).props.onClick()
  const start = fetchLog.length
  panel.view().nodes.find((n) => n.props['data-member-tool'] === 'two').props.onChange()
  assert.equal(fetchLog.length, start)
  panel.click('toolGovernMemberSave')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(fetchLog[start].body.members, ['one'])
  assert.deepEqual(fetchLog[start].body.previousMembers, ['one', 'two'])
})

await checkAsync('④d 自定义协作组可删除（只删分组）', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  // fake react 不执行 useEffect：点一次开关，让面板从 config 响应里拿到 state（含 capabilityGroups）。
  const toggle = panel.view().nodes.find((node) => node.props?.['data-tool-govern-toggle'] === 'true')
  assert.ok(toggle, '缺少开关按钮')
  toggle.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 100))
  panel.clickProp('data-custom-fold')
  const button = panel.view().nodes.find((node) => node.props?.['data-group-delete'] === 'custom:my-flow')
  assert.ok(button, '缺少自定义组删除按钮')
  button.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 100))
  const call = [...fetchLog].reverse().find((item) => item.path === '/plugin-console/tool-governance/group-delete')
  assert.ok(call, '删除按钮没有调用 group-delete 路由')
  assert.deepEqual(call.body, { id: 'custom:my-flow' })
})

await checkAsync('④ 工具治理面板有明确的开启/关闭按钮和状态', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  const flat = panel.view()
  const toggle = flat.buttons.find((button) => button.props?.['data-tool-govern-toggle'] === 'true')
  assert.ok(toggle, '没有开启/关闭开关')
  const isOn = toggle.props['data-enabled'] === 'true'
  assert.equal(toggle.props.role, 'switch')
  // Schema 优化工作室可收起展开（默认收起）
  const fold = flat.nodes.find((node) => node.props?.['data-schema-fold'] === 'true')
  assert.ok(fold, '缺少 Schema 收起/展开按钮')
  assert.equal(fold.props['aria-expanded'], 'false', 'Schema 默认应收起')
  assert.equal(toggle.props['data-on'], isOn ? 'true' : 'false')
  assert.ok(flat.texts.includes('toolGovernEnableLabel'))
  toggle.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const call = [...fetchLog].reverse().find((item) => item.path === '/plugin-console/tool-governance/config')
  assert.ok(call, '开关没有调用配置路由')
  assert.deepEqual(call.body, { enabled: !isOn })
})

await checkAsync('切换会话重新读取状态，晚到的旧响应不得覆盖新会话及其 Schema', async () => {
  const { react, exports } = client
  const originalEffect = react.useEffect
  react.__reset()
  react.__setRerender(null)
  const original = globalThis.fetch
  const effects = []
  react.useEffect = (fn, deps) => { if (deps?.length === 1) effects.push(fn) }
  const pending = new Map()
  globalThis.fetch = (path) => new Promise((resolve) => pending.set(path, (data) => resolve({ ok: true, status: 200, json: async () => data })))
  let id = 'first'
  react.__setCurrent(() => exports.ToolGovernanceSection({ t, sessionId: id, styles: hostStyles, call: hostCall, copyToClipboard: () => true, onMarketJump: () => {}, onState: () => {} }))
  try {
    react.__render()
    const cleanup = effects.shift()()
    cleanup()
    id = 'second/+'
    react.__render()
    effects.shift()()
    const reply = (name, visibleBytes) => pending.get('/plugin-console/tool-governance/state?sessionId=' + encodeURIComponent(name))({
      ...state, selectedSessionId: name,
      agents: [{ id: 'other', availableCount: 121 }, { id: name, selected: true, activeCount: 3, availableCount: 9 }],
      schemaUsage: { fullBytes: 1000, visibleBytes, reduction: 75 },
    })
    reply(id, 250)
    await new Promise((resolve) => setImmediate(resolve))
    reply('first', 999)
    await new Promise((resolve) => setImmediate(resolve))
    const flat = flatten(react.__render())
    assert.ok(flat.texts.includes('3 / 9') && flat.texts.includes('250 B') && !flat.texts.includes('999 B'))
    assert.equal(flat.nodes.find((n) => n.tag === 'progress')?.props.value, 75)
  } finally { globalThis.fetch = original; react.useEffect = originalEffect }
})


await checkAsync('计划步骤 → 人话动作（不直接甩原始工具名）', async () => {
  const stepText = client.exports.planStepText
  assert.equal(typeof stepText, 'function', 'planStepText 未导出')
  const plan = { groups: [{ id: 'web-research', label: '网页研究', members: [{ name: 'web_search' }] }] }
  assert.equal(stepText(plan, { tool: 'web_search', capability: 'web_search' }, 0), '网页研究')
  assert.equal(stepText({ groups: [] }, { capability: 'document.write' }, 0), 'document.write')
  assert.equal(stepText({ groups: [] }, { tool: 'hw_edit_assembly' }, 0), '硬件操作：hw_edit_assembly')
  assert.equal(stepText({ groups: [] }, { tool: 'blender_render' }, 0), '建模/渲染：blender_render')
  assert.equal(stepText({ groups: [] }, { tool: 'mcp__openviking__write' }, 0), '外部能力：mcp__openviking__write')
  assert.equal(stepText({ groups: [] }, { tool: 'bash' }, 0), '执行命令：bash')
  assert.equal(stepText({ groups: [] }, { tool: 'tool_7' }, 2), '第 3 步')
  assert.ok(!stepText({ groups: [] }, { tool: 'tool_7' }, 0).includes('tool_7'), '认不出的工具不许直接甩原始名')
  // 传 t 时走词典键：证明 zh/en 两本词典都接上了。
  assert.equal(stepText({ groups: [] }, { tool: 'hw_x' }, 0, t), 'toolGovernTodoActHw：hw_x')
})

await checkAsync('“写进任务清单”写的是人话动作', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  panel.clickProp('data-tool-govern-toggle')
  await new Promise((resolve) => setImmediate(resolve))
  const input = panel.view().nodes.find((node) => node.props['data-plan-input'] === 'true')
  assert.ok(input, '缺少任务输入框')
  input.props.onChange({ target: { value: '对比水建模和联网资料，生成调研报告' } })
  panel.click('toolGovernPlanPreview')
  await new Promise((resolve) => setImmediate(resolve))
  const before = fetchLog.length
  let write = panel.view().nodes.find((node) => node.props['data-plan-write-todos'] !== undefined)
  assert.ok(write, '缺少写清单按钮')
  write.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  write = panel.view().nodes.find((node) => node.props['data-plan-write-todos'] !== undefined)
  assert.ok(write, '二次确认按钮消失')
  write.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const call = fetchLog.slice(before).find((item) => item.path === '/plugin-console/tool-governance/todos')
  assert.ok(call, '写清单没有调用 todos 路由')
  assert.equal(call.body.sessionId, 's-live')
  assert.equal(call.body.todos[0].content, '网页研究')
  assert.equal(call.body.todos[0].status, 'in_progress')
})

await checkAsync('工具执行后只在对应条目给“建议标记完成”，点击才改那一条', async () => {
  const panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
  panel.clickProp('data-tool-govern-toggle')
  await new Promise((resolve) => setImmediate(resolve))
  const buttons = panel.view().nodes.filter((node) => node.props['data-todo-suggest-done'] !== undefined)
  assert.equal(buttons.length, 1, '建议按钮应只出现在被建议的那一条')
  assert.equal(buttons[0].props['data-todo-suggest-done'], '1')
  const before = fetchLog.length
  buttons[0].props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const call = fetchLog.slice(before).find((item) => item.path === '/plugin-console/tool-governance/todos')
  assert.ok(call, '建议按钮没有调用 todos 路由')
  assert.deepEqual(call.body.todos, [
    { content: '建白模', status: 'in_progress' },
    { content: '导出 GLB', status: 'completed' },
  ])
})
await checkAsync('模式只按当前会话显示：别的会话 compat 不把本会话染成兼容', async () => {
  const backupAgents = state.agents
  const backupMode = state.mode
  try {
    state.mode = 'compat'
    state.agents = [
      { id: 's-live', selected: true, mode: 'full', legacySession: false, activeTools: [], recentTools: [], activatedTools: [], availableCount: 1, activeCount: 0, todos: [] },
      { id: 's-old', selected: false, mode: 'compat', legacySession: true, activeTools: [], recentTools: [], activatedTools: [], availableCount: 1, activeCount: 0, todos: [] },
    ]
    let panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
    panel.clickProp('data-tool-govern-toggle')
    for (let tick = 0; tick < 4; tick += 1) await new Promise((resolve) => setImmediate(resolve))
    let flat = panel.view()
    assert.equal(flat.nodes.some((node) => node.props?.['data-tool-govern-compat'] === 'true'), false, '本会话 full 却显示了兼容提示')
    assert.equal(flat.buttons.some((button) => button.props?.['data-session-upgrade'] === 'true'), false, '本会话 full 却出现了升级按钮')
    state.agents[0].mode = 'compat'
    state.agents[0].legacySession = true
    panel = await mount(client.react, client.exports, client.exports.ToolGovernanceSection)
    panel.clickProp('data-tool-govern-toggle')
    for (let tick = 0; tick < 4; tick += 1) await new Promise((resolve) => setImmediate(resolve))
    flat = panel.view()
    assert.ok(flat.nodes.some((node) => node.props?.['data-tool-govern-compat'] === 'true'), '本会话 compat 却没有兼容提示')
    assert.ok(flat.buttons.some((button) => button.props?.['data-session-upgrade'] === 'true'), '本会话 compat 却没有升级按钮')
  } finally {
    state.mode = backupMode
    state.agents = backupAgents
  }
})

console.log(`\n${passed} passed`)
process.exit(process.exitCode ?? 0)