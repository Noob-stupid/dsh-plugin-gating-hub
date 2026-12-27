// 仅供已停止的独立 profile 使用。一次只替换一个显式指定的官方依赖，不修改宿主或启停状态。
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { lockVersionText, planLockImporterEntry } from './lock-importer.js'
import { parseSemverText } from '../infra/semver.js'

const CORE_PACKAGE_NAME_RE = /^@deepseek-ai\/dsh-[a-z0-9][a-z0-9-]*$/u
const manifest = 'package.json'
const lock = 'pnpm-lock.yaml'
const patch = 'cordis.patch.yml'
const read = (dir, file) => readFileSync(join(dir, file), 'utf8')
const pkg = (dir) => JSON.parse(read(dir, manifest))
function within(root, dir) {
  const rel = relative(root, dir)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

function snapshot({ profile, framework, name }) {
  if (!CORE_PACKAGE_NAME_RE.test(name)) throw new Error('Only named @deepseek-ai/dsh-* dependencies are supported')
  const dir = realpathSync(profile)
  const root = realpathSync(framework)
  const modules = join(dir, 'node_modules')
  const scope = join(modules, '@deepseek-ai')
  if (lstatSync(modules).isSymbolicLink() || lstatSync(scope).isSymbolicLink()) throw new Error('Profile modules must be local directories')
  const entry = join(modules, name)
  const target = realpathSync(join(root, name))
  if (within(dir, root) || within(dir, target) || !lstatSync(join(root, '@deepseek-ai/dsh/lib/bin.js')).isFile()
    || pkg(join(root, '@deepseek-ai/dsh')).name !== '@deepseek-ai/dsh') throw new Error('Expected a separate framework node_modules root')
  const current = pkg(entry)
  const desired = pkg(target)
  if (current.name !== name || desired.name !== name || !parseSemverText(desired.version) || !parseSemverText(current.version))
    throw new Error('Package identity or version mismatch')
  if (current.version === desired.version) throw new Error('Already aligned')
  const files = {}
  for (const file of [manifest, lock, patch]) {
    if (!lstatSync(join(dir, file)).isFile()) throw new Error('Expected regular file: ' + file)
    files[file] = read(dir, file)
  }
  const profilePkg = JSON.parse(files[manifest])
  const from = profilePkg.dependencies?.[name]
  if (typeof from !== 'string') throw new Error('Not a direct dependency')
  const to = 'link:' + target.replaceAll('\\', '/')
  if (/[\n\r]/u.test(to)) throw new Error('Invalid path')
  const next = planLockImporterEntry(files[lock], { name, specifier: to, version: lockVersionText(dir, to) })
  if (!next.ok) throw new Error(next.reason)
  const change = { profile: dir, framework: root, name, from, to, current: current.version, target: desired.version }
  const digest = createHash('sha256').update(JSON.stringify([change, realpathSync(entry), files])).digest('hex')
  profilePkg.dependencies[name] = to
  return { dir, entry, target, files, plan: { ...change, digest },
    updates: { [manifest]: JSON.stringify(profilePkg, null, 2) + '\n', [lock]: next.text } }
}

export { CORE_PACKAGE_NAME_RE }
export function previewAlignment(options) { return snapshot(options).plan }

export function applyAlignment(options, { verify = () => {} } = {}) {
  const { dir, entry, target, files, plan, updates } = snapshot(options)
  if (!options.confirm || options.confirm !== plan.digest) throw new Error('Missing or stale confirmation, preview again')
  const guard = join(dir, '.core-alignment.lock')
  const fd = openSync(guard, 'wx', 0o600)
  const backup = join(dir, '.core-alignment-' + randomUUID())
  const previous = join(backup, 'previous')
  let moved = false
  let linked = false
  const written = []
  try {
    mkdirSync(backup, { mode: 0o700 })
    for (const [file, data] of Object.entries(files)) {
      writeFileSync(join(backup, file), data, { flag: 'wx', mode: 0o600 })
      if (read(backup, file) !== data) throw new Error('Backup verification failed: ' + file)
    }
    writeFileSync(join(backup, 'plan.json'), JSON.stringify(plan, null, 2), { flag: 'wx', mode: 0o600 })
    if (previewAlignment(options).digest !== plan.digest) throw new Error('Concurrent profile change')
    renameSync(entry, previous)
    moved = true
    symlinkSync(target, entry, process.platform === 'win32' ? 'junction' : 'dir')
    linked = true
    for (const [file, data] of Object.entries(updates)) {
      if (read(dir, file) !== files[file]) throw new Error('Concurrent change: ' + file)
      const staged = join(backup, file + '.next')
      writeFileSync(staged, data, { flag: 'wx', mode: lstatSync(join(dir, file)).mode & 0o777 })
      renameSync(staged, join(dir, file))
      written.push(file)
    }
    if (realpathSync(entry) !== target || pkg(entry).version !== plan.target || pkg(entry).name !== plan.name
      || read(dir, patch) !== files[patch] || written.some((f) => read(dir, f) !== updates[f])) throw new Error('Readback mismatch')
    verify(plan)
    return { ok: true, backup, plan }
  } catch (error) {
    const failures = []
    const restore = (fn) => { try { fn() } catch (failure) { failures.push(failure.message) } }
    for (const file of written.reverse()) restore(() => {
      if (read(dir, file) !== updates[file]) throw new Error('Concurrent change: ' + file)
      const staged = join(backup, file + '.restore')
      writeFileSync(staged, files[file], { flag: 'wx', mode: lstatSync(join(dir, file)).mode & 0o777 })
      renameSync(staged, join(dir, file))
      if (read(dir, file) !== files[file]) throw new Error('Failed to restore ' + file)
    })
    if (linked) restore(() => {
      if (!lstatSync(entry).isSymbolicLink() || realpathSync(entry) !== target) throw new Error('Link changed externally')
      unlinkSync(entry)
    })
    if (moved) restore(() => renameSync(previous, entry))
    throw new Error([error.message, failures.length ? 'Rollback incomplete: ' + failures.join(', ') : 'No changes left active', backup].join(' | '))
  } finally { closeSync(fd); unlinkSync(guard) }
}
