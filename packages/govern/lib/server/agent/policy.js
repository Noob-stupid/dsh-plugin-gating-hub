import { tokenize } from './catalog.js'
import { scoreCapability, selectGroupCapabilities } from './capability.js'
import { learnedBoost } from './learning.js'
import { intentTokens } from './task-lexicon.js'

const INTERNAL_GOVERNANCE_TOOLS = new Set(['plugin_console_tool_search', 'plugin_console_tool_activate', 'plugin_console_auto_plan', 'run_code'])

function extractMessageText(message) {
  const parts = []
  const content = message?.content
  if (typeof content === 'string') parts.push(content)
  else if (Array.isArray(content)) {
    for (const block of content) {
      if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    }
  }
  return parts.join('\n')
}

function scoreTool(item, taskTokens) {
  if (taskTokens.length === 0) return 0
  const name = item.name.toLowerCase()
  const description = item.description.toLowerCase()
  const paramNames = Object.keys(item.parameters?.properties ?? {}).join(' ').toLowerCase()
  let score = 0
  for (const token of taskTokens) {
    if (name === token) score += 12
    else if (name.includes(token)) score += 6
    if (description.includes(token)) score += 3
    if (paramNames.includes(token)) score += 2
  }
  return score
}

function updateToolStats(stats, name, isError) {
  const current = stats.get(name) ?? { success: 0, failed: 0, total: 0, lastAt: 0 }
  current.total += 1
  if (isError) current.failed += 1
  else current.success += 1
  current.lastAt = Date.now()
  stats.set(name, current)
}

function feedbackScore(stats, name) {
  const item = stats.get(name)
  if (item === undefined || item.total < 3) return 0
  const successRate = item.success / item.total
  if (successRate < 0.34) return -100
  return Math.round((successRate * 6 - (1 - successRate) * 8) * 100) / 100
}

function selectActiveTools({
  available,
  governanceTools = [],
  baselineTools = [],
  protectedTools = [],
  sharedTools = [],
  pinnedTools = [],
  hiddenTools = [],
  recentTools = [],
  activatedTools = [],
  composites = [],
  capabilities = new Map(),
  capabilityGroups = [],
  capabilityOptions = {},
  toolStats = new Map(),
  maxActiveTools = 12,
  taskText = '',
}) {
  const items = [...(available instanceof Map ? available.values() : available)]
  const byName = new Map(items.map((item) => [item.name, item]))
  const compositeMap = new Map(composites.map((item) => [item.name, item]))
  const hidden = new Set(hiddenTools)
  const protectedSet = new Set(protectedTools)
  // 共享池：跨项目/跨组共用的工具，常驻且不占 active 名额（与 protected 同等待遇，但可被 hidden 显式隐藏）。
  const sharedSet = new Set(sharedTools)
  // Native/host tools are always visible; the active cap applies to the remaining
  // (mostly third-party) tools. This is the product boundary: governance must not
  // hide DSH's own search/file tools just because the task text lacks English words.
  const limit = protectedSet.size + sharedSet.size + Math.max(governanceTools.length, Number(maxActiveTools) || 12)
  const selected = new Set([...governanceTools, ...protectedTools, ...sharedTools].filter((name) => !hidden.has(name)))
  const add = (name) => {
    if (selected.size >= limit || !byName.has(name) || hidden.has(name)) return false
    selected.add(name)
    return true
  }
  const dependencyList = (name, seen = new Set()) => {
    if (seen.has(name)) return []
    seen.add(name)
    const dependencies = []
    for (const step of compositeMap.get(name)?.steps ?? []) {
      if (hidden.has(step.tool) || !byName.has(step.tool)) return null
      dependencies.push(step.tool)
      if (compositeMap.has(step.tool)) {
        const nested = dependencyList(step.tool, seen)
        if (nested === null) return null
        dependencies.push(...nested)
      }
    }
    return [...new Set(dependencies)]
  }
  const addWithDependencies = (name) => {
    if (selected.has(name)) return true
    if (!byName.has(name) || hidden.has(name)) return false
    const dependencies = dependencyList(name)
    if (dependencies === null) return false
    const missing = dependencies.filter((dependency) => !selected.has(dependency))
    if (selected.size + 1 + missing.length > limit) return false
    selected.add(name)
    for (const dependency of missing) add(dependency)
    return true
  }
  for (const name of baselineTools) add(name)
  for (const name of pinnedTools) addWithDependencies(name)
  const taskTokens = [...new Set([...tokenize(taskText), ...intentTokens(taskText)])]
  const semanticsEnabled = capabilityOptions.enabled !== false
  const smartSelection = semanticsEnabled && capabilityOptions.smartSelection !== false
  const groupScores = new Map()
  if (taskTokens.length > 0 && smartSelection && capabilityOptions.autoGroup !== false) {
    const grouped = selectGroupCapabilities(taskText, capabilities, capabilityGroups, { maxGroupTools: capabilityOptions.maxGroupTools ?? 6 })
    for (const selection of grouped.selections) groupScores.set(selection.name, Math.max(groupScores.get(selection.name) ?? 0, selection.score))
  }
  const ranked = taskTokens.length === 0 ? [] : items
    .filter((item) => !selected.has(item.name) && !hidden.has(item.name) && !INTERNAL_GOVERNANCE_TOOLS.has(item.name))
    .map((item) => {
      const capability = capabilities instanceof Map ? capabilities.get(item.name) : capabilities.find((entry) => entry.name === item.name)
      const semanticScore = smartSelection && capability !== undefined ? scoreCapability(capability, taskTokens) : 0
      // 分组只辅助排序，最多等同一个工具名词元；避免弱相关组成员压过明确的动作匹配。
      const groupBonus = Math.min(6, (groupScores.get(item.name) ?? 0) * 0.5)
      // 学习别名叠加在工具匹配分之上：只加不乘，不改变能力的 max 语义与既有排序规则。
      return { item, score: Math.max(scoreTool(item, taskTokens), semanticScore) + groupBonus + feedbackScore(toolStats, item.name) + learnedBoost(taskTokens, item.name) }
    })
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
  // 显式激活（模型/用户明确点名）先占位：这是同事复现包的核心诉求——
  // activated 不能再被历史 recent 或任务匹配挤掉。
  for (const name of activatedTools) addWithDependencies(name)
  // 当前任务的匹配先于 recent 保留一小段名额：历史再多，也不能把本轮任务整个挤掉。
  // 4 是经验值：足以覆盖“搜索+读取+写入+辅助”这类典型组合。
  const reserve = Math.min(4, Math.max(2, Math.floor((Number(maxActiveTools) || 12) / 4)))
  let reserved = 0
  for (const entry of ranked) {
    if (reserved >= reserve || selected.size >= limit) break
    if (entry.score <= 0) break
    if (selected.has(entry.item.name)) continue
    const added = compositeMap.has(entry.item.name) ? addWithDependencies(entry.item.name) : add(entry.item.name)
    if (added) reserved += 1
  }
  // 近期成功记录只取最近 2 个：8 条 recent 会把容量占满，任务匹配必然被饿死。
  // 这是同事复现包里 recent2 对照组的结论（仅近期记录覆盖 3/8 → 7/8，且不影响显式激活）。
  for (const name of recentTools.slice(0, 2)) add(name)
  for (const entry of ranked) {
    if (selected.size >= limit) break
    // 只收任务相关（正分）；零分的不再按字母序塞满上限。
    if (entry.score <= 0) break
    if (selected.has(entry.item.name)) continue
    if (compositeMap.has(entry.item.name)) addWithDependencies(entry.item.name)
    else add(entry.item.name)
  }
  return items.filter((item) => selected.has(item.name)).map((item) => item.name)
}

export { extractMessageText, feedbackScore, scoreTool, selectActiveTools, updateToolStats }
