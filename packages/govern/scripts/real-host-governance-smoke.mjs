// 真实宿主工具治理冒烟（只读）。
//
// 现有 tests/test-tool-governance*.mjs 都跑在假 ctx / 0.3 伪宿主上，只能证明“逻辑对”；
// 本脚本打的是真正在运行的 DSH web 宿主：只发两个 GET，读工具治理状态与插件控制台状态。
// 全程只读：不发 POST、不写配置、不启停插件、不改 profile，也不读取或打印任何凭据。
//
// 用法：
//   node scripts/real-host-governance-smoke.mjs
//   PLUGIN_CONSOLE_TOKEN=... node scripts/real-host-governance-smoke.mjs
//   node scripts/real-host-governance-smoke.mjs --token=... --session=<会话 id>
//
// 退出码：PASS=0；SKIP=0（HTTP 401/403，说明宿主需要连接凭据，不算失败）；FAIL=1。

const DEFAULT_BASE = 'http://127.0.0.1:51152'
// 只接受这三个状态：starting / error / conflict / unsupported / inactive 都说明这次没验到可用治理。
const EXPECTED_STATUS = new Set(['running', 'disabled', 'waiting'])
const TIMEOUT_MS = 8000

function readArg(name) {
  const prefix = '--' + name + '='
  for (const raw of process.argv.slice(2)) if (raw.startsWith(prefix)) return raw.slice(prefix.length)
  return ''
}

function withoutTrailingSlash(value) {
  let text = value
  while (text.endsWith('/')) text = text.slice(0, -1)
  return text
}

const base = withoutTrailingSlash(process.env.PLUGIN_CONSOLE_URL || DEFAULT_BASE)
const sessionId = readArg('session')
const token = readArg('token') || process.env.PLUGIN_CONSOLE_TOKEN || ''
const cookie = readArg('cookie') || process.env.PLUGIN_CONSOLE_COOKIE || ''
const hasCredential = token !== '' || cookie !== ''
const headers = { accept: 'application/json' }
if (token !== '') headers.authorization = 'Bearer ' + token
if (cookie !== '') headers.cookie = cookie
const statePath = '/plugin-console/tool-governance/state' + (sessionId === '' ? '' : '?sessionId=' + encodeURIComponent(sessionId))

function summary(...lines) {
  for (const line of lines) console.log(line)
}

function describeError(error) {
  if (error && error.name === 'TimeoutError') return '请求超时（' + TIMEOUT_MS + 'ms）'
  const cause = error && error.cause
  if (cause && typeof cause.code === 'string') return cause.code
  if (error instanceof Error) return error.message
  return String(error)
}

async function readJson(path) {
  let response
  try {
    response = await fetch(base + path, { headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (error) {
    return { failure: '请求失败：' + describeError(error) + '（宿主是否在 ' + base + ' 运行？）' }
  }
  let body = ''
  try { body = await response.text() } catch { /* 读不出正文就按空处理，下面按状态码判定 */ }
  if (response.status === 401 || response.status === 403) return { unauthorized: response.status }
  if (response.status !== 200) {
    const detail = body.length === 0 ? '' : '：' + body.slice(0, 120)
    return { failure: 'HTTP ' + response.status + detail }
  }
  try {
    return { value: JSON.parse(body) }
  } catch {
    return { failure: '响应不是 JSON（HTTP 200）' }
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function countPart(label, value) {
  return typeof value === 'number' ? ' ' + label + '=' + String(value) : ''
}

function fail(reason) {
  summary('FAIL  真实宿主工具治理冒烟（只读）', '      base=' + base, '      原因：' + reason)
  process.exitCode = 1
}

function skip(path, status) {
  const hint = hasCredential
    ? '本次携带的凭据没有被宿主接受（可能已过期或被撤销）。'
    : '本次没有携带连接凭据。'
  summary(
    'SKIP  真实宿主工具治理冒烟（只读）',
    '      base=' + base,
    '      ' + path + ' 返回 HTTP ' + status + '：该端口需要连接凭据。',
    '      ' + hint + 'SKIP 不算失败（退出码 0）；设置 PLUGIN_CONSOLE_TOKEN（Authorization: Bearer）',
    '      或 PLUGIN_CONSOLE_COOKIE 后重试。',
  )
}

async function main() {
  if (typeof fetch !== 'function') {
    fail('当前 Node 没有全局 fetch（需要 Node 18 及以上）')
    return
  }
  try {
    new URL(base)
  } catch {
    fail('PLUGIN_CONSOLE_URL 不是合法 URL：' + base)
    return
  }

  const governance = await readJson(statePath)
  if (governance.unauthorized !== undefined) {
    skip('/plugin-console/tool-governance/state', governance.unauthorized)
    return
  }
  if (governance.failure !== undefined) {
    fail(governance.failure)
    return
  }

  const consoleState = await readJson('/plugin-console/state')
  if (consoleState.unauthorized !== undefined) {
    skip('/plugin-console/state', consoleState.unauthorized)
    return
  }
  if (consoleState.failure !== undefined) {
    fail(consoleState.failure)
    return
  }

  const problems = []
  const governanceValue = governance.value
  if (!isObject(governanceValue)) {
    problems.push('tool-governance/state 不是 JSON 对象')
  } else {
    if (governanceValue.ok !== true) problems.push('tool-governance/state.ok=' + String(governanceValue.ok) + '（应为 true）')
    if (!EXPECTED_STATUS.has(governanceValue.status)) problems.push('tool-governance/state.status=' + String(governanceValue.status) + '（应为 running/disabled/waiting）')
    if (typeof governanceValue.catalogCount !== 'number') problems.push('tool-governance/state.catalogCount 不是数字')
  }
  const consoleValue = consoleState.value
  if (!isObject(consoleValue)) {
    problems.push('/plugin-console/state 不是 JSON 对象')
  } else if (consoleValue.ok !== true) {
    problems.push('/plugin-console/state.ok=' + String(consoleValue.ok) + '（应为 true）')
  }

  if (problems.length > 0) {
    summary('FAIL  真实宿主工具治理冒烟（只读）', '      base=' + base)
    for (const problem of problems) console.log('      - ' + problem)
    process.exitCode = 1
    return
  }

  const entries = Array.isArray(consoleValue.entries) ? String(consoleValue.entries.length) : '不可用'
  summary(
    'PASS  真实宿主工具治理冒烟（只读）',
    '      base=' + base,
    '      tool-governance/state: ok=true status=' + String(governanceValue.status)
      + ' catalogCount=' + String(governanceValue.catalogCount)
      + countPart('compositeCount', governanceValue.compositeCount)
      + countPart('capabilityGroupCount', governanceValue.capabilityGroupCount),
    '      /state: ok=true entries=' + entries,
  )
}

await main()
