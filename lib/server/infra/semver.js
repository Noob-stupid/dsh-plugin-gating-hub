// 由 Step 1 搬运工具从 lib/index.js 原样切出（只移动、未改逻辑）
// 分层分组：L0 · infra（边界由 tests/test-architecture-guard.mjs 断言）


/** 最小 semver：解析（含 prerelease/build）。 */

function parseSemverText(v) {
  const m = String(v ?? '').trim().replace(/^v/u, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? null }
}
function compareSemverText(a, b) {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  if (a.patch !== b.patch) return a.patch - b.patch
  if (a.pre === null && b.pre === null) return 0
  if (a.pre === null) return 1
  if (b.pre === null) return -1
  const pa = a.pre.split('.')
  const pb = b.pre.split('.')
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i += 1) {
    const xa = pa[i]
    const xb = pb[i]
    if (xa === undefined) return -1
    if (xb === undefined) return 1
    const na = /^\d+$/u.test(xa)
    const nb = /^\d+$/u.test(xb)
    if (na && nb) { const d = Number(xa) - Number(xb); if (d !== 0) return d; continue }
    if (na) return -1
    if (nb) return 1
    const d = xa < xb ? -1 : xa > xb ? 1 : 0
    if (d !== 0) return d
  }
  return 0
}
// 先把缩写展开为普通比较式。上界的 -0 排除下一条版本线的所有预发布版。
function expandComparator(text) {
  const m = /^(>=|<=|~>|[><=~^])?v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u.exec(text)
  if (!m) return null
  const [, op = '=', major, minor, patch, pre = null] = m
  const fields = [major, minor, patch]
  const numeric = fields.filter((field) => /^\d+$/u.test(field))
  const precision = numeric.length
  if (numeric.some((field, i) => field !== fields[i] || !Number.isSafeInteger(Number(field)))) return null
  if (precision < 3 && pre !== null) return null
  const [a = 0, b = 0, c = 0] = numeric.map(Number)
  const base = { major: a, minor: b, patch: c, pre }
  if (precision === 0) return op === '>' || op === '<' ? [{ op: '<', base: { ...base, pre: '0' } }] : []

  // 0.2.x → [0.2.0, 0.3.0)，^0.0.5 的上界是 0.0.6，^0.0 则包括整个 0.0.x。
  const next = (width) => {
    if (width === 1) return { major: a + 1, minor: 0, patch: 0, pre: null }
    if (width === 2) return { major: a, minor: b + 1, patch: 0, pre: null }
    return { major: a, minor: b, patch: c + 1, pre: null }
  }
  const before = (limit) => ({ op: '<', base: { ...limit, pre: '0' } })
  if (op === '^' || op === '~' || op === '~>' || (op === '=' && precision < 3)) {
    const width = op === '^' ? (a > 0 ? 1 : b > 0 ? 2 : 3) : 2
    return [{ op: '>=', base }, before(next(Math.min(width, precision)))]
  }
  if (precision < 3) {
    if (op === '>') return [{ op: '>=', base: next(precision) }]
    if (op === '<=') return [before(next(precision))]
    if (op === '<') return [before(base)]
  }
  return [{ op, base }]
}

function matchesComparators(v, comparisons) {
  // npm 按整组 AND 判断预发布资格，且不同的 || 分支不能相互授权。
  if (v.pre !== null && !comparisons.some(({ base }) => base.pre !== null
    && v.major === base.major && v.minor === base.minor && v.patch === base.patch)) return false
  return comparisons.every(({ op, base }) => {
    const d = compareSemverText(v, base)
    switch (op) {
      case '=': return d === 0
      case '<': return d < 0
      case '<=': return d <= 0
      case '>': return d > 0
      case '>=': return d >= 0
      default: return false
    }
  })
}

function semverCompareOne(v, raw) {
  const comparisons = expandComparator(String(raw).trim().replace(/^([<>]=?|[=~^])\s+/u, '$1'))
  return comparisons !== null && matchesComparators(v, comparisons)
}

// 依赖还可以指向 workspace、文件、Git 地址或发布标签，不能把这些当成版本约束。
export function looksLikeSemverRange(spec) {
  return typeof spec === 'string' && /^(?:[<>=~^*\d]|v\d|[xX](?:$|[\s,.|]))/u.test(spec.trim())
}

/** 逗号或空白分隔的约束须全部满足，|| 分隔的范围只需满足一组。 */
function semverRangeMatch(versionText, rangeText) {
  const v = parseSemverText(versionText)
  if (!v) return false
  let matched = false
  for (const alt of String(rangeText ?? '').split('||')) {
    const range = alt.trim().replace(/^(\S+)\s+-\s+(\S+)$/u, '>=$1 <=$2')
    const parts = range.replace(/([<>]=?|[=~^])\s+/gu, '$1').split(/[,\s]+/u)
    const comparisons = []
    for (const part of parts) {
      const expanded = expandComparator(part)
      if (expanded === null) return false
      comparisons.push(...expanded)
    }
    if (matchesComparators(v, comparisons)) matched = true
  }
  return matched
}

/** 显式兼容声明也可按同线发布版判定，例如 0.1.2-rc.1 满足 >=0.1.2。 */
function semverRangeMatchLoose(versionText, rangeText) {
  if (semverRangeMatch(versionText, rangeText)) return true
  const v = parseSemverText(versionText)
  if (v === null || v.pre === null) return false
  return semverRangeMatch(`${v.major}.${v.minor}.${v.patch}`, rangeText)
}

/** 供只关心主、次、补丁版本的迁移检查使用。预发布版排序用 compareSemverText。 */
function parseFrameworkVersion(value) {
  const m = String(value ?? '').match(/^(\d+)\.(\d+)\.(\d+)(?:-(?:[a-z]+\.)?(\d+))?$/iu)
  if (!m) return -1
  const [, maj, min, pat, rc] = m
  return {
    maj: Number.parseInt(maj, 10),
    min: Number.parseInt(min, 10),
    pat: Number.parseInt(pat, 10),
    rc: rc === undefined ? Number.POSITIVE_INFINITY : Number.parseInt(rc, 10),
  }
}
function isFrameworkVersionNewer(candidate, current) {
  // 和候选列表共用完整的预发布段比较，不能把 beta.9 和 rc.1 简化成 9 和 1。
  const a = parseSemverText(candidate)
  const b = parseSemverText(current)
  return a !== null && b !== null && compareSemverText(a, b) > 0
}
/**
 * 框架升级候选列表（2026-09-23 用户要求：「有的版本都加上，测试版也可以有列表」）。
 *
 * 为什么需要它：升级面板原先只有**一个**目标（`latest` 优先、否则 `next`），用户看到
 * 「可升级到 0.1.5-rc.3（latest 0.1.5-rc.3 · next 0.1.7-rc.1）」却**没法自己选**——
 * 想上 0.1.7-rc.1 或某个 alpha 只能手敲 pnpm 命令。
 *
 * 规则（安全边界，都在这里钉死）：
 *   · 只收 **严格比 current 新** 的版本（用 `compareSemverText`，保留完整 prerelease 语义：
 *     0.1.5-rc.3 < 0.1.6-alpha.1 < 0.1.7-alpha.1 < 0.1.7-rc.1 < 0.1.7 正式版）；
 *     等于或低于当前的**一律不进列表**——降级另有「回滚到上一版」那条路，不从这里走。
 *   · 注册表顺序（按发布时间）不可信，这里按语义版本**降序**排（最新在最前）；
 *   · `latest` / `next` / `beta` / `alpha` 等 dist-tag 命中的版本带 `channel` 标注，
 *     供前端打「稳定版 / 预发布」标签；`latest` 同时作为 `tagDefault`（默认选中项，保持原行为）。
 *
 * @param {object|null|undefined} meta registry 元数据（{ 'dist-tags', versions }）
 * @param {string|null} current 当前已装框架版本
 * @returns {{ versions: Array<{version: string, channel: string|null, isLatest: boolean}>, tagDefault: string|null }}
 */
function frameworkUpgradeCandidates(meta, current) {
  const tags = meta !== null && typeof meta === 'object' && meta['dist-tags'] !== null && typeof meta['dist-tags'] === 'object'
    ? meta['dist-tags']
    : {}
  const cur = parseSemverText(current)
  const all = meta !== null && typeof meta === 'object' && meta.versions !== null && typeof meta.versions === 'object'
    ? Object.keys(meta.versions)
    : []
  const newer = []
  for (const v of all) {
    const parsed = parseSemverText(v)
    if (parsed === null) continue
    if (cur !== null && compareSemverText(parsed, cur) <= 0) continue
    newer.push(v)
  }
  newer.sort((a, b) => compareSemverText(parseSemverText(b), parseSemverText(a)))
  const tagDefault = typeof tags.latest === 'string' && newer.includes(tags.latest) ? tags.latest : null
  const versions = newer.map((v) => {
    const channel = v === tagDefault ? 'latest' : Object.keys(tags).find((name) => tags[name] === v) ?? null
    return { version: v, channel, isLatest: channel === 'latest' }
  })
  return { versions, tagDefault }
}

// ★★ 「更新候选」的**唯一**判据区（0.5.37）★★
// 真机缺陷（2026-10-03 用户实测）：插件卡片上已装 `@deepseek-ai/dsh-time-context` **0.2.0-rc.2**，
// 却提示「发现新版本 0.2.0-rc.2 → **0.1.1-rc.1**」（更低！）并给出「更新」按钮 —— 按下去是**降级**。
// 根因（客户端 lib/client.js）：普通插件行只判了 `data.latest` 与 `entry.version` **字符串不相等**，
// 完全没有版本大小比较；镜像源 `registry.npmmirror.com` 的 `latest` 陈旧到低于本机已装版本时，
// 任何"不相等"都会被当成"有新版"。框架特判路径另有一份正确的局部实现，两条路径写同一个 map，
// 后执行的普通行把正确结论覆盖成错的 —— 所以判据必须收敛成**这一份**。
//
// 「一处定义、处处复用」的落地方式（**双份实现必须逐字一致，由架构守卫钉死**）：
//   · 服务端：本文件导出 `pickNewerSemver`，路由 `lib/server/routes/framework.js` 直接 import；
//   · 浏览器：`lib/client.js` 是**单文件打包产物**（`window.__ModuleLoader__.load`），不能用 import，
//     所以那里是**逐字移植**的同一份代码，两端都用下面的提取标记圈住：
//         // <<<update-pick:begin>>>  …  // <<<update-pick:end>>>
//     架构守卫（tests/test-architecture-guard.mjs ⑪）断言两份**去缩进后逐字相等**（改一边必须改另一边）。
//
// 语义（纯函数：无网络、无落盘、无 ctx）：
//   · 只认**严格高于** current 的候选，返回其中最高者；等于 / 低于 current 一律不算"新版"（降级另有回滚通道）；
//   · prerelease 按 semver 序：`0.2.0-rc.2 > 0.1.1-rc.1`；正式版高于同号预发布：`0.1.1 > 0.1.1-rc.2`；
//   · current 解析不出、或候选解析不出一律 null —— "不可比"就是"不提示更新"，绝不猜。
// <<<update-pick:begin>>>
/** 宽松解析（容忍 `v` 前缀与首尾空白）；不是三段数字的版本（''、'latest'、'1.2'）一律 null。 */
function updateParseVersion(value) {
  const text = String(value ?? '').trim().replace(/^v/u, '')
  const m = text.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? null }
}

/** 语义版本比较（含 prerelease 段；无 prerelease 段视为更高）。只在两份解析都成功时调用。 */
function updateCompareVersion(a, b) {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  if (a.patch !== b.patch) return a.patch - b.patch
  if (a.pre === null && b.pre === null) return 0
  if (a.pre === null) return 1
  if (b.pre === null) return -1
  const pa = a.pre.split('.')
  const pb = b.pre.split('.')
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i += 1) {
    const xa = pa[i]
    const xb = pb[i]
    if (xa === undefined) return -1
    if (xb === undefined) return 1
    const na = /^\d+$/u.test(xa)
    const nb = /^\d+$/u.test(xb)
    if (na && nb) { const d = Number(xa) - Number(xb); if (d !== 0) return d; continue }
    if (na) return -1
    if (nb) return 1
    const d = xa < xb ? -1 : xa > xb ? 1 : 0
    if (d !== 0) return d
  }
  return 0
}

/**
 * 「更新候选」的唯一判据：从 candidates 里挑出**严格高于 current** 的最高者，没有则 null。
 * 边界（全部钉死在 tests/test-update-version-pick.mjs）：相同版本 / 更低版本 / 任一无法解析 ⇒ null。
 * @param {string} current 已装版本
 * @param {Array<string|null|undefined>} candidates 候选（registry 的 latest / next / beta 等）
 * @returns {string|null}
 */
function pickNewerSemver(current, candidates) {
  const cur = updateParseVersion(current)
  if (cur === null) return null
  const list = Array.isArray(candidates) ? candidates : []
  let best = null
  let bestParsed = null
  for (const candidate of list) {
    const parsed = updateParseVersion(candidate)
    if (parsed === null) continue
    if (updateCompareVersion(parsed, cur) <= 0) continue
    if (bestParsed === null || updateCompareVersion(parsed, bestParsed) > 0) {
      best = String(candidate).trim().replace(/^v/u, '')
      bestParsed = parsed
    }
  }
  return best
}
// <<<update-pick:end>>>

export { parseSemverText, compareSemverText, semverCompareOne, semverRangeMatch, semverRangeMatchLoose, parseFrameworkVersion, isFrameworkVersionNewer, frameworkUpgradeCandidates, pickNewerSemver }
