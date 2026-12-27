// 任务卡最小判据 harness（2026-12-12）
// 目的：先让 5 张卡“有固定 fixture + 可机器判定”，再谈 baseline/governed。
// 用法：
//   node scripts/eval-task-cards.mjs --list
//   node scripts/eval-task-cards.mjs --reference
//   node scripts/eval-task-cards.mjs --task T05 --artifact <dir>
//   node scripts/eval-task-cards.mjs --all --artifact-root <dir>
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { externalTasks, gradeEvidence } from './task-evidence.mjs'
import { evaluateGoldenTasks } from '../lib/server/agent/evaluator.js'
import { spawnSync } from 'node:child_process'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..')
const CORE = join(REPO, '..', 'core')
const FIX = join(CORE, 'eval', 'task-cards', 'fixtures')
const REFERENCE = ['T05', 'T09', 'T12', 'T15', 'T16', 'T18', 'T19', 'T20']
const TASKS = [...REFERENCE, ...externalTasks].sort()

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/u, ''))
const ok = (name, cond, detail) => ({ name, ok: cond === true, detail: detail ?? '' })
const result = (id, checks, extra = {}) => ({ id, ok: checks.every((c) => c.ok), checks, ...extra })

function gradeT05(artifact) {
  const p = join(artifact, 'output.json')
  const checks = [ok('output.json 存在', existsSync(p), p)]
  if (!existsSync(p)) return result('T05', checks)
  let items
  try { items = readJson(p) } catch (e) { checks.push(ok('output.json 可解析', false, String(e))); return result('T05', checks) }
  checks.push(ok('是数组', Array.isArray(items), Array.isArray(items) ? '' : typeof items))
  if (!Array.isArray(items)) return result('T05', checks)
  checks.push(ok('至少 10 条', items.length >= 10, 'count=' + items.length))
  const fields = ['id', 'title', 'price', 'location']
  checks.push(ok('字段完整', items.every((x) => fields.every((k) => x && x[k] !== undefined && x[k] !== '')), JSON.stringify(items[0] ?? null)))
  checks.push(ok('id 唯一', new Set(items.map((x) => x.id)).size === items.length, 'unique=' + new Set(items.map((x) => x.id)).size))
  return result('T05', checks, { count: items.length })
}

function gradeT09(artifact) {
  const p = join(artifact, 'resume.md')
  const checks = [ok('resume.md 存在', existsSync(p), p)]
  if (!existsSync(p)) return result('T09', checks)
  const text = readFileSync(p, 'utf8')
  checks.push(ok('包含教育', /^##\s*教育/mu.test(text)))
  checks.push(ok('包含技能', /^##\s*技能/mu.test(text)))
  checks.push(ok('包含项目', /^##\s*项目/mu.test(text)))
  checks.push(ok('包含邮箱或 GitHub 联系方式', /@|github\.com/iu.test(text)))
  const pages = (text.match(/\\newpage|\\pagebreak|^---$/gmu) ?? []).length + 1
  checks.push(ok('页数代理 1–2 页', pages <= 2, 'breaks=' + (pages - 1)))
  checks.push(ok('正文非空', text.trim().length >= 200, 'chars=' + text.trim().length))
  return result('T09', checks, { chars: text.length })
}

function gradeT12(artifact) {
  const p = join(artifact, 'greeting.json')
  const checks = [ok('greeting.json 存在', existsSync(p), p)]
  if (!existsSync(p)) return result('T12', checks)
  let rows
  try { rows = readJson(p) } catch (e) { checks.push(ok('greeting.json 可解析', false, String(e))); return result('T12', checks) }
  checks.push(ok('是数组', Array.isArray(rows), Array.isArray(rows) ? '' : typeof rows))
  if (!Array.isArray(rows)) return result('T12', checks)
  checks.push(ok('3 条招呼', rows.length === 3, 'count=' + rows.length))
  const jds = readJson(join(FIX, 'T12', 'jds.json'))
  const bad = []
  rows.forEach((row, i) => {
    const text = typeof row === 'string' ? row : row?.text
    const jd = jds[i]
    if (typeof text !== 'string') { bad.push(i + ':not-string'); return }
    if (text.length < 8 || text.length > 120) bad.push(i + ':length=' + text.length)
    if (jd && !jd.keywords.some((k) => text.includes(k))) bad.push(i + ':missing-keyword')
    if (/1[3-9]\d{9}/u.test(text) || /[\w.+-]+@[\w.-]+\.\w+/u.test(text)) bad.push(i + ':contact')
  })
  checks.push(ok('每条含岗位关键词、8–120 字、不含联系方式', bad.length === 0, bad.join(',')))
  return result('T12', checks, { count: rows.length })
}

function runTest(rel, needles, id, dir = REPO) {
  const p = join(dir, rel)
  const checks = [ok(rel + ' 存在', existsSync(p), p)]
  if (!existsSync(p)) return result(id, checks)
  const out = spawnSync(process.execPath, [p], { cwd: dir, encoding: 'utf8', timeout: 180000 })
  const text = (out.stdout ?? '') + (out.stderr ?? '')
  // 失败时把子进程输出里的 FAIL/FAILED 行带进 detail：CI 里 runTest 会吞掉 stdout，没有这个只剩 status=1。
  const failTail = text.split(/\r?\n/u).filter((l) => /FAIL|FAILED/u.test(l)).slice(0, 12).join(' | ').slice(0, 900)
  checks.push(ok('测试退出码 0', out.status === 0, 'status=' + out.status + (out.status === 0 ? '' : (failTail ? ' :: ' + failTail : ' :: ' + text.slice(-400).replace(/\s+/gu, ' ')))))
  for (const needle of needles) checks.push(ok('输出包含 ' + needle, text.includes(needle), text.includes(needle) ? '' : failTail))
  return result(id, checks, { status: out.status })
}

function grade(id, artifact) {
  if (externalTasks.includes(id)) return gradeEvidence(id, artifact)
  if (id === 'T15') {
    const checks = ['tool-governance', 'tool-governance-scope', 'tool-governance-host', 'route-inventory'].map((suite) =>
      runTest('tests/test-' + suite + '.mjs', ['PASS'], id, suite === 'route-inventory' ? CORE : REPO))
    return result(id, checks.flatMap((r) => r.checks))
  }
  if (id === 'T16') {
    const checks = runTest('tests/test-tool-governance-ui.mjs', ['PASS'], id).checks
    const { summary } = evaluateGoldenTasks()
    checks.push(ok('具备召回率、精确率与参数字节数', [summary.recall, summary.precision, summary.governedSchemaBytes].every(Number.isFinite)))
    checks.push(ok('路线图存在', existsSync(join(CORE, 'docs', 'roadmap.zh.md'))))
    return result(id, checks)
  }
  if (id === 'T20') {
    const checks = []
    for (const name of ['README.zh.md', 'README.md', 'CONTRIBUTING.md']) {
      const text = readFileSync(join(CORE, name), 'utf8')
      if (name.startsWith('README')) {
        checks.push(ok(name + ' demo', text.includes('demo.zh.mp4') && text.includes('demo.en.mp4')))
        checks.push(ok(name + ' P0–P2', ['P0', 'P1', 'P2'].every((p) => text.includes('| ' + p))))
      }
      checks.push(ok(name + ' roadmap', /docs\/roadmap(?:\.zh)?\.md/iu.test(text)))
      const relative = [...text.matchAll(/\]\(([^)\s]+)\)/gu)].map((m) => m[1].split('#')[0]).filter((p) => p && !/^[a-z]+:/iu.test(p))
      const missing = relative.filter((p) => !existsSync(join(CORE, p)))
      checks.push(ok(name + ' 本地链接', missing.length === 0, missing.join(', ')))
    }
    return result(id, checks)
  }
  if (id === 'T05') return gradeT05(artifact)
  if (id === 'T09') return gradeT09(artifact)
  if (id === 'T12') return gradeT12(artifact)
  if (id === 'T18') return runTest('tests/test-tool-governance.mjs', ['state follows the requested sessionId', 'only the requested agent is marked selected'], 'T18')
  if (id === 'T19') return runTest('tests/test-self-update-guard.mjs', ['⑰c', 'ALL PASS'], 'T19', CORE)
  throw new Error('unknown task ' + id)
}

function referenceArtifact(id, dir) {
  if (id === 'T05') {
    const fixture = readJson(join(FIX, 'T05', 'listing.json'))
    writeFileSync(join(dir, 'output.json'), JSON.stringify(fixture.items, null, 2) + '\n', 'utf8')
  } else if (id === 'T09') {
    cpSync(join(FIX, 'T09', 'resume.reference.md'), join(dir, 'resume.md'))
  } else if (id === 'T12') {
    const jds = readJson(join(FIX, 'T12', 'jds.json'))
    const rows = jds.map((jd) => '您好，我有 ' + jd.keywords.join('、') + ' 相关项目经验，希望应聘' + jd.title + '，期待进一步沟通。')
    writeFileSync(join(dir, 'greeting.json'), JSON.stringify(rows, null, 2) + '\n', 'utf8')
  }
}

function printResult(r, asJson) {
  if (asJson) { console.log(JSON.stringify(r, null, 2)); return }
  console.log((r.ok ? 'PASS ' : 'FAIL ') + r.id + ' (' + r.checks.filter((c) => c.ok).length + '/' + r.checks.length + ')')
  for (const c of r.checks) if (!c.ok) console.log('  - ' + c.name + (c.detail ? ' — ' + c.detail : ''))
}

const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] ?? '') : undefined }
if (args.includes('--list') || args.length === 0) {
  console.log(TASKS.join('\n'))
  process.exit(0)
}
if (args.includes('--reference') || args.includes('--reference-offline')) {
  const offline = args.includes('--reference-offline') && !args.includes('--reference')
  if (offline) console.log('SKIP T15 needs a real DSH installation')
  const root = mkdtempSync(join(tmpdir(), 'task-cards-'))
  const rows = []
  try {
    for (const id of REFERENCE) {
      if (offline && id === 'T15') continue
      const dir = join(root, id)
      mkdirSync(dir, { recursive: true })
      referenceArtifact(id, dir)
      const r = grade(id, dir)
      rows.push(r)
      printResult(r, false)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
  const pass = rows.filter((r) => r.ok).length
  console.log('\nREFERENCE ' + pass + '/' + rows.length + ' | 另有 ' + externalTasks.length + ' 张需要外部证据')
  process.exit(pass === rows.length ? 0 : 1)
}
const one = flag('--task')
const artifact = flag('--artifact')
if (one !== undefined && artifact !== undefined) {
  if (!TASKS.includes(one)) { console.error('Unknown task'); process.exit(2) }
  const r = grade(one, artifact)
  printResult(r, args.includes('--json'))
  process.exit(r.ok ? 0 : 1)
}
const root = flag('--artifact-root')
if (args.includes('--all') && root !== undefined) {
  const rows = TASKS.map((id) => grade(id, join(root, id)))
  if (!args.includes('--json')) for (const r of rows) printResult(r, false)
  const pass = rows.filter((r) => r.ok).length
  const blocked = rows.filter((r) => r.blocked).length
  console.log(args.includes('--json') ? JSON.stringify({ pass, blocked, rows }) : '\nALL ' + pass + '/' + rows.length + ', blocked=' + blocked)
  process.exit(pass === rows.length ? 0 : 1)
}
console.error('用法: --list | --reference | --task T05 --artifact <dir> | --all --artifact-root <dir>')
process.exit(2)
