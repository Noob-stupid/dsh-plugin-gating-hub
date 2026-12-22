#!/usr/bin/env node
// CI 覆盖门禁（第三批「门禁与测试工程」）。
//
// 背景：0.5.133 时 .github/workflows/test.yml 手写清单只引用了 148/185 个 test-*.mjs，
// 0.5.128+ 的一批关键回归（host-api03 / routing-repro / learning / semantic-bridge /
// session-modes / governance-todos-route / todo-link / client-section / host-shape …）
// 根本没进门禁 —— 改了也照样绿。本套把「所有测试都必须真的在 CI 里跑」变成硬门槛。
//
// 判定口径：
//   · 读 .github/workflows/test.yml，**先去掉 YAML 注释**（注释里提到测试名不算接入）；
//   · 只认同一行里以 node 调用 tests/test-*.mjs 的引用（echo / 说明文字里的名字不算）；
//   · tests/ 下每个 test-*.mjs 必须被 CI 引用，或在下方 EXEMPTIONS 显式登记
//     （只允许「网络 / 真机 / 手工」三类理由，且文件必须存在、理由非空）；
//   · MUST_INCLUDE 的任何关键回归即使被豁免也不放行；
//   · 引用了 tests/ 下不存在的测试（死引用 / 改名漏改）同样失败；
//   · 本套 test-ci-coverage.mjs 自身必须在 CI 里被 node 调用，否则门禁是空转；
//   · legacy-windows 同一步内每条 node 命令必须走原生退出码守卫，防中途失败被最后一次成功掩盖；
//   · 附带静态自检 .github/workflows/publish-npm.yml：tag-only 门禁（refs/tags/v* + exit 1）、
//     发布前硬门槛含指定回归、--access public、硬门槛在 npm publish 之前、保留 dry_run / workflow_dispatch。
//
// 用法：node tests/test-ci-coverage.mjs（CI 的 CI coverage gate 步骤会跑本套）
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..', '..', '..')
const TESTS_DIRS = [HERE, join(HERE, '..', '..', 'govern', 'tests')]
const WORKFLOW_PATH = join(REPO, '.github', 'workflows', 'test.yml')
const PUBLISH_PATH = join(REPO, '.github', 'workflows', 'publish-npm.yml')
const PUBLISH_GOVERN_PATH = join(REPO, '.github', 'workflows', 'publish-govern.yml')
const SELF = 'test-ci-coverage.mjs'

// publish-npm.yml 发布前硬门槛「至少」要包含的回归（第三批 要求 4）。
const CORE_PUBLISH_REQUIRED = [
  'test-ci-coverage.mjs', 'test-architecture-guard.mjs', 'test-route-inventory.mjs', 'test-i18n-keys.mjs',
  'test-console-extensions.mjs', 'test-runtime-health.mjs', 'test-runtime-guard-ui.mjs', 'test-client-scope.mjs',
]
const GOVERN_PUBLISH_REQUIRED = [
  'test-tool-governance.mjs', 'test-tool-governance-host.mjs', 'test-tool-governance-host-api03.mjs',
  'test-governance-ui-polish.mjs', 'test-tool-governance-ui.mjs', 'test-capability-semantics.mjs',
  'test-exposure-isolation.mjs', 'test-routing-repro.mjs', 'test-semantic-bridge.mjs',
  'test-governance-data-safety.mjs', 'test-shared-pool.mjs',
]

// ── 显式豁免表 ────────────────────────────────────────────────────────────────────────
// 只允许三类理由：网络（离不开真实外网）/ 真机（必须有本机 profile 或真实桌面宿主）/
// 手工（破坏性、需人工确认）。当前 0 条：0.5.133 起所有 test-*.mjs 都必须真的在 CI 里跑。
// 注意：MUST_INCLUDE 里的关键回归不可以通过豁免表绕过。
const EXEMPTIONS = [
  // 例：{ file: 'test-real-xxx.mjs', category: '网络', reason: '真打 registry.npmjs.org，CI 网络不稳定，发版前本机手工跑' },
]
const EXEMPTION_CATEGORIES = new Set(['网络', '真机', '手工'])

// ── 必须包含的关键回归 ────────────────────────────────────────────────────────────────
// 0.5.128+ 被 CI 漏掉的一批 + 本轮新增的治理/门禁测试；这些不许被豁免。
// （本套自身的必须性由下方单独一条断言钉住。）
const MUST_INCLUDE = [
  ['test-tool-governance-host-api03.mjs', '0.5.128+ 宿主治工具 API 0.3 适配回归'],
  ['test-routing-repro.mjs', '0.5.128+ 工具选择复现回归'],
  ['test-learning.mjs', '0.5.128+ 工具别名学习回归'],
  ['test-semantic-bridge.mjs', '0.5.128+ 本地语义桥真 HTTP 链路'],
  ['test-session-modes.mjs', '0.5.128+ 会话模式（full/compat 回落）回归'],
  ['test-governance-todos-route.mjs', '0.5.128+ 治理 → 树状 TODO 写路由回归'],
  ['test-todo-link.mjs', '0.5.128+ 治理 ↔ TODO 联动回归'],
  ['test-client-section.mjs', '0.5.128+ 客户端设置入口回归'],
  ['test-host-shape.mjs', '0.5.128+ 宿主形态判定回归'],
  ['test-governance-data-safety.mjs', '第三批新增：治理数据安全（坏配置拒写 / 深合并 / 强类型）'],
  ['test-exposure-isolation.mjs', '第三批新增：exposure 隔离回归'],
  ['test-governance-ui-polish.mjs', '第三批新增：治理面板界面回归'],
  // 注：原计划的 observed-runtime-e2e / sticky-lifecycle 两块已合并进 test-tool-governance.mjs 末尾，
  // 不单独建文件，故不在此处、也不在 CI / 发布硬门槛里列名。
]

let passed = 0
let failed = 0
function check(name, ok, detail) {
  if (ok) {
    passed += 1
    console.log('PASS ' + name)
  } else {
    failed += 1
    console.log('FAIL ' + name + (detail ? ' — ' + detail : ''))
  }
}
const list = (items) => (items.length ? items.join(', ') : '(无)')

// 去 YAML 注释：整行注释 / 行尾空白后的 #；引号里的 # 不算（足够应付本工作流的 shell 片段）。
function stripYamlComments(text) {
  const out = []
  for (const raw of text.replace(/\r\n?/gu, '\n').split('\n')) {
    let line = raw
    let quote = null
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]
      if (quote) {
        if (ch === quote) {
          if (quote === "'" && line[i + 1] === "'") i += 1
          else quote = null
        }
        continue
      }
      if (ch === '"' || ch === "'") { quote = ch; continue }
      if (ch === '#' && (i === 0 || /\s/u.test(line[i - 1]))) { line = line.slice(0, i); break }
    }
    out.push(line)
  }
  return out.join('\n')
}

// 收集 tests/test-*.mjs 引用：全部提及 / 同一行以 node 调用（真正会执行的）。
function collectRefs(text) {
  const mentioned = new Set()
  const executed = new Set()
  for (const line of text.split('\n')) {
    const names = [...line.matchAll(/tests\/(test-[A-Za-z0-9_.-]+\.mjs)/gu)].map((m) => m[1])
    if (names.length === 0) continue
    for (const n of names) mentioned.add(n)
    if (/\bnode(?:\.exe)?\b/u.test(line)) for (const n of names) executed.add(n)
  }
  return { mentioned, executed }
}

let workflowRaw = ''
try {
  workflowRaw = readFileSync(WORKFLOW_PATH, 'utf8')
} catch (error) {
  console.log('FAIL 读取 .github/workflows/test.yml：' + String(error?.message ?? error))
  process.exit(1)
}

const cleaned = stripYamlComments(workflowRaw)
const { mentioned, executed } = collectRefs(cleaned)
const rawRefs = new Set([...workflowRaw.matchAll(/tests\/(test-[A-Za-z0-9_.-]+\.mjs)/gu)].map((m) => m[1]))
const commentOnly = [...rawRefs].filter((f) => !mentioned.has(f)).sort()

const actual = TESTS_DIRS.flatMap((dir) => readdirSync(dir).filter((f) => /^test-.*\.mjs$/u.test(f))).sort()
const actualSet = new Set(actual)
check('core 与 govern 测试文件无重名（接线清单按唯一文件名核对）', actual.length === actualSet.size, actual.filter((name, index) => actual.indexOf(name) !== index).join(', '))

// 1) 豁免表自身必须干净：分类合法 + 理由非空 + 文件存在 + 不重复。
const exemptionErrors = []
const exemptionMap = new Map()
for (const e of EXEMPTIONS) {
  if (!e || typeof e.file !== 'string' || !/^test-[A-Za-z0-9_.-]+\.mjs$/u.test(e.file)) {
    exemptionErrors.push('非法条目：' + JSON.stringify(e))
    continue
  }
  if (exemptionMap.has(e.file)) exemptionErrors.push('重复豁免：' + e.file)
  if (!EXEMPTION_CATEGORIES.has(e.category)) exemptionErrors.push(`${e.file} 的分类「${e.category}」不在 网络/真机/手工 内`)
  if (typeof e.reason !== 'string' || e.reason.trim().length < 4) exemptionErrors.push(`${e.file} 缺少理由（至少 4 个字符）`)
  if (!actualSet.has(e.file)) exemptionErrors.push(`豁免了不存在的测试：${e.file}`)
  exemptionMap.set(e.file, e)
}

check('工作流可读且含 node 调用 tests/test-*.mjs（去注释后）', executed.size > 0, `executed=${executed.size}`)
check('豁免表格式合法（分类 ∈ 网络/真机/手工 + 理由非空 + 文件存在）', exemptionErrors.length === 0, exemptionErrors.join('; '))

// 2) 引用必须落在真实存在的测试上（改名 / 拼错 / 删测试后忘删 CI 行，都要报出来）。
const staleRefs = [...executed].filter((f) => !actualSet.has(f)).sort()
check('CI 引用的测试文件都存在（无死引用）', staleRefs.length === 0, staleRefs.length ? `不存在的引用：${list(staleRefs)}` : undefined)

// 3) 所有实际测试：要么被 CI 以 node 调用，要么在显式豁免表里。
const missing = actual.filter((f) => !executed.has(f) && !exemptionMap.has(f))
check(`CI 覆盖：tests/ 下 ${actual.length} 个 test-*.mjs 全部被引用或显式豁免（CI 调用 ${executed.size}，豁免 ${exemptionMap.size}）`, missing.length === 0, missing.length ? `未接入 ${missing.length} 个：${list(missing)}` : undefined)
if (missing.length > 0) {
  console.log(`FAIL 缺失列表（${missing.length} 个未接入 CI）：`)
  for (const f of missing) console.log('  - tests/' + f)
}
if (commentOnly.length > 0) {
  console.log(`提示：以下 ${commentOnly.length} 个名字只出现在注释里（不算接入）：${list(commentOnly)}`)
}

// 4) 关键回归必须包含（豁免也不行）。
const missingMust = []
for (const [file, why] of MUST_INCLUDE) {
  if (!actualSet.has(file)) {
    missingMust.push(file)
    check(`必须包含 ${file}（${why}）`, false, '文件不存在（还没落地或改名了）')
    continue
  }
  if (!executed.has(file)) {
    missingMust.push(file)
    check(`必须包含 ${file}（${why}）`, false, exemptionMap.has(file) ? '被豁免了，但关键回归不许豁免' : '未被 CI 以 node 调用')
  } else {
    check(`必须包含 ${file}（${why}）`, true)
  }
}
if (missingMust.length > 0) console.log(`FAIL 关键回归缺失：${list(missingMust)}`)

// 5) 本套自身必须在 CI 里（否则整个覆盖门禁是空转）。
check(`${SELF} 自身被 CI 以 node 调用`, executed.has(SELF), executed.has(SELF) ? undefined : `测试目录里${actualSet.has(SELF) ? '有' : '没有'}它，但 test.yml 去注释后没有 node 调用`)

// 6) Windows 接线不止要调用测试，还要让每次非零原生退出码立即结束 step。
// 只检查现有 legacy job 的这个 run 块；其余 job 的接线判据不变。
const legacyJob = cleaned.match(/^  legacy-windows:\n([\s\S]*?)(?=^  [\w-]+:|(?![\s\S]))/mu)?.[1] ?? ''
const legacyRun = legacyJob.match(/^      - name: Previously-unwired legacy regressions \(Windows\)\n        shell: pwsh\n        run: \|\n((?:(?: {10}[^\n]*|[ \t]*)\n)*)/mu)?.[1] ?? ''
const legacyCode = legacyRun.split('\n').map((line) => line.trim()).filter(Boolean).join('\n')
const exitGuard = legacyCode.match(/^function Invoke-Checked \{\nparam\(\[scriptblock\]\$Command\)\n& \$Command\nif \(\$LASTEXITCODE -ne 0\) \{\n(?:Write-Host [^\n]*\n)?exit \$LASTEXITCODE\n\}\n\}\n/u)
check('legacy-windows 运行原生命令后立即传出非零 $LASTEXITCODE', Boolean(exitGuard), '缺少 pwsh run 块或即时退出码守卫')
const legacyCommands = exitGuard ? legacyCode.slice(exitGuard[0].length).split('\n') : []
const unchecked = legacyCommands.filter((line) => !/^Invoke-Checked \{ node tests\/test-[A-Za-z0-9_.-]+\.mjs \}$/u.test(line))
check('legacy-windows 所有测试命令都走退出码守卫', legacyCommands.length > 0 && unchecked.length === 0,
  unchecked.length ? `未受保护的命令：${list(unchecked)}` : '未找到带守卫的测试命令')

// 7) 双包发布工作流静态自检：各自 tag 前缀、版本来自各自 manifest、各包硬门槛在 publish 之前。
for (const spec of [
  { file: 'publish-npm.yml', path: PUBLISH_PATH, dir: 'packages/core', prefix: 'v', required: CORE_PUBLISH_REQUIRED },
  { file: 'publish-govern.yml', path: PUBLISH_GOVERN_PATH, dir: 'packages/govern', prefix: 'govern-v', required: GOVERN_PUBLISH_REQUIRED },
]) {
  let raw = ''
  let readable = true
  try { raw = readFileSync(spec.path, 'utf8') } catch { readable = false }
  check(spec.file + ' 可读', readable)
  if (!readable) continue
  const clean = stripYamlComments(raw)
  const { executed: ex } = collectRefs(clean)
  const missing = spec.required.filter((name) => !ex.has(name))
  check(spec.file + ' 发布前硬门槛包含指定 ' + spec.required.length + ' 套回归', missing.length === 0, missing.length ? '缺：' + list(missing) : undefined)
  check(spec.file + ' 默认工作目录指向独立子包 ' + spec.dir, new RegExp('defaults:\\s+run:\\s+working-directory: ' + spec.dir).test(clean))
  check(spec.file + ' 只接受 ' + spec.prefix + ' tag 且版本取自子包 package.json', clean.includes('refs/tags/' + spec.prefix + '*') && clean.includes('require(\'./package.json\').version') && /exit\s+1/u.test(clean))
  check(spec.file + ' npm publish 带 --access public', /npm publish[^\n]*--access public/u.test(clean))
  check(spec.file + ' 保留 workflow_dispatch 与 dry_run 输入', /workflow_dispatch:/u.test(clean) && /dry_run:/u.test(clean))
  const gateAt = clean.indexOf('node tests/' + spec.required[0])
  const publishAt = clean.search(/npm publish\b/u)
  check(spec.file + ' 硬门槛在 npm publish 之前', gateAt >= 0 && publishAt > gateAt, 'gate@' + gateAt + ' publish@' + publishAt)
}

console.log(`\nCI 覆盖：实际测试 ${actual.length} 个；CI 实际调用 ${executed.size} 个（去注释后提及 ${mentioned.size} 个）；显式豁免 ${exemptionMap.size} 个`)
console.log(failed === 0 ? `\nALL PASS（${passed} 项）` : `\n${failed} FAILED（${passed} passed, ${failed} failed）`)
process.exit(failed === 0 ? 0 : 1)
