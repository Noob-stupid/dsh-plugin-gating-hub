import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extensions } from '../lib/server/domain/extensions.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const CORE = join(HERE, '..')
const REPO = join(CORE, '..', '..')

const read = (...parts) => readFileSync(join(CORE, ...parts), 'utf8')
const walkJs = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walkJs(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : [])

test('core owns the generic extension surface and contains no governance implementation', () => {
  const client = read('lib', 'client.js')
  const host = read('lib', 'index.js')
  const routes = read('lib', 'server', 'routes', 'index.js')
  const manifest = JSON.parse(read('package.json'))
  const catalog = JSON.parse(read('extensions.json'))
  assert.deepEqual(catalog.entries.map((entry) => entry.id), ['govern'])
  assert.doesNotMatch(client, /tool-governance|ToolGovernanceSection|toolGovern\w+|pc_gov\w+|groupVisibleTools|planStepText|VISIBLE_CORE_TOOLS|useCurrentSessionId/)
  assert.equal([...client.matchAll(/const extensions = useConsoleExtensions\(\)/g)].length, 2)
  assert.ok(client.includes('Symbol.for("dsh.console.extensions.v1")') && client.includes('pc-console-extensions-change'))
  assert.ok(client.includes('el(Toolbar, { t, styles, call, copyToClipboard, useSessions })') && client.includes('el(Inline, {') && client.includes('onMarketJump: (query) => setSection("market", query)'))
  const add = client.indexOf('el(FeatureAddButton, { key: "core:feature-manager", t })')
  assert.ok(add > client.indexOf('...extensions.map(({ id, Toolbar })'), 'add/manage should follow the optional toolbar entries')
  assert.match(client.slice(add, add + 200), /^el\(FeatureAddButton, \{ key: "core:feature-manager", t \}\)\)\s*\: null,/)
  assert.ok(client.includes('consoleExt_contribute') && client.includes('consoleExt_contributeLink') && client.includes('data-contribute-hint'))
  assert.ok(client.includes('data-third-party-warning'))
  assert.ok(!JSON.stringify(manifest).includes(catalog.entries[0].name), 'core manifest must not depend on governance package')
  assert.equal(manifest.private, undefined)
  assert.ok(manifest.exports['./locale/*.json'] && manifest.files.includes('locale/*.json'))
  assert.ok(manifest.files.includes('extensions.json') && manifest.files.includes('community-extensions.json'))
  assert.ok(host.includes('ctx.effect(ownEventLoopMonitor') && host.includes('cleanupStaleFwTasks') && host.includes('autostartComponents'))
  assert.ok(routes.includes('routeExtensions') && routes.includes('startSelfAutoUpdateScheduler()'))
  assert.doesNotMatch(host, /startToolGovernance|server\/agent\//)
  for (const file of walkJs(join(CORE, 'lib'))) assert.ok(!readFileSync(file, 'utf8').includes('/tool-governance'), 'governance route leaked into core: ' + file)
})

test('core and govern advertise DSH >=0.1.5-rc.2 with no upper bound (0.4.0-rc.1 accepted)', () => {
  const core = JSON.parse(read('package.json'))
  const govern = JSON.parse(readFileSync(join(REPO, 'packages', 'govern', 'package.json'), 'utf8'))
  const catalog = JSON.parse(read('extensions.json'))
  assert.equal(core.engines.dsh, '>=0.1.5-rc.2')
  assert.equal(govern.engines.dsh, '>=0.1.5-rc.2')
  assert.match(core.engines.dsh, /^>=0\.1\.5-rc\.2$/u)
  assert.match(govern.engines.dsh, /^>=0\.1\.5-rc\.2$/u)
  assert.equal(catalog.entries[0].version, govern.version)
})

const entry = (id, name) => ({ id, name, version: '1.0.0', api: 1, title: { zh: '社区测试 ' + id, en: 'Community ' + id },
  description: { zh: '用于审核收录测试的本地夹具', en: 'Local fixture for reviewed extensions' },
  author: 'Test Author', repo: 'https://github.com/example/' + id, spec: 'https://example.invalid/' + id + '.tgz',
  permissions: ['读取测试夹具'], trust: 'official', sourceType: 'official' })

test('community catalogue: explicit confirmation, integrity check and rollback on an invalid package', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-extensions-unit-'))
  try {
    const root = join(scratch, 'packages', 'core')
    const profileDir = join(scratch, 'profile')
    mkdirSync(root, { recursive: true }); mkdirSync(join(profileDir, 'node_modules'), { recursive: true })
    writeFileSync(join(root, 'extensions.json'), JSON.stringify({ schema: 1, entries: [] }))
    writeFileSync(join(root, 'community-extensions.json'), JSON.stringify({ schema: 1, entries: [entry('notes', '@community/dsh-plugin-notes'), entry('bad', '@community/dsh-plugin-bad')] }))
    const records = new Map(), installs = [], removes = []
    const manifest = (name) => ({ name, version: '1.0.0', consoleExtension: name.endsWith('bad') ? undefined : { id: 'notes', api: 1 },
      dsh: { bundle: { patch: './cordis.patch.yml' } }, exports: { './client': './client.js' } })
    const manager = {
      async listBundles({ names }) { return names.map((name) => { const state = records.get(name) ?? { installed: false, enabled: false }; return { name, installed: state.installed, enabled: state.enabled, version: state.installed ? '1.0.0' : undefined, removable: state.installed } }) },
      async installBundle(spec, opts) {
        installs.push({ spec, opts }); assert.equal(opts.enabled, true); assert.equal(opts.expected.version, '1.0.0')
        const dir = join(profileDir, 'node_modules', ...opts.expected.name.split('/')); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest(opts.expected.name)))
        records.set(opts.expected.name, { installed: true, enabled: true }); return { application: 'applied' }
      },
      async setBundleEnabled(name, enabled) { records.set(name, { installed: true, enabled }); return { application: 'applied' } },
      async removeBundle(name) { removes.push(name); records.set(name, { installed: false, enabled: false }); return { application: 'applied' } },
    }
    const opts = { root, profileDir }
    const list = await extensions(manager, undefined, {}, opts)
    assert.deepEqual(list.entries.map((e) => e.id), ['community:notes', 'community:bad'])
    const notes = list.entries[0]
    assert.equal(notes.trust, 'community'); assert.equal(notes.sourceId, 'community'); assert.equal(notes.panelId, 'notes'); assert.equal(notes.author, 'Test Author'); assert.equal('spec' in notes, false)
    await assert.rejects(extensions(manager, { action: 'add', id: 'community:notes' }, {}, opts), (e) => e.status === 400 && /明确确认/.test(e.message))
    await assert.rejects(extensions(manager, { action: 'source-add', url: 'https://example.invalid/index.json' }, {}, opts), (e) => e.status === 400)
    await assert.rejects(extensions(manager, { action: 'add', id: 'community:notes', confirm: true, url: 'https://x.invalid/' }, {}, opts), (e) => e.status === 400)
    assert.equal(installs.length, 0)
    const added = await extensions(manager, { action: 'add', id: 'community:notes', confirm: true }, {}, opts)
    assert.equal(added.application, 'applied'); assert.equal(added.entries[0].installed, true)
    assert.deepEqual(installs, [{ spec: 'https://example.invalid/notes.tgz', opts: { enabled: true, expected: { name: '@community/dsh-plugin-notes', version: '1.0.0' } } }])
    assert.equal((await extensions(manager, { action: 'disable', id: 'community:notes' }, {}, opts)).entries[0].enabled, false)
    assert.equal((await extensions(manager, { action: 'enable', id: 'community:notes' }, {}, opts)).entries[0].enabled, true)
    await assert.rejects(extensions(manager, { action: 'remove', id: 'community:notes' }, {}, opts), (e) => e.status === 400)
    assert.equal((await extensions(manager, { action: 'remove', id: 'community:notes', confirm: true }, {}, opts)).entries[0].installed, false)
    await assert.rejects(extensions(manager, { action: 'add', id: 'community:bad', confirm: true }, {}, opts), (e) => e.status === 409 && /接入校验/.test(e.message) && /已撤回安装/.test(e.message))
    assert.equal(removes.at(-1), '@community/dsh-plugin-bad'); assert.equal(records.get('@community/dsh-plugin-bad')?.installed, false)
  } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 4 }) }
})

test('duplicate id/name, reserved console package and unvalidated directory fields are rejected', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-extensions-invalid-'))
  try {
    const root = join(scratch, 'packages', 'core'); mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'extensions.json'), JSON.stringify({ schema: 1, entries: [] }))
    const catalog = (entries) => writeFileSync(join(root, 'community-extensions.json'), JSON.stringify({ schema: 1, entries }))
    const manager = { async listBundles() { return [] } }
    catalog([entry('core', '@community/dsh-plugin-copycat')])
    await assert.rejects(extensions(manager, undefined, {}, { root }), (e) => e.status === 500)
    const ok = entry('good', '@community/dsh-plugin-good')
    catalog([ok, { ...ok, name: '@community/dsh-plugin-second' }])
    await assert.rejects(extensions(manager, undefined, {}, { root }), (e) => e.status === 500 && /重复/.test(e.message))
    catalog([{ ...ok, name: '@noob-stupid/dsh-plugin-console' }])
    await assert.rejects(extensions(manager, undefined, {}, { root }), (e) => e.status === 500)
  } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 4 }) }
})

test('the real catalogue preserves official governance and labels all reviewed third-party entries', async () => {
  const manager = { async listBundles({ names }) { return names.map((name) => ({ name, installed: false, enabled: false })) } }
  const list = await extensions(manager, undefined, {}, { root: CORE })
  const community = JSON.parse(read('community-extensions.json'))
  assert.equal(community.schema, 1)
  assert.equal(list.entries.length, 1 + community.entries.length)
  assert.equal(list.entries[0].id, 'govern'); assert.equal(list.entries[0].trust, 'official'); assert.equal(list.entries[0].panelId, 'govern')
  assert.equal(list.entries[0].name, '@noob-stupid/dsh-plugin-tool-govern')
  assert.deepEqual(list.entries.slice(1).map(({ id, trust, name, version }) => ({ id, trust, name, version })),
    community.entries.map(({ id, name, version }) => ({ id: 'community:' + id, trust: 'community', name, version })))
})

test('official local sibling package can be added via its file: spec', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-extensions-official-'))
  try {
    const profileDir = join(scratch, 'profile'); mkdirSync(profileDir, { recursive: true })
    const govern = JSON.parse(readFileSync(join(REPO, 'packages', 'govern', 'package.json'), 'utf8'))
    let installed = { installed: false, enabled: false }, spec = null
    const manager = {
      async listBundles({ names }) { return names.map((name) => ({ name, ...installed, version: installed.installed ? govern.version : undefined, removable: installed.installed })) },
      async installBundle(value, opts) {
        spec = value
        assert.equal(opts.enabled, true); assert.equal(opts.expected.name, govern.name); assert.equal(opts.expected.version, govern.version)
        const dir = join(profileDir, 'node_modules', ...govern.name.split('/')); mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: govern.name, version: govern.version, consoleExtension: { id: 'govern', api: 1 }, dsh: { bundle: { patch: './cordis.patch.yml' } }, exports: { './client': './client.js' } }))
        installed = { installed: true, enabled: true }; return { application: 'applied' }
      },
      async setBundleEnabled(name, enabled) { installed.enabled = enabled; return { application: 'applied' } },
      async removeBundle() { installed = { installed: false, enabled: false }; return { application: 'applied' } },
    }
    const result = await extensions(manager, { action: 'add', id: 'govern' }, {}, { root: CORE, profileDir })
    assert.equal(result.application, 'applied')
    assert.match(spec, /^file:.*[\\/]govern$/u)
    assert.equal(result.entries[0].installed, true)
  } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 4 }) }
})

test('community review validates pins, installed compatibility and uninstall leftovers without loading code', async () => {
  const { checkCommunity } = await import('../scripts/check-community.mjs')
  const root = mkdtempSync(join(tmpdir(), 'dsh-intake-'))
  try {
    const candidate = entry('word-count', '@community-preview/dsh-plugin-word-counter')
    const profile = join(root, 'profile')
    const pkg = join(profile, 'node_modules', candidate.name)
    const write = (file, obj) => writeFileSync(file, JSON.stringify(obj))
    const update = () => write(join(root, 'community-extensions.json'), { schema: 1, entries: [candidate] })
    write(join(root, 'extensions.json'), { schema: 1, entries: [] })
    update()
    await assert.rejects(checkCommunity({ root }), /pin/)
    candidate.spec = candidate.name + '@1.0.0'
    update()
    assert.equal((await checkCommunity({ root })).entries, 1)
    cpSync(join(HERE, 'fixtures', 'community-widget'), pkg, { recursive: true })
    write(join(profile, 'package.json'), { dependencies: { [candidate.name]: candidate.version } })
    const opts = { root, id: candidate.id, dsh: '0.3.0' }
    const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))
    await assert.rejects(checkCommunity({ ...opts, installed: profile }), /engines/)
    manifest.engines = { dsh: '>=0.2.0 <0.4.0' }
    write(join(pkg, 'package.json'), manifest)
    await assert.rejects(checkCommunity({ ...opts, installed: profile, dsh: '1.0.0' }), /engines/)
    assert.equal((await checkCommunity({ ...opts, installed: profile })).profile, 'installed')
    assert.equal((await checkCommunity({ ...opts, installed: profile, dsh: '0.3.0-rc.1' })).profile, 'installed')
    manifest.dsh.engines = { framework: '>=0.4.0' }
    write(join(pkg, 'package.json'), manifest)
    await assert.rejects(checkCommunity({ ...opts, installed: profile }), /incompatible/)
    await assert.rejects(checkCommunity({ ...opts, removed: profile }), /residue/)
    rmSync(pkg, { recursive: true, force: true })
    write(join(profile, 'package.json'), {})
    const patch = join(profile, 'cordis.patch.yml')
    writeFileSync(patch, candidate.name)
    await assert.rejects(checkCommunity({ ...opts, removed: profile }), /residue/)
    writeFileSync(patch, '')
    assert.equal((await checkCommunity({ ...opts, removed: profile })).profile, 'removed')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
