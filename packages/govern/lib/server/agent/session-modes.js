/**
 * [INPUT]: 宿主 DSH_HOME + 当前框架版本 + Agent id。
 * [OUTPUT]: 按会话持久化的治理模式（full / compat）。
 * [POS]: 插件重载不再把所有打开着的会话误判成 compat；只有框架换代才整体回落。
 * [PROTOCOL]: Update this header on change.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dshHome } from '../infra/paths.js'

const MAX_SESSIONS = 500

function modesPath() {
  return join(dshHome(), 'plugin-console', 'session-modes.json')
}

function readSessionModes() {
  try {
    const file = modesPath()
    if (!existsSync(file)) return { version: 1, framework: null, sessions: {} }
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const sessions = {}
    for (const [id, value] of Object.entries(raw?.sessions ?? {})) {
      if (typeof id !== 'string' || id === '') continue
      if (value?.mode === 'full' || value?.mode === 'compat') sessions[id] = { mode: value.mode, at: Number(value.at) || Date.now() }
    }
    return { version: 1, framework: typeof raw?.framework === 'string' ? raw.framework : null, sessions }
  } catch {
    return { version: 1, framework: null, sessions: {} }
  }
}

function writeSessionModes(record) {
  try {
    const file = modesPath()
    mkdirSync(dirname(file), { recursive: true })
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now()
    writeFileSync(tmp, JSON.stringify(record, null, 2))
    renameSync(tmp, file)
  } catch {}
}

/** 框架没变时沿用上次的 full/compat；框架换代（或首次记录）时旧会话一律 compat。 */
function rememberedLegacy(record, framework, sessionId) {
  if (framework === null || record.framework !== framework) return true
  return record.sessions[sessionId]?.mode !== 'full'
}

const volatileModes = new Map()

function volatileKey(framework, sessionId) {
  return String(framework ?? '') + '\u0000' + sessionId
}

function rememberSessionMode(framework, sessionId, legacy, { persist = true } = {}) {
  if (typeof sessionId !== 'string' || sessionId === '') return
  volatileModes.set(volatileKey(framework, sessionId), { legacy: legacy === true, at: Date.now() })
  if (volatileModes.size > MAX_SESSIONS) {
    const oldest = [...volatileModes.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, volatileModes.size - MAX_SESSIONS)
    for (const [key] of oldest) volatileModes.delete(key)
  }
  if (!persist) return
  const record = readSessionModes()
  if (framework !== null && record.framework !== framework) {
    record.framework = framework
    record.sessions = {}
  }
  record.sessions[sessionId] = { mode: legacy ? 'compat' : 'full', at: Date.now() }
  const ids = Object.keys(record.sessions)
  if (ids.length > MAX_SESSIONS) {
    ids.sort((a, b) => (record.sessions[a].at || 0) - (record.sessions[b].at || 0))
    for (const id of ids.slice(0, ids.length - MAX_SESSIONS)) delete record.sessions[id]
  }
  writeSessionModes(record)
}

function rememberedSessionMode(framework, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return null
  const hit = volatileModes.get(volatileKey(framework, sessionId))
  if (hit !== undefined) return hit.legacy
  const record = readSessionModes()
  if (record.sessions[sessionId] === undefined) return null
  return rememberedLegacy(record, framework, sessionId)
}

export function parentSessionIdOf(agent) {
  const header = agent?.session?.header
  const value = header?.parentSession ?? header?.parentSessionId ?? agent?.parentSessionId
  return typeof value === 'string' && value !== '' ? value : null
}

export function isChildAgent(agent) {
  const header = agent?.session?.header
  return parentSessionIdOf(agent) !== null || header?.origin === 'subagent' || Number(header?.delegationDepth) > 0
}

/** 子 Agent 继承父会话当前 legacy 或记忆中的模式且不写盘；根会话照常持久化。 */
function resolveAttachPolicy(runtime, agent, options = {}) {
  let roots = null
  try { const list = runtime?.agents?.roots?.(); if (Array.isArray(list)) roots = list } catch {}
  const inRoots = roots === null || roots.some((item) => item === agent || item?.id === agent?.id)
  const parentId = parentSessionIdOf(agent) ?? (typeof options.parentSessionId === 'string' ? options.parentSessionId : null)
  const isChild = isChildAgent(agent) || parentId !== null || options.child === true
  const persist = typeof options.persistMode === 'boolean' ? options.persistMode : (!isChild && inRoots)
  const framework = runtime?.frameworkVersion ?? null
  if (!isChild) return { isChild, persist, legacy: options.legacy === true }
  if (parentId !== null) {
    const liveParent = runtime?.agentStates?.get?.(parentId)
    if (typeof liveParent?.legacy === 'boolean') return { isChild, persist: false, legacy: liveParent.legacy }
    const rememberedParent = rememberedSessionMode(framework, parentId)
    if (rememberedParent !== null) return { isChild, persist: false, legacy: rememberedParent }
  }
  if (typeof options.legacy === 'boolean') return { isChild, persist: false, legacy: options.legacy }
  return { isChild, persist: false, legacy: rememberedSessionMode(framework, agent?.id) ?? true }
}

export { readSessionModes, rememberSessionMode, rememberedLegacy, rememberedSessionMode, resolveAttachPolicy, writeSessionModes }
