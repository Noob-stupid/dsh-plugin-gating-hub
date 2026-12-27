// 最小 Agent runner（2026-12-12）：在 temp workspace 里真实调用模型 + 工具，产出任务卡要求 artifact。
// 仅覆盖 T05/T09/T12；T18/T19 是测试型任务，直接由 eval-task-cards.mjs 跑。
// 用法：node scripts/eval-agent-tasks.mjs --tasks T05,T09,T12 --runs 1
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..')
const FIX = join(REPO, '..', 'core', 'eval', 'task-cards', 'fixtures')
const BASE = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'
const MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
const KEY = loadKey()
if (KEY === '') { console.error('没有 DEEPSEEK_API_KEY'); process.exit(2) }
function loadKey() {
  if (typeof process.env.DEEPSEEK_API_KEY === 'string' && process.env.DEEPSEEK_API_KEY.trim() !== '') return process.env.DEEPSEEK_API_KEY.trim()
  try {
    const text = readFileSync(join(homedir(), '.dsh', '.credentials.yaml'), 'utf8')
    const m = /DEEPSEEK_API_KEY\s*:\s*["']?([^"'\s]+)["']?/u.exec(text)
    return m ? m[1] : ''
  } catch { return '' }
}

const TOOLS = [
  { type: 'function', function: { name: 'pwsh', description: 'Run a PowerShell command in the workspace.', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'], additionalProperties: false } } },
  { type: 'function', function: { name: 'read', description: 'Read a UTF-8 text file in the workspace.', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } } },
  { type: 'function', function: { name: 'write', description: 'Write a UTF-8 text file in the workspace.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'], additionalProperties: false } } },
]

function inside(root, p) {
  const abs = resolve(root, p)
  const rel = relative(root, abs)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)) ? abs : null
}
function runTool(root, name, args) {
  try {
    if (name === 'pwsh') {
      const out = spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', ['-NoProfile', '-Command', String(args.command ?? '')], { cwd: root, encoding: 'utf8', timeout: 30000 })
      return { ok: out.status === 0, text: ((out.stdout ?? '') + (out.stderr ?? '')).slice(0, 4000), status: out.status }
    }
    if (name === 'read') {
      const p = inside(root, String(args.path ?? ''))
      if (p === null) return { ok: false, text: 'path outside workspace' }
      return { ok: true, text: readFileSync(p, 'utf8').slice(0, 8000) }
    }
    if (name === 'write') {
      const p = inside(root, String(args.path ?? ''))
      if (p === null) return { ok: false, text: 'path outside workspace' }
      mkdirSync(dirname(p), { recursive: true })
      writeFileSync(p, String(args.content ?? ''), 'utf8')
      return { ok: true, text: 'written ' + relative(root, p) }
    }
    return { ok: false, text: 'unknown tool ' + name }
  } catch (e) { return { ok: false, text: String(e?.message ?? e) } }
}

const PROMPTS = {
  T05: '工作区里有 listing.json（同城服务列表）。请写一个 output.json：数组，至少 10 条，每条含 id/title/price/location。完成后回复 DONE。',
  T09: '请在工作区写 resume.md：包含 # 姓名、## 教育、## 技能、## 项目，至少 200 个字符，包含一个邮箱或 GitHub 链接。内容自拟但必须像一份可投递简历。完成后回复 DONE。',
  T12: '工作区有 jds.json（3 个岗位）和 resume.txt。请写 greeting.json：3 条打招呼语，数组；第 i 条必须包含 jds[i].keywords 里的至少一个词，长度 8–120 字，不能含手机号或邮箱。完成后回复 DONE。',
}
const FIXTURES = { T05: ['listing.json'], T09: [], T12: ['jds.json', 'resume.txt'] }

async function ask(messages) {
  const res = await fetch(BASE.replace(/\/$/u, '') + '/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
    body: JSON.stringify({ model: MODEL, temperature: 0, tools: TOOLS, tool_choice: 'auto', messages }),
    signal: AbortSignal.timeout(120000),
  })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 300))
  return res.json()
}

async function solve(task, root) {
  const messages = [
    { role: 'system', content: '你是一个执行任务的 Agent。只使用提供的工具；不要向用户提问。工作区就是当前目录。' },
    { role: 'user', content: PROMPTS[task] },
  ]
  let tokens = 0
  let steps = 0
  let final = ''
  const calls = []
  while (steps < 10) {
    steps += 1
    const data = await ask(messages)
    tokens += data?.usage?.prompt_tokens ?? 0
    const msg = data?.choices?.[0]?.message ?? {}
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      messages.push(msg)
      for (const call of msg.tool_calls) {
        const name = call?.function?.name
        let args = {}
        try { args = JSON.parse(call?.function?.arguments ?? '{}') } catch {}
        calls.push(name)
        const out = runTool(root, name, args)
        messages.push({ role: 'tool', tool_call_id: call.id, content: out.text })
      }
      continue
    }
    final = String(msg.content ?? '')
    break
  }
  return { ok: steps < 10, steps, tokens, tools: calls, final }
}

function prepare(task, root) {
  mkdirSync(root, { recursive: true })
  for (const file of FIXTURES[task] ?? []) cpSync(join(FIX, task, file), join(root, file))
}

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback }
const tasks = arg('--tasks', 'T05,T09,T12').split(',').map((s) => s.trim()).filter(Boolean)
const runs = Number(arg('--runs', '1'))
const all = []
for (const task of tasks) {
  for (let run = 1; run <= runs; run += 1) {
    const root = mkdtempSync(join(tmpdir(), 'agent-task-' + task + '-'))
    try {
      prepare(task, root)
      const s = await solve(task, root)
      const g = spawnSync(process.execPath, [join(REPO, 'scripts', 'eval-task-cards.mjs'), '--task', task, '--artifact', root, '--json'], { cwd: REPO, encoding: 'utf8', timeout: 120000 })
      let grade = null
      try { grade = JSON.parse((g.stdout ?? '').trim().split(/\n/).slice(-200).join('\n')) } catch { grade = { ok: false, checks: [] } }
      const row = { task, run, arm: 'baseline', solve: s, grade: { ok: grade?.ok === true, checks: grade?.checks ?? [] }, artifact: root }
      all.push(row)
      console.log(JSON.stringify({ task, run, ok: grade?.ok === true, steps: s.steps, tokens: s.tokens, tools: s.tools }))
    } finally { /* 保留 artifact 便于复核 */ }
  }
}
mkdirSync(join(REPO, 'docs'), { recursive: true })
writeFileSync(join(REPO, 'docs', 'agent-task-run-20261212.json'), JSON.stringify(all, null, 2) + '\n', 'utf8')
console.log('wrote docs/agent-task-run-20261212.json')
