// 自定义协作组导入（2026-12-02）
//
// 用户可能从一个组里引用"还没装"的插件工具。这里只做两件事：
//   1) 把成员分成 已有 / 缺失；
//   2) 给缺失项一个**可执行的去处**（包名 + 市场搜索词），而不是只说"缺失"。
// 不做自动安装：安装要走插件市场/门控，且必须用户点。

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

function normalizeGroupInput(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  const id = typeof input.id === 'string' ? input.id.trim() : ''
  if (id === '' || !GROUP_ID_PATTERN.test(id)) return null
  const members = Array.isArray(input.members)
    ? [...new Set(input.members.filter((name) => typeof name === 'string' && name.trim() !== '').map((name) => name.trim()))].slice(0, 50)
    : []
  if (members.length === 0) return null
  return {
    id,
    label: typeof input.label === 'string' && input.label.trim() !== '' ? input.label.trim().slice(0, 60) : id,
    members,
  }
}

function resolveGroupImport(catalogNames, input) {
  const group = normalizeGroupInput(input)
  if (group === null) return { ok: false, error: 'group must be { id, label?, members: string[] }', group: null, missing: [] }
  const known = catalogNames instanceof Set ? catalogNames : new Set(catalogNames ?? [])
  const present = []
  const missing = []
  for (const name of group.members) {
    if (known.has(name)) present.push(name)
    else missing.push({ name, ...hintOf(name) })
  }
  return {
    ok: true,
    group: { ...group, members: present },
    missing,
  }
}

export { hintOf, normalizeGroupInput, resolveGroupImport }
