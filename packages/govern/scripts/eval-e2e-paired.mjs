// P0-1 成对 baseline（全量 40 工具）vs governed（selectActiveTools 首轮裁剪 + plugin_console_tool_search）E2E 评测脚本。
//
// 默认（无 --live）与 --selfcheck：只做离线 Grader 自检（黄金 20/20、空工作区拒绝 20/20、伪造结果拒绝 20/20），不调用任何模型 API。
// 在线复现需显式加 --live，并要求 DEEPSEEK_API_KEY（env 或 ~/.dsh/.credentials.yaml）：
//   node packages/govern/scripts/eval-e2e-paired.mjs --selfcheck --out <dir>
//   node packages/govern/scripts/eval-e2e-paired.mjs --live --out <dir> [--runs 3] [--model deepseek-flash] [--max-tokens 4096] [--budget 700] [--concurrency 3] [--with-search|--no-search]
//
// 口径边界：
// - 34 个插件域工具为 state.json 离线模拟器（非真实硬件/OpenViking/Blender/对端），6 个核心工具限定在 episode 工作区内。
// - governed 首轮用生产 selectActiveTools 裁剪（maxActiveTools=12，protectedTools=6 核心工具），后续轮保持可见集并并入 tool_search 命中工具。
// - --with-search（默认 true）：像生产 runtime 一样在 selectActiveTools 结果之外显式挂载 GOV_SEARCH_SCHEMA（selectActiveTools 本身不含它，因它不在 40 项目录内）。
//   已测 P0-1 主对照 120 episode 实际未挂 tool_search（纯首轮可见工具），复现该历史口径须传 --no-search 或 --with-search=false。
// - --out 指定输出/缓存目录（runs.jsonl、http-budget.json、selfcheck.json、workspaces/）；未指定时 mkdtempSync 建在系统临时目录，不污染仓库。
// - 断点续跑按 runs.jsonl 中 (taskId, arm, model, withSearch, run) 缓存命中跳过；HTTP 硬预算跨进程累计于 http-budget.json。
// - 模型 max_tokens 默认 4096（避免推理截断），逐请求记录 finishReason/completionTokens 并统计 budgetTruncatedCount（finish_reason=length）。
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runSelfcheck } from './eval-e2e-paired-selfcheck.mjs'

export function loadKey() {
  if (typeof process.env.DEEPSEEK_API_KEY === 'string' && process.env.DEEPSEEK_API_KEY.trim() !== '') return process.env.DEEPSEEK_API_KEY.trim()
  try {
    const text = readFileSync(join(homedir(), '.dsh', '.credentials.yaml'), 'utf8')
    const m = /DEEPSEEK_API_KEY\s*:\s*["']?([^"'\s]+)["']?/u.exec(text)
    return m ? m[1] : ''
  } catch { return '' }
}

function parseArgs(argv) {
  const out = { values: {}, flags: new Set() }
  const valueFlags = new Set(['--out', '--runs', '--model', '--max-tokens', '--budget', '--concurrency', '--tasks', '--with-search'])
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a.startsWith('--') && a.includes('=')) {
      const idx = a.indexOf('=')
      const k = a.slice(0, idx)
      if (valueFlags.has(k)) out.values[k] = a.slice(idx + 1); else out.flags.add(k)
    } else if (a === '--with-search' && (argv[i + 1] === undefined || argv[i + 1].startsWith('--'))) {
      out.values[a] = 'true'
    } else if (valueFlags.has(a)) {
      out.values[a] = argv[i + 1]; i += 1
    } else out.flags.add(a)
  }
  return out
}

function usage() {
  console.log([
    '用法: node packages/govern/scripts/eval-e2e-paired.mjs [选项]',
    '  （默认 / --selfcheck）  离线自检：黄金 20/20 + 空工作区/错误结果负控 20/20，不调用 API',
    '  --live                 真实调用模型跑成对 episode（需 DEEPSEEK_API_KEY）',
    '  --out <dir>            输出与缓存目录（默认系统临时目录下新建独立目录）',
    '  --runs <n>             每任务每臂重复次数（默认 3，即 20*2*3=120 episodes）',
    '  --model <id>           模型名（默认 deepseek-flash）',
    '  --max-tokens <n>       单请求 max_tokens（默认 4096）',
    '  --budget <n>           HTTP 请求硬预算上限（默认 700）',
    '  --concurrency <n>      并发 episode 数（默认 3）',
    '  --tasks T01,T02        只跑指定任务 id',
    '  --smoke                冒烟模式：仅 T02、T05 各 1 次',
    '  --with-search          governed 显式挂载 plugin_console_tool_search（默认 true，同生产 runtime）',
    '  --no-search            不挂载 tool_search（等价 --with-search=false；复现主报告 120 episode 实测口径）',
  ].join('\n'))
}

async function main() {
  const { values, flags } = parseArgs(process.argv.slice(2))
  if (flags.has('--help') || flags.has('-h')) { usage(); return }
  const outDir = values['--out'] ? resolve(values['--out']) : mkdtempSync(join(tmpdir(), 'eval-e2e-paired-'))
  mkdirSync(outDir, { recursive: true })
  const selfcheck = runSelfcheck(outDir)
  console.log(JSON.stringify({ mode: 'selfcheck', outDir, ...selfcheck }, null, 2))
  for (const [label, n] of [['黄金参考解通过', selfcheck.goldenPassed], ['空工作区拒绝', selfcheck.emptyRejected], ['伪造结果拒绝', selfcheck.wrongRejected]]) {
    console.log(`${label}: ${n}/${selfcheck.tasks}`)
  }
  if (!selfcheck.ok) {
    console.error('SELF-CHECK FAILED')
    process.exitCode = 1
    return
  }
  if (!flags.has('--live')) return
  const key = loadKey()
  if (!key) { console.error('Missing DEEPSEEK_API_KEY (set env or ~/.dsh/.credentials.yaml)'); process.exitCode = 2; return }
  const intVal = (k, d) => (values[k] !== undefined && Number.isFinite(Number(values[k])) ? Number(values[k]) : d)
  const { runLive } = await import('./eval-e2e-paired-runner.mjs')
  const withSearch = flags.has('--no-search') ? false
    : values['--with-search'] !== undefined ? !['false', '0', 'no'].includes(values['--with-search'].toLowerCase())
    : true
  const summary = await runLive({
    outDir, key, withSearch,
    model: values['--model'] || 'deepseek-flash',
    runs: intVal('--runs', 3),
    budget: intVal('--budget', 700),
    maxTokens: intVal('--max-tokens', 4096),
    concurrency: intVal('--concurrency', 3),
    smoke: flags.has('--smoke'),
    taskFilter: values['--tasks'] ? values['--tasks'].split(',').map((s) => s.trim()).filter(Boolean) : null,
  })
  console.log(JSON.stringify({ finishedLive: true, ...summary }, null, 2))
  if (summary.budgetExceeded) process.exitCode = 3
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exitCode = 1 })
}
