import { readdirSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** 备份目录后缀（与 <pkgDir> 同父目录；pnpm 也可能把它挪进 .ignored）。 */
const PRE_UPDATE_SUFFIX = '.pre-update-'
/** 备份最多留几份（跨正式位与 pnpm .ignored 两个落点一起算）。 */
const KEEP_BACKUPS = 1

/**
 * 备份可能出现的目录（同一份包的两代落点）：
 *   1. 正式目录旁：`node_modules/@scope/`（scoped）或 `node_modules/`；
 *   2. pnpm 的 `.ignored` 隔离区：`node_modules/.ignored/@scope/` 或 `node_modules/.ignored/`。
 * 顺序固定（正式位优先），不检查存在性；读不到的目录由调用方 catch 跳过。
 */
function selfBackupRoots(pkgDir) {
  const dir = String(pkgDir ?? '')
  if (dir === '') return []
  const parent = dirname(dir)
  const roots = [parent]
  const nodeModules = basename(parent).startsWith('@') ? dirname(parent) : parent
  if (basename(nodeModules) === 'node_modules') {
    const ignored = join(nodeModules, '.ignored')
    roots.push(basename(parent).startsWith('@') ? join(ignored, basename(parent)) : ignored)
  }
  return [...new Set(roots)]
}

/** 备份只留最近 `keep` 份（名字里是等宽时间戳 ⇒ 字典序即时间序）。删不掉只记 note、绝不抛。 */
function pruneSelfBackups(pkgDir, { keep = KEEP_BACKUPS, deps = {} } = {}) {
  const out = { removed: [], kept: [], note: null }
  const dir = String(pkgDir ?? '')
  if (dir === '') return out
  const prefix = `${basename(dir)}${PRE_UPDATE_SUFFIX}`
  const readdir = typeof deps.readdir === 'function' ? deps.readdir : readdirSync
  const keepCount = Number.isFinite(keep) && keep >= 0 ? Math.floor(keep) : KEEP_BACKUPS
  // 两代落点合并排序：pnpm 把旧备份挪进 .ignored 后，正式位只剩最新一份；
  // 只扫正式位会让 KEEP_BACKUPS 永远“看起来生效”，旧备份却永久占盘。
  const found = []
  for (const root of selfBackupRoots(dir)) {
    let names = []
    try { names = readdir(root).filter((n) => typeof n === 'string' && n.startsWith(prefix)) } catch { continue }
    for (const name of names) found.push({ name, root })
  }
  found.sort((a, b) => a.name.localeCompare(b.name) || a.root.localeCompare(b.root))
  const kept = found.slice(Math.max(0, found.length - keepCount))
  for (const entry of found.slice(0, Math.max(0, found.length - keepCount))) {
    try {
      rmSync(join(entry.root, entry.name), { recursive: true, force: true })
      out.removed.push(entry.name)
    } catch (error) {
      out.note = `旧备份没删掉（${entry.name}）：${error instanceof Error ? error.message : String(error)}`
    }
  }
  out.kept = kept.map((entry) => entry.name)
  return out
}

export { KEEP_BACKUPS, PRE_UPDATE_SUFFIX, pruneSelfBackups, selfBackupRoots }
