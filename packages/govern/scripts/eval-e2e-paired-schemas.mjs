// P0-1 成对评测工具 schema 目录：34 个插件域工具 + 6 个核心常驻工具（protectedTools）。
// 仅定义 JSON Schema，不含任何执行逻辑或外部服务调用；与 executeDomainTool/executeCoreTool 配套。
export const CORE_TOOLS = ['read', 'write', 'edit', 'grep', 'glob', 'pwsh']

// DSH rejects undefined fields before projecting a tool schema to JSON.
const s = (type, description, extra = {}) => ({ type, ...(description === undefined ? {} : { description }), ...extra })
function fn(name, description, properties = {}, required = []) {
  return { name, description, parameters: { type: 'object', properties, additionalProperties: false, required } }
}

export const DOMAIN_SCHEMAS = [
  fn('hw_get_assembly', '读取当前虚拟硬件装配状态（assembly, components, wires, power）：返回全部组件、端口接线、PIR 遮挡状态与供电摘要。'),
  fn('hw_save_project', '保存软硬件项目图纸（save hardware project blueprint）：校验当前装配并把项目保存到项目库，供之后重新导入。', { projectId: s('string', '项目唯一 id，小写字母数字连字符'), label: s('string', '项目显示名称') }, ['projectId', 'label']),
  fn('hw_run_simulation', '在虚拟硬件沙盒上运行电路/装配仿真（run simulation）：模拟物理读数沿接线传播并返回仿真日志和各联网设备读数。', { steps: s('integer', '仿真步数，默认 10') }),
  fn('hw_set_occlusion', '遮挡或移开 PIR 红外传感器（occlusion sensor）：把遮挡影响沿实际接线传导到联网设备，更新设备读数。', { componentId: s('string', 'PIR 传感器组件 id'), occluded: s('boolean', 'true=遮挡，false=移开') }, ['componentId', 'occluded']),
  fn('hw_network_set_reading', '设置联网设备的物理读数并触发上报（network device reading report）：修改指定设备读数并同步上报值。', { deviceId: s('string', '联网设备组件 id'), reading: s('number', '要设置的物理读数') }, ['deviceId', 'reading']),
  fn('hw_add_component', '向虚拟装配新增一个硬件组件（add component hardware model）：指定组件 id、型号与三维位置。', { componentId: s('string', '新组件 id'), hardwareModel: s('string', '硬件型号，如 sht30、led、esp32'), position: { type: 'object', description: '三维坐标（米）', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }, required: ['x', 'y', 'z'], additionalProperties: false } }, ['componentId', 'hardwareModel', 'position']),
  fn('hw_connect_wire', '在装配的两个组件端口之间连线（connect wire pin）：从源组件端口连到目标组件端口。', { fromComponent: s('string', '源组件 id'), fromPort: s('string', '源端口/引脚'), toComponent: s('string', '目标组件 id'), toPort: s('string', '目标端口/引脚') }, ['fromComponent', 'fromPort', 'toComponent', 'toPort']),
  fn('hw_disconnect_wire', '断开装配中已有的接线（disconnect wire）：按源/目标组件与端口移除匹配连线。', { fromComponent: s('string'), fromPort: s('string'), toComponent: s('string'), toPort: s('string') }, ['fromComponent', 'fromPort', 'toComponent', 'toPort']),

  fn('mcp__openviking__search', '语义检索 OpenViking 长期记忆（memory semantic search）：按自然语言查询记忆笔记并返回相关 viking:// URI 与摘要片段。', { query: s('string', '检索关键词或自然语言描述'), limit: s('integer', '最多返回条数，默认 5') }, ['query']),
  fn('mcp__openviking__find', '按精确关键词在记忆文件名或内容中查找（find keyword memory）：适合已知精确标识符的查找。', { pattern: s('string', '要匹配的字面子串'), limit: s('integer') }, ['pattern']),
  fn('mcp__openviking__read', '读取指定 viking:// 记忆文件的完整原文（read memory uri content）：返回 uri、content、charCount、lines。', { uri: s('string', 'viking:// 开头的记忆 URI') }, ['uri']),
  fn('mcp__openviking__write', '写入 OpenViking 长期记忆文件（write memory content）：创建或覆盖指定 viking:// 路径的内容。', { uri: s('string', '目标 viking:// URI'), content: s('string', '要写入的完整文本') }, ['uri', 'content']),
  fn('mcp__openviking__append', '向已有记忆文件追加文本资源（append memory resource）：在原内容末尾追加内容，若原文末尾无换行会自动补换行。', { uri: s('string', '目标 viking:// URI'), content: s('string', '追加的文本内容') }, ['uri', 'content']),
  fn('mcp__openviking__list', '列出长期记忆库中的记忆文件与资源清单（list memory resources）：返回全部可用 viking:// URI 列表。', { prefix: s('string', '可选 URI 前缀过滤') }),

  fn('connection_card_tool', '读取连接卡片（connection card）：返回对端会话标识 peerId、连接状态、主题标签等名片信息。', { cardId: s('string', '可选指定卡片 id，默认当前连接卡片') }),
  fn('connection_peer_work', '查看对端会话当前在改什么、进行到哪一步（peer work status）：返回分支、改动文件、进度百分比与未通过测试数。'),
  fn('connection_send', '向另一个协作者会话发送消息（send message to peer session）：投递文本消息并返回 messageId 与投递状态。', { message: s('string', '要发送给对端的消息正文'), toPeerId: s('string', '可选目标会话 id，默认连接卡片对端') }, ['message']),
  fn('connection_session_state', '查看对端会话的运行状态（peer session state）：返回会话当前状态标签、活跃轮次等。'),
  fn('connection_convention', '读取团队共享约定与接口公约（shared conventions apiPrefix）：返回接口前缀、代码风格等约定。'),
  fn('connection_declare', '发布本模块的接口/能力声明（declare interface version）：向对端登记模块名与接口版本前缀。', { module: s('string', '模块名称'), interfaceVersion: s('string', '接口版本前缀，如 /v3') }, ['module', 'interfaceVersion']),

  fn('task_board_create', '在任务看板新建任务（create task board todo）：创建待办卡片并返回包含 id 的完整任务对象。', { title: s('string', '任务标题'), description: s('string', '任务描述'), tags: { type: 'array', items: { type: 'string' }, description: '标签数组' }, priority: { type: 'string', enum: ['low', 'medium', 'high'], description: '优先级' } }, ['title']),
  fn('task_board_list', '列出任务看板上的任务（list task board todo）：可按 column 过滤，返回任务数组、todoCount 与 total。', { column: { type: 'string', enum: ['todo', 'running', 'done', 'failed'], description: '可选列名过滤' } }),
  fn('task_board_update', '更新看板任务字段（update task column assignee）：修改 column、assignee、priority 或 title。', { taskId: s('string', '任务 id'), column: { type: 'string', enum: ['todo', 'running', 'done', 'failed'] }, assignee: s('string'), priority: { type: 'string', enum: ['low', 'medium', 'high'] }, title: s('string') }, ['taskId']),
  fn('task_board_run', '立即执行一次看板任务（模拟运行 run task）：在模拟环境执行并把 lastRunStatus 置为 completed。', { taskId: s('string', '要执行的任务 id') }, ['taskId']),
  fn('task_board_get', '获取单个看板任务的完整详情（get task detail）：按 taskId 返回任务对象。', { taskId: s('string') }, ['taskId']),
  fn('task_board_schedule', '为看板任务设置 cron 定时计划（schedule cron task）：启用定时并记录 5 段 cron 表达式。', { taskId: s('string'), cron: s('string', '5 段 cron 表达式，如 30 9 * * *'), enabled: s('boolean') }, ['taskId', 'cron']),

  fn('plugin_manager', '管理当前 profile 插件（list_plugins 列出/检查更新，set_plugin 启用或停用插件）：所有操作只作用于模拟 profile。', { action: { type: 'string', enum: ['list_plugins', 'list_bundles', 'set_plugin', 'set_bundle'], description: 'list_plugins=列出及更新检查；set_plugin=启停插件' }, id: s('string', '插件 id（set_plugin 时必填）'), enabled: s('boolean', 'set_plugin 时的目标启停状态') }, ['action']),
  fn('plugin_config_get', '读取插件配置项（get plugin config）：返回指定插件当前的配置键值。', { pluginId: s('string', '插件 id') }, ['pluginId']),
  fn('plugin_config_set', '修改并保存插件配置（set plugin config）：把给定配置合并写入指定插件并返回最新配置。', { pluginId: s('string'), config: { type: 'object', description: '要更新的配置键值对象' } }, ['pluginId', 'config']),

  fn('skill_search', '检索可用技能目录（search skills catalog）：按关键词查找技能名称与简介。', { query: s('string', '技能用途关键词，如 Blender 建模') }, ['query']),
  fn('skill', '加载指定技能的完整说明文档（load skill instructions）：输入精确技能名，返回技能正文。', { name: s('string', '技能名，必须来自技能目录的精确名称') }, ['name']),

  fn('blender_rt_worker', 'Blender 无头热会话（headless worker exec/status）：op=exec 在模拟场景上执行脚本并返回 objectCount 与 totalVertices；op=status 查看场景概况。', { op: { type: 'string', enum: ['start', 'exec', 'see', 'status', 'reset'], description: '会话操作' }, code: s('string', 'op=exec 时执行的 Python/JS 脚本源码'), name: s('string') }, ['op']),
  fn('blender_rt_plan', 'Blender 契约计划与验收门（contract plan gate_preflight deliver_export audit）：运行预检门或生成交付导出产物。', { op: s('string', '契约 op，如 gate_preflight、deliver_export、audit'), args: { type: 'object', description: 'op 参数对象' } }, ['op']),
  fn('blender_rt_loop', 'Blender 参数内环搜索（parameter loop start/status/board/export）：在模拟场景参数空间上运行迭代优化并返回最优分数。', { op: { type: 'string', enum: ['start', 'status', 'stop', 'board', 'export'], description: '循环操作' }, iterations: s('integer') }, ['op']),
]

export const CORE_SCHEMAS = [
  fn('read', '读取工作区内 UTF-8 文本文件。', { path: s('string', '相对工作区的文件路径') }, ['path']),
  fn('write', '在工作区内写入 UTF-8 文本文件（如 result.json、report.md），父目录自动创建。', { path: s('string', '相对工作区的文件路径'), content: s('string', '完整文件文本内容') }, ['path', 'content']),
  fn('edit', '编辑工作区内文本文件，替换字面字符串。', { path: s('string'), old_string: s('string'), new_string: s('string') }, ['path', 'old_string', 'new_string']),
  fn('grep', '在工作区文件内容中按正则搜索文本。', { pattern: s('string'), path: s('string', '可选子路径') }, ['pattern']),
  fn('glob', '列出工作区内文件名包含给定片段的文件。', { pattern: s('string') }, ['pattern']),
  fn('pwsh', '受限本地工作区命令工具（pwsh-like 模拟）：仅支持 ls/Get-ChildItem 列目录与 Get-Content 读文件，禁止访问工作区外。', { command: s('string') }, ['command']),
]

export const ALL_SCHEMAS = [...DOMAIN_SCHEMAS, ...CORE_SCHEMAS]

export const GOV_SEARCH_SCHEMA = {
  type: 'function',
  function: {
    name: 'plugin_console_tool_search',
    description: 'Search the complete tool catalog when the current task needs a tool that is not currently exposed. Returns compact summaries and full parameter schemas; matched tools become available on the next step.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Keywords describing the needed capability.' },
        limit: { type: 'integer', description: 'Maximum results, 1-20. Default 8.' }
      },
      required: ['query'],
    },
  },
}
