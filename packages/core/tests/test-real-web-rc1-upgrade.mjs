// Real self-update regression using the locally installed DSH Web 0.3.0-rc.1 runtime.
// It installs the last all-in-one console 0.5.134 into an isolated DSH_HOME, then calls the
// OLD package's own selfUpdateToLatest (what the panel button /self-update uses) to upgrade
// to this workspace's core version. Finally it checks the rc.1 runtime accepts the new manifest.
// Runtime is machine-specific: set DSH_WEB_RC1_ROOT to its @deepseek-ai/dsh package directory.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'

const HERE = dirname(fileURLToPath(import.meta.url))
const CORE = join(HERE, '..')
const pkg = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8'))
const rc1Root = process.env.DSH_WEB_RC1_ROOT
if (process.platform !== 'win32' || !rc1Root) {
  console.log('SKIP Web DSH 0.3.0-rc.1 self-update: set DSH_WEB_RC1_ROOT to its @deepseek-ai/dsh package directory')
  process.exit(0)
}
const cli = join(rc1Root, 'lib', 'bin.js')
if (!existsSync(cli)) {
  console.log('SKIP Web DSH 0.3.0-rc.1 self-update: runtime not found at ' + rc1Root)
  process.exit(0)
}
const runtimeVersion = JSON.parse(readFileSync(join(rc1Root, 'package.json'), 'utf8')).version
assert.equal(runtimeVersion, '0.3.0-rc.1', 'this regression specifically covers the Web runtime')
const pnpmScript = process.env.DSH_WEB_RC1_PNPM || 'D:/dsh-desktop/resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs'
if (!existsSync(pnpmScript)) {
  console.log('SKIP Web DSH 0.3.0-rc.1 self-update: pnpm.js not found at ' + pnpmScript)
  process.exit(0)
}
const home = mkdtempSync(join(tmpdir(), 'dsh-web-rc1-upgrade-'))
const bin = join(home, 'bin')
const env = { ...process.env, DSH_HOME: home, DSH_TEST_SKIP_NETWORK: '', DSH_EGRESS_ALLOW_REAL: '1' }
for (const key of ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_INSTALL_DIR', 'DSH_NODE_EXECUTABLE', 'DSH_WEB_URL', 'DSH_SESSION_ID', 'ELECTRON_RUN_AS_NODE']) delete env[key]
let passed = 0
const check = (name, ok, detail = '') => { if (ok) { passed += 1; console.log('PASS ' + name) } else { console.error('FAIL ' + name + (detail ? ' — ' + detail : '')); process.exitCode = 1 } }
let rc = 1
let localRegistryServer = null
try {
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'pnpm.cmd'), `@echo off\r\n"${process.execPath}" "${pnpmScript}" %*\r\nexit /b %errorlevel%\r\n`)
  env.PATH = bin + ';' + (process.env.PATH || process.env.Path || '')
  env.Path = env.PATH
  process.env.PATH = env.PATH
  process.env.DSH_HOME = home
  process.env.DSH_EGRESS_ALLOW_REAL = '1'
  process.env.DSH_TEST_SKIP_NETWORK = ''
  const run = (args, timeout = 240000) => spawnSync(process.execPath, [cli, ...args], { cwd: home, env, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  const show = (r, label) => { if (r.status !== 0) console.error(label + ' failed (' + r.status + '):\n' + String(r.stdout || '').slice(-1800) + '\n' + String(r.stderr || '').slice(-1800)) }
  const profileDir = join(home, 'profiles', 'upgrade')
  const manifest = () => JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
  const installed = () => JSON.parse(readFileSync(join(profileDir, 'node_modules', '@noob-stupid', 'dsh-plugin-console', 'package.json'), 'utf8'))
  const oldVersion = '0.5.134'
  const oldSpec = '@noob-stupid/dsh-plugin-console@' + oldVersion
  // Simulate an existing old-user profile directly: dependency 0.5.134 is installed and this
  // bundle is registered. (DSH rc.1's add preflight is flaky on an older exact version once a newer
  // incompatible latest exists; installing the old package is setup, not the behavior under test.)
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ name: 'dsh-profile-upgrade', private: true, dependencies: { '@noob-stupid/dsh-plugin-console': oldVersion }, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@noob-stupid/dsh-plugin-console'] } } }, null, 2) + '\n')
  writeFileSync(join(profileDir, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n')
  const oldInstallRun = spawnSync(process.execPath, [pnpmScript, 'install', '--ignore-scripts', '--store-dir', join(home, 'pnpm-store'), '--registry=https://registry.npmjs.org'], { cwd: profileDir, env, encoding: 'utf8', timeout: 240000, maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  show(oldInstallRun, 'old install'); check('隔离 Web profile 准备旧版 0.5.134 成功', oldInstallRun.status === 0, String(oldInstallRun.stderr || '').slice(-800))
  console.log('INFO old install output: ' + String(oldInstallRun.stdout || '').slice(-500).replace(/\s+/gu, ' '))
  console.log('INFO old manifest: ' + (existsSync(join(profileDir, 'node_modules', '@noob-stupid', 'dsh-plugin-console', 'package.json')) ? installed().version : 'MISSING'))
  check('旧版 manifest 是 0.5.134', existsSync(join(profileDir, 'node_modules', '@noob-stupid', 'dsh-plugin-console', 'package.json')) && installed().version === '0.5.134')
  check('旧版已登记在 profile bundles', (manifest().dsh?.profile?.bundles || []).includes('@noob-stupid/dsh-plugin-console'))
  const targetVersion = process.env.DSH_WEB_UPGRADE_VERSION || pkg.version
  let registry = process.env.DSH_WEB_UPGRADE_REGISTRY || 'https://registry.npmmirror.com'
  if (process.env.DSH_WEB_UPGRADE_LOCAL === '1') {
    const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
    const packed = spawnSync(process.execPath, [npmCli, 'pack', '--json', '--ignore-scripts', '--pack-destination', home], { cwd: CORE, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 })
    if (packed.status !== 0) throw new Error('npm pack failed: ' + String(packed.error?.message || packed.stderr || packed.stdout || '').slice(0, 500))
    const info = JSON.parse(packed.stdout)[0]
    const tgz = readFileSync(join(home, info.filename))
    const integrity = 'sha512-' + createHash('sha512').update(tgz).digest('base64')
    localRegistryServer = createServer((req, res) => {
      if (String(req.url).includes('.tgz')) { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': tgz.length }); res.end(tgz); return }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ name: pkg.name, 'dist-tags': { latest: targetVersion }, versions: { [targetVersion]: { name: pkg.name, version: targetVersion, dist: { tarball: registry + '/-/' + info.filename, integrity } } } }))
    })
    await new Promise((ok, fail) => { localRegistryServer.once('error', fail); localRegistryServer.listen(0, '127.0.0.1', ok) })
    registry = 'http://127.0.0.1:' + localRegistryServer.address().port
    console.log('INFO local candidate registry ' + registry + ' (' + info.filename + ')')
  }
  const oldPkgDir = join(profileDir, 'node_modules', '@noob-stupid', 'dsh-plugin-console')
  const oldSelf = await import(pathToFileURL(join(oldPkgDir, 'lib', 'server', 'domain', 'selfupdate.js')).href)
  const oldInstall = await import(pathToFileURL(join(oldPkgDir, 'lib', 'server', 'domain', 'install.js')).href)
  let result = null, thrown = null
  try { result = await oldSelf.selfUpdateToLatest({ profileDir, latest: targetVersion, registries: [registry], curlManualInstall: oldInstall.curlManualInstall, profileName: 'upgrade' }) } catch (error) { thrown = error }
  check('旧版插件自己的 selfUpdateToLatest 调用未抛异常', thrown === null, String(thrown?.message || thrown || ''))
  check('旧版插件自己的自更新返回成功（不是 dsh plugin add）', result?.ok === true && result?.selfUpdate?.verified === true, JSON.stringify({ ok: result?.ok, method: result?.method, reason: result?.reason, installed: result?.installedVersion, note: String(result?.note || '').slice(0, 300), errors: result?.errors, tarball: result?.tarball, copy: result?.copy, lockPatch: result?.lockPatch }))
  check('自更新落地版本 = ' + targetVersion, result?.installedVersion === targetVersion, String(result?.installedVersion))
  const m = installed(), p = manifest(), dep = p.dependencies?.['@noob-stupid/dsh-plugin-console'] || ''
  check('升级后 node_modules 的实际版本 = ' + targetVersion, m.version === targetVersion, m.version)
  check('升级后仍声明 dsh.bundle.patch', typeof m.dsh?.bundle?.patch === 'string' && existsSync(join(profileDir, 'node_modules', '@noob-stupid', 'dsh-plugin-console', m.dsh.bundle.patch)))
  check('升级后 profile dependency spec 已同步到 ' + targetVersion, dep === targetVersion, String(dep))
  check('升级后 profile bundles 仍保留 plugin-console', (p.dsh?.profile?.bundles || []).includes('@noob-stupid/dsh-plugin-console'))
  const boot = await import(pathToFileURL(join(rc1Root, '..', 'dsh-app-boot', 'lib', 'index.js')).href)
  const compat = boot.evaluatePluginCompatibility(m, {}, '0.3.0-rc.1')
  check('Web DSH 0.3.0-rc.1 的兼容性检查接受升级后的 manifest', compat === undefined, JSON.stringify(compat))
  const dumped = run(['--profile', 'upgrade', '--dump-config'])
  check('升级后 rc.1 可组合 profile（--dump-config）', dumped.status === 0, String(dumped.stderr || '').slice(-500))
  check('组合后的 profile 含 plugin-console 行', String(dumped.stdout || '').includes('plugin-console'))
  rc = process.exitCode === 1 ? 1 : 0
  console.log(rc === 0 ? `\nALL PASS（Web DSH 0.3.0-rc.1 自更新: 0.5.134 → ${targetVersion}, ${passed} 项）` : `\nFAILED（${passed} passed）`)
} finally {
  if (localRegistryServer !== null) { try { localRegistryServer.closeAllConnections?.(); await new Promise((ok) => localRegistryServer.close(ok)) } catch {} }
  try { rmSync(home, { recursive: true, force: true, maxRetries: 4 }) } catch {}
}
process.exit(rc)