// 本机全量测试运行器（与 .github/workflows/test.yml 的四步一一对应；只在本机用，不进 CI）
// 用法：node tests/run-all.mjs
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const all = readdirSync(join(ROOT, 'tests')).filter((f) => f.startsWith('test-') && f.endsWith('.mjs')).sort()

const UNIT = all.filter((f) => !/test-real-|test-install-smoke|test-framework-upgrade|test-bundle-guard|test-issue15-resolve|test-suite-install|test-registry-scan|test-preset-migration|test-upgrade-script-syntax|test-preflight-disable|test-lockfile-repair/u.test(f))
const ENV = all.filter((f) => /test-framework-upgrade|test-bundle-guard|test-issue15-resolve|test-suite-install|test-registry-scan|test-preset-migration|test-upgrade-script-syntax|test-preflight-disable|test-lockfile-repair/u.test(f))
const REAL = all.filter((f) => /test-real-|test-install-smoke/u.test(f))
// 0.5.20：非 registry 包写回形态那套要在**真 registry** 下再跑一次（CI 也这么分两步：Unit 硬门槛 + 真装冒烟）
const NETONLY = all.filter((f) => /test-dep-pin/u.test(f))

// ★ 0.5.47：出网收口到 infra/egress.js（测试进程默认**拦下**未注入替身的真实出网）。
//   "real smoke / 真 registry"这两组**本来就是要真出网**的 ⇒ 在这两组里显式打开 opt-in
//   （`DSH_EGRESS_ALLOW_REAL=1`）；其余分组保持默认 ⇒ 漏注入当场红，而不是悄悄发出去。
const suites = [
  ['unit（DSH_TEST_SKIP_NETWORK=1）', UNIT, { DSH_TEST_SKIP_NETWORK: '1' }],
  ['real smoke（真网络）', REAL, { DSH_TEST_SKIP_NETWORK: '', DSH_EGRESS_ALLOW_REAL: '1' }],
  ['env-dependent（本机有 profile 就真跑）', ENV, { DSH_TEST_SKIP_NETWORK: '1' }],
  ['真 registry 端到端（不带 SKIP_NETWORK）', NETONLY, { DSH_TEST_SKIP_NETWORK: '', DSH_EGRESS_ALLOW_REAL: '1' }],
]

// ── 子进程环境清洗（0.5.133+ 第三批「门禁与测试工程」）──────────────────────────────────────
// 本机测试若从 DSH 会话 / 桌面端宿主里启动，会继承一批「只属于那个宿主实例」的变量：
//   ELECTRON_RUN_AS_NODE=1 会让子进程走 Electron 的 node 语义、宿主形态/进程探测跑偏；
//   DSH_HOME / DSH_PROFILE / DSH_PROFILE_DIR 会指向真实 profile（测试自己应显式隔离设置）；
//   DSH_SHELL / DSH_WEB_URL / DSH_SESSION_ID 是当前会话上下文。
// 历史上有 4 套测试（test-failure-presence / test-link-actions-routes / test-subdir-plugin /
// test-host-shape）就是被这些继承值弄成假红。起子进程前统一清掉；各 suite 在 suites 里
// 显式设置的 env（如 DSH_TEST_SKIP_NETWORK / DSH_EGRESS_ALLOW_REAL）在清洗之后再合并，故保留。
const SCRUB_ENV = [
  'ELECTRON_RUN_AS_NODE',
  'DSH_HOME', 'DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_SHELL', 'DSH_WEB_URL', 'DSH_SESSION_ID',
  // 桌面端宿主注入、只对该宿主实例有意义的两个变量：同样不该漏进测试子进程
  'DSH_INSTALL_DIR', 'DSH_NODE_EXECUTABLE',
]
const baseEnv = { ...process.env }
for (const key of SCRUB_ENV) delete baseEnv[key]

// ── per-test 超时（0.5.133+ 第三批）──────────────────────────────────────────────────────────
// 此前 spawnSync 不设 timeout，一套卡死就能拖死全量。默认 600000ms（10 分钟，不误杀最慢的
// test-clone-cleanup-retry ≈374s）；可用 DSH_TEST_TIMEOUT_MS 覆盖（正整数毫秒）。
const DEFAULT_TEST_TIMEOUT_MS = 600_000
const rawTimeout = process.env.DSH_TEST_TIMEOUT_MS
let TEST_TIMEOUT_MS = DEFAULT_TEST_TIMEOUT_MS
if (rawTimeout !== undefined && rawTimeout !== '') {
  const parsed = Number(rawTimeout)
  if (Number.isInteger(parsed) && parsed > 0) TEST_TIMEOUT_MS = parsed
  else console.log(`⚠️  DSH_TEST_TIMEOUT_MS=${JSON.stringify(rawTimeout)} 非法，改用默认 ${DEFAULT_TEST_TIMEOUT_MS}ms`)
}
console.log(`每套超时：${TEST_TIMEOUT_MS}ms（DSH_TEST_TIMEOUT_MS 可配；默认 ${DEFAULT_TEST_TIMEOUT_MS}ms）`)
console.log(`子进程环境已清洗：${SCRUB_ENV.join(', ')}`)

let failed = 0
let total = 0
for (const [name, files, env] of suites) {
  console.log(`\n===== ${name}：${files.length} 套 =====`)
  for (const f of files) {
    total += 1
    const t = Date.now()
    const r = spawnSync(process.execPath, [join(ROOT, 'tests', f)], {
      cwd: ROOT, encoding: 'utf8', windowsHide: true,
      env: { ...baseEnv, ...env },
      timeout: TEST_TIMEOUT_MS,
      killSignal: 'SIGKILL',
      maxBuffer: 32 * 1024 * 1024,
    })
    const ms = Date.now() - t
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    const tail = out.trim().split('\n').slice(-1)[0] ?? ''
    const timedOut = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGKILL'
    const spawnError = r.error && !timedOut ? (r.error.code || r.error.message) : ''
    // 失败判据：超时 / 子进程起不来 / 非零退出码 或 输出里出现"FAIL <断言名>"、"N FAILED"（各套自报格式不一，退出码为准）
    const bad = timedOut || Boolean(r.error) || r.status !== 0 || /^FAIL /mu.test(out) || /\d+ FAILED/mu.test(out)
    if (bad) failed += 1
    const reason = timedOut ? `  ⏱ TIMEOUT > ${TEST_TIMEOUT_MS}ms（DSH_TEST_TIMEOUT_MS 可调）` : spawnError ? `  spawn-error=${spawnError}` : ''
    console.log(`${bad ? '❌' : '✅'} ${f}  exit=${r.status}  ${(ms / 1000).toFixed(1)}s  ${tail.slice(0, 120)}${reason}`)
    if (bad) {
      if (timedOut) console.log(`TIMEOUT ${f}：超过 ${TEST_TIMEOUT_MS}ms 被终止（signal=${r.signal}）；可用 DSH_TEST_TIMEOUT_MS=… 调大后复跑`)
      else if (spawnError) console.log(`SPAWN ERROR ${f}：${spawnError}`)
      console.log(out.split('\n').filter((l) => /FAIL/u.test(l)).slice(0, 12).join('\n'))
    }
  }
}
console.log(`\n全量：${total} 套，失败 ${failed} 套`)
process.exit(failed === 0 ? 0 : 1)
