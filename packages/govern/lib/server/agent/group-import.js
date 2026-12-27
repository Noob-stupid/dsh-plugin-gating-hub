// 自定义协作组导入与包名来源解析（2026-12-02；2026-12-27 扩展分享声明与来源标注）
//
// 原则：把成员分成 已有 / 缺失，并诚实说明 packageName 的来源：
//   declared —— 分享 JSON 的 plugins 显式声明；runtime —— 宿主工具对象自带归属字段；
//   hint     —— 下方 PLUGIN_HINTS 硬编码规则；search —— 只给搜索词，不编造包名。
// 绝不做自动安装：安装必须由用户在面板确认后走宿主安装接口。

import {
  MAX_GROUP_MEMBERS,
  declaredPackageMap,
  isValidPackageName,
  validVersion,
} from '../domain/group-manifest.js'

const PLUGIN_HINTS = [
  { pattern: /^mcp__openviking__/u, packageName: '@openviking/dsh-memory-plugin', query: 'openviking' },
  { pattern: /^hw_/u, packageName: '@noob-stupid/dsh-breadboard', query: 'breadboard' },
  { pattern: /^connection_/u, packageName: '@noob-stupid/dsh-connection-card-host', query: 'connection-card' },
  { pattern: /^plugin_console_/u, packageName: '@noob-stupid/dsh-plugin-console', query: 'plugin-console' },
]

const GROUP_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/u

function hintOf(name) {
  for (const hint of PLUGIN_HINTS) {
    if (hint.pattern.test(name)) return { packageName: hint.packageName, query: hint.query }
  }
  return { packageName: null, query: name }
}

// 无法确定 npm 包时的市场搜索词：比整串工具名更好搜，同时保留 missing.name 原工具名。
function searchQueryOf(name) {
  const text = String(name ?? '').trim()
  const mcp = /^mcp__([a-z0-9_-]+)__/iu.exec(text)
  if (mcp) return mcp[1].toLowerCase()
  const parts = text.split('_').filter(Boolean)
  if (parts.length === 0) return text
  if (parts[0].length >= 4) return parts[0].toLowerCase()
  return parts.slice(0, 2).join('_').toLowerCase()
}

function runtimeEntryOf(runtimePackages, name) {
  const raw = runtimePackages instanceof Map
    ? runtimePackages.get(name)
    : (runtimePackages !== null && typeof runtimePackages === 'object' ? runtimePackages[name] : undefined)
  const packageName = typeof raw === 'string' ? raw : raw?.packageName
  if (!isValidPackageName(packageName)) return null
  const version = validVersion(typeof raw === 'object' && raw !== null ? raw.version : undefined)
  return { packageName: packageName.trim(), ...(version ? { version } : {}) }
}

function normalizeGroupInput(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  const id = typeof input.id === 'string' ? input.id.trim() : ''
  if (id === '' || !GROUP_ID_PATTERN.test(id)) return null
  if (!Array.isArray(input.members) || input.members.length > MAX_GROUP_MEMBERS) return null
  const members = [...new Set(input.members.filter((name) => typeof name === 'string' && name.trim() !== '').map((name) => name.trim()))].slice(0, MAX_GROUP_MEMBERS)
  if (members.length === 0) return null
  return {
    id,
    label: typeof input.label === 'string' && input.label.trim() !== '' ? input.label.trim().slice(0, 60) : id,
    members,
  }
}

// catalogNames 之外的 options.runtimePackages 可选（Map 或对象）；老调用方传 2 个参数行为不变（仅多返回 source）。
function resolveGroupImport(catalogNames, input, options = {}) {
  const group = normalizeGroupInput(input)
  if (group === null) return { ok: false, error: 'group must be { id, label?, members: string[] } (1–50 members)', group: null, missing: [] }
  const known = catalogNames instanceof Set ? catalogNames : new Set(catalogNames ?? [])
  const declared = declaredPackageMap(input.plugins)
  const runtimePackages = options?.runtimePackages ?? null
  const present = []
  const missing = []
  for (const name of group.members) {
    if (known.has(name)) {
      present.push(name)
      continue
    }
    const hint = hintOf(name)
    const query = hint.packageName !== null ? hint.query : searchQueryOf(name)
    const declaredHit = declared.get(name)
    const runtimeHit = runtimeEntryOf(runtimePackages, name)
    if (declaredHit) {
      missing.push({
        name,
        packageName: declaredHit.packageName,
        ...(declaredHit.version ? { version: declaredHit.version } : {}),
        ...(declaredHit.repo ? { repo: declaredHit.repo } : {}),
        query: hint.packageName !== null ? hint.query : declaredHit.packageName,
        source: 'declared',
      })
    } else if (runtimeHit) {
      missing.push({ name, packageName: runtimeHit.packageName, ...(runtimeHit.version ? { version: runtimeHit.version } : {}), query: runtimeHit.packageName, source: 'runtime' })
    } else if (hint.packageName !== null) {
      missing.push({ name, packageName: hint.packageName, query: hint.query, source: 'hint' })
    } else {
      missing.push({ name, packageName: null, query, source: 'search' })
    }
  }
  return {
    ok: true,
    group: { ...group, members: present },
    missing,
  }
}

export { hintOf, normalizeGroupInput, resolveGroupImport, searchQueryOf }