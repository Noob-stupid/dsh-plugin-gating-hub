/**
 * [INPUT]: 工具使用成功事件（治理工具激活 + 第三方工具成功结果）与当前任务的用户文本。
 * [OUTPUT]: 任务实词 ↔ 工具名的学习别名表：内存立即生效，800ms 防抖原子落盘。
 * [POS]: 语义识别「从使用中学习」层：catalog.searchCatalog / policy 打分叠加 learnedBoost。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dshHome } from '../infra/paths.js'

const VERSION = 1
const MAX_TERMS = 200
const MAX_TOOLS_PER_TERM = 8
const MAX_WEIGHT = 20
const STALE_MS = 30 * 24 * 60 * 60 * 1000
const FLUSH_DEBOUNCE_MS = 800
const MAX_TASK_TERMS = 12
const MIN_BOOST_WEIGHT = 2
const MAX_BOOST = 6
const ACTIVATION_WEIGHT = 2
const RESULT_WEIGHT = 1
// 传输层工具不是能力（PTC 每次调用都是 run_code），学它只会污染别名表。
const IGNORED_TOOLS = new Set(['run_code'])
const STOP_WORDS = new Set([
  '的', '了', '把', '这', '那', '请', '帮', '一下', '然后', '现在', '可以', '需要', '进行', '使用', '怎么', '如何', '什么', '哪些', '一个', '这个', '那个', '我的', '你的', '我们', '你们', '他们', '这里', '那里', '还是', '就是', '但是', '因为', '所以',
  '如果', '以及', '帮我', '麻烦', '能否', '能不能', '可不可以', '什么样', '多少', '一点', '起来', '出来', '东西', '时候', '问题', '看看',
  '我把', '我要', '我想', '给我', '这份', '那份', '这些', '那些', 'the', 'and', 'for', 'with', 'this', 'that', 'please', 'help', 'from', 'into', 'your', 'you', 'want', 'need', 'can', 'could', 'should', 'would', 'about', 'have', 'then', 'just', 'also',
])
// 未加载 = null：只有 runtime 启动 / 显式 load 才读盘，事件路径永不读文件（避免每次调用都 IO）。
let aliases = null
let flushTimer = null
let dirty = false
let extractCache = { text: '', terms: [] }

function learnedAliasesFile() {
  return join(dshHome(), 'plugin-console', 'learned-aliases.json')
}

function emptyAliases() {
  return { version: VERSION, updatedAt: 0, terms: {} }
}

/** 加载/落盘共用：条数与单条权重上限；可选按 30 天未更新衰减（减半，归零即清除）。 */
function trimLearnedAliases(raw, now = Date.now(), { decay = true } = {}) {
  const latestAt = (tools) => Object.values(tools).reduce((latest, value) => Math.max(latest, Number(value?.at) || 0), 0)
  const source = raw?.terms !== null && typeof raw?.terms === 'object' && !Array.isArray(raw.terms) ? raw.terms : {}
  const terms = {}
  for (const [term, tools] of Object.entries(source)) {
    if (typeof term !== 'string' || term === '' || term.length > 24) continue
    if (tools === null || typeof tools !== 'object' || Array.isArray(tools)) continue
    const kept = {}
    for (const [tool, value] of Object.entries(tools)) {
      if (typeof tool !== 'string' || tool === '' || IGNORED_TOOLS.has(tool)) continue
      let n = Math.floor(Number(value?.n) || 0)
      const at = Number(value?.at) || 0
      if (decay && now - at >= STALE_MS) n = Math.floor(n / 2)
      if (n >= 1) kept[tool] = { n: Math.min(MAX_WEIGHT, n), at }
    }
    const names = Object.keys(kept).sort((a, b) => kept[b].n - kept[a].n || kept[b].at - kept[a].at).slice(0, MAX_TOOLS_PER_TERM)
    if (names.length > 0) terms[term] = Object.fromEntries(names.map((name) => [name, kept[name]]))
  }
  const ordered = Object.keys(terms).sort((a, b) => latestAt(terms[b]) - latestAt(terms[a]) || a.localeCompare(b))
  return Object.fromEntries(ordered.slice(0, MAX_TERMS).map((term) => [term, terms[term]]))
}

function loadLearnedAliases(now = Date.now()) {
  const loaded = emptyAliases()
  try {
    const file = learnedAliasesFile()
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      loaded.updatedAt = Number(raw?.updatedAt) || 0
      loaded.terms = trimLearnedAliases(raw, now)
    }
  } catch { /* 坏文件按空表处理：学习是增益，绝不是治理的前置条件 */ }
  aliases = loaded
  dirty = false
  return loaded
}

function scheduleFlush() {
  if (flushTimer !== null) return
  flushTimer = setTimeout(() => { flushTimer = null; flushLearnedAliases() }, FLUSH_DEBOUNCE_MS)
  if (typeof flushTimer?.unref === 'function') flushTimer.unref()
}

/** 同步落盘（tmp + rename 原子写）；失败只记录，不抛。 */
function flushLearnedAliases() {
  if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null }
  if (!dirty || aliases === null) return false
  dirty = false
  try {
    const file = learnedAliasesFile()
    mkdirSync(dirname(file), { recursive: true })
    const record = { version: VERSION, updatedAt: aliases.updatedAt || Date.now(), terms: trimLearnedAliases(aliases, Date.now(), { decay: false }) }
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    writeFileSync(tmp, JSON.stringify(record, null, 2))
    renameSync(tmp, file)
    aliases = record
    return true
  } catch (error) {
    console.error('[tool governance] learned aliases persist failed:', String(error?.message ?? error))
    return false
  }
}
function segmentWords(text) {
  try {
    if (typeof Intl?.Segmenter === 'function') {
      const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
      return [...segmenter.segment(text)].filter((part) => part.isWordLike === true).map((part) => part.segment)
    }
  } catch { /* 旧运行时退回正则切分 */ }
  return text.split(/[^a-z0-9\u4e00-\u9fff]+/iu).filter(Boolean)
}

/** 任务实词：中文 ≥2 字 / 英文 ≥3 字符，去停用词，最多 12 个；绝不存整句。 */
function extractTerms(text) {
  const raw = String(text ?? '').trim()
  if (raw === '') return []
  if (extractCache.text === raw) return extractCache.terms
  const terms = []
  const seen = new Set()
  for (const word of segmentWords(raw)) {
    const term = word.trim().toLowerCase()
    if (term.length === 0) continue
    if (/[\u4e00-\u9fff]/u.test(term) ? term.length < 2 : term.length < 3) continue
    if (/^[0-9]+$/u.test(term) || STOP_WORDS.has(term) || seen.has(term)) continue
    seen.add(term)
    terms.push(term)
    if (terms.length >= MAX_TASK_TERMS) break
  }
  extractCache = { text: raw, terms }
  return terms
}
function bump(term, toolName, weight, now) {
  if (IGNORED_TOOLS.has(toolName)) return 0
  if (aliases === null) aliases = emptyAliases()
  const tools = aliases.terms[term] ?? {}
  const current = tools[toolName] ?? { n: 0, at: now }
  current.n = Math.min(MAX_WEIGHT, (Number(current.n) || 0) + weight)
  current.at = now
  tools[toolName] = current
  aliases.terms[term] = tools
  dirty = true
  return 1
}

/** 成功结果（+1）：关联任务实词与该工具。 */
function learnToolSuccess(taskText, toolName) {
  if (typeof toolName !== 'string' || toolName === '') return 0
  const terms = extractTerms(taskText)
  const now = Date.now()
  let learned = 0
  for (const term of terms) learned += bump(term, toolName, RESULT_WEIGHT, now)
  if (learned <= 0) return 0
  aliases.updatedAt = now
  scheduleFlush()
  return learned
}

/** 治理工具 activate 成功（+2）：任务文本的实词 × 每个被激活的工具名（也接受入参 names / JSON 串）。 */
function learnActivation(taskText, candidate) {
  let value = candidate
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { value = null }
  }
  const tools = (Array.isArray(value) ? value : Array.isArray(value?.names) ? value.names : [])
    .filter((name) => typeof name === 'string' && name !== '').slice(0, 20)
  const terms = extractTerms(taskText)
  const now = Date.now()
  let learned = 0
  for (const term of terms) for (const tool of tools) learned += bump(term, tool, ACTIVATION_WEIGHT, now)
  if (learned <= 0) return 0
  aliases.updatedAt = now
  scheduleFlush()
  return learned
}

/** 任务 token 命中已学词条时给该工具加分：n<2 不给分，上限 6（只加不乘，不改变原排序语义）。 */
function learnedBoost(taskTokens, toolName) {
  if (aliases === null || typeof toolName !== 'string' || toolName === '' || !Array.isArray(taskTokens) || taskTokens.length === 0) return 0
  const haystack = taskTokens.join('\n').toLowerCase()
  let total = 0
  for (const [term, tools] of Object.entries(aliases.terms)) {
    if (!haystack.includes(term)) continue
    const weight = Number(tools?.[toolName]?.n) || 0
    if (weight >= MIN_BOOST_WEIGHT) total += weight
  }
  return Math.min(MAX_BOOST, total)
}
const learnedTermCount = () => (aliases === null ? 0 : Object.keys(aliases.terms).length)

export {
  extractTerms, flushLearnedAliases, learnedAliasesFile, learnedBoost, learnedTermCount,
  learnActivation, learnToolSuccess, loadLearnedAliases, trimLearnedAliases,
}
