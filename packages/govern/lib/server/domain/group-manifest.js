const NPM_PACKAGE_NAME_PATTERN = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/u
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/u
const MAX_GROUP_MEMBERS = 50
const MAX_MANIFEST_PACKAGES = 20

function isValidPackageName(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 214 && NPM_PACKAGE_NAME_PATTERN.test(value)
}

function validVersion(value) {
  return typeof value === 'string' && SEMVER_PATTERN.test(value.trim()) ? value.trim() : undefined
}

function validRepo(value) {
  return typeof value === 'string' && value.length <= 200 && REPO_PATTERN.test(value.trim()) ? value.trim() : undefined
}

function normalizeToolNames(value, limit = MAX_GROUP_MEMBERS) {
  if (!Array.isArray(value)) return []
  const out = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (!TOOL_NAME_PATTERN.test(name) || seen.has(name)) continue
    seen.add(name)
    out.push(name)
    if (out.length >= limit) break
  }
  return out
}

// plugins 声明：{ packageName, version?, repo?, tools: string[] }[]。
// 只接受合法 npm 包名与 semver 版本；repo 仅保留显式给出的 owner/name，绝不替用户猜仓库。
function normalizeDeclaredPlugins(value, allowedTools = null) {
  if (!Array.isArray(value)) return []
  const byPackage = new Map()
  for (const item of value.slice(0, MAX_MANIFEST_PACKAGES * 2)) {
    if (item === null || typeof item !== 'object' || Array.isArray(item) || !isValidPackageName(item.packageName)) continue
    const packageName = item.packageName.trim()
    const tools = normalizeToolNames(item.tools).filter((name) => allowedTools === null || allowedTools.has(name))
    if (tools.length === 0) continue
    const existing = byPackage.get(packageName)
    if (existing) {
      for (const name of tools) if (!existing.tools.includes(name) && existing.tools.length < MAX_GROUP_MEMBERS) existing.tools.push(name)
      continue
    }
    const version = validVersion(item.version)
    const repo = validRepo(item.repo)
    byPackage.set(packageName, { packageName, ...(version ? { version } : {}), ...(repo ? { repo } : {}), tools })
    if (byPackage.size >= MAX_MANIFEST_PACKAGES) break
  }
  return [...byPackage.values()]
}

function normalizeImportManifest(value, fallbackMembers = []) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  let sourceMembers = normalizeToolNames(source.sourceMembers, MAX_GROUP_MEMBERS)
  if (sourceMembers.length === 0) sourceMembers = normalizeToolNames(fallbackMembers, MAX_GROUP_MEMBERS)
  const declaredPlugins = normalizeDeclaredPlugins(source.declaredPlugins, new Set(sourceMembers))
  return { sourceMembers, declaredPlugins }
}

// 工具名 → 声明来源（packageName/version/repo）。同一工具被多个包声明时取第一个声明，稳定可解释。
function declaredPackageMap(plugins) {
  const map = new Map()
  for (const plugin of normalizeDeclaredPlugins(plugins)) {
    for (const tool of plugin.tools) {
      if (map.has(tool)) continue
      map.set(tool, {
        packageName: plugin.packageName,
        ...(plugin.version ? { version: plugin.version } : {}),
        ...(plugin.repo ? { repo: plugin.repo } : {}),
      })
    }
  }
  return map
}

export {
  MAX_GROUP_MEMBERS,
  MAX_MANIFEST_PACKAGES,
  NPM_PACKAGE_NAME_PATTERN,
  declaredPackageMap,
  isValidPackageName,
  normalizeDeclaredPlugins,
  normalizeImportManifest,
  normalizeToolNames,
  validVersion,
}