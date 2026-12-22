// 核心行版本对齐（只读预览，2026-12-02 beta）
//
// 目的：框架升级后，profile 里的官方核心行（@deepseek-ai/* 依赖 / cordis 插入行 / 被版本闸禁用的核心行）
// 可能还指向旧版本。这里只做**只读 diff**：
//   当前版本（profile 依赖或本地包） vs 目标版本（当前框架安装目录里同名包的版本）。
//
// 明确边界：本版不写任何文件、不安装、不启用行。写入与回滚要等真机实测后单独开放。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { resolveFrameworkRootNodeModules } from './framework.js'

const CORE_PREFIX = '@deepseek-ai/'
const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }

function frameworkVersions(dshDir) {
  const root = resolveFrameworkRootNodeModules(dshDir)
  if (root === null) return { root: null, versions: new Map() }
  const scope = join(root, CORE_PREFIX)
  const versions = new Map()
  try {
    for (const entry of readdirSync(scope, { withFileTypes: true })) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      const pkg = readJson(join(scope, entry.name, 'package.json'))
      if (pkg !== null && typeof pkg.name === 'string' && typeof pkg.version === 'string') versions.set(pkg.name, pkg.version)
    }
  } catch {}
  return { root, versions }
}

function localVersion(spec, profileDir, name) {
  const installed = readJson(join(profileDir, 'node_modules', name, 'package.json'))
  if (installed?.name === name && typeof installed.version === 'string') return installed.version
  if (typeof spec !== 'string') return null
  if (!/^(?:file|link):/iu.test(spec)) return spec.trim()
  const dir = resolve(profileDir, spec.replace(/^(?:file|link):/iu, ''))
  const pkg = readJson(join(dir, 'package.json'))
  return typeof pkg?.version === 'string' ? pkg.version : null
}

function patchCoreRows(patchText) {
  const rows = []
  const blocks = String(patchText ?? '').split(/\n(?=\s*-\s+id:)/u)
  for (const block of blocks) {
    const id = /-\s+id:\s*([^\s]+)/u.exec(block)
    const name = /^\s*name:\s*['"]?(@deepseek-ai\/[\w.-]+)['"]?\s*(?:#.*)?$/mu.exec(block)
    if (id === null || name === null) continue
    rows.push({ id: id[1], module: name[1] })
  }
  return rows
}

function buildCoreRowPlan({ dshDir = null, profileDir, entries = [], patchText = '' } = {}) {
  const { root, versions } = frameworkVersions(dshDir)
  const profilePkg = readJson(join(profileDir, 'package.json'))
  const deps = profilePkg !== null && profilePkg.dependencies !== null && typeof profilePkg.dependencies === 'object' ? profilePkg.dependencies : {}
  const rows = []
  const seen = new Set()
  const push = (row) => {
    const key = row.kind + ':' + row.id + ':' + row.module
    if (seen.has(key)) return
    seen.add(key)
    rows.push(row)
  }
  // ① profile 依赖
  for (const [name, spec] of Object.entries(deps)) {
    if (!name.startsWith(CORE_PREFIX)) continue
    const current = localVersion(spec, profileDir, name)
    const target = versions.get(name) ?? null
    push({ kind: 'profile-dep', id: name, module: name, currentVersion: current, targetVersion: target, source: 'profile', action: target !== null && target !== current ? 'align' : 'skip', reason: target === null ? '当前框架目录里没有这个包' : target === current ? '版本已一致' : '与框架版本不一致' })
  }
  // ② cordis.patch.yml 里的官方插入行
  for (const row of patchCoreRows(patchText)) {
    if (!row.module.startsWith(CORE_PREFIX)) continue
    const spec = deps[row.module]
    const current = localVersion(spec, profileDir, row.module)
    const target = versions.get(row.module) ?? null
    push({ kind: 'patch-row', id: row.id, module: row.module, currentVersion: current, targetVersion: target, source: 'patch', action: target !== null && target !== current ? 'align' : 'skip', reason: target === null ? '当前框架目录里没有这个包' : current === null ? 'profile 依赖里没有记录版本' : target === current ? '版本已一致' : '与框架版本不一致' })
  }
  // ③ 被版本闸禁用、且版本不一致的核心行（来自框架 entries）
  for (const entry of Array.isArray(entries) ? entries : []) {
    const moduleName = typeof entry?.moduleName === 'string' ? entry.moduleName : null
    if (moduleName === null || !moduleName.startsWith(CORE_PREFIX)) continue
    if (entry.enabled !== false) continue
    const target = versions.get(moduleName) ?? null
    const current = typeof entry?.version === 'string' ? entry.version : localVersion(deps[moduleName], profileDir, moduleName)
    push({ kind: 'blocked-row', id: entry.rowId ?? moduleName, module: moduleName, currentVersion: current, targetVersion: target, source: 'framework', enabled: false, action: target !== null && target !== current ? 'align' : 'skip', reason: target === null ? '当前框架目录里没有这个包' : '当前已禁用，需核对禁用原因' })
  }
  return {
    ok: true,
    frameworkRoot: root,
    frameworkPackages: versions.size,
    rows,
    writable: false,
    note: '只读预览：本版不写文件、不安装、不启用行；执行能力待真机实测后开放',
  }
}

export { buildCoreRowPlan, frameworkVersions, patchCoreRows }
