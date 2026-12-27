// 能力协作组分享导出（纯函数，无 ctx）：把组内工具按可确认的归属聚成 plugins 声明。
//
// 诚实性约定：plugins 只放能由「声明 / 运行时元数据 / 已知前缀 hint」映射到的包；
// version 仅来自声明或运行时真实字段；映射不到的成员仍保留在 members 里，不硬塞进 plugins。

import {
  declaredPackageMap,
  isValidPackageName,
  normalizeImportManifest,
  normalizeToolNames,
  validVersion,
} from '../domain/group-manifest.js'
import { hintOf } from './group-import.js'

function memberNamesOf(group) {
  if (!Array.isArray(group?.members)) return []
  return group.members.map((member) => (typeof member === 'string' ? member : (member !== null && typeof member === 'object' && typeof member.name === 'string' ? member.name : ''))).filter(Boolean)
}

function normalizeRuntimeMap(runtimePackages) {
  const out = new Map()
  if (runtimePackages instanceof Map) {
    for (const [tool, value] of runtimePackages) {
      const packageName = typeof value === 'string' ? value : value?.packageName
      if (isValidPackageName(packageName)) out.set(tool, { packageName: packageName.trim(), ...(validVersion(value?.version) ? { version: value.version } : {}) })
    }
  } else if (runtimePackages !== null && typeof runtimePackages === 'object') {
    return normalizeRuntimeMap(new Map(Object.entries(runtimePackages)))
  }
  return out
}

function packageFieldFromDefinition(definition) {
  if (definition === null || typeof definition !== 'object') return null
  const candidates = [
    [definition.packageName, definition.version],
    [definition.package, definition.version ?? definition.package?.version],
    [definition.plugin, definition.version ?? definition.plugin?.version],
    [definition.meta?.packageName, definition.meta?.version],
    [definition.meta?.package, definition.meta?.version],
    [definition.meta?.plugin, definition.meta?.version],
    [definition.origin?.packageName, definition.origin?.version],
    [definition.source?.packageName, undefined],
  ]
  for (const [rawName, rawVersion] of candidates) {
    const packageName = typeof rawName === 'string' ? rawName : (rawName !== null && typeof rawName === 'object' ? rawName.name : undefined)
    if (isValidPackageName(packageName)) {
      const version = validVersion(rawVersion)
      return { packageName: packageName.trim(), ...(version ? { version } : {}) }
    }
  }
  return null
}

// 只从宿主 tools.getAll()/get() 返回对象上真实存在的字段读取归属；读不到就不写，绝不猜。
function collectRuntimeToolPackages(tools, memberNames = []) {
  const found = new Map()
  const byName = new Map()
  try {
    const all = typeof tools?.getAll === 'function' ? tools.getAll() : []
    if (Array.isArray(all)) for (const item of all) if (item && typeof item.name === 'string' && !byName.has(item.name)) byName.set(item.name, item)
  } catch { /* 宿主注册表不可枚举时退到逐个 get */ }
  const names = Array.isArray(memberNames) ? memberNames.filter((name) => typeof name === 'string' && name !== '') : []
  for (const name of names) {
    let definition = byName.get(name)
    if (definition === undefined) {
      try { definition = typeof tools?.get === 'function' ? tools.get(name) : undefined } catch { definition = undefined }
    }
    const hit = packageFieldFromDefinition(definition)
    if (hit) found.set(name, hit)
  }
  return found
}

function buildImportManifest(sourceMembers, declaredPlugins) {
  return normalizeImportManifest({ sourceMembers, declaredPlugins }, sourceMembers)
}

function buildShareGroup(group, options = {}) {
  const members = normalizeToolNames(memberNamesOf(group), 50)
  const label = typeof group?.label === 'string' && group.label.trim() !== '' ? group.label.trim().slice(0, 60) : String(group?.id ?? '')
  const declared = declaredPackageMap(options.declaredPlugins ?? group?.plugins)
  const runtime = normalizeRuntimeMap(options.runtimePackages)
  const byPackage = new Map()
  for (const tool of members) {
    const fromDeclared = declared.get(tool)
    const fromRuntime = runtime.get(tool)
    const hint = hintOf(tool)
    const hit = fromDeclared ?? fromRuntime ?? (hint.packageName !== null ? { packageName: hint.packageName } : null)
    if (hit === null || !isValidPackageName(hit.packageName)) continue
    const key = hit.packageName
    const entry = byPackage.get(key) ?? { packageName: key, tools: [] }
    if (entry.version === undefined && hit.version) entry.version = hit.version
    if (!entry.tools.includes(tool)) entry.tools.push(tool)
    byPackage.set(key, entry)
  }
  const plugins = [...byPackage.values()]
    .map((entry) => ({ packageName: entry.packageName, ...(entry.version ? { version: entry.version } : {}), tools: entry.tools }))
    .sort((a, b) => a.packageName.localeCompare(b.packageName))
  const rawNote = options.note ?? group?.note
  const note = typeof rawNote === 'string' ? rawNote.replace(/\s+/gu, ' ').trim().slice(0, 200) : ''
  return {
    id: String(group?.id ?? '').trim(),
    label,
    members,
    plugins,
    ...(note !== '' ? { note } : {}),
  }
}

export { buildImportManifest, buildShareGroup, collectRuntimeToolPackages, memberNamesOf }