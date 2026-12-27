import { buildCoreRowPlan } from '../lib/server/domain/core-rows.js'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, realpathSync, statSync, symlinkSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { prepareOfflineAlignment } from '../lib/server/domain/core-align-prepare.js'
import { routeFrameworkCoreAlignPrepare } from '../lib/server/routes/framework-core.js'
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
  // ── 离线对齐预检 prepareOfflineAlignment + 只读路由 routeFrameworkCoreAlignPrepare（零写盘钉死）──
  const treeState = (dir) => {
    const out = {}
    const walk = (cur, rel) => {
      for (const e of readdirSync(cur, { withFileTypes: true })) {
        const full = join(cur, e.name)
        const key = rel === '' ? e.name : rel + '/' + e.name
        if (e.isDirectory()) walk(full, key)
        else if (e.isSymbolicLink()) out[key] = 'link:' + realpathSync(full)
        else out[key] = statSync(full).mtimeMs + ':' + readFileSync(full, 'utf8')
      }
    }
    walk(dir, '')
    return JSON.stringify(out)
  }
  const prepName = '@deepseek-ai/dsh-foo'
  const prepProfile = join(root, 'prep-profile')
  const prepFwRoot = join(root, 'prep-fw')
  const prepFwNm = join(prepFwRoot, 'node_modules')
  const prepRunning = join(root, 'running-profile')
  const prepScript = join(root, 'fake align script.mjs')
  for (const pkgDir of [join(prepFwNm, '@deepseek-ai/dsh'), join(prepFwNm, prepName)]) {
    mkdirSync(join(pkgDir, 'lib'), { recursive: true })
  }
  write(join(prepFwNm, '@deepseek-ai/dsh/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.0' }))
  write(join(prepFwNm, '@deepseek-ai/dsh/lib/bin.js'), '// framework bin')
  write(join(prepFwNm, prepName, 'package.json'), JSON.stringify({ name: prepName, version: '0.2.0' }))
  write(prepScript, '// fake align-core script')
  mkdirSync(prepProfile, { recursive: true })
  write(join(prepProfile, 'package.json'), JSON.stringify({ dependencies: { [prepName]: '0.1.0' } }))
  mkdirSync(prepRunning, { recursive: true })

  const basePrep = { profileDir: prepProfile, frameworkDir: prepFwRoot, packageName: prepName, runningProfileDir: prepRunning, alignScriptPath: prepScript }
  const snapBeforePrep = treeState(root)
  const okMinimal = prepareOfflineAlignment(basePrep)
  assert.equal(okMinimal.ok, true, JSON.stringify(okMinimal.reasons))
  assert.deepEqual(okMinimal.reasons, [])
  assert.equal(okMinimal.confirmDigest, null)
  assert.ok(okMinimal.previewCommand.startsWith('node "') && okMinimal.previewCommand.includes('--profile "') && okMinimal.previewCommand.includes('--name "' + prepName + '"'))
  assert.ok(okMinimal.previewCommand.includes(prepScript), '含空格与引号包裹的脚本路径应出现在命令里')
  assert.ok(okMinimal.applyCommandTemplate.includes('--confirm'))
  assert.equal(treeState(root), snapBeforePrep, '预检绝不允许写文件')

  // 完整 profile（本地包 + lock + patch）⇒ 复用只读 previewAlignment 预填 confirmDigest；传 node_modules 目录本身亦可
  const fullProfile = join(root, 'full-profile')
  mkdirSync(join(fullProfile, 'node_modules', '@deepseek-ai'), { recursive: true })
  mkdirSync(join(fullProfile, 'node_modules', prepName), { recursive: true })
  write(join(fullProfile, 'node_modules', prepName, 'package.json'), JSON.stringify({ name: prepName, version: '0.1.0' }))
  write(join(fullProfile, 'package.json'), JSON.stringify({ dependencies: { [prepName]: '0.1.0' } }))
  write(join(fullProfile, 'pnpm-lock.yaml'), pin)
  write(join(fullProfile, 'cordis.patch.yml'), patch)
  const okFull = prepareOfflineAlignment({ ...basePrep, profileDir: fullProfile, frameworkDir: prepFwNm })
  assert.equal(okFull.ok, true, JSON.stringify(okFull.reasons))
  assert.match(okFull.confirmDigest, /^[0-9a-f]{64}$/u)
  assert.ok(okFull.applyCommandTemplate.includes(okFull.confirmDigest))
  assert.ok(okFull.warnings.some((w) => w.includes('若之后目录有变动需重新预览')))

  // 负例合集
  const runningDenied = prepareOfflineAlignment({ ...basePrep, profileDir: fullProfile, runningProfileDir: fullProfile })
  assert.equal(runningDenied.ok, false)
  assert.ok(runningDenied.reasons.some((r) => r.includes('当前 profile 正在运行，请换停机 profile 或用独立终端在停止服务后执行')))
  const absentPkg = prepareOfflineAlignment({ ...basePrep, packageName: '@deepseek-ai/dsh-absent' })
  assert.equal(absentPkg.ok, false)
  assert.ok(absentPkg.reasons.some((r) => r.includes('dependencies')))
  for (const badName of ['dsh-foo', '@deepseek-ai/dsh-foo/sub', '@deepseek-ai/dsh-../evil', '../@deepseek-ai/dsh-foo', '@deepseek-ai/other-foo']) {
    assert.equal(prepareOfflineAlignment({ ...basePrep, packageName: badName }).ok, false, badName + ' 必须拒绝')
  }
  const asarFw = join(root, 'app.asar', 'framework')
  mkdirSync(join(asarFw, 'node_modules', '@deepseek-ai/dsh/lib'), { recursive: true })
  write(join(asarFw, 'node_modules', '@deepseek-ai/dsh/lib/bin.js'), '// asar bin')
  const asarFwRes = prepareOfflineAlignment({ ...basePrep, frameworkDir: asarFw })
  assert.equal(asarFwRes.ok, false)
  assert.ok(asarFwRes.reasons.some((r) => r.includes('app.asar')))
  const fwLink = join(root, 'fw-symlink')
  symlinkSync(prepFwRoot, fwLink, 'junction')
  const linkFwRes = prepareOfflineAlignment({ ...basePrep, frameworkDir: fwLink })
  assert.equal(linkFwRes.ok, false, 'frameworkDir 是 symlink 必须拒绝')
  assert.ok(linkFwRes.reasons.some((r) => r.includes('symlink') || r.includes('符号链接')))

  // alignScriptPath 在 asar 内：无磁盘副本拒绝；profile 有磁盘副本则自动回退
  const asarScript = join(root, 'app.asar', 'scripts', 'align-core.mjs')
  const asarNoCopy = prepareOfflineAlignment({ ...basePrep, alignScriptPath: asarScript })
  assert.equal(asarNoCopy.ok, false)
  assert.ok(asarNoCopy.reasons.some((r) => r.includes('app.asar')))
  const diskScriptDir = join(fullProfile, 'node_modules', '@noob-stupid', 'dsh-plugin-console', 'scripts')
  mkdirSync(diskScriptDir, { recursive: true })
  write(join(diskScriptDir, 'align-core.mjs'), '// disk copy')
  const asarWithCopy = prepareOfflineAlignment({ ...basePrep, profileDir: fullProfile, alignScriptPath: asarScript })
  assert.equal(asarWithCopy.ok, true, JSON.stringify(asarWithCopy.reasons))
  assert.ok(!asarWithCopy.previewCommand.includes('app.asar') && asarWithCopy.previewCommand.includes(diskScriptDir))
  const emptyFw = prepareOfflineAlignment({ ...basePrep, frameworkDir: '' })
  assert.equal(emptyFw.ok, false)
  assert.ok(emptyFw.reasons.some((r) => r.includes('需要指定目标框架目录')))

  // 路由层：body 校验 400、服务端 runningProfileDir 不可被 body 伪造、整轮调用后全树零写
  const callPrepRoute = async (body, ctxDir = prepRunning) => {
    let status = 0
    let payload = ''
    const res = { writeHead(s) { status = s }, end(p) { payload = String(p) } }
    await routeFrameworkCoreAlignPrepare({ method: 'POST' }, res, { body, ctx: { baseUrl: pathToFileURL(join(ctxDir, 'cordis.yml')).href }, deps: {} })
    return { status, json: JSON.parse(payload) }
  }
  const snapBeforeRoute = treeState(root)
  const routeOk = await callPrepRoute({ profileDir: fullProfile, frameworkDir: prepFwRoot, packageName: prepName })
  assert.equal(routeOk.status, 200)
  assert.equal(routeOk.json.ok, true)
  assert.equal(routeOk.json.prepare.ok, true)
  const routeSpoof = await callPrepRoute({ profileDir: prepRunning, runningProfileDir: fullProfile, frameworkDir: prepFwRoot, packageName: prepName })
  assert.equal(routeSpoof.json.prepare.ok, false, 'body.runningProfileDir 不许覆盖服务端 runningProfileDir')
  for (const badBody of [{ packageName: 123 }, { packageName: 'a'.repeat(501) }, { profileDir: ['x'] }, { frameworkDir: 999 }]) {
    const r = await callPrepRoute(badBody)
    assert.equal(r.status, 400, JSON.stringify(badBody))
    assert.equal(r.json.ok, false)
  }
  assert.equal(treeState(root), snapBeforeRoute, '路由调用前后全树文件/mtime 必须完全不变')
  const result = applyAlignment(confirmed)
  assert.equal(read(join(result.backup, 'package.json')), original)
  assert.equal(read(join(result.backup, 'pnpm-lock.yaml')), pin)
  assert.equal(read(join(result.backup, 'cordis.patch.yml')), patch)
  assert.equal(JSON.parse(read(join(result.backup, 'previous/package.json'))).version, '0.1.0')
  assert.equal(realpathSync(local), realpathSync(source))
  assert.equal(read(patchPath), patch)
  assert.equal(diffLockfile({ manifestText: read(manifestPath), lockText: read(lockPath) }).upToDate, true)
  assert.throws(() => applyAlignment(confirmed), /Already aligned/)
  console.log('PASS read-only preview, explicit confirmation, stale plan, rollback, link, importer, unchanged patch, offline prepare precheck & route zero-write')
} finally { rmSync(root, { recursive: true, force: true }) }
