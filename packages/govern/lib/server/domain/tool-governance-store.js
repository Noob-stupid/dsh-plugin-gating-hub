import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dshHome } from '../infra/paths.js'
import { normalizeImportManifest, normalizeToolNames } from './group-manifest.js'

const CONFIG_FILE = 'tool-governance.json'
const AUDIT_FILE = 'tool-governance-audit.jsonl'
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const CAPABILITY_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/
const ARTIFACT_SOURCES = new Set(['value', 'content', 'text', 'json', 'result'])
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const INVALID_JSON = Symbol('invalid-json')
const MAX_STEP_ARGS_BYTES = 32_768
const MAX_COMPOSITE_BYTES = 65_536
// 数值字段只接受真正的有限 number：显式 null / 字符串 / 布尔都不再被 Number() 静默钳到最小值。
const finiteNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const DEFAULT_CONFIG = {
  version: 1,
  enabled: true,
  minCatalogTools: 10,
  maxActiveTools: 12,
  protectedTools: ['read', 'write', 'edit', 'str_replace_editor', 'glob', 'grep', 'bash', 'pwsh', 'web_search', 'web_fetch'],
  baselineTools: ['bash', 'pwsh', 'str_replace_editor', 'glob', 'grep', 'read', 'write', 'edit'],
  pinnedTools: [],
  hiddenTools: [],
  descriptionOverrides: {},
  composites: [],
  capabilityGroups: [],
  sharedTools: [],
  maxSharedTools: 8,
  sharedDecayDays: 14,
  capabilitySemantics: {
    enabled: true,
    autoGroup: true,
    smartSelection: true,
    stickySelection: true,
    planningMode: 'auto-safe',
    followHostPermission: true,
    maxReplans: 3,
    rolloutPercent: 100,
    autoRollback: false,
    minConfidence: 0.65,
    maxGroupTools: 6,
  },
  optimizeDescriptions: true,
  // 本地语义桥：预留给本地小模型订阅选择事件/实时解释。默认关闭，避免无意开端口。
  semanticBridge: {
    enabled: false,
    port: 17890,
    token: '',
  },
  modelNaming: {
    enabled: false,
    shareDescriptions: false,
  },
}

function stateDir(home = undefined) {
  return join(home ?? dshHome(), 'plugin-console')
}

function configPath(home = undefined) {
  return join(stateDir(home), CONFIG_FILE)
}

function eventsFile(home = undefined) {
  return join(stateDir(home), 'tool-governance-events.jsonl')
}

function normalizeNames(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (name === '' || !NAME_PATTERN.test(name) || seen.has(name)) continue
    seen.add(name)
    out.push(name)
    if (out.length >= 200) break
  }
  return out
}

function normalizeOverrides(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  const out = {}
  for (const [name, description] of Object.entries(value).slice(0, 200)) {
    if (!NAME_PATTERN.test(name) || UNSAFE_KEYS.has(name) || typeof description !== 'string') continue
    const text = description.replace(/\s+/gu, ' ').trim().slice(0, 2000)
    if (text !== '') out[name] = text
  }
  return out
}

function safeJsonValue(value, depth = 0) {
  if (depth > 8) return INVALID_JSON
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : INVALID_JSON
  if (Array.isArray(value)) {
    if (value.length > 100) return INVALID_JSON
    const out = []
    for (const item of value) {
      const cloned = safeJsonValue(item, depth + 1)
      if (cloned === INVALID_JSON) return INVALID_JSON
      out.push(cloned)
    }
    return out
  }
  if (typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      if (UNSAFE_KEYS.has(key)) return INVALID_JSON
      const cloned = safeJsonValue(item, depth + 1)
      if (cloned === INVALID_JSON) return INVALID_JSON
      out[key] = cloned
    }
    return out
  }
  return INVALID_JSON
}

function collectDagReferences(value, out = []) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\$\{steps\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\}/gu)) out.push([match[1], match[2]])
    return out
  }
  if (Array.isArray(value)) {
    for (const item of value) collectDagReferences(item, out)
    return out
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) collectDagReferences(item, out)
  }
  return out
}

const INPUT_TYPES = new Set(['string', 'integer', 'number', 'boolean', 'object', 'array'])

function normalizeInputSchema(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  if (!INPUT_TYPES.has(value.type)) return null
  return {
    type: value.type,
    description: typeof value.description === 'string' ? value.description.slice(0, 500) : '',
    required: value.required === true,
  }
}

function dagStepsAreValid(steps) {
  const ids = new Set()
  for (const step of steps) {
    if (ids.has(step.id)) return false
    ids.add(step.id)
  }
  const byId = new Map(steps.map((step) => [step.id, step]))
  for (const step of steps) {
    if (step.requires.some((dependency) => !ids.has(dependency))) return false
    for (const [producerId, artifactName] of collectDagReferences(step.args)) {
      const producer = byId.get(producerId)
      if (producer === undefined || !step.requires.includes(producerId) || !Object.hasOwn(producer.produces, artifactName)) return false
    }
  }
  const visiting = new Set()
  const visited = new Set()
  const visit = (id) => {
    if (visiting.has(id)) return false
    if (visited.has(id)) return true
    visiting.add(id)
    const step = steps.find((item) => item.id === id)
    for (const dependency of step.requires) {
      if (!visit(dependency)) return false
    }
    visiting.delete(id)
    visited.add(id)
    return true
  }
  return [...ids].every(visit)
}

function normalizeComposite(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  if (!NAME_PATTERN.test(name) || !name.startsWith('plugin_console_')) return null
  if (value.mode !== undefined && value.mode !== 'sequence' && value.mode !== 'dag') return null
  const mode = value.mode ?? 'sequence'
  if (mode === 'sequence' && Array.isArray(value.steps) && value.steps.some((step) => step !== null && typeof step === 'object'
    && ['id', 'requires', 'produces', 'capability', 'timeoutMs', 'retries', 'retrySafe'].some((key) => Object.hasOwn(step, key)))) return null
  const maxParallelValue = finiteNumber(value.maxParallel)
  const maxParallel = Number.isInteger(maxParallelValue) ? Math.min(8, Math.max(1, maxParallelValue)) : 4
  const inputs = {}
  if (value.inputs !== null && typeof value.inputs === 'object' && !Array.isArray(value.inputs)) {
    for (const [key, schema] of Object.entries(value.inputs).slice(0, 20)) {
      if (!NAME_PATTERN.test(key) || UNSAFE_KEYS.has(key)) continue
      const normalized = normalizeInputSchema(schema)
      if (normalized !== null) inputs[key] = normalized
    }
  }
  const steps = []
  if (mode === 'dag') {
    if (!Array.isArray(value.steps) || value.steps.length === 0 || value.steps.length > 20) return null
    for (const step of value.steps) {
      if (step === null || typeof step !== 'object' || Array.isArray(step)) return null
      const tool = typeof step.tool === 'string' ? step.tool.trim() : ''
      const id = typeof step.id === 'string' ? step.id.trim() : ''
      if (!NAME_PATTERN.test(tool) || !NAME_PATTERN.test(id)) return null
      if (step.capability !== undefined && (typeof step.capability !== 'string' || !CAPABILITY_PATTERN.test(step.capability.trim()))) return null
      const args = safeJsonValue(step.args === undefined ? {} : step.args)
      if (args === INVALID_JSON || Buffer.byteLength(JSON.stringify(args), 'utf8') > MAX_STEP_ARGS_BYTES) return null
      if (step.requires !== undefined && !Array.isArray(step.requires)) return null
      const requires = step.requires ?? []
      if (requires.length > 20 || requires.some((dependency) => typeof dependency !== 'string' || !NAME_PATTERN.test(dependency)) || new Set(requires).size !== requires.length) return null
      if (step.produces !== undefined && (step.produces === null || typeof step.produces !== 'object' || Array.isArray(step.produces))) return null
      const produceEntries = Object.entries(step.produces ?? {})
      if (produceEntries.length > 10) return null
      const produces = {}
      for (const [artifactName, source] of produceEntries) {
        if (!NAME_PATTERN.test(artifactName) || UNSAFE_KEYS.has(artifactName) || !ARTIFACT_SOURCES.has(source)) return null
        produces[artifactName] = source
      }
      const timeoutMs = step.timeoutMs === undefined ? 0 : step.timeoutMs
      const retries = step.retries === undefined ? 0 : step.retries
      if (!Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 300_000) return null
      if (!Number.isInteger(retries) || retries < 0 || retries > 3) return null
      if (step.retrySafe !== undefined && typeof step.retrySafe !== 'boolean') return null
      const retrySafe = step.retrySafe === true
      if (retries > 0 && !retrySafe) return null
      steps.push({
        id,
        ...(step.capability === undefined ? {} : { capability: step.capability.trim() }),
        tool,
        args,
        requires: [...requires],
        produces,
        timeoutMs,
        retries,
        retrySafe,
      })
    }
  } else if (Array.isArray(value.steps)) {
    for (const step of value.steps.slice(0, 20)) {
      if (step === null || typeof step !== 'object' || Array.isArray(step)) continue
      const tool = typeof step.tool === 'string' ? step.tool.trim() : ''
      if (!NAME_PATTERN.test(tool)) continue
      const args = safeJsonValue(step.args === undefined ? {} : step.args)
      if (args === INVALID_JSON || Buffer.byteLength(JSON.stringify(args), 'utf8') > MAX_STEP_ARGS_BYTES) continue
      steps.push({ tool, args, parallel: step.parallel === true })
    }
  }
  if (steps.length === 0 || (mode === 'dag' && !dagStepsAreValid(steps))) return null
  const composite = {
    name,
    description: typeof value.description === 'string' ? value.description.replace(/\s+/gu, ' ').trim().slice(0, 1000) : name,
    inputs,
    steps,
    requiresConfirmation: value.requiresConfirmation !== false,
    mode,
    maxParallel,
  }
  return Buffer.byteLength(JSON.stringify(composite), 'utf8') <= MAX_COMPOSITE_BYTES ? composite : null
}

function normalizeComposites(value) {
  if (!Array.isArray(value)) return []
  const out = []
  const seen = new Set()
  for (const item of value.slice(0, 50)) {
    const composite = normalizeComposite(item)
    if (composite === null || seen.has(composite.name)) continue
    seen.add(composite.name)
    out.push(composite)
  }
  const byName = new Map(out.map((item) => [item.name, item]))
  const cyclic = new Set()
  const visit = (name, stack) => {
    if (cyclic.has(name)) return
    const at = stack.indexOf(name)
    if (at >= 0) {
      for (const item of stack.slice(at)) cyclic.add(item)
      return
    }
    const composite = byName.get(name)
    if (composite === undefined) return
    for (const step of composite.steps) {
      if (byName.has(step.tool)) visit(step.tool, [...stack, name])
    }
  }
  for (const name of byName.keys()) visit(name, [])
  return out.filter((item) => !cyclic.has(item.name))
}

function normalizeCapabilitySemantics(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const minConfidence = finiteNumber(source.minConfidence)
  const maxGroupTools = finiteNumber(source.maxGroupTools)
  const rolloutPercent = finiteNumber(source.rolloutPercent)
  const maxReplans = finiteNumber(source.maxReplans)
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_CONFIG.capabilitySemantics.enabled,
    autoGroup: typeof source.autoGroup === 'boolean' ? source.autoGroup : DEFAULT_CONFIG.capabilitySemantics.autoGroup,
    smartSelection: typeof source.smartSelection === 'boolean' ? source.smartSelection : DEFAULT_CONFIG.capabilitySemantics.smartSelection,
    stickySelection: typeof source.stickySelection === 'boolean' ? source.stickySelection : DEFAULT_CONFIG.capabilitySemantics.stickySelection,
    planningMode: ['suggest', 'auto-read', 'auto-safe'].includes(source.planningMode) ? source.planningMode : DEFAULT_CONFIG.capabilitySemantics.planningMode,
    followHostPermission: typeof source.followHostPermission === 'boolean' ? source.followHostPermission : DEFAULT_CONFIG.capabilitySemantics.followHostPermission,
    maxReplans: Number.isInteger(maxReplans) ? Math.min(10, Math.max(0, maxReplans)) : DEFAULT_CONFIG.capabilitySemantics.maxReplans,
    rolloutPercent: rolloutPercent !== null ? Math.min(100, Math.max(0, Math.round(rolloutPercent))) : DEFAULT_CONFIG.capabilitySemantics.rolloutPercent,
    autoRollback: typeof source.autoRollback === 'boolean' ? source.autoRollback : DEFAULT_CONFIG.capabilitySemantics.autoRollback,
    minConfidence: minConfidence !== null ? Math.min(0.95, Math.max(0.4, minConfidence)) : DEFAULT_CONFIG.capabilitySemantics.minConfidence,
    maxGroupTools: Number.isInteger(maxGroupTools) ? Math.min(12, Math.max(2, maxGroupTools)) : DEFAULT_CONFIG.capabilitySemantics.maxGroupTools,
  }
}

// 用户自定义协作组：id + label + members（成员名必须是现存工具名，运行时再过滤一次）。
function normalizeCapabilityGroups(value) {
  if (!Array.isArray(value)) return []
  const out = []
  const seen = new Set()
  for (const item of value) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
    const id = typeof item.id === 'string' ? item.id.trim().slice(0, 80) : ''
    if (id === '' || !CAPABILITY_PATTERN.test(id) || seen.has(id)) continue
    const members = normalizeToolNames(item.members, 50)
    if (members.length === 0) continue
    seen.add(id)
    const group = { id, label: typeof item.label === 'string' && item.label.trim() !== '' ? item.label.trim().slice(0, 60) : id, members }
    // 导入组的完整原始清单（含当时缺失的成员与包声明），供装包后补齐；旧数据没有该字段时照常工作。
    if (item.importManifest !== null && typeof item.importManifest === 'object' && !Array.isArray(item.importManifest)) {
      const manifest = normalizeImportManifest(item.importManifest, members)
      if (manifest.sourceMembers.length > 0) group.importManifest = manifest
    }
    // 来源只用于面板展示「这个组是哪来的」，不参与任何匹配判据。
    if (item.origin === 'proposal' || item.origin === 'import') group.origin = item.origin
    if (item.origin === 'proposal' && Number.isSafeInteger(item.adoptedAt) && item.adoptedAt > 0) group.adoptedAt = item.adoptedAt
    if (typeof item.evidence === 'string' && item.evidence.trim() !== '') group.evidence = item.evidence.trim().slice(0, 120)
    out.push(group)
    if (out.length >= 50) break
  }
  return out
}

function normalizeMaxShared(value) {
  const n = finiteNumber(value)
  if (n === null) return DEFAULT_CONFIG.maxSharedTools
  return Math.min(32, Math.max(0, Math.floor(n)))
}

function normalizeDecayDays(value) {
  const n = finiteNumber(value)
  if (n === null) return DEFAULT_CONFIG.sharedDecayDays
  return Math.min(365, Math.max(1, Math.floor(n)))
}

function normalizeSemanticBridge(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const port = finiteNumber(source.port)
  return {
    enabled: source.enabled === true,
    port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 17890,
    token: typeof source.token === 'string' ? source.token.slice(0, 200) : '',
  }
}

function normalizeModelNaming(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    enabled: source.enabled === true,
    shareDescriptions: source.shareDescriptions === true,
  }
}

function normalizeConfig(raw) {
  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const maxActiveTools = finiteNumber(source.maxActiveTools)
  const minCatalogTools = finiteNumber(source.minCatalogTools)
  return {
    version: 1,
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_CONFIG.enabled,
    minCatalogTools: Number.isInteger(minCatalogTools) ? Math.min(1000, Math.max(4, minCatalogTools)) : DEFAULT_CONFIG.minCatalogTools,
    maxActiveTools: Number.isInteger(maxActiveTools) ? Math.min(100, Math.max(4, maxActiveTools)) : DEFAULT_CONFIG.maxActiveTools,
    protectedTools: normalizeNames(source.protectedTools === undefined ? DEFAULT_CONFIG.protectedTools : source.protectedTools),
    baselineTools: normalizeNames(source.baselineTools === undefined ? DEFAULT_CONFIG.baselineTools : source.baselineTools),
    pinnedTools: normalizeNames(source.pinnedTools),
    hiddenTools: normalizeNames(source.hiddenTools),
    descriptionOverrides: normalizeOverrides(source.descriptionOverrides),
    composites: normalizeComposites(source.composites),
  capabilityGroups: normalizeCapabilityGroups(source.capabilityGroups),
  sharedTools: normalizeNames(source.sharedTools),
  maxSharedTools: normalizeMaxShared(source.maxSharedTools),
  sharedDecayDays: normalizeDecayDays(source.sharedDecayDays),
    capabilitySemantics: normalizeCapabilitySemantics(source.capabilitySemantics),
    optimizeDescriptions: typeof source.optimizeDescriptions === 'boolean' ? source.optimizeDescriptions : DEFAULT_CONFIG.optimizeDescriptions,
    semanticBridge: normalizeSemanticBridge(source.semanticBridge),
    modelNaming: normalizeModelNaming(source.modelNaming),
  }
}

function readToolGovernanceConfig({ home = undefined } = {}) {
  const file = configPath(home)
  try {
    if (!existsSync(file)) return { config: { ...DEFAULT_CONFIG }, file, exists: false, error: null }
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      const kind = raw === null ? 'null' : Array.isArray(raw) ? '数组' : typeof raw
      return { config: { ...DEFAULT_CONFIG }, file, exists: true, error: '工具治理配置顶层必须是 JSON 对象（收到 ' + kind + '），原文件未被改动' }
    }
    return { config: normalizeConfig(raw), file, exists: true, error: null }
  } catch (error) {
    return { config: { ...DEFAULT_CONFIG }, file, exists: true, error: String(error?.message ?? error) }
  }
}

function writeToolGovernanceConfig(patch = {}, { home = undefined } = {}) {
  const current = readToolGovernanceConfig({ home })
  const file = configPath(home)
  // 坏配置绝不静默用默认值覆盖：直接拒绝写盘，原文件与磁盘状态保持原样。
  if (current.error !== null && current.error !== undefined) {
    return {
      ok: false,
      config: current.config,
      file,
      warnings: [],
      error: '已拒绝写入工具治理配置：当前配置文件损坏或无法解析（' + current.error + '）。原文件保持不变，请先修复或移走该文件。',
    }
  }
  const source = patch !== null && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}
  const merged = { ...current.config }
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && !UNSAFE_KEYS.has(key)) merged[key] = value
  }
  // capabilitySemantics / semanticBridge / modelNaming 只做局部 patch 时深合并；非对象 patch 明确拒绝，绝不静默重置为默认值。
  for (const key of ['capabilitySemantics', 'semanticBridge', 'modelNaming']) {
    if (!Object.hasOwn(source, key) || source[key] === undefined) continue
    const value = source[key]
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      const kind = value === null ? 'null' : Array.isArray(value) ? '数组' : typeof value
      return {
        ok: false,
        config: current.config,
        file,
        warnings: [],
        error: '已拒绝写入工具治理配置：' + key + ' 必须是对象（收到 ' + kind + '）。原文件未改动。',
      }
    }
    const nested = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined))
    merged[key] = { ...current.config[key], ...nested }
  }
  const next = normalizeConfig(merged)
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    renameSync(tmp, file)
    const warnings = []
    if (patch?.maxActiveTools !== undefined && Number(patch.maxActiveTools) !== next.maxActiveTools) {
      warnings.push(`maxActiveTools was normalized to ${next.maxActiveTools}.`)
    }
    for (const key of ['baselineTools', 'pinnedTools', 'hiddenTools']) {
      if (Array.isArray(patch?.[key]) && next[key].length !== patch[key].length) warnings.push(`Some ${key} entries were invalid or duplicated and were ignored.`)
    }
    if (Array.isArray(patch?.composites) && next.composites.length !== patch.composites.length) {
      warnings.push('Some composite definitions were invalid, duplicated, cyclic, or had an invalid DAG and were ignored.')
    }
    if (patch?.descriptionOverrides !== null && typeof patch?.descriptionOverrides === 'object' && !Array.isArray(patch.descriptionOverrides)) {
      const requested = Object.keys(patch.descriptionOverrides).length
      if (Object.keys(next.descriptionOverrides).length !== requested) warnings.push('Some description overrides were invalid and were ignored.')
    }
    return { ok: true, config: next, file, warnings, error: null }
  } catch (error) {
    try { if (existsSync(tmp)) renameSync(tmp, `${file}.failed-${Date.now()}`) } catch {}
    return { ok: false, config: current.config, file, error: String(error?.message ?? error) }
  }
}

function appendToolGovernanceAudit(entry, { home = undefined } = {}) {
  const file = join(stateDir(home), AUDIT_FILE)
  try {
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

export { DEFAULT_CONFIG, appendToolGovernanceAudit, eventsFile, readToolGovernanceConfig, writeToolGovernanceConfig }