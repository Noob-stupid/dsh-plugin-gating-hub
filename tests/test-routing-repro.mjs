/**
 * [INPUT]: eval/routing-repro 的 fixture + 当前策略 worker 输出。
 * [OUTPUT]: 显式激活不被历史挤掉、recent 只取 2 个、任务匹配有预留的回归断言。
 * [POS]: 把同事的 DSH 工具选择实验复现包固化为回归。
 * [PROTOCOL]: Update this header on change.
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.DSH_HOME
delete env.DSH_PROFILE
delete env.DSH_PROFILE_DIR
// 复现包测的是逐任务选型策略；#36 的粘住选择默认开启，这里显式关闭以保持策略基准可比。
env.PLUGIN_CONSOLE_STICKY_SELECTION = '0'
const run = spawnSync(process.execPath, [join(ROOT, 'eval', 'routing-repro', 'run.mjs'), '--worker', 'baseline'], { cwd: ROOT, encoding: 'utf8', env, timeout: 120000 })
let failed = 0
const check = (label, condition, extra) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}
if (run.status !== 0) {
  console.log('FAIL worker', run.status, String(run.stderr).slice(0, 500))
  process.exit(1)
}
const data = JSON.parse(run.stdout)
const score = (rows) => rows.filter((row) => row.missing.length === 0).length

check('original tasks stay 13/13', score(data.original) === 13, String(score(data.original)))
check('paraphrases stay 7/13', score(data.paraphrase) === 7, String(score(data.paraphrase)))
check('explicit hardware 3/3 6/6 9/9 is preserved', data.switches.every((s) => s.result === null || s.result.activated.length === s.count), data.switches.map((s) => `${s.result?.activated.length}/${s.count}`).join(' '))
check('recent-only coverage improves to 7/8', score(data.recentOnly.rows) === 7, String(score(data.recentOnly.rows)))
check('9 explicit activations leave 3 task slots (capacity fact, not a bug)', score(data.switches.at(-1).rows) === 3, String(score(data.switches.at(-1).rows)))
check('reverse memory request reports a deferred tool instead of silently dropping it', Array.isArray(data.reverse.at(-1)?.deferred) && data.reverse.at(-1).deferred.length > 0, JSON.stringify(data.reverse.at(-1)?.deferred))

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)