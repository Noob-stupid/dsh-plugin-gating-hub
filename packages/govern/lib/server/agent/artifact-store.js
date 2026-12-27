// 跨会话非敏感 artifact 快照：只读引用、非破坏性读取；与 15 分钟单次预约 handoff 完全独立。
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { dshHome } from '../infra/paths.js'

const TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_ITEM_BYTES = 256 * 1024
const MAX_TOTAL_BYTES = 2 * 1024 * 1024
const MAX_PER_PUBLISH = 30
const MAX_FILES = 500
const FILE_NAME_RE = /^[a-f0-9-]{36}\.json$/u
const ID_RE = /^[a-f0-9-]{16,64}$/iu
const PART_RE = /^[A-Za-z0-9_.:-]{1,120}$/u

function dirOf(home) { return join(home ?? dshHome(), 'plugin-console', 'artifacts') }
const sha256Of = (text) => createHash('sha256').update(text).digest('hex')
const metaOf = (row) => ({
  id: row.id, from: row.from, composite: row.composite, step: row.step, field: row.field,
  bytes: row.bytes, sha256: row.sha256, createdAt: row.createdAt, expiresAt: row.expiresAt,
})

function removeQuiet(file) { try { unlinkSync(file) } catch {} }

function cleanup(dir, now = Date.now()) {
  let names = []
  try { names = readdirSync(dir).filter((name) => FILE_NAME_RE.test(name)) } catch { return }
  const kept = []
  for (const name of names) {
    const file = join(dir, name)
    try {
      const stat = statSync(file)
      if (!stat.isFile() || now - stat.mtimeMs > TTL_MS) removeQuiet(file)
      else kept.push({ file, mtime: stat.mtimeMs })
    } catch {}
  }
  if (kept.length > MAX_FILES) {
    kept.sort((a, b) => a.mtime - b.mtime)
    for (const item of kept.slice(0, kept.length - MAX_FILES)) removeQuiet(item.file)
  }
}

export function collectPublishableFields(definition, values) {
  const fields = []
  for (const step of Array.isArray(definition?.steps) ? definition.steps : []) {
    if (step === null || typeof step !== 'object' || step.id === undefined) continue
    for (const [field, source] of Object.entries(step.produces ?? {})) {
      if (!['text', 'json', 'value'].includes(source)) continue
      const bag = values?.[step.id]
      if (bag === null || typeof bag !== 'object' || !Object.hasOwn(bag, field)) continue
      const value = bag[field]
      if (value === undefined || value?.sensitive === true) continue
      fields.push({ step: String(step.id), field, value })
    }
  }
  return fields
}

export function publishArtifacts({ home, from, composite, fields } = {}) {
  if (!Array.isArray(fields) || fields.length === 0) return { published: 0, skipped: 0 }
  const dir = dirOf(home)
  const now = Date.now()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try { chmodSync(dir, 0o700) } catch {}
  cleanup(dir, now)
  let published = 0
  let skipped = Math.max(0, fields.length - MAX_PER_PUBLISH)
  let totalBytes = 0
  for (const item of fields.slice(0, MAX_PER_PUBLISH)) {
    try {
      const step = item?.step
      const field = item?.field
      const value = item?.value
      if (typeof step !== 'string' || !PART_RE.test(step) || typeof field !== 'string' || !PART_RE.test(field)
        || value === undefined || value?.sensitive === true) { skipped += 1; continue }
      const serialized = JSON.stringify(value)
      if (serialized === undefined) { skipped += 1; continue }
      const sizeText = typeof value === 'string' ? value : serialized
      const bytes = Buffer.byteLength(sizeText, 'utf8')
      if (bytes > MAX_ITEM_BYTES || totalBytes + bytes > MAX_TOTAL_BYTES) { skipped += 1; continue }
      const id = randomUUID()
      const row = {
        id, from: String(from ?? '').slice(0, 200), composite: String(composite ?? '').slice(0, 200),
        step, field, bytes, sha256: sha256Of(serialized), createdAt: now, expiresAt: now + TTL_MS, value,
      }
      writeFileSync(join(dir, id + '.json'), JSON.stringify(row), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
      totalBytes += bytes
      published += 1
    } catch { skipped += 1 }
  }
  if (published > 0) cleanup(dir, now)
  return { published, skipped }
}

export function listArtifacts({ home, limit = 50 } = {}) {
  const dir = dirOf(home)
  const now = Date.now()
  cleanup(dir, now)
  let names = []
  try { names = readdirSync(dir).filter((name) => FILE_NAME_RE.test(name)) } catch { return [] }
  const rows = []
  for (const name of names) {
    try {
      const file = join(dir, name)
      if (!lstatSync(file).isFile()) continue
      const raw = readFileSync(file, 'utf8')
      if (Buffer.byteLength(raw) > MAX_ITEM_BYTES * 2) continue
      const row = JSON.parse(raw)
      if (row && ID_RE.test(row.id ?? '') && Number.isFinite(row.expiresAt)) {
        if (row.expiresAt <= now) { removeQuiet(file); continue }
        rows.push({ ...metaOf(row), _sortAt: row.createdAt })
      }
    } catch {}
  }
  rows.sort((a, b) => b._sortAt - a._sortAt || String(b.id).localeCompare(String(a.id)))
  const count = Number.isFinite(Number(limit)) ? Math.max(0, Math.min(500, Math.floor(Number(limit)))) : 50
  return rows.slice(0, count).map(({ _sortAt, ...meta }) => meta)
}

export function readArtifact({ home, id } = {}) {
  if (typeof id !== 'string' || !ID_RE.test(id) || id.includes('..')) return { ok: false, error: 'Invalid artifact id' }
  const dir = dirOf(home)
  const file = resolve(dir, id + '.json')
  if (!file.startsWith(resolve(dir) + sep)) return { ok: false, error: 'Invalid artifact id' }
  if (!existsSync(file)) return { ok: false, error: 'Artifact not found' }
  try {
    if (!lstatSync(file).isFile()) return { ok: false, error: 'Artifact not found' }
    const raw = readFileSync(file, 'utf8')
    if (Buffer.byteLength(raw) > MAX_ITEM_BYTES * 2) return { ok: false, error: 'Artifact file too large' }
    const row = JSON.parse(raw)
    if (row?.id !== id) return { ok: false, error: 'Artifact id mismatch' }
    if (!Number.isFinite(row.expiresAt) || row.expiresAt <= Date.now()) { removeQuiet(file); return { ok: false, error: 'Artifact expired' } }
    const serialized = JSON.stringify(row.value)
    if (serialized === undefined || sha256Of(serialized) !== row.sha256) return { ok: false, error: 'Artifact integrity check failed' }
    return { ok: true, item: { ...metaOf(row), value: row.value } }
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) }
  }
}
