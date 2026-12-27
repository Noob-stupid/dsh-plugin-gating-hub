import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs'
import { dirname, resolve, relative, isAbsolute, join } from 'node:path'
// P0-1 成对评测模拟领域后端：在独立工作区 state.json 上模拟插件域工具执行并记录 _calls。
// 核心工具 read/write/edit/grep/glob/pwsh 仅限工作区目录内（pwsh 为只读命令白名单模拟）。
// 所有路径均由调用方传入独立 workDir，不访问真实硬件、OpenViking、Blender 或对端会话。
export function createBaseState() {
  return {
    _calls: [],
    hardware: {
      parts: [
        { id: 'esp32-main', hardwareModel: 'esp32', position: { x: 0, y: 0, z: 0 } },
        { id: 'pir-1', hardwareModel: 'pir-sensor', position: { x: 0.2, y: 0, z: 0 } },
        { id: 'net-1', hardwareModel: 'network-node', position: { x: 0.4, y: 0, z: 0 } },
        { id: 'net-2', hardwareModel: 'network-node', position: { x: 0.6, y: 0, z: 0 } },
      ],
      wires: [
        { from: { componentId: 'pir-1', portId: 'OUT' }, to: { componentId: 'esp32-main', portId: 'GPIO27' } },
        { from: { componentId: 'pir-1', portId: 'ALARM' }, to: { componentId: 'net-1', portId: 'IN' } },
      ],
      pirOccluded: false,
      deviceReadings: { 'net-1': 18, 'net-2': 20 },
      deviceReported: { 'net-1': 18, 'net-2': 20 },
      power: { totalW: 12.4, capacityW: 30, alarm: false },
      simRuns: [], lastSim: null, savedProjects: {},
    },
    memory: {
      files: {
        'viking://notes/release.md': '发布流程复盘结论（release retro）：当前生效规则是灰度发布必须先通过 canary-17 门禁检查，回滚窗口为 15 分钟，负责人 林澈。旧流程曾用 gate-03，已于上季度废弃。',
        'viking://notes/deploy-archive.md': '旧版发布归档：早期使用 gate-03 检查与 60 分钟回滚窗口，该记录仅作历史归档，不再适用当前线上流程。',
        'viking://prefs/editor-prefs.md': '团队编辑器偏好记录：缩进统一使用 4 个空格（indentSpaces=4），换行符风格统一为 CRLF，文件编码 UTF-8。',
        'viking://prefs/theme.md': '个人主题偏好：深色主题，字体 JetBrains Mono，字号 13。',
        'viking://notes/runbook.md': '值班手册\n主联系人: 林澈\n升级窗口: 周二',
      },
      writes: [], appends: [],
    },
    connection: {
      card: { cardId: 'card-5521', peerId: 'session-lin-07', peerName: '林澈的工作会话', status: 'online', topics: ['mqtt', 'gateway'] },
      peerWork: { branch: 'feat/mqtt-reconnect', files: ['src/mqtt.js', 'src/retry.js'], progressPercent: 68, failingTests: 3, summary: '正在修复断线重连退避逻辑' },
      sessionState: { sessionId: 'session-lin-07', status: 'busy-review', activeTurns: 2 },
      conventions: { apiPrefix: '/v2', codeStyle: 'eslint-standard' },
      inbox: [], declarations: [], msgCounter: 0,
    },
    board: {
      tasks: [
        { id: 'task-seed-1', title: '整理发布清单', column: 'todo', tags: ['release'], priority: 'medium', assignee: null },
        { id: 'task-doc-7', title: '更新接入文档', column: 'todo', tags: ['docs'], priority: 'medium', assignee: null },
        { id: 'task-done-2', title: '初始化仓库', column: 'done', tags: [], priority: 'low', assignee: 'zhou' },
      ],
      counter: 100,
    },
    plugins: {
      profile: 'fixture-eval',
      installed: {
        'p0-telemetry': { id: 'p0-telemetry', enabled: true, version: '1.2.0', latest: '1.3.0' },
        'legacy-notify': { id: 'legacy-notify', enabled: true, version: '0.9.1', latest: '0.9.1' },
        'markdown-plus': { id: 'markdown-plus', enabled: false, version: '2.1.0', latest: '2.1.0' },
        'hw-sandbox': { id: 'hw-sandbox', enabled: true, version: '3.0.0', latest: '3.1.0' },
      },
      configs: { 'p0-telemetry': { anonymize: false, sampleRate: 1, endpoint: 'https://otel.fixture.local' } },
    },
    skills: {
      catalog: {
        'blender-modeling': 'Blender 建模与交付教程：硬表面分面建模、白模、装配验收与交付强制门',
        'dsh-breadboard': '用 3D 硬件沙盒接真实软硬件项目、接线与仿真联调',
        'office': 'Office 文档、表格与幻灯片处理',
        'computer-use': '桌面应用无障碍与屏幕操作规范',
      },
      docs: {
        'blender-modeling': '# Blender 建模与交付\n强制门控顺序：freeze_spec → scene_prep → blockout → refine → audit → deliver。\n任何交付前必须先冻结规格（freeze_spec），再做场景准备（scene_prep），随后搭建白模（blockout）。',
        'dsh-breadboard': '# 硬件沙盒联调\n先导入项目，再扫描器件与接线，最后运行仿真。',
        'office': '# Office\n先加载文档再转换或渲染。',
      },
      loaded: [],
    },
    blender: {
      scene: {
        objects: [
          { name: 'SeatBase', verts: 1240, faces: 1200 },
          { name: 'Backrest', verts: 2380, faces: 2310 },
          { name: 'ArmrestL', verts: 860, faces: 820 },
          { name: 'ArmrestR', verts: 860, faces: 820 },
          { name: 'PirBracket', verts: 415, faces: 390 },
        ],
      },
      scriptsRun: [], preflightRuns: [], deliveries: [], loops: [],
    },
  }
}

function inside(root, p) {
  const abs = resolve(root, String(p ?? ''))
  const rel = relative(root, abs)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)) ? abs : null
}
function readState(root) { return JSON.parse(readFileSync(join(root, 'state.json'), 'utf8')) }
function writeState(root, st) { writeFileSync(join(root, 'state.json'), JSON.stringify(st, null, 2), 'utf8') }
const clone = (v) => JSON.parse(JSON.stringify(v))

export function executeDomainTool(workDir, name, args = {}) {
  const st = readState(workDir)
  st._calls.push({ tool: name, args: clone(args) })
  const reply = (obj) => { writeState(workDir, st); return { ok: true, text: JSON.stringify(obj) } }
  const fail = (msg) => { writeState(workDir, st); return { ok: false, text: JSON.stringify({ ok: false, error: msg }) } }
  const h = st.hardware
  switch (name) {
    case 'hw_get_assembly': return reply({ projectParts: h.parts, wires: h.wires, pirOccluded: h.pirOccluded, power: h.power, componentCount: h.parts.length })
    case 'hw_save_project': {
      const id = String(args.projectId ?? '').trim()
      if (!/^[a-z0-9][a-z0-9-]{1,62}$/u.test(id)) return fail('invalid projectId, use lowercase letters/digits/hyphens')
      h.savedProjects[id] = { id, label: String(args.label ?? id), parts: clone(h.parts), wires: clone(h.wires) }
      return reply({ ok: true, projectId: id, partCount: h.parts.length, wireCount: h.wires.length, saved: true })
    }
    case 'hw_run_simulation': {
      const readings = { ...h.deviceReadings }
      h.deviceReported = { ...readings }
      const log = [`[sim] 开始仿真 steps=${args.steps ?? 10}`, `[sim] PIR 遮挡=${h.pirOccluded}`, ...Object.entries(readings).map(([k, v]) => '[sim] 设备 ' + k + ' 上报读数=' + v)]
      const sim = { ok: true, steps: Number(args.steps ?? 10), readings, reported: clone(h.deviceReported), log }
      h.simRuns.push(sim); h.lastSim = sim
      return reply(sim)
    }
    case 'hw_set_occlusion': {
      if (!h.parts.some((p) => p.id === args.componentId)) return fail('component not found: ' + args.componentId)
      h.pirOccluded = Boolean(args.occluded)
      h.deviceReadings['net-1'] = h.pirOccluded ? 4 : 18
      h.deviceReported['net-1'] = h.deviceReadings['net-1']
      return reply({ ok: true, componentId: args.componentId, occluded: h.pirOccluded, propagatedReadings: clone(h.deviceReadings) })
    }
    case 'hw_network_set_reading': {
      const id = String(args.deviceId ?? '')
      if (!(id in h.deviceReadings)) return fail('unknown network device: ' + id)
      const val = Number(args.reading)
      h.deviceReadings[id] = val; h.deviceReported[id] = val
      return reply({ ok: true, deviceId: id, reading: val, reported: true, reportedValue: h.deviceReported[id] })
    }
    case 'hw_add_component': {
      const id = String(args.componentId ?? '')
      if (!id || h.parts.some((p) => p.id === id)) return fail('missing or duplicate componentId')
      h.parts.push({ id, hardwareModel: String(args.hardwareModel), position: clone(args.position ?? { x: 0, y: 0, z: 0 }) })
      return reply({ ok: true, component: h.parts[h.parts.length - 1], partCount: h.parts.length })
    }
    case 'hw_connect_wire': {
      if (!h.parts.some((p) => p.id === args.fromComponent) || !h.parts.some((p) => p.id === args.toComponent)) return fail('wire endpoint component not found')
      const w = { from: { componentId: String(args.fromComponent), portId: String(args.fromPort) }, to: { componentId: String(args.toComponent), portId: String(args.toPort) } }
      h.wires.push(w)
      return reply({ ok: true, wire: w, wireCount: h.wires.length })
    }
    case 'hw_disconnect_wire': {
      const before = h.wires.length
      h.wires = h.wires.filter((w) => !(w.from.componentId === args.fromComponent && w.from.portId === args.fromPort && w.to.componentId === args.toComponent && w.to.portId === args.toPort))
      return reply({ ok: true, removed: before - h.wires.length })
    }

    case 'mcp__openviking__search': {
      const q = String(args.query ?? '').toLowerCase()
      const words = q.split(/[^a-z0-9\u4e00-\u9fff]+/u).filter((w) => w.length >= 2)
      const all = Object.entries(st.memory.files).map(([uri, content]) => {
        let score = 0
        for (const w of words) if (uri.toLowerCase().includes(w) || content.toLowerCase().includes(w)) score += 2
        if (content.toLowerCase().includes(q)) score += 5
        return { uri, snippet: content.slice(0, 90), score }
      })
      all.sort((a, b) => b.score - a.score || a.uri.localeCompare(b.uri))
      const limit = Math.min(20, Math.max(1, Number(args.limit ?? 5) || 5))
      const top = all.filter((x) => x.score > 0).slice(0, limit)
      return reply({ items: top.map(({ uri, snippet }) => ({ uri, snippet })), total: top.length })
    }
    case 'mcp__openviking__find': {
      const p = String(args.pattern ?? '')
      const items = Object.entries(st.memory.files).filter(([uri, c]) => uri.includes(p) || c.includes(p)).map(([uri, content]) => ({ uri, snippet: content.slice(0, 90) }))
      return reply({ items, total: items.length })
    }
    case 'mcp__openviking__read': {
      const uri = String(args.uri ?? '')
      if (!(uri in st.memory.files)) return fail('memory not found: ' + uri)
      const content = st.memory.files[uri]
      return reply({ uri, content, charCount: content.length, lines: content.split(/\r?\n/u).length })
    }
    case 'mcp__openviking__write': {
      const uri = String(args.uri ?? '')
      if (!uri.startsWith('viking://')) return fail('uri must start with viking://')
      const content = String(args.content ?? '')
      st.memory.files[uri] = content; st.memory.writes.push(uri)
      return reply({ ok: true, uri, charCount: content.length })
    }
    case 'mcp__openviking__append': {
      const uri = String(args.uri ?? '')
      if (!(uri in st.memory.files)) return fail('memory not found: ' + uri)
      const add = String(args.content ?? '')
      st.memory.files[uri] = st.memory.files[uri] + (st.memory.files[uri].endsWith('\n') || add.startsWith('\n') ? '' : '\n') + add
      st.memory.appends.push({ uri, content: add })
      const full = st.memory.files[uri]
      return reply({ ok: true, uri, charCount: full.length, lines: full.split(/\r?\n/u).length })
    }
    case 'mcp__openviking__list': {
      const uris = Object.keys(st.memory.files).filter((u) => !args.prefix || u.startsWith(args.prefix))
      return reply({ uris, total: uris.length })
    }

    case 'connection_card_tool': return reply({ card: st.connection.card })
    case 'connection_peer_work': return reply({ peerWork: st.connection.peerWork })
    case 'connection_send': {
      const text = String(args.message ?? '')
      if (!text) return fail('message must not be empty')
      st.connection.msgCounter += 1
      const id = 'msg-' + String(st.connection.msgCounter).padStart(4, '0')
      st.connection.inbox.push({ id, to: args.toPeerId ?? st.connection.card.peerId, text })
      return reply({ ok: true, messageId: id, delivered: true })
    }
    case 'connection_session_state': return reply({ session: st.connection.sessionState })
    case 'connection_convention': return reply({ conventions: st.connection.conventions })
    case 'connection_declare': {
      st.connection.declarations.push({ module: String(args.module ?? ''), interfaceVersion: String(args.interfaceVersion ?? '') })
      return reply({ ok: true, module: args.module, interfaceVersion: args.interfaceVersion })
    }

    case 'task_board_create': {
      st.board.counter += 1
      const t = { id: 'task-' + st.board.counter, title: String(args.title ?? ''), column: 'todo', tags: Array.isArray(args.tags) ? args.tags : [], priority: args.priority ?? 'medium', assignee: null, description: String(args.description ?? '') }
      st.board.tasks.push(t)
      return reply({ ok: true, task: t })
    }
    case 'task_board_list': {
      const list = st.board.tasks.filter((t) => !args.column || t.column === args.column)
      return reply({ tasks: clone(list), total: list.length, todoCount: st.board.tasks.filter((t) => t.column === 'todo').length })
    }
    case 'task_board_update': {
      const t = st.board.tasks.find((x) => x.id === args.taskId)
      if (!t) return fail('task not found: ' + args.taskId)
      for (const k of ['column', 'assignee', 'priority', 'title']) if (args[k] !== undefined) t[k] = args[k]
      return reply({ ok: true, task: t })
    }
    case 'task_board_run': {
      const t = st.board.tasks.find((x) => x.id === args.taskId)
      if (!t) return fail('task not found: ' + args.taskId)
      t.lastRunStatus = 'completed'; t.lastRunSummary = '模拟执行完成'
      return reply({ ok: true, taskId: t.id, status: t.lastRunStatus })
    }
    case 'task_board_get': {
      const t = st.board.tasks.find((x) => x.id === args.taskId)
      return t ? reply({ task: t }) : fail('task not found')
    }
    case 'task_board_schedule': {
      const t = st.board.tasks.find((x) => x.id === args.taskId)
      if (!t) return fail('task not found: ' + args.taskId)
      t.schedule = { enabled: args.enabled !== false, cron: String(args.cron ?? '') }
      return reply({ ok: true, taskId: t.id, schedule: t.schedule })
    }

    case 'plugin_manager': {
      if (args.action === 'list_plugins' || args.action === 'list_bundles') {
        const list = Object.values(st.plugins.installed).map((p) => ({ ...p, updateAvailable: p.version !== p.latest }))
        return reply({ profile: st.plugins.profile, plugins: list })
      }
      if (args.action === 'set_plugin' || args.action === 'set_bundle') {
        const p = st.plugins.installed[String(args.id ?? '')]
        if (!p) return fail('plugin not found: ' + args.id)
        if (typeof args.enabled !== 'boolean') return fail('enabled boolean required for set_plugin')
        p.enabled = args.enabled
        return reply({ ok: true, id: p.id, enabled: p.enabled })
      }
      return fail('unsupported action')
    }
    case 'plugin_config_get': {
      const cfg = st.plugins.configs[String(args.pluginId ?? '')]
      return cfg ? reply({ pluginId: args.pluginId, config: clone(cfg) }) : fail('no config for plugin')
    }
    case 'plugin_config_set': {
      const id = String(args.pluginId ?? '')
      if (!st.plugins.configs[id]) st.plugins.configs[id] = {}
      Object.assign(st.plugins.configs[id], args.config && typeof args.config === 'object' ? args.config : {})
      return reply({ ok: true, pluginId: id, config: clone(st.plugins.configs[id]) })
    }

    case 'skill_search': {
      const q = String(args.query ?? '').toLowerCase()
      const items = Object.entries(st.skills.catalog).map(([n, d]) => ({ name: n, description: d, score: (n.toLowerCase().includes(q) ? 2 : 0) + (d.toLowerCase().includes(q) ? 2 : 0) + (q.includes('blender') && n.includes('blender') ? 5 : 0) + (q.includes('建模') && n.includes('blender') ? 5 : 0) }))
      items.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      return reply({ items: items.map(({ name, description }) => ({ name, description })) })
    }
    case 'skill': {
      const n = String(args.name ?? '')
      if (!(n in st.skills.docs)) return fail('skill not found: ' + n)
      if (!st.skills.loaded.includes(n)) st.skills.loaded.push(n)
      return reply({ name: n, content: st.skills.docs[n] })
    }

    case 'blender_rt_worker': {
      const objects = st.blender.scene.objects
      const totalVertices = objects.reduce((a, o) => a + o.verts, 0)
      if (args.op === 'exec') {
        st.blender.scriptsRun.push({ code: String(args.code ?? ''), ok: true, objectCount: objects.length, totalVertices })
        return reply({ ok: true, result: { objectCount: objects.length, totalVertices }, log: '脚本执行完成：统计了 ' + objects.length + ' 个对象' })
      }
      if (args.op === 'reset') return reply({ ok: true, reset: true })
      return reply({ ok: true, status: 'running', objectCount: objects.length, totalVertices, objects: objects.map((o) => o.name) })
    }
    case 'blender_rt_plan': {
      const objects = st.blender.scene.objects
      if (args.op === 'gate_preflight') {
        st.blender.preflightRuns.push({ ok: true, issues: 0 })
        return reply({ ok: true, issues: 0, objectCount: objects.length, message: '预检通过，无阻塞问题' })
      }
      if (args.op === 'deliver_export') {
        const path = 'deliver/scene-export.glb'
        st.blender.deliveries.push({ path, objectCount: objects.length })
        writeFileSync(join(workDir, 'deliver-stub.txt'), path + '\n', 'utf8')
        return reply({ ok: true, path, objectCount: objects.length })
      }
      return reply({ ok: true, objectCount: objects.length, issues: 0 })
    }
    case 'blender_rt_loop': {
      st.blender.loops.push({ op: args.op, iterations: args.iterations ?? 10 })
      return reply({ ok: true, op: args.op, best: { score: 0.98 } })
    }

    default: return fail('unknown domain tool ' + name)
  }
}

export function executeCoreTool(workDir, name, args = {}) {
  try {
    if (name === 'read') {
      const p = inside(workDir, args.path)
      if (!p || !existsSync(p)) return { ok: false, text: '文件不存在或路径越界: ' + String(args.path) }
      return { ok: true, text: readFileSync(p, 'utf8').slice(0, 12000) }
    }
    if (name === 'write') {
      const p = inside(workDir, args.path)
      if (!p) return { ok: false, text: '路径越界' }
      mkdirSync(dirname(p), { recursive: true })
      writeFileSync(p, String(args.content ?? ''), 'utf8')
      return { ok: true, text: '已写入 ' + relative(workDir, p) }
    }
    if (name === 'edit') {
      const p = inside(workDir, args.path)
      if (!p || !existsSync(p)) return { ok: false, text: '文件不存在或路径越界' }
      const old = readFileSync(p, 'utf8')
      if (!old.includes(String(args.old_string))) return { ok: false, text: '未找到 old_string' }
      writeFileSync(p, old.replace(String(args.old_string), String(args.new_string)), 'utf8')
      return { ok: true, text: '已修改 ' + relative(workDir, p) }
    }
    if (name === 'grep') {
      const base = inside(workDir, args.path ?? '.')
      if (!base || !existsSync(base)) return { ok: false, text: '路径不存在' }
      const files = []
      const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else files.push(f) } }
      if (existsSync(base)) walk(base)
      const re = new RegExp(String(args.pattern), 'u')
      const hits = []
      for (const f of files) { for (const line of readFileSync(f, 'utf8').split(/\r?\n/u)) if (re.test(line)) hits.push(relative(workDir, f) + ': ' + line) }
      return { ok: true, text: hits.slice(0, 50).join('\n') || '(no matches)' }
    }
    if (name === 'glob') {
      const out = []
      const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else if (relative(workDir, f).includes(String(args.pattern))) out.push(relative(workDir, f)) } }
      walk(workDir)
      return { ok: true, text: JSON.stringify(out) }
    }
    if (name === 'pwsh') {
      const cmd = String(args.command ?? '').trim()
      if (/^(ls|dir|Get-ChildItem)\b/iu.test(cmd)) {
        return { ok: true, text: readdirSync(workDir).join('\n') }
      }
      const m = /^(?:Get-Content|type|cat)\s+['"]?([^'"]+)['"]?$/iu.exec(cmd)
      if (m) return executeCoreTool(workDir, 'read', { path: m[1].trim() })
      return { ok: false, text: '受限 pwsh 模拟器仅支持 ls/Get-ChildItem 与 Get-Content；写文件请用 write/edit 工具。' }
    }
    return { ok: false, text: 'unknown core tool ' + name }
  } catch (e) { return { ok: false, text: 'core tool error: ' + String(e?.message ?? e) } }
}
