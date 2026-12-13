import { buildCoreRowPlan } from '../lib/server/domain/core-rows.js'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, realpathSync } from 'node:fs'
import { previewAlignment, applyAlignment } from '../lib/server/domain/core-alignment.js'
import { diffLockfile } from '../lib/server/domain/lockfile-health.js'
const root = mkdtempSync(join(tmpdir(), 'dsh-core-plan-'))
const write = (path, data) => writeFileSync(path, data, 'utf8')
const read = (path) => readFileSync(path, 'utf8')
try {
  const profile = join(root, 'profile')
  const framework = join(root, 'framework', 'node_modules')
  const name = '@deepseek-ai/dsh-example'
  const local = join(profile, 'node_modules', name)
  const source = join(framework, name)
  const options = { profile, framework, name }
  for (const [dir, module, version] of [[local, name, '0.1.0'], [source, name, '0.2.0'], [join(framework, '@deepseek-ai/dsh'), '@deepseek-ai/dsh', '0.2.0']]) {
    mkdirSync(join(dir, 'lib'), { recursive: true })
    write(join(dir, 'package.json'), JSON.stringify({ name: module, version }))
    write(join(dir, 'lib/bin.js'), '// fixture')
  }
  const original = JSON.stringify({ dependencies: { [name]: '0.1.0' } })
  const pin = "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@deepseek-ai/dsh-example':\n        specifier: 0.1.0\n        version: 0.1.0\n"
  const patch = '- id: custom\n  disabled: true\n'
  const manifestPath = join(profile, 'package.json')
  const lockPath = join(profile, 'pnpm-lock.yaml')
  const patchPath = join(profile, 'cordis.patch.yml')
  write(manifestPath, original)
  write(lockPath, pin)
  write(patchPath, patch)
  const panel = buildCoreRowPlan({ dshDir: join(framework, '@deepseek-ai/dsh'), profileDir: profile,
    patchText: '- id: sample\n  name: "@deepseek-ai/dsh-example"\n', entries: [{ enabled: false, rowId: 'sample', moduleName: name }] })
  assert.equal(panel.writable, false)
  assert.deepEqual(panel.rows.map((r) => r.kind), ['profile-dep', 'patch-row', 'blocked-row'])
  assert.ok(panel.rows.every((r) => r.currentVersion === '0.1.0' && r.targetVersion === '0.2.0'))
  const before = readdirSync(profile)
  const plan = previewAlignment(options)
  assert.deepEqual(readdirSync(profile), before)
  assert.equal(plan.target, '0.2.0')
  assert.throws(() => applyAlignment(options), /confirmation/)
  assert.throws(() => previewAlignment({ ...options, name: 'other' }), /Only named/)
  write(patchPath, patch + '# changed')
  assert.throws(() => applyAlignment({ ...options, confirm: plan.digest }), /stale/)
  write(patchPath, patch)
  const confirmed = { ...options, confirm: plan.digest }
  assert.throws(() => applyAlignment(confirmed, { verify() { throw new Error('injected') } }), /injected.*No changes left active/)
  assert.equal(read(manifestPath), original)
  assert.equal(read(lockPath), pin)
  assert.equal(read(patchPath), patch)
  assert.equal(previewAlignment(options).digest, plan.digest)
  const result = applyAlignment(confirmed)
  assert.equal(read(join(result.backup, 'package.json')), original)
  assert.equal(read(join(result.backup, 'pnpm-lock.yaml')), pin)
  assert.equal(read(join(result.backup, 'cordis.patch.yml')), patch)
  assert.equal(JSON.parse(read(join(result.backup, 'previous/package.json'))).version, '0.1.0')
  assert.equal(realpathSync(local), realpathSync(source))
  assert.equal(read(patchPath), patch)
  assert.equal(diffLockfile({ manifestText: read(manifestPath), lockText: read(lockPath) }).upToDate, true)
  assert.throws(() => applyAlignment(confirmed), /Already aligned/)
  console.log('PASS read-only preview, explicit confirmation, stale plan, rollback, link, importer, unchanged patch')
} finally { rmSync(root, { recursive: true, force: true }) }
