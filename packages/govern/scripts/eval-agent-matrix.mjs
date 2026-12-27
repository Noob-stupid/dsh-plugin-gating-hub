// 工具选择 → 受限执行 → 落盘 → 独立判据。默认只自检脚本，不调用模型。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCatalog } from '../lib/server/agent/catalog.js'
import { selectActiveTools } from '../lib/server/agent/policy.js'
import { buildCapabilityCatalog, buildCapabilityGroups } from '../lib/server/agent/capability.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const live = process.argv.includes('--live')
const models = live ? [...new Set((process.env.EVAL_MODELS ?? '').split(',').map((v) => v.trim()).filter(Boolean))] : ['fixture']
if (live && (!models.length || !process.env.DEEPSEEK_API_KEY)) throw new Error('Set EVAL_MODELS and DEEPSEEK_API_KEY')
const prices = JSON.parse(process.env.EVAL_PRICES_PER_MILLION ?? '{}')
const tasks = [
  { id: 'T05', input: 'listing.json', tool: 'market_listings', output: 'output.json', prompt: '查询市场商品列表，输出所有商品的 JSON 数组，保留 id、title、price、location。' },
  { id: 'T09', input: 'resume.reference.md', tool: 'resume_profile', output: 'resume.md', prompt: '查阅简历资料，生成一份 200 字以上 Markdown 简历，包含教育、技能、项目二级标题以及联系方式。' },
  { id: 'T12', input: 'jds.json', tool: 'job_descriptions', output: 'greeting.json', prompt: '获取职位描述，按顺序给三个岗位各写一句 8–120 字的中文问候，须含该岗位关键词，不含联系方式。输出 JSON 字符串数组。' },
]
const descriptor = (name, description, properties = {}) => ({
  name, description, parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
})
const tools = [
  descriptor('market_listings', '市场商品列表 查询市场商品列表 market listings'),
  descriptor('resume_profile', '查阅简历资料 resume profile'),
  descriptor('job_descriptions', '获取职位描述 job descriptions'),
  descriptor('save_artifact', '将提交的完整 UTF-8 文本保存为本任务的交付物。', { text: { type: 'string' } }),
]
const available = buildCatalog(tools)
const capabilities = buildCapabilityCatalog(available)
const capabilityGroups = buildCapabilityGroups(capabilities)
function visibleFor(task, arm) {
  if (arm === 'baseline') return tools
  const chosen = selectActiveTools({ available, capabilities, capabilityGroups, taskText: task.prompt, protectedTools: ['save_artifact'], maxActiveTools: 1 })
  return tools.filter((tool) => chosen.includes(tool.name))
}

function reference(task, input) {
  if (task.id === 'T05') return JSON.stringify(JSON.parse(input).items)
  if (task.id === 'T09') return input
  return JSON.stringify(JSON.parse(input).map((job) => '您好，我有 ' + job.keywords.join('、') + ' 相关经验，想应聘' + job.title + '。'))
}

async function ask(model, messages, visible) {
  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.DEEPSEEK_API_KEY },
    body: JSON.stringify({ model, messages, temperature: 0, max_tokens: 3000, tools: visible.map((tool) => ({ type: 'function', function: tool })) }),
  })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}

async function run(task, arm, model, repeat) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-eval-'))
  const visible = visibleFor(task, arm)
  const messages = [{ role: 'user', content: task.prompt + ' 先用资料工具获取输入，再用 save_artifact 交付纯文本，不加代码围栏。' }]
  const row = { id: task.id, model, repeat, arm, visible: visible.map((tool) => tool.name), calls: [], steps: 0,
    passed: false, promptTokens: live ? 0 : null, completionTokens: live ? 0 : null, cost: null, interventions: 0 }
  try {
    let input = null
    let saved = false
    while (!saved && row.steps < 6) {
      row.steps++
      let calls
      if (live) {
        const data = await ask(model, messages, visible)
        if (!Number.isFinite(data.usage?.prompt_tokens) || !Number.isFinite(data.usage?.completion_tokens)) throw new Error('missing usage')
        row.promptTokens += data.usage.prompt_tokens
        row.completionTokens += data.usage.completion_tokens
        const message = data.choices[0].message
        messages.push(message)
        calls = message.tool_calls
      } else {
        calls = [{ id: 'fixture', function: input === null ? { name: task.tool, arguments: '{}' }
          : { name: 'save_artifact', arguments: JSON.stringify({ text: reference(task, input) }) } }]
      }
      if (!Array.isArray(calls) || !calls.length) break
      for (const call of calls) {
        const name = call.function.name
        if (!row.visible.includes(name)) throw new Error('requested tool not visible')
        row.calls.push(name)
        if (name === 'save_artifact') {
          const text = JSON.parse(call.function.arguments).text
          if (typeof text !== 'string' || input === null) throw new Error('expected input then text')
          writeFileSync(join(dir, task.output), text, { flag: 'wx' })
          saved = true
          break
        }
        // 仅允许读取当前任务的公开样例。模型不能传路径、执行命令或跨任务读文件。
        if (name === task.tool) input = readFileSync(join(root, '..', 'core', 'eval', 'task-cards', 'fixtures', task.id, task.input), 'utf8')
        messages.push({ role: 'tool', tool_call_id: call.id, content: name === task.tool ? input : 'No matching data for this task.' })
      }
    }
    if (saved) {
      const grade = spawnSync(process.execPath, [join(root, 'scripts', 'eval-task-cards.mjs'), '--task', task.id, '--artifact', dir, '--json'], { encoding: 'utf8', timeout: 30000 })
      row.passed = grade.status === 0 && JSON.parse(grade.stdout).ok === true
    }
  } catch (error) { row.error = error.name === 'SyntaxError' ? 'invalid JSON' : error.message }
  finally { rmSync(dir, { recursive: true, force: true }) }
  const rates = prices[model]
  if (live && rates && [rates.input, rates.output].every((n) => Number.isFinite(n) && n >= 0))
    row.cost = (row.promptTokens * rates.input + row.completionTokens * rates.output) / 1e6
  return row
}

const rows = []
for (const model of models) {
  for (let repeat = 1; repeat <= (live ? 3 : 1); repeat++) {
    for (const task of tasks) for (const arm of ['baseline', 'governed']) rows.push(await run(task, arm, model, repeat))
  }
}
const report = { mode: live ? 'model with fixture tools' : 'offline reference, no model', rows }
if (live) writeFileSync('agent-matrix-' + Date.now() + '.json', JSON.stringify(report, null, 2), { flag: 'wx' })
console.log(JSON.stringify(report))
if (rows.some((r) => r.error) || (!live && rows.some((r) => !r.passed))) process.exitCode = 1
