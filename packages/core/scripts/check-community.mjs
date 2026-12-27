// Read-only review helper. Do not load any code from a candidate package.
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { extensions } from '../lib/server/domain/extensions.js'
import { parseSemverText, semverRangeMatchLoose } from '../lib/server/infra/semver.js'

const rootDir = fileURLToPath(new URL('../', import.meta.url))
const json = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''))
function check(ok, reason) { if (!ok) throw new Error(reason) }

function checkPin(entry) {
  const pin = entry.name + '@' + entry.version
  if (entry.spec === undefined || entry.spec === pin) return
  const url = new URL(entry.spec)
  const tarball = entry.name.split('/').at(-1) + '-' + entry.version + '.tgz'
  check(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash &&
    url.pathname.endsWith('/' + tarball), 'Expected exact npm pin or versioned HTTPS tarball: ' + pin)
}

function inside(pkg, entry) {
  check(typeof entry === 'string' && entry.startsWith('./'), 'Expected a relative entry point')
  const target = resolve(pkg, entry)
  for (const path of [target, realpathSync(target)]) {
    const rel = relative(pkg, path)
    check(rel && !rel.startsWith('..' + sep) && !rel.includes(':') && !rel.startsWith(sep), 'Entry escapes package')
  }
  check(lstatSync(target).isFile(), 'Entry must be a file')
}

export async function checkCommunity({ root = rootDir, id, dsh, installed, removed } = {}) {
  // Use the runtime parser so API versions, bilingual fields and collisions match the UI.
  const manager = { listBundles: async () => [] }
  const catalog = await extensions(manager, undefined, {}, { root })
  const { entries } = json(join(root, 'community-extensions.json'))
  for (const item of entries) {
    checkPin(item)
    check(Array.isArray(item.permissions) && item.permissions.every(s => typeof s === 'string' && s.trim() && s.length <= 100), 'Invalid permissions for ' + item.id)
    check(parseSemverText(item.version), 'Invalid version for ' + item.id)
  }
  const result = { entries: catalog.entries.filter(e => e.trust === 'community').length, profile: 'not checked' }
  if ([id, dsh, installed, removed].every(v => v === undefined)) return result
  const entry = entries.find(e => e.id === id)
  check(entry && parseSemverText(dsh) && Boolean(installed) !== Boolean(removed), 'Provide --id, --dsh and exactly one of --installed / --removed')
  const profile = realpathSync(installed || removed)
  const manifest = json(join(profile, 'package.json'))
  const folder = join(profile, 'node_modules', ...entry.name.split('/'))
  const declarations = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
    .map(k => manifest[k]?.[entry.name]).filter(v => v !== undefined)
  if (installed) {
    const pkg = realpathSync(folder)
    const meta = json(join(pkg, 'package.json'))
    check(meta.name === entry.name && meta.version === entry.version, 'Installed package name/version mismatch')
    check(meta.consoleExtension?.id === id && meta.consoleExtension?.api === 1 && meta.dsh?.client, 'Extension API or client mismatch')
    // Use the same declaration precedence and release-candidate semantics as the host gate.
    const declared = meta.dsh?.engines?.framework ?? meta.dsh?.compat?.framework ?? meta.engines?.dsh
    check(typeof declared === 'string' && declared.trim() && semverRangeMatchLoose(dsh, declared), 'Missing or incompatible DSH engines declaration')
    check(typeof meta.license === 'string' && meta.license.trim(), 'Missing license')
    inside(pkg, meta.dsh?.bundle?.patch)
    inside(pkg, meta.exports?.['./client'])
    return { ...result, profile: 'installed', id, dsh, version: meta.version, license: meta.license }
  }
  check(!declarations.length && !lstatSync(folder, { throwIfNoEntry: false }), 'Uninstall residue in manifest or node_modules')
  for (const name of ['cordis.patch.yml', 'pnpm-lock.yaml', 'package-lock.json']) {
    const file = join(profile, name)
    if (lstatSync(file, { throwIfNoEntry: false })) {
      check(!readFileSync(file, 'utf8').includes(entry.name), 'Review possible uninstall residue in ' + name)
    }
  }
  return { ...result, profile: 'removed', id, dsh }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = Object.fromEntries(['id', 'dsh', 'installed', 'removed'].map(key => [key, { type: 'string' }]))
  const { values } = parseArgs({ options })
  console.log(JSON.stringify(await checkCommunity(values)))
}
