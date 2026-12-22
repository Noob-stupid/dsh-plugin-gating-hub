/**
 * [INPUT]: 工具注册表的 schema 快照。
 * [OUTPUT]: 目录、搜索（叠加学习别名加分）、schema 报告和冲突检测。
 * [POS]: 工具治理运行时构建目录，状态接口按需读取冲突统计。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { learnedBoost } from './learning.js'

function schemaBytes(schema) {
  try {
    return Buffer.byteLength(JSON.stringify(schema ?? {}), 'utf8')
  } catch {
    return 0
  }
}

function sourceKindOf(name) {
  if (name.startsWith('mcp__')) return 'mcp'
  if (name.startsWith('plugin_console_')) return 'console'
  return 'unknown'
}

function riskHintsOf(name, description = '') {
  const text = `${name} ${description}`.replace(/[_-]+/gu, ' ').toLowerCase()
  const hints = []
  if (/\b(write|edit|create|delete|remove|install|toggle|deploy|execute|run|bash|shell|command|add|append|insert|update|modify|patch|save|upload|store|remember)\b|写入|修改|删除|安装|部署|执行|运行|创建|编辑|添加|追加|保存|上传|记住/u.test(text)) hints.push('write')
  if (/\b(http|https|fetch|search|web|network|mcp|github|gitee)\b|网络|联网|网页|搜索/u.test(text)) hints.push('network')
  if (/\b(read|list|get|search|query|status|inspect|view)\b|读取|查看|列出|查询|获取/u.test(text)) hints.push('read')
  return hints.length > 0 ? hints : ['unknown']
}

function summarizeSchema(schema) {
  const name = typeof schema?.name === 'string' ? schema.name : ''
  const description = typeof schema?.description === 'string' ? schema.description : ''
  const parameters = schema?.parameters !== null && typeof schema?.parameters === 'object' ? schema.parameters : {}
  return {
    name,
    description,
    parameters,
    schemaBytes: schemaBytes(parameters),
    sourceKind: sourceKindOf(name),
    riskHints: riskHintsOf(name, description),
  }
}

function buildCatalog(schemas) {
  const catalog = new Map()
  for (const schema of Array.isArray(schemas) ? schemas : []) {
    const item = summarizeSchema(schema)
    if (item.name === '') continue
    catalog.set(item.name, item)
  }
  return catalog
}

function tokenize(text) {
  const raw = String(text ?? '')
  const tokens = raw
    .toLowerCase()
    .split(/[^a-z0-9_\u4e00-\u9fff]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 1)
  // 中文任务和英文工具描述之间的最小桥：只扩展意图词，不把工具描述改写成另一套。
  const aliases = [
    [/硬件|沙盒|装配|仿真|传感器|红外/u, ['hardware', 'sandbox', 'assembly', 'simulation', 'sensor']],
    [/水建模|水文|水体|流域|地下水/u, ['water', 'hydrology', 'water modeling']],
    [/空间建模|空间|地理|网格|地形/u, ['spatial', 'geospatial', 'geometry', 'grid']],
    [/记忆|回忆|偏好|记住|知识库|资源/u, ['memory', 'remember', 'recall', 'openviking']],
    [/插件市场|市场|安装插件/u, ['market', 'marketplace', 'plugin']],
    [/搜索网页|检索网页|最新|发布信息/u, ['web', 'web_search', 'web_fetch']],
    [/联网/u, ['web', 'search', 'fetch']],
    [/文件内容|README|仓库里|查找内容/iu, ['grep', 'file', 'content']],
    // 2026-12-03：A/B 暴露的中文意图缺口（对端/连线/联网/拆步骤）——只补词，不改打分。
    [/对端|会话|接口变更|约定|公约|共享|协作/u, ['connection', 'peer', 'message', 'convention']],
    [/连线|接线|装配|保存项目/u, ['assembly', 'wire', 'save', 'project']],
    [/联网|上报|设备|传感器/u, ['network', 'device', 'sensor']],
    [/拆成|步骤|计划|编排/u, ['plan', 'step', 'orchestrate']],
    // 2026-12-12：P10 暴露的中文任务看板缺口。
    [/技能|加载能力/u, ['skill']],
    [/看板|待办|任务安排/u, ['task', 'board', 'todo', 'taskboard']],
  ]
  // 让动作和对象一起命中，避免“搜索网页”与“检索笔记”共享一批无关工具。
  if (/记忆|知识库|笔记|备忘|回忆/u.test(raw)) {
    if (/搜|检索|查找|找出|翻翻|查询|回忆/u.test(raw)) tokens.push('search', 'find', 'semantic', 'memories', 'openviking', '__find', '__search')
    if (/原文|读取|读一下|详情/u.test(raw)) tokens.push('read', 'uri')
    if (/写入|保存|记住|记录到/u.test(raw)) tokens.push('write', 'remember', 'store')
  }
  if (/对端|协作者|队友|另一个(?:智能体|会话)|其他会话/u.test(raw)) {
    if (/进度|工作|在改|正在修改|进行到/u.test(raw)) tokens.push('peer_work', 'doing', 'work_status')
    if (/发给|发送|通知|转告/u.test(raw)) tokens.push('connection_send', 'send', 'message')
  }
  if (/插件/u.test(raw) && /启用|关闭|停用|禁用|更新|卸载|列出|查看|已装/u.test(raw)) tokens.push('plugin', 'plugin_manager')
  if (/无头|后台渲染/u.test(raw) && /blender|建模/iu.test(raw)) tokens.push('blender', 'headless', 'worker')
  if (/传感器|红外|PIR/iu.test(raw) && /遮挡|挡住|移开/u.test(raw)) tokens.push('occlusion', 'occlude')
  // 电路对象 + 仿真动作才命中硬件仿真，不扩张单独的“模拟”或“电路”。
  if (/电路|电子线路|电气回路/u.test(raw) && /模拟|仿真/u.test(raw)) tokens.push('hw_run_simulation')
  for (const [pattern, extra] of aliases) {
    if (pattern.test(raw.toLowerCase())) tokens.push(...extra)
  }
  return [...new Set(tokens)]
}

function searchCatalog(catalog, query, limit = 10) {
  const tokens = tokenize(query)
  const max = Math.min(20, Math.max(1, Number(limit) || 10))
  const scored = []
  for (const item of catalog.values()) {
    if (item.name === 'plugin_console_tool_search' || item.name === 'plugin_console_tool_activate' || item.name === 'plugin_console_auto_plan') continue
    const name = item.name.toLowerCase()
    const description = item.description.toLowerCase()
    const paramNames = Object.keys(item.parameters?.properties ?? {}).join(' ').toLowerCase()
    let score = 0
    for (const token of tokens) {
      if (name.includes(token)) score += token === name ? 12 : 6
      if (description.includes(token)) score += 3
      if (paramNames.includes(token)) score += 2
    }
    // 学到的别名直接参与 tool_search 排序（只加不乘，冷启动时恒为 0）。
    score += learnedBoost(tokens, item.name)
    if (tokens.length === 0 || score > 0) scored.push({ item, score })
  }
  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
  const items = scored.slice(0, max).map(({ item }) => ({
    name: item.name,
    description: item.description.slice(0, 180),
    sourceKind: item.sourceKind,
    riskHints: item.riskHints,
    schemaBytes: item.schemaBytes,
  }))
  return { items, total: scored.length, truncated: scored.length > items.length }
}

function normalizeName(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]/gu, '')
}

function detectConflicts(catalog) {
  const entries = [...catalog.values()].slice(0, 500)
  const conflicts = []
  const byNormalized = new Map()
  for (const item of entries) {
    const key = normalizeName(item.name)
    const list = byNormalized.get(key) ?? []
    list.push(item.name)
    byNormalized.set(key, list)
  }
  for (const names of byNormalized.values()) {
    if (names.length > 1) conflicts.push({ kind: 'name', tools: names })
  }
  const tokens = entries.map(({ description }) => new Set(tokenize(description)))
  for (let i = 0; i < entries.length; i += 1) {
    const a = entries[i]
    const aTokens = tokens[i]
    if (aTokens.size < 4) continue
    for (let j = i + 1; j < entries.length; j += 1) {
      const b = entries[j]
      const bTokens = tokens[j]
      if (a.sourceKind !== b.sourceKind || bTokens.size < 4) continue
      let intersection = 0
      for (const token of aTokens) if (bTokens.has(token)) intersection += 1
      const union = aTokens.size + bTokens.size - intersection
      const similarity = union === 0 ? 0 : intersection / union
      if (similarity >= 0.82) conflicts.push({ kind: 'description', tools: [a.name, b.name], similarity })
    }
  }
  return conflicts
}

function optimizeDescription(description) {
  return String(description ?? '').replace(/\s+/gu, ' ').trim()
}

function analyzeSchema(item) {
  const issues = []
  const description = typeof item.description === 'string' ? item.description : ''
  const parameters = item.parameters !== null && typeof item.parameters === 'object' ? item.parameters : {}
  const properties = parameters.properties !== null && typeof parameters.properties === 'object' ? parameters.properties : {}
  if (description.trim() === '') issues.push({ code: 'empty-description', severity: 'high', message: 'Description is empty.' })
  else if (optimizeDescription(description) !== description) issues.push({ code: 'description-whitespace', severity: 'low', message: 'Description contains repeated whitespace.' })
  if (parameters.type !== undefined && parameters.type !== 'object') issues.push({ code: 'non-object-parameters', severity: 'high', message: 'Tool parameters should be an object schema.' })
  if (parameters.additionalProperties !== false) issues.push({ code: 'open-parameters', severity: 'medium', message: 'Undeclared parameters are currently allowed.' })
  for (const [name, schema] of Object.entries(properties)) {
    if (schema === null || typeof schema !== 'object' || typeof schema.description !== 'string' || schema.description.trim() === '') {
      issues.push({ code: 'missing-parameter-description', severity: 'medium', message: `Parameter "${name}" has no description.` })
    }
  }
  const required = Array.isArray(parameters.required) ? parameters.required : []
  for (const name of required) {
    if (!Object.hasOwn(properties, name)) issues.push({ code: 'required-not-declared', severity: 'high', message: `Required parameter "${name}" is not declared.` })
  }
  if (item.schemaBytes > 4096) issues.push({ code: 'large-schema', severity: 'medium', message: `Parameter schema is ${item.schemaBytes} bytes.` })
  return issues
}

function suggestDescription(item) {
  const current = optimizeDescription(item.description)
  if (current !== '') return current
  const names = Object.keys(item.parameters?.properties ?? {})
  return names.length === 0 ? `Invoke the ${item.name} tool.` : `Invoke the ${item.name} tool with: ${names.join(', ')}.`
}

function buildSchemaReport(catalog) {
  const items = [...catalog.values()].map((item) => ({
    name: item.name,
    sourceKind: item.sourceKind,
    schemaBytes: item.schemaBytes,
    originalDescription: item.description,
    suggestedDescription: suggestDescription(item),
    issues: analyzeSchema(item),
  }))
  items.sort((a, b) => b.issues.length - a.issues.length || a.name.localeCompare(b.name))
  return {
    items,
    summary: {
      tools: items.length,
      toolsWithIssues: items.filter((item) => item.issues.length > 0).length,
      highIssues: items.reduce((sum, item) => sum + item.issues.filter((issue) => issue.severity === 'high').length, 0),
      totalSchemaBytes: items.reduce((sum, item) => sum + item.schemaBytes, 0),
    },
  }
}

export { analyzeSchema, buildCatalog, buildSchemaReport, detectConflicts, optimizeDescription, schemaBytes, searchCatalog, suggestDescription, summarizeSchema, tokenize }
