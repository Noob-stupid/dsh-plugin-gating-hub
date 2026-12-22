// 离线安装实际 npm 包，在独立 profile 中触发入口及路由，不连接用户的 DSH。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import childProcess from 'node:child_process'
import { mock } from 'node:test'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
const home = mkdtempSync(join(tmpdir(), 'dsh-clean-profile-'))
process.env.DSH_HOME = home
const run = (cmd, cwd) => {
  // 只有固定命令，临时目录通过 cwd 和环境变量传递。
  const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', timeout: 90000,
    env: { ...process.env, CI: 'true', npm_config_cache: join(home, 'cache'), npm_config_update_notifier: 'false' } })
  assert.equal(r.status, 0, [r.error, r.stderr, r.stdout].join('\n'))
  return r.stdout
}
try {
  const copy = join(home, 'source')
  mkdirSync(copy)
  // npm pack 从仓库根工作，指定本次进程的临时输出位置。
  process.env.DSH_PACK_DIR = copy
  const pack = process.platform === 'win32' ? 'npm pack --ignore-scripts --json --pack-destination "%DSH_PACK_DIR%"' : 'npm pack --ignore-scripts --json --pack-destination "$DSH_PACK_DIR"'
  const [info] = JSON.parse(run(pack, repo))
  assert.ok(info.files.some((item) => item.path === 'lib/client.js'))
  assert.ok(info.files.some((item) => item.path === 'extensions.json'))
  assert.ok(info.files.some((item) => item.path === 'community-extensions.json'))
  assert.ok(!info.files.some((item) => item.path === 'AGENTS.md' || item.path.startsWith('tests/')))
  // 不让真实计划任务服务或外部命令参与临时宿主的清理。
  mock.method(childProcess, 'execFile', (cmd, ...args) => {
    assert.equal(cmd, 'schtasks')
    args.at(-1)(null, '', '')
  })
  syncBuiltinESMExports()
  for (const mode of ['isolated', 'hoisted']) {
    const profile = join(home, 'profiles', mode)
    mkdirSync(profile, { recursive: true })
    copyFileSync(join(copy, info.filename), join(profile, 'plugin.tgz'))
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ private: true, dependencies: { [pkg.name]: 'file:plugin.tgz' } }))
    writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'nodeLinker: ' + mode + '\n')
    writeFileSync(join(profile, '.npmrc'), 'node-linker=' + mode + '\n')
    const cordis = join(profile, 'cordis.yml')
    writeFileSync(cordis, '# fixture\n')
    run('pnpm install --offline --ignore-scripts --no-frozen-lockfile --store-dir .store', profile)
    const linked = lstatSync(join(profile, 'node_modules', pkg.name)).isSymbolicLink()
    assert.equal(linked, mode === 'isolated', '实际安装目录结构必须符合 ' + mode)
    run('pnpm install --offline --ignore-scripts --frozen-lockfile --store-dir .store', profile)
    const req = createRequire(cordis)
    assert.equal(req(pkg.name + '/package.json').version, pkg.version)
    const plugin = await import(pathToFileURL(req.resolve(pkg.name)))
    let route
    const disposers = []
    plugin.apply({
      baseUrl: pathToFileURL(cordis).href, loader: { entries: () => [] }, get: () => undefined,
      effect: (fn) => { disposers.push(fn()) },
      webServer: { port: 3080, register: (r) => { route = r } },
    })
    for (const suffix of ['state', 'runtime-guard']) {
      const res = { writeHead(code) { this.code = code }, end(body) { this.data = JSON.parse(body) } }
      await route.handler({ method: 'GET', url: '/plugin-console/' + suffix,
        headers: { host: 'localhost:3080' }, socket: { remoteAddress: '127.0.0.1' } }, res)
      assert.equal(res.code, 200, JSON.stringify(res.data))
      assert.equal(res.data.ok, true)
    }
    // After the split the core package MUST NOT expose governance endpoints.
    {
      const res = { writeHead(code) { this.code = code }, end(body) { this.data = JSON.parse(body) } }
      const r = await route.handler({ method: 'GET', url: '/plugin-console/tool-governance/state', headers: { host: 'localhost:3080' }, socket: { remoteAddress: '127.0.0.1' } }, res)
      assert.equal(res.code, 405, 'core package must not contain governance routes')
    }
    for (const fn of disposers.reverse()) if (typeof fn === 'function') fn()
    console.log('PASS clean profile', mode, pkg.version, 'pack, install, frozen lock, core state, runtime-guard; governance route absent')
  }
} finally {
  mock.restoreAll()
  syncBuiltinESMExports()
  rmSync(home, { recursive: true, force: true, maxRetries: 3 })
}
