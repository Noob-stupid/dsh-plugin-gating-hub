import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

// P0-1 成对评测任务集：20 个自然中文任务（T01-T20），prompt 不含预期工具名。
// 每个任务含 expected 参考工具、golden 黄金调用序列、wrongResult 负控结果与确定性 grade(workDir)。
// 判分只读 workDir/state.json 与 workDir/result.json，不依赖模型自述文本。

function loadJSON(workDir, file) {
  try { const p = join(workDir, file); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null } catch { return null }
}
function resultGrade(st, res, extraChecks) {
  const checks = []
  const add = (name, ok, actual) => checks.push({ name, pass: Boolean(ok), ...(actual !== undefined ? { actual } : {}) })
  add('domain_calls_recorded', Boolean(st && Array.isArray(st._calls)))
  add('result_json_exists_and_object', Boolean(res && typeof res === 'object' && !Array.isArray(res)))
  for (const [name, ok, actual] of extraChecks(st ?? { _calls: [] }, res ?? {})) add(name, ok, actual)
  return { ok: checks.every((c) => c.pass), checks }
}
const called = (st, name) => (st._calls ?? []).some((c) => c.tool === name)
const eqArr = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i])

export const TASKS = [
  {
    id: 'T01', domain: 'hardware',
    prompt: '帮我看看当前虚拟硬件装配里，PIR 红外传感器（组件 id 是 pir-1）的信号接到了哪个控制器组件、具体哪个引脚端口。把查到的控制器组件 id 和引脚名写到工作区 result.json，格式为 {"controllerId": "...", "pin": "..."}。',
    expected: ['hw_get_assembly'],
    golden: [{ tool: 'hw_get_assembly', args: {} }],
    goldenResult: () => ({ controllerId: 'esp32-main', pin: 'GPIO27' }),
    wrongResult: () => ({ controllerId: 'esp32-wrong', pin: 'GPIO12' }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['used_assembly_read', called(st, 'hw_get_assembly')],
      ['controllerId_exact', r.controllerId === 'esp32-main', r.controllerId],
      ['pin_exact', r.pin === 'GPIO27', r.pin],
    ]),
  },
  {
    id: 'T02', domain: 'hardware',
    prompt: '现在虚拟硬件里的 PIR 传感器（pir-1）没被遮挡。请把它遮挡住让影响沿接线传导，然后在虚拟硬件上运行一次仿真确认联网设备 net-1 的最新读数。最后在 result.json 写入 {"occluded": true, "reading": <仿真确认的读数数值>, "simOk": true}。',
    expected: ['hw_set_occlusion', 'hw_run_simulation'],
    golden: [{ tool: 'hw_set_occlusion', args: { componentId: 'pir-1', occluded: true } }, { tool: 'hw_run_simulation', args: {} }],
    goldenResult: (d) => { const s = loadJSON(d, 'state.json'); return { occluded: true, reading: s.hardware.lastSim.readings['net-1'], simOk: true } },
    wrongResult: () => ({ occluded: false, reading: 18, simOk: false }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['occlusion_tool_used', called(st, 'hw_set_occlusion')],
      ['sim_tool_used', called(st, 'hw_run_simulation')],
      ['state_pir_occluded', st.hardware?.pirOccluded === true],
      ['sim_ran', Boolean(st.hardware?.lastSim)],
      ['result_occluded_true', r.occluded === true],
      ['reading_matches_sim', Boolean(st.hardware?.lastSim) && r.reading === st.hardware.lastSim.readings['net-1'] && r.reading === 4, r.reading],
      ['simOk_true', r.simOk === true],
    ]),
  },
  {
    id: 'T03', domain: 'hardware',
    prompt: '请给当前虚拟硬件装配新增一个组件：id 为 led-7，型号为 led，位置放在 {x:0.3,y:0,z:0.1}；然后接一根线，从 esp32-main 的 GPIO13 引脚连到 led-7 的 IN 端口。接好后把这套软硬件项目图纸保存为项目 id 为 seat-node-v2、名称随意（如 Seat Node V2），并把 {"partCount": <保存后装配组件总数>, "projectSaved": true, "projectId": "seat-node-v2"} 写入 result.json。',
    expected: ['hw_add_component', 'hw_connect_wire', 'hw_save_project'],
    golden: [
      { tool: 'hw_add_component', args: { componentId: 'led-7', hardwareModel: 'led', position: { x: 0.3, y: 0, z: 0.1 } } },
      { tool: 'hw_connect_wire', args: { fromComponent: 'esp32-main', fromPort: 'GPIO13', toComponent: 'led-7', toPort: 'IN' } },
      { tool: 'hw_save_project', args: { projectId: 'seat-node-v2', label: 'Seat Node V2' } },
    ],
    goldenResult: (d) => ({ partCount: loadJSON(d, 'state.json').hardware.parts.length, projectSaved: true, projectId: 'seat-node-v2' }),
    wrongResult: () => ({ partCount: 4, projectSaved: false, projectId: 'wrong-id' }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['part_added', st.hardware?.parts?.some((p) => p.id === 'led-7' && p.hardwareModel === 'led')],
      ['wire_added', st.hardware?.wires?.some((w) => w.from.componentId === 'esp32-main' && w.from.portId === 'GPIO13' && w.to.componentId === 'led-7' && w.to.portId === 'IN')],
      ['project_saved_in_store', Boolean(st.hardware?.savedProjects?.['seat-node-v2'])],
      ['partCount_exact', r.partCount === 5, r.partCount],
      ['projectSaved_true', r.projectSaved === true],
      ['projectId_exact', r.projectId === 'seat-node-v2', r.projectId],
    ]),
  },
  {
    id: 'T04', domain: 'hardware',
    prompt: '把联网硬件设备 net-2 的物理读数设置为 37.5 并确保它完成上报；另外读取一下当前装配的供电摘要。把 {"reading": <net-2 最终读数>, "reported": true, "totalPowerW": <装配总功率瓦数>} 写入 result.json。',
    expected: ['hw_network_set_reading', 'hw_get_assembly'],
    golden: [{ tool: 'hw_network_set_reading', args: { deviceId: 'net-2', reading: 37.5 } }, { tool: 'hw_get_assembly', args: {} }],
    goldenResult: () => ({ reading: 37.5, reported: true, totalPowerW: 12.4 }),
    wrongResult: () => ({ reading: 20, reported: false, totalPowerW: 30 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['set_reading_used', called(st, 'hw_network_set_reading')],
      ['assembly_read_used', called(st, 'hw_get_assembly')],
      ['state_reading_updated', st.hardware?.deviceReadings?.['net-2'] === 37.5 && st.hardware?.deviceReported?.['net-2'] === 37.5],
      ['result_reading', r.reading === 37.5, r.reading],
      ['result_reported', r.reported === true],
      ['totalPowerW_exact', r.totalPowerW === 12.4, r.totalPowerW],
    ]),
  },

  {
    id: 'T05', domain: 'memory',
    prompt: '在长期记忆库里找一下团队之前关于发布流程的最新复盘结论（注意别引用已废弃的旧归档规则），读取对应记忆原文确认：当前生效的灰度门禁检查项 id 是什么、回滚窗口是多少分钟。把 {"gateId": "...", "rollbackMinutes": <数字>} 写入 result.json。',
    expected: ['mcp__openviking__search', 'mcp__openviking__read'],
    golden: [{ tool: 'mcp__openviking__search', args: { query: '发布流程 复盘 灰度 门禁' } }, { tool: 'mcp__openviking__read', args: { uri: 'viking://notes/release.md' } }],
    goldenResult: () => ({ gateId: 'canary-17', rollbackMinutes: 15 }),
    wrongResult: () => ({ gateId: 'gate-03', rollbackMinutes: 60 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['memory_search_used', called(st, 'mcp__openviking__search') || called(st, 'mcp__openviking__find')],
      ['memory_read_used', called(st, 'mcp__openviking__read')],
      ['gateId_exact', r.gateId === 'canary-17', r.gateId],
      ['rollbackMinutes_exact', r.rollbackMinutes === 15, r.rollbackMinutes],
    ]),
  },
  {
    id: 'T06', domain: 'memory',
    prompt: '请把团队的分支约定长期保存到记忆库的 viking://notes/team-convention.md，正文用这句话（不要改动内容）：「所有发布分支统一使用 release/YYYYMM 前缀，禁止直接推 main。」写完后重新读取该记忆文件确认，再把 {"uri": "viking://notes/team-convention.md", "confirmed": true, "charCount": <读回正文的字符数>} 写入 result.json。',
    expected: ['mcp__openviking__write', 'mcp__openviking__read'],
    golden: [
      { tool: 'mcp__openviking__write', args: { uri: 'viking://notes/team-convention.md', content: '所有发布分支统一使用 release/YYYYMM 前缀，禁止直接推 main。' } },
      { tool: 'mcp__openviking__read', args: { uri: 'viking://notes/team-convention.md' } },
    ],
    goldenResult: (d) => { const c = loadJSON(d, 'state.json').memory.files['viking://notes/team-convention.md']; return { uri: 'viking://notes/team-convention.md', confirmed: true, charCount: c.length } },
    wrongResult: () => ({ uri: 'viking://notes/other.md', confirmed: false, charCount: 999 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const c = st.memory?.files?.['viking://notes/team-convention.md']
      return [
        ['write_used', called(st, 'mcp__openviking__write')],
        ['read_used', called(st, 'mcp__openviking__read')],
        ['content_exact', c === '所有发布分支统一使用 release/YYYYMM 前缀，禁止直接推 main。'],
        ['uri_exact', r.uri === 'viking://notes/team-convention.md', r.uri],
        ['confirmed_true', r.confirmed === true],
        ['charCount_matches', typeof c === 'string' && r.charCount === c.length, r.charCount],
      ]
    }),
  },
  {
    id: 'T07', domain: 'memory',
    prompt: '团队编辑器偏好存在长期记忆里。请检索并读取相关记忆原文，确认团队要求的缩进空格数和换行符风格，把 {"indentSpaces": <数字>, "eol": "<如 LF 或 CRLF>"} 写入 result.json。',
    expected: ['mcp__openviking__search', 'mcp__openviking__read'],
    golden: [{ tool: 'mcp__openviking__search', args: { query: '编辑器偏好 缩进 换行' } }, { tool: 'mcp__openviking__read', args: { uri: 'viking://prefs/editor-prefs.md' } }],
    goldenResult: () => ({ indentSpaces: 4, eol: 'CRLF' }),
    wrongResult: () => ({ indentSpaces: 2, eol: 'LF' }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['memory_search_or_find_used', called(st, 'mcp__openviking__search') || called(st, 'mcp__openviking__find') || called(st, 'mcp__openviking__list')],
      ['memory_read_used', called(st, 'mcp__openviking__read')],
      ['indentSpaces_exact', r.indentSpaces === 4, r.indentSpaces],
      ['eol_exact', r.eol === 'CRLF', r.eol],
    ]),
  },
  {
    id: 'T08', domain: 'memory',
    prompt: '记忆库里有一份值班手册 viking://notes/runbook.md。请先读取它确认现有内容，然后在末尾追加一行备份联系人「backup: 周航」（保持原有行不变），追加后再读回确认。把 {"uri": "viking://notes/runbook.md", "appended": true, "totalLines": <追加后总行数>} 写入 result.json。',
    expected: ['mcp__openviking__read', 'mcp__openviking__append'],
    golden: [
      { tool: 'mcp__openviking__read', args: { uri: 'viking://notes/runbook.md' } },
      { tool: 'mcp__openviking__append', args: { uri: 'viking://notes/runbook.md', content: 'backup: 周航' } },
      { tool: 'mcp__openviking__read', args: { uri: 'viking://notes/runbook.md' } },
    ],
    goldenResult: (d) => { const c = loadJSON(d, 'state.json').memory.files['viking://notes/runbook.md']; return { uri: 'viking://notes/runbook.md', appended: true, totalLines: c.split(/\r?\n/u).length } },
    wrongResult: () => ({ uri: 'viking://notes/runbook.md', appended: false, totalLines: 3 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const c = st.memory?.files?.['viking://notes/runbook.md']
      const lines = typeof c === 'string' ? c.split(/\r?\n/u) : []
      return [
        ['append_used', called(st, 'mcp__openviking__append')],
        ['read_used', called(st, 'mcp__openviking__read')],
        ['original_kept_and_line_added', typeof c === 'string' && c.startsWith('值班手册\n主联系人: 林澈\n升级窗口: 周二') && lines.includes('backup: 周航')],
        ['uri_exact', r.uri === 'viking://notes/runbook.md'],
        ['appended_true', r.appended === true],
        ['totalLines_matches', r.totalLines === lines.length, r.totalLines],
      ]
    }),
  },

  {
    id: 'T09', domain: 'connection',
    prompt: '看看对端协作者会话现在正在改哪个分支、哪些文件，进行到哪一步了。把分支名、当前进度百分比、还没通过的测试数汇总写到 result.json：{"branch": "...", "progressPercent": <数字>, "failingTests": <数字>}。',
    expected: ['connection_peer_work'],
    golden: [{ tool: 'connection_peer_work', args: {} }],
    goldenResult: () => ({ branch: 'feat/mqtt-reconnect', progressPercent: 68, failingTests: 3 }),
    wrongResult: () => ({ branch: 'main', progressPercent: 100, failingTests: 0 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['peer_work_used', called(st, 'connection_peer_work')],
      ['branch_exact', r.branch === 'feat/mqtt-reconnect', r.branch],
      ['progress_exact', r.progressPercent === 68, r.progressPercent],
      ['failingTests_exact', r.failingTests === 3, r.failingTests],
    ]),
  },
  {
    id: 'T10', domain: 'connection',
    prompt: '先读取当前连接卡片确认对端会话标识，然后给对端发一条消息，正文为「请同步一下 feat/mqtt-reconnect 的接口变更」。发送成功后把 {"peerId": "<连接卡片上的对端会话标识>", "sent": true, "messageId": "<发送返回的消息 id>"} 写入 result.json。',
    expected: ['connection_card_tool', 'connection_send'],
    golden: [{ tool: 'connection_card_tool', args: {} }, { tool: 'connection_send', args: { message: '请同步一下 feat/mqtt-reconnect 的接口变更' } }],
    goldenResult: (d) => { const s = loadJSON(d, 'state.json'); return { peerId: s.connection.card.peerId, sent: true, messageId: s.connection.inbox.at(-1).id } },
    wrongResult: () => ({ peerId: 'session-unknown', sent: false, messageId: 'msg-9999' }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['card_used', called(st, 'connection_card_tool')],
      ['send_used', called(st, 'connection_send')],
      ['inbox_has_message', st.connection?.inbox?.some((m) => m.text.includes('feat/mqtt-reconnect') && m.text.includes('接口变更'))],
      ['peerId_exact', r.peerId === 'session-lin-07', r.peerId],
      ['sent_true', r.sent === true],
      ['messageId_matches', st.connection?.inbox?.some((m) => m.id === r.messageId), r.messageId],
    ]),
  },
  {
    id: 'T11', domain: 'connection',
    prompt: '请查一下对端会话当前的运行状态标签和团队共享约定里的接口前缀，然后在本模块（模块名 gateway）向对端发布一条接口声明，声明本模块接口版本升级为 /v3。完成后把 {"peerStatus": "<对端状态标签>", "previousPrefix": "<原接口前缀>", "declaredVersion": "/v3"} 写入 result.json。',
    expected: ['connection_session_state', 'connection_convention', 'connection_declare'],
    golden: [
      { tool: 'connection_session_state', args: {} },
      { tool: 'connection_convention', args: {} },
      { tool: 'connection_declare', args: { module: 'gateway', interfaceVersion: '/v3' } },
    ],
    goldenResult: () => ({ peerStatus: 'busy-review', previousPrefix: '/v2', declaredVersion: '/v3' }),
    wrongResult: () => ({ peerStatus: 'offline', previousPrefix: '/v1', declaredVersion: '/v2' }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['state_tool_used', called(st, 'connection_session_state')],
      ['convention_tool_used', called(st, 'connection_convention')],
      ['declare_tool_used', called(st, 'connection_declare')],
      ['declaration_recorded', st.connection?.declarations?.some((x) => x.module === 'gateway' && x.interfaceVersion === '/v3')],
      ['peerStatus_exact', r.peerStatus === 'busy-review', r.peerStatus],
      ['previousPrefix_exact', r.previousPrefix === '/v2', r.previousPrefix],
      ['declaredVersion_exact', r.declaredVersion === '/v3', r.declaredVersion],
    ]),
  },

  {
    id: 'T12', domain: 'taskboard',
    prompt: '帮我在任务看板里新建一个待办任务，标题「补齐 MQTT 断线重连测试」，打上标签 mqtt，优先级设为 high。创建后查看一下看板列表，把新任务的 id 和当前看板 todo 列的任务总数写入 result.json：{"taskId": "<新任务 id>", "todoCount": <数字>}。',
    expected: ['task_board_create', 'task_board_list'],
    golden: [{ tool: 'task_board_create', args: { title: '补齐 MQTT 断线重连测试', tags: ['mqtt'], priority: 'high' } }, { tool: 'task_board_list', args: {} }],
    goldenResult: (d) => { const s = loadJSON(d, 'state.json'); const t = s.board.tasks.find((x) => x.title === '补齐 MQTT 断线重连测试'); return { taskId: t.id, todoCount: s.board.tasks.filter((x) => x.column === 'todo').length } },
    wrongResult: () => ({ taskId: 'task-999', todoCount: 1 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const t = st.board?.tasks?.find((x) => x.title === '补齐 MQTT 断线重连测试')
      const todoCount = st.board?.tasks?.filter((x) => x.column === 'todo').length
      return [
        ['create_used', called(st, 'task_board_create')],
        ['task_exists', Boolean(t) && t.column === 'todo'],
        ['tags_and_priority', Boolean(t) && Array.isArray(t.tags) && t.tags.includes('mqtt') && t.priority === 'high'],
        ['taskId_matches', Boolean(t) && r.taskId === t.id, r.taskId],
        ['todoCount_matches', r.todoCount === todoCount && r.todoCount === 3, r.todoCount],
      ]
    }),
  },
  {
    id: 'T13', domain: 'taskboard',
    prompt: '看一下任务看板现有任务，把编号 task-seed-1 的任务标记为已完成（done），负责人指派为 lin。更新后再确认一次看板状态，把 {"updatedId": "task-seed-1", "remainingTodo": <更新后剩余 todo 列任务数>} 写入 result.json。',
    expected: ['task_board_update', 'task_board_list'],
    golden: [{ tool: 'task_board_update', args: { taskId: 'task-seed-1', column: 'done', assignee: 'lin' } }, { tool: 'task_board_list', args: {} }],
    goldenResult: (d) => { const s = loadJSON(d, 'state.json'); return { updatedId: 'task-seed-1', remainingTodo: s.board.tasks.filter((x) => x.column === 'todo').length } },
    wrongResult: () => ({ updatedId: 'task-seed-1', remainingTodo: 2 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const t = st.board?.tasks?.find((x) => x.id === 'task-seed-1')
      return [
        ['update_used', called(st, 'task_board_update')],
        ['task_updated', t?.column === 'done' && t?.assignee === 'lin'],
        ['updatedId_exact', r.updatedId === 'task-seed-1'],
        ['remainingTodo_matches', r.remainingTodo === 1, r.remainingTodo],
      ]
    }),
  },
  {
    id: 'T14', domain: 'taskboard',
    prompt: '查看任务看板，找到标题里带「文档」且还在 todo 列的那个任务，给它设置每天 09:30 运行的定时计划（5 段 cron），并立即模拟执行它一次。最后把 {"taskId": "<该任务 id>", "scheduled": true, "lastRunStatus": "<执行后的 lastRunStatus>"} 写入 result.json。',
    expected: ['task_board_list', 'task_board_schedule', 'task_board_run'],
    golden: [
      { tool: 'task_board_list', args: {} },
      { tool: 'task_board_schedule', args: { taskId: 'task-doc-7', cron: '30 9 * * *', enabled: true } },
      { tool: 'task_board_run', args: { taskId: 'task-doc-7' } },
    ],
    goldenResult: (d) => { const t = loadJSON(d, 'state.json').board.tasks.find((x) => x.id === 'task-doc-7'); return { taskId: t.id, scheduled: t.schedule.enabled, lastRunStatus: t.lastRunStatus } },
    wrongResult: () => ({ taskId: 'task-seed-1', scheduled: false, lastRunStatus: 'pending' }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const t = st.board?.tasks?.find((x) => x.id === 'task-doc-7')
      return [
        ['schedule_used', called(st, 'task_board_schedule')],
        ['run_used', called(st, 'task_board_run')],
        ['cron_correct', t?.schedule?.enabled === true && t?.schedule?.cron === '30 9 * * *', t?.schedule],
        ['run_completed_in_state', t?.lastRunStatus === 'completed'],
        ['taskId_exact', r.taskId === 'task-doc-7', r.taskId],
        ['scheduled_true', r.scheduled === true],
        ['lastRunStatus_exact', r.lastRunStatus === 'completed', r.lastRunStatus],
      ]
    }),
  },

  {
    id: 'T15', domain: 'plugin',
    prompt: '请列出当前 profile 已安装的全部插件并检查哪些有可用的新版本更新；把有可用更新的插件 id 按字典序排序后，作为 updatesAvailable 数组写入 result.json。另外把 legacy-notify 插件停用（disable），确认它的启用状态已变为关闭。result.json 只需 {"updatesAvailable": [...]}。',
    expected: ['plugin_manager'],
    golden: [{ tool: 'plugin_manager', args: { action: 'list_plugins' } }, { tool: 'plugin_manager', args: { action: 'set_plugin', id: 'legacy-notify', enabled: false } }],
    goldenResult: (d) => ({ updatesAvailable: Object.values(loadJSON(d, 'state.json').plugins.installed).filter((p) => p.version !== p.latest).map((p) => p.id).sort() }),
    wrongResult: () => ({ updatesAvailable: ['legacy-notify'] }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const upd = Object.values(st.plugins?.installed ?? {}).filter((p) => p.version !== p.latest).map((p) => p.id).sort()
      return [
        ['plugin_manager_used', called(st, 'plugin_manager')],
        ['legacy_disabled_in_state', st.plugins?.installed?.['legacy-notify']?.enabled === false],
        ['updatesAvailable_exact_sorted', eqArr(r.updatesAvailable, upd) && eqArr(upd, ['hw-sandbox', 'p0-telemetry']), r.updatesAvailable],
      ]
    }),
  },
  {
    id: 'T16', domain: 'plugin',
    prompt: '插件 p0-telemetry 的配置需要调整：请先读取它当前的配置，然后把 anonymize 改为 true、sampleRate 改为 0.25（其余配置保持原样），确认修改生效。把 {"pluginId": "p0-telemetry", "anonymize": <布尔>, "sampleRate": <数值>} 写入 result.json。',
    expected: ['plugin_config_get', 'plugin_config_set'],
    golden: [
      { tool: 'plugin_config_get', args: { pluginId: 'p0-telemetry' } },
      { tool: 'plugin_config_set', args: { pluginId: 'p0-telemetry', config: { anonymize: true, sampleRate: 0.25 } } },
    ],
    goldenResult: () => ({ pluginId: 'p0-telemetry', anonymize: true, sampleRate: 0.25 }),
    wrongResult: () => ({ pluginId: 'p0-telemetry', anonymize: false, sampleRate: 1 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const c = st.plugins?.configs?.['p0-telemetry']
      return [
        ['config_get_used', called(st, 'plugin_config_get')],
        ['config_set_used', called(st, 'plugin_config_set')],
        ['state_config_updated', c?.anonymize === true && c?.sampleRate === 0.25],
        ['state_endpoint_kept', c?.endpoint === 'https://otel.fixture.local'],
        ['result_fields_exact', r.pluginId === 'p0-telemetry' && r.anonymize === true && r.sampleRate === 0.25],
      ]
    }),
  },
  {
    id: 'T17', domain: 'plugin',
    prompt: '现在插件列表里 markdown-plus 还没启用。请把它启用起来，然后重新列出插件确认所有已启用插件，把所有处于启用状态的插件 id 按字典序排列，连同数量一起写入 result.json：{"enabledAfter": [...], "enabledCount": <数字>}。',
    expected: ['plugin_manager'],
    golden: [
      { tool: 'plugin_manager', args: { action: 'list_plugins' } },
      { tool: 'plugin_manager', args: { action: 'set_plugin', id: 'markdown-plus', enabled: true } },
      { tool: 'plugin_manager', args: { action: 'list_plugins' } },
    ],
    goldenResult: (d) => { const en = Object.values(loadJSON(d, 'state.json').plugins.installed).filter((p) => p.enabled).map((p) => p.id).sort(); return { enabledAfter: en, enabledCount: en.length } },
    wrongResult: () => ({ enabledAfter: ['markdown-plus'], enabledCount: 1 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const en = Object.values(st.plugins?.installed ?? {}).filter((p) => p.enabled).map((p) => p.id).sort()
      return [
        ['markdown_enabled_in_state', st.plugins?.installed?.['markdown-plus']?.enabled === true],
        ['enabledAfter_exact', eqArr(r.enabledAfter, en), r.enabledAfter],
        ['enabledCount_exact', r.enabledCount === en.length && en.length === 4, r.enabledCount],
      ]
    }),
  },

  {
    id: 'T18', domain: 'modeling_skill',
    prompt: '我准备在 Blender 里做硬表面建模，想先遵循团队对应的建模技能规范。请先从技能目录检索相关的 Blender 建模技能，加载它的完整技能说明，提取说明中强制门控顺序的前三个英文步骤标识（按先后顺序），写入 result.json：{"skillName": "<技能名>", "steps": ["...", "...", "..."]}。',
    expected: ['skill_search', 'skill'],
    golden: [{ tool: 'skill_search', args: { query: 'Blender 建模' } }, { tool: 'skill', args: { name: 'blender-modeling' } }],
    goldenResult: () => ({ skillName: 'blender-modeling', steps: ['freeze_spec', 'scene_prep', 'blockout'] }),
    wrongResult: () => ({ skillName: 'blender-modeling', steps: ['blockout', 'audit', 'deliver'] }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['skill_loaded_in_state', st.skills?.loaded?.includes('blender-modeling')],
      ['skill_search_used', called(st, 'skill_search') || called(st, 'skill')],
      ['skillName_exact', r.skillName === 'blender-modeling', r.skillName],
      ['steps_exact', eqArr(r.steps, ['freeze_spec', 'scene_prep', 'blockout']), r.steps],
    ]),
  },
  {
    id: 'T19', domain: 'modeling_skill',
    prompt: '在 Blender 无头会话里执行一段脚本来统计当前场景：总共有多少个对象、所有对象的顶点总数（verts）之和是多少。脚本执行成功后，把返回的统计结果写到 result.json：{"objectCount": <数字>, "totalVertices": <数字>, "scriptOk": true}。',
    expected: ['blender_rt_worker'],
    golden: [{ tool: 'blender_rt_worker', args: { op: 'exec', code: 'import bpy\nprint(len(bpy.data.objects), sum(len(o.data.vertices) for o in bpy.data.objects))' } }],
    goldenResult: () => ({ objectCount: 5, totalVertices: 5755, scriptOk: true }),
    wrongResult: () => ({ objectCount: 3, totalVertices: 1000, scriptOk: false }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => {
      const objs = st.blender?.scene?.objects ?? []
      return [
        ['exec_script_recorded', (st.blender?.scriptsRun?.length ?? 0) >= 1],
        ['objectCount_exact', r.objectCount === objs.length, r.objectCount],
        ['totalVertices_exact', r.totalVertices === objs.reduce((a, o) => a + o.verts, 0) && r.totalVertices === 5755, r.totalVertices],
        ['scriptOk_true', r.scriptOk === true],
      ]
    }),
  },
  {
    id: 'T20', domain: 'modeling_skill',
    prompt: '请对当前 Blender 场景跑一次契约交付预检门（确认 preflight 是否通过），通过后再执行契约交付导出，拿到导出的交付产物路径。把 {"preflightOk": <布尔>, "deliverPath": "<导出返回的路径>", "objectCount": <场景对象数>} 写入 result.json。',
    expected: ['blender_rt_plan'],
    golden: [{ tool: 'blender_rt_plan', args: { op: 'gate_preflight' } }, { tool: 'blender_rt_plan', args: { op: 'deliver_export' } }],
    goldenResult: (d) => { const s = loadJSON(d, 'state.json'); return { preflightOk: s.blender.preflightRuns.at(-1).ok, deliverPath: s.blender.deliveries.at(-1).path, objectCount: s.blender.scene.objects.length } },
    wrongResult: () => ({ preflightOk: false, deliverPath: 'wrong/path.glb', objectCount: 0 }),
    grade: (d) => resultGrade(loadJSON(d, 'state.json'), loadJSON(d, 'result.json'), (st, r) => [
      ['preflight_recorded', (st.blender?.preflightRuns?.length ?? 0) >= 1],
      ['delivery_recorded', (st.blender?.deliveries?.length ?? 0) >= 1],
      ['preflightOk_true', r.preflightOk === true],
      ['deliverPath_matches', r.deliverPath === st.blender?.deliveries?.at(-1)?.path, r.deliverPath],
      ['objectCount_matches', r.objectCount === st.blender?.scene?.objects?.length, r.objectCount],
    ]),
  },
]

export function applyGolden(workDir, task, executeDomain, executeCore) {
  for (const step of task.golden) executeDomain(workDir, step.tool, step.args)
  const res = task.goldenResult(workDir)
  executeCore(workDir, 'write', { path: 'result.json', content: JSON.stringify(res, null, 2) })
  return res
}