// DAG / 组合执行评测（2026-12-02）
//
// 在真实 ToolRuntime 下跑组合执行链路，统计通过率：
//   ① tests/test-tool-governance-composite.mjs：顺序/DAG/artifact/并行/失败中止/超时等 21 条
//   ② tests/test-tool-governance-host.mjs：真实 80 工具宿主上的 composite + DAG + auto-plan 端到端
//
// 结论口径：这些是**真实注册表 + 真实执行流水线**下的通过率，不是模型任务成功率。

import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const suites = [
  { file: 'tests/test-tool-governance-composite.mjs', label: '组合/DAG 用例' },
  { file: 'tests/test-tool-governance-host.mjs', label: '真实宿主端到端' },
]

const rows = []
let failed = 0
for (const suite of suites) {
  const startedAt = Date.now()
  const run = spawnSync(process.execPath, [join(ROOT, suite.file)], { cwd: ROOT, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 })
  const out = String(run.stdout || '') + String(run.stderr || '')
  const ms = Date.now() - startedAt
  const passLines = out.split('\n').filter((line) => /^PASS /.test(line.trim())).length
  const failLines = out.split('\n').filter((line) => /^FAIL /.test(line.trim())).length
  const ok = run.status === 0 && failLines === 0
  if (!ok) failed += 1
  rows.push({ label: suite.label, passLines, failLines, ok, ms })
}

console.log('场景                     用例通过  失败  耗时(ms)')
for (const row of rows) {
  console.log(row.label.padEnd(24), String(row.passLines).padStart(8), String(row.failLines).padStart(5), String(row.ms).padStart(9))
}
const totalPass = rows.reduce((sum, row) => sum + row.passLines, 0)
const totalFail = rows.reduce((sum, row) => sum + row.failLines, 0)
const rate = totalPass + totalFail === 0 ? 0 : totalPass / (totalPass + totalFail)
console.log('')
console.log('执行成功率 : ' + (rate * 100).toFixed(1) + '%  (' + totalPass + '/' + (totalPass + totalFail) + ')')
console.log('套件失败   : ' + failed)
if (failed > 0 || rate < 0.99) process.exitCode = 1
else console.log('PASS DAG/组合执行链路在真实 ToolRuntime 下全部符合预期')
