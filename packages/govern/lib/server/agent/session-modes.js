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

function rememberSessionMode(framework, sessionId, legacy) {
  if (typeof sessionId !== 'string' || sessionId === '') return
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

export { readSessionModes, rememberSessionMode, rememberedLegacy, writeSessionModes }
