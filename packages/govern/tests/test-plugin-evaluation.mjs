import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
const dir = mkdtempSync(join(tmpdir(), 'plugin-ab-'))
const script = fileURLToPath(new URL('../scripts/eval-plugin-ab.mjs', import.meta.url))
try {
  const run = (...args) => spawnSync(process.execPath, args, {
    cwd: dir, encoding: 'utf8', timeout: 20000,
    env: { ...process.env, DEEPSEEK_API_KEY: 'fixture', DRY: '0', DEEPSEEK_BASE_URL: 'http://127.0.0.1:1' },
  })
  const offline = run(script)
  assert.equal(offline.status, 0, offline.stderr)
  assert.equal(JSON.parse(offline.stdout).covered, 20)
  assert.deepEqual(readdirSync(dir), [])
  const catalog = [{ name: 'note_search', description: 'Search notes', parameters: {} }]
  const tasks = [{ id: 'one', text: 'search notes', expected: ['note_search'] }]
  writeFileSync(join(dir, 'catalog.json'), JSON.stringify(catalog))
  writeFileSync(join(dir, 'tasks.json'), JSON.stringify(tasks))
  const args = ['--live', '--catalog', 'catalog.json', '--tasks', 'tasks.json', '--models', 'fixture-A,fixture-B']
  assert.match(run(script, ...args).stderr, /Explicit --share-catalog/)
  const preload = join(dir, 'offline.mjs')
  writeFileSync(preload, `globalThis.fetch = async () => ({ ok: true, json: async () => ({
    choices: [{ message: { content: JSON.stringify({ tools: ['note_search'] }) } }], usage: { prompt_tokens: 33 },
  }) })`)
  const result = run('--import', pathToFileURL(preload).href, script, ...args, '--share-catalog')
  assert.equal(result.status, 0, result.stderr)
  const reports = readdirSync(dir).filter((n) => n.startsWith('plugin-ab-'))
  assert.equal(reports.length, 2)
  for (const file of reports) {
    const report = JSON.parse(readFileSync(join(dir, file)))
    assert.equal(report.results.length, 6)
    assert.deepEqual(report.summary.governed.successRange, [1, 1])
    assert.equal(report.savedPct, 0)
  }
  console.log('PASS 20 tasks, offline defaults, explicit sharing, two mock models × three repeats × two arms')
} finally { rmSync(dir, { recursive: true, force: true }) }
