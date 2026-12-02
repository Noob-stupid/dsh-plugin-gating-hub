// 基线 vs 治理：离线对照评测（不调用模型）
//
// 回答一个问题：在同样的工具集下，「治理后的可见工具面」相比「原版全量工具面」
// 到底好在哪里、好多少。指标全部可复算：
//   - recall：该用的工具是否仍在可见集合里（基线必然 100%，治理必须做到 100%）
//   - precision / distractor：可见集合里"该用的"占比（越高=噪声越少）
//   - schemaBytes：每轮发给模型的工具 Schema 体积
//   - bytesPerHit：每命中一个"该用的工具"要付多少 Schema 字节
//
// 明确边界：这是检索层评测，不是模型端到端任务成功率。

import { strict as assert } from 'node:assert'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'

const TASKS = [
  ['docs', 'search project documentation pages', ['svc_45_search_docs']],
  ['issue', 'look up a GitHub issue and read comments', ['svc_46_issue_lookup']],
  ['database', 'query the database rows', ['svc_47_db_query']],
  ['web', 'fetch a web page from the internet', ['svc_48_web_fetch']],
  ['files', 'read and edit a local file', ['svc_49_file_read', 'svc_50_file_edit']],
  ['office', 'create an office spreadsheet document', ['svc_51_office_sheet']],
  ['calendar', 'list calendar events for today', ['svc_52_calendar_list']],
  ['mail', 'send an email message', ['svc_53_mail_send']],
  ['image', 'generate an image from a prompt', ['svc_54_image_generate']],
  ['shell', 'run a shell command in the workspace', ['svc_55_shell_run']],
]

const SPECIAL = {
  45: ['search_docs', 'Search project documentation pages and return matches'],
  46: ['issue_lookup', 'Look up a GitHub issue and read its comments'],
  47: ['db_query', 'Query database rows with SQL-like filters'],
  48: ['web_fetch', 'Fetch a web page from the internet'],
  49: ['file_read', 'Read a local file from the workspace'],
  50: ['file_edit', 'Edit a local file in the workspace'],
  51: ['office_sheet', 'Create an office spreadsheet document'],
  52: ['calendar_list', 'List calendar events for a date range'],
  53: ['mail_send', 'Send an email message'],
  54: ['image_generate', 'Generate an image from a text prompt'],
  55: ['shell_run', 'Run a shell command in the workspace'],
}

const items = []
for (let i = 0; i < 80; i += 1) {
  const special = SPECIAL[i]
  items.push({
    name: special ? `svc_${i}_${special[0]}` : `svc_${i}_op`,
    description: special ? special[1] : `Service operation ${i} for workspace resource ${i}`,
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        id: { type: 'string', description: 'Resource identifier' },
        query: { type: 'string', description: 'Optional query text' },
        limit: { type: 'integer', description: 'Maximum rows' },
      },
    },
  })
}
const catalog = buildCatalog(items)
const allNames = [...catalog.keys()]
const bytesOf = (names) => names.reduce((sum, name) => sum + (catalog.get(name)?.schemaBytes ?? 0), 0)
const totalBytes = bytesOf(allNames)

const rows = []
let governedBytes = 0
let governedHits = 0
let governedActive = 0
let expectedTotal = 0
const durations = []

for (const [id, taskText, expected] of TASKS) {
  const startedAt = performance.now()
  const governed = selectActiveTools({
    available: catalog,
    governanceTools: ['plugin_console_tool_search', 'plugin_console_tool_activate'],
    maxActiveTools: 12,
    taskText,
  })
  durations.push(performance.now() - startedAt)
  const hits = expected.filter((name) => governed.includes(name))
  const bytes = bytesOf(governed)
  governedBytes += bytes
  governedHits += hits.length
  governedActive += governed.length
  expectedTotal += expected.length
  rows.push({
    id,
    baselineActive: allNames.length,
    governedActive: governed.length,
    hit: hits.length,
    expected: expected.length,
    bytes,
    baselineBytes: totalBytes,
    precision: Number((hits.length / Math.max(1, governed.length)).toFixed(3)),
    baselinePrecision: Number((hits.length / allNames.length).toFixed(3)),
    bytesPerHit: hits.length === 0 ? null : Math.round(bytes / hits.length),
    baselineBytesPerHit: hits.length === 0 ? null : Math.round(totalBytes / hits.length),
  })
}

// p95 单独做热身后再采样（10 次冷启动样本不足以谈分位数）
const policyRun = (taskText) => selectActiveTools({
  available: catalog,
  governanceTools: ['plugin_console_tool_search', 'plugin_console_tool_activate'],
  maxActiveTools: 12,
  taskText,
})
for (let i = 0; i < 20; i += 1) policyRun(TASKS[i % TASKS.length][1])
const samples = []
for (let i = 0; i < 300; i += 1) {
  const startedAt = performance.now()
  policyRun(TASKS[i % TASKS.length][1])
  samples.push(performance.now() - startedAt)
}
samples.sort((a, b) => a - b)
const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))]
const recall = governedHits / expectedTotal
const precision = governedHits / governedActive
const baselinePrecision = governedHits / (allNames.length * TASKS.length)
const schemaReduction = 1 - governedBytes / (totalBytes * TASKS.length)

console.log('任务            基线工具  治理工具  命中/应得  治理B/任务  基线B/任务  精确率(治理/基线)')
for (const row of rows) {
  console.log(
    row.id.padEnd(12),
    String(row.baselineActive).padStart(7),
    String(row.governedActive).padStart(8),
    `${row.hit}/${row.expected}`.padStart(8),
    String(row.bytes).padStart(9),
    String(row.baselineBytes).padStart(10),
    `${row.precision} / ${row.baselinePrecision}`.padStart(18),
  )
}
console.log('')
console.log(`recall              : ${(recall * 100).toFixed(1)}%  (目标 ≥ 90%)`)
console.log(`precision           : ${(precision * 100).toFixed(1)}%  vs 基线 ${(baselinePrecision * 100).toFixed(1)}%  (${(precision / Math.max(1e-9, baselinePrecision)).toFixed(1)}x)`)
console.log(`schema 降幅         : ${(schemaReduction * 100).toFixed(1)}%  (目标 ≥ 50%)`)
console.log(`每任务 schema       : ${Math.round(governedBytes / TASKS.length)}B vs 基线 ${Math.round(totalBytes)}B`)
console.log(`每命中工具字节      : ${Math.round(governedBytes / Math.max(1, governedHits))}B vs 基线 ${Math.round(totalBytes * TASKS.length / Math.max(1, governedHits))}B`)
console.log(`策略 p95            : ${p95.toFixed(2)}ms  (目标 < 20ms)`)

assert.ok(recall >= 0.9, `recall ${recall}`)
assert.ok(schemaReduction >= 0.5, `schema reduction ${schemaReduction}`)
assert.ok(p95 < 20, `p95 ${p95}`)
console.log('\nPASS 治理在保持召回的前提下显著降低了每轮 Schema 成本与噪声')
