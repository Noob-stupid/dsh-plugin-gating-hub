import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { pluginRoot } from '../infra/paths.js'

const failure = (status, message) => Object.assign(new Error(message), { status })
const readJson = file => JSON.parse(readFileSync(file, 'utf8'))

const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]{0,63}\/)?[a-z0-9][a-z0-9._-]{0,63}$/u
const VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const EXT_ID = /^[a-z][a-z0-9-]{0,47}$/u

function nonEmpty(value, max, where) {
  if (typeof value !== 'string' || value.trim() === '' || value.trim().length > max || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw failure(500, '扩展目录无效：' + where)
  }
  return value.trim()
}
function localized(value, where, max = 120) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failure(500, '扩展目录无效：' + where)
  return { zh: nonEmpty(value.zh, max, where + '.zh'), en: nonEmpty(value.en, max, where + '.en') }
}
function normalizeEntry(raw, where) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw failure(500, '扩展目录无效：' + where)
  if (typeof raw.id !== 'string' || !EXT_ID.test(raw.id) || raw.id === 'core') throw failure(500, '扩展目录无效：' + where + '.id')
  if (typeof raw.name !== 'string' || !PACKAGE_NAME.test(raw.name) || raw.name === '@noob-stupid/dsh-plugin-console') throw failure(500, '扩展目录无效：' + where + '.name')
  if (typeof raw.version !== 'string' || !VERSION.test(raw.version)) throw failure(500, '扩展目录无效：' + where + '.version')
  if (raw.api !== 1) throw failure(500, '扩展目录目前只支持 consoleExtension API 1：' + where + '.api')
  return { localId: raw.id, name: raw.name, version: raw.version, api: 1, title: localized(raw.title, where + '.title'),
    description: localized(raw.description, where + '.description', 1000) }
}
function uniqueEntries(entries) {
  const ids = new Set(), names = new Set()
  for (const entry of entries) {
    if (ids.has(entry.localId) || names.has(entry.name)) throw failure(500, '扩展目录有重复的 id 或包名：' + entry.localId)
    ids.add(entry.localId); names.add(entry.name)
  }
  return entries
}

// Source checkout: the sibling package is available locally. Installed copies fall back to the exact npm spec.
function localOfficial(root, entry) {
  const dir = resolve(root, '..', entry.localId)
  try {
    const pkg = readJson(join(dir, 'package.json'))
    if (pkg.name === entry.name && pkg.version === entry.version) return dir
  } catch {}
  return null
}
function builtinCatalog(root) {
  const data = readJson(join(root, 'extensions.json'))
  if (!data || data.schema !== 1 || !Array.isArray(data.entries)) throw failure(500, '内置扩展清单格式不受支持。')
  return uniqueEntries(data.entries.map((raw, index) => {
    const entry = normalizeEntry(raw, 'extensions[' + index + ']')
    const local = localOfficial(root, entry)
    const spec = local === null ? entry.name + '@' + entry.version : 'file:' + local.split(sep).join('/')
    return { ...entry, id: entry.localId, panelId: entry.localId, trust: 'official', sourceId: 'builtin', sourceName: '本仓库', spec }
  }))
}

function communityCatalog(root) {
  const file = join(root, 'community-extensions.json')
  if (!existsSync(file)) return []
  const data = readJson(file)
  if (!data || data.schema !== 1 || !Array.isArray(data.entries)) throw failure(500, '社区扩展目录格式不受支持。')
  return data.entries.map((raw, index) => {
    const entry = normalizeEntry(raw, 'community-extensions.entries[' + index + ']')
    const where = 'community-extensions.entries[' + index + ']'
    const author = nonEmpty(raw.author, 80, where + '.author')
    let repo
    try { repo = new URL(raw.repo) } catch { throw failure(500, '扩展目录无效：' + where + '.repo') }
    if (repo.protocol !== 'https:' || repo.username || repo.password) throw failure(500, '扩展目录无效：' + where + '.repo 必须是公开 https 仓库地址')
    let spec = entry.name + '@' + entry.version
    if (raw.spec !== undefined) {
      if (typeof raw.spec !== 'string' || raw.spec.trim() === '' || raw.spec.trim().length > 1024 || /[\u0000-\u001f\u007f]/u.test(raw.spec) || raw.spec.trim().startsWith('-')) throw failure(500, '扩展目录无效：' + where + '.spec')
      spec = raw.spec.trim()
    }
    const permissions = Array.isArray(raw.permissions) ? raw.permissions.filter(value => typeof value === 'string' && value.trim().length > 0).map(value => value.trim().slice(0, 100)) : []
    return { ...entry, id: 'community:' + entry.localId, panelId: entry.localId, trust: 'community', sourceId: 'community', sourceName: author, repo: repo.href.replace(/\/$/u, ''), permissions, spec }
  })
}

function packagePath(root, item) {
  const base = resolve(root, '..')
  const path = resolve(base, item.localId)
  if (relative(base, path).startsWith('..' + sep)) throw failure(403, '不允许从仓库外加载子包。')
  const file = join(path, 'package.json')
  let realPath, realFile
  try { realPath = realpathSync(path); realFile = realpathSync(file) } catch { throw failure(409, '子包与仓库清单不匹配。') }
  if (relative(path, realPath)) throw failure(403, '不允许从仓库外加载子包。')
  if (relative(file, realFile)) throw failure(403, '子包声明不能是链接。')
  const pkg = readJson(file)
  if (pkg.name !== item.name || pkg.version !== item.version || pkg.consoleExtension?.id !== item.localId || pkg.consoleExtension?.api !== 1 ||
      !pkg.dsh?.bundle?.patch || !pkg.exports?.['./client']) throw failure(409, '子包与仓库清单不匹配。')
  return path
}

function catalog(root) { return uniqueEntries([...builtinCatalog(root), ...communityCatalog(root)]) }

function publicEntry(entry, bundle) {
  return { id: entry.id, panelId: entry.panelId, name: entry.name, version: entry.version, api: entry.api, title: entry.title,
    description: entry.description, trust: entry.trust, sourceId: entry.sourceId, sourceName: entry.sourceName,
    ...(entry.trust === 'community' ? { author: entry.sourceName, repo: entry.repo, permissions: entry.permissions } : {}),
    installed: bundle?.installed === true, enabled: bundle?.enabled === true, installedVersion: bundle?.version ?? null,
    error: bundle?.error?.code ?? null, removable: bundle?.removable === true }
}

async function inventory(manager, entries) {
  const bundles = await manager.listBundles({ names: entries.map(entry => entry.name) })
  return entries.map(entry => publicEntry(entry, bundles.find(bundle => bundle.name === entry.name)))
}

function checkInstalledExtension(profileDir, entry) {
  try {
    const pkg = JSON.parse(readFileSync(join(profileDir, 'node_modules', ...entry.name.split('/'), 'package.json'), 'utf8'))
    if (pkg.name !== entry.name || pkg.version !== entry.version) return '包名或版本与扩展目录不一致'
    if (pkg.consoleExtension?.api !== 1 || pkg.consoleExtension?.id !== entry.panelId) return '包未声明兼容的 consoleExtension API v1'
    if (!pkg.dsh?.bundle?.patch || !pkg.exports?.['./client']) return '包缺少 bundle 或客户端入口'
    return null
  } catch { return '安装后读不到扩展声明或客户端入口' }
}

let busy = false
export async function extensions(manager, request, env = process.env, options = {}) {
  const root = options.root ?? pluginRoot()
  if (!manager?.listBundles) throw failure(503, '宿主没有可用的插件管理服务。')
  const entries = catalog(root)
  if (request === undefined) return { ok: true, entries: await inventory(manager, entries) }
  const { id, action } = request ?? {}
  const entry = entries.find(item => item.id === id)
  if (!entry || !['add','enable','disable','remove'].includes(action) || Object.keys(request).some(k => !['id','action','confirm'].includes(k))) {
    throw failure(400, '请选择仓库审核收录的扩展和有效操作。')
  }
  if (action === 'remove' && request.confirm !== true) throw failure(400, '请先确认移除。')
  if (action === 'add' && entry.trust === 'community' && request.confirm !== true) throw failure(400, '安装社区收录的第三方扩展前需要明确确认。')
  if (busy) throw failure(409, '另一个扩展操作正在进行。')
  busy = true
  try {
    const [state] = await inventory(manager, [entry])
    if ((action === 'add' && state.installed) || (action === 'enable' && (!state.installed || state.enabled)) ||
        (action === 'disable' && (!state.installed || !state.enabled)) || (action === 'remove' && !state.installed)) {
      throw failure(409, '安装状态已变化，请刷新后再试。')
    }
    if (action === 'remove' && !state.removable) throw failure(409, '宿主不允许移除此包。')
    if (action === 'enable' && state.installedVersion !== entry.version) throw failure(409, '已装版本与当前收录目录不符，请移除后重新添加。')
    let result
    try {
      if (action === 'add') {
        let spec = entry.spec
        if (entry.trust === 'official' && spec.startsWith('file:')) spec = 'file:' + packagePath(root, entry).split(sep).join('/')
        result = await manager.installBundle(spec, { enabled: true, expected: { name: entry.name, version: entry.version } })
        if (result?.application === 'applied') {
          const issue = checkInstalledExtension(options.profileDir, entry)
          if (issue) {
            let reverted = true
            try { await manager.removeBundle(entry.name) } catch { reverted = false }
            throw failure(409, '扩展未通过接入校验：' + issue + (reverted ? '；已撤回安装。' : '；自动撤回失败，请从插件管理移除该包。'))
          }
        }
      } else if (action === 'remove') result = await manager.removeBundle(entry.name)
      else result = await manager.setBundleEnabled(entry.name, action === 'enable')
    } catch (error) {
      if (error.status) throw error
      throw failure(409, '宿主插件操作失败：' + (error.code ?? error.message ?? 'unknown'))
    }
    const after = await inventory(manager, entries)
    const row = after.find(item => item.id === id)
    const expected = action === 'remove' ? !row.installed && !row.enabled : row.installed && row.enabled === (action !== 'disable')
    const application = result?.application ?? 'failed'
    if (!['applied', 'restart-required'].includes(application) || !expected || (row.enabled && row.error)) {
      const detail = result?.error?.code ?? row.error ?? (expected ? application : 'state-mismatch')
      throw failure(409, '扩展操作未完成：' + detail)
    }
    return { ok: true, application, entries: after, warnings: result.warnings?.length ?? 0 }
  } finally { busy = false }
}
