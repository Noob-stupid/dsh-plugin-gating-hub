// 2026-12-03 真机事故回归：并行竞速的赢家写进正式目录后，失败方（pnpm）把它移到 node_modules/.ignored。
//
// 本套钉住四件事：
//   ① 通道声称成功 ≠ 正式安装位还在：stabilizeInstalledTarget 只认 node_modules/<包名>；
//   ② 正式位缺失/半成品时，能从 .ignored 恢复同名（必要时同版本）的副本；
//   ③ 竞速返回前会**有界等待失败方退出**，不会赢家一返回就收口；
//   ④ 竞速落地复核失败时，tryCandidateChannels 必须继续走串行 pnpm，而不是把它当成功。
//
// 全部离线：临时 profile + 注入桩，不跑真 pnpm/curl，不联网。
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { raceInstallChannels } from '../lib/server/domain/install.js'
import { stabilizeInstalledTarget } from '../lib/server/domain/install-target.js'
import { dependencyPart, ensurePersisted, persistSeverity } from '../lib/server/domain/persist.js'
import { runInstallJob, tryCandidateChannels } from '../lib/server/domain/install-job.js'
import { runSuggestedAction } from '../lib/server/domain/plugin-actions.js'
import { pathToFileURL } from 'node:url'

let pass = 0
let fail = 0
function check(name, ok, info = '') {
  if (ok) { pass += 1; console.log(`PASS ${name}${info === '' ? '' : ` — ${info}`}`) } else { fail += 1; console.log(`FAIL ${name}${info === '' ? '' : ` — ${info}`}`) }
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '.testdir', 'install-target')
const PROFILE = join(ROOT, 'profile')
const MODULES = join(PROFILE, 'node_modules')

function reset() {
  rmSync(ROOT, { recursive: true, force: true })
  mkdirSync(MODULES, { recursive: true })
}
function seed(dir, name, version = '1.0.0', marker = null) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version }, null, 2), 'utf8')
  if (marker !== null) writeFileSync(join(dir, '.dsh-installed-at'), String(marker), 'utf8')
}
const targetDir = (name) => join(MODULES, ...name.split('/'))
const ignoredDir = (name) => join(MODULES, '.ignored', ...name.split('/'))

// ① 正式位已经好了 ⇒ 不改、不救援
{
  reset()
  seed(targetDir('pkg-ok'), 'pkg-ok', '1.2.3')
  const r = await stabilizeInstalledTarget({ profileDir: PROFILE, packageName: 'pkg-ok' })
  check('① 正式安装位存在且包名/版本正确 ⇒ ok 且 rescued=false', r.ok === true && r.rescued === false && r.version === '1.2.3', JSON.stringify(r))
  check('① 没有 .ignored 副本也照常通过', !existsSync(ignoredDir('pkg-ok')))
}

// ② 正式位缺失 + .ignored 有同名副本 ⇒ 恢复回正式位（保留安装时间标记）
{
  reset()
  seed(ignoredDir('pkg-rescue'), 'pkg-rescue', '5.36.1', 1796285313505)
  const r = await stabilizeInstalledTarget({ profileDir: PROFILE, packageName: 'pkg-rescue' })
  check('② 正式位缺失、.ignored 有副本 ⇒ 恢复成功（rescued=true）', r.ok === true && r.rescued === true && r.version === '5.36.1', JSON.stringify(r))
  check('② 恢复后正式位真的可解析', existsSync(join(targetDir('pkg-rescue'), 'package.json')))
  check('② .ignored 副本已移走（不是复制一份留着排队）', !existsSync(ignoredDir('pkg-rescue')))
  check('② .dsh-installed-at 随目录一起恢复', readFileSync(join(targetDir('pkg-rescue'), '.dsh-installed-at'), 'utf8') === '1796285313505')
}

// ③ 正式位只剩半成品（package.json 缺失）+ .ignored 有完整副本 ⇒ 清掉半成品再恢复
{
  reset()
  mkdirSync(targetDir('pkg-partial'), { recursive: true })
  writeFileSync(join(targetDir('pkg-partial'), 'leftover.txt'), 'partial', 'utf8')
  seed(ignoredDir('pkg-partial'), 'pkg-partial', '2.0.0')
  const r = await stabilizeInstalledTarget({ profileDir: PROFILE, packageName: 'pkg-partial' })
  check('③ 正式位是半成品、.ignored 有完整副本 ⇒ 恢复成功', r.ok === true && r.rescued === true && r.version === '2.0.0', JSON.stringify(r))
  check('③ 半成品残留已被清掉（不是叠在一起）', !existsSync(join(targetDir('pkg-partial'), 'leftover.txt')))
}

// ④ 版本不符 ⇒ 绝不拿错版本顶包；正式位仍缺、.ignored 原样留着
{
  reset()
  seed(ignoredDir('pkg-wrong'), 'pkg-wrong', '2.0.0')
  const r = await stabilizeInstalledTarget({ profileDir: PROFILE, packageName: 'pkg-wrong', expectedVersion: '1.0.0', attempts: 2, intervalMs: 1 })
  check('④ .ignored 副本版本不符 ⇒ ok=false（不拿错版本顶包）', r.ok === false && /版本/.test(String(r.reason)), JSON.stringify(r))
  check('④ 正式位仍然没有', !existsSync(targetDir('pkg-wrong')))
  check('④ .ignored 副本没被删（留给人工判断）', existsSync(ignoredDir('pkg-wrong')))
}

// ⑤ 竞速的真实时序：curl 先写正式位；失败方 pnpm 稍后把它移到 .ignored。
//    raceInstallChannels 必须等失败方 settle 后才返回，之后由 stabilize 救援。
{
  reset()
  const NAME = 'pkg-race'
  const pnpmInstall = async () => {
    await new Promise((resolve) => setTimeout(resolve, 60))
    if (existsSync(targetDir(NAME))) {
      mkdirSync(dirname(ignoredDir(NAME)), { recursive: true })
      renameSync(targetDir(NAME), ignoredDir(NAME))
    }
    throw new Error('桩：pnpm 被 abort 后做清理并退出')
  }
  const curlManualInstall = async () => {
    seed(targetDir(NAME), NAME, '1.0.0', 1796285313505)
    return { version: '1.0.0', missingDeps: [], boxNote: null, sourceSpec: 'https://registry.fake/pkg-race.tgz' }
  }
  const raced = await raceInstallChannels(PROFILE, NAME, ['https://registry.fake'], { pnpmInstall, curlManualInstall }, { packageName: NAME })
  check('⑤ 竞速赢家是 curl，且返回前已等失败方退出（.ignored 已出现）',
    raced?.channel === 'curl' && !existsSync(targetDir(NAME)) && existsSync(ignoredDir(NAME)), JSON.stringify(raced))
  const r = await stabilizeInstalledTarget({ profileDir: PROFILE, packageName: NAME, expectedVersion: '1.0.0' })
  check('⑤ 竞速返回后由落地复核从 .ignored 恢复正式位', r.ok === true && r.rescued === true && existsSync(join(targetDir(NAME), 'package.json')), JSON.stringify(r))
}

// ⑥ 竞速落地复核失败 ⇒ tryCandidateChannels 继续走串行 pnpm（不是把竞速当成功）
{
  reset()
  const NAME = 'pkg-fallback'
  const calls = []
  let stabilizeCalls = 0
  const ch = {
    raceInstallChannels: async () => {
      calls.push('race')
      return { channel: 'curl', info: { version: '1.0.0', missingDeps: [], boxNote: null, integrity: null } }
    },
    stabilizeInstalledTarget: async ({ packageName }) => {
      stabilizeCalls += 1
      calls.push(`stabilize:${stabilizeCalls}`)
      if (stabilizeCalls === 1) return { ok: false, rescued: false, reason: '桩：正式安装位被 pnpm 移到 .ignored' }
      seed(targetDir(packageName), packageName, '1.0.0')
      return { ok: true, rescued: false, version: '1.0.0' }
    },
    pnpmInstall: async () => { calls.push('pnpm'); seed(targetDir(NAME), NAME, '1.0.0') },
    curlManualInstall: async () => { calls.push('curl'); throw new Error('桩：curl 不该被调用') },
    githubReleaseInstall: async () => { throw new Error('桩：release 不该被调用') },
    backfillMissingDeps: async () => [],
  }
  const job = { id: 'stabilize-fallback', repo: 'probe-org/repo', packageName: NAME, update: false, source: 'github' }
  const res = await tryCandidateChannels({
    job, ch, name: NAME, profileDir: PROFILE, registries: ['https://registry.fake'],
    repoChannelAllowed: false, budget: { release: 0 }, expanded: true, deadline: null,
  })
  check('⑥ 竞速落地复核失败 ⇒ 串行 pnpm 被调用并成功', res.installedName === NAME && calls.includes('pnpm'), calls.join(' → '))
  check('⑥ 面板备注如实写清"落地复核失败、已按本通道没装成处理"',
    (job.channelNotes ?? []).some((n) => n.includes('落地复核失败') && n.includes('已按本通道没装成处理')), JSON.stringify(job.channelNotes ?? []))
  check('⑥ 复核失败后没有再调用竞速的 backfill（没有把失败当成功）', !calls.includes('backfill'))
}

// ⑦ 竞速/串行都失败（且落地复核一直不过）⇒ 必须进入 AI 兜底等待授权，而不是把作业报 done。
{
  reset()
  const NAME = 'pkg-ai-fallback'
  writeFileSync(join(PROFILE, 'cordis.yml'), '', 'utf8')
  writeFileSync(join(PROFILE, 'cordis.patch.yml'), '# fixture\n', 'utf8')
  writeFileSync(join(PROFILE, 'package.json'), JSON.stringify({ name: 'dsh-profile-web', private: true, dsh: { profile: { bundles: [] } }, dependencies: {} }, null, 2), 'utf8')
  const ch = {
    raceInstallChannels: async () => ({ channel: 'curl', info: { version: '1.0.0', missingDeps: [], boxNote: null, integrity: null } }),
    stabilizeInstalledTarget: async () => ({ ok: false, rescued: false, reason: '桩：正式安装位被 pnpm 移到 .ignored' }),
    pnpmInstall: async () => { throw new Error('桩：pnpm 404') },
    curlManualInstall: async () => { throw new Error('桩：curl 404') },
    githubReleaseInstall: async () => { throw new Error('桩：release 没命中') },
    backfillMissingDeps: async () => [],
  }
  const ports = {
    baseUrl: pathToFileURL(join(PROFILE, 'cordis.yml')).href,
    loader: { entries: () => [{ id: 'include', options: { name: 'cordis:include', config: { path: pathToFileURL(join(PROFILE, 'cordis.yml')).href } } }] },
    get: (key) => (key === 'installChannels' ? ch : undefined),
  }
  const job = { id: 'ai-after-stabilize', repo: null, packageName: NAME, update: false, source: 'github', status: 'installing', channelNotes: [] }
  await runInstallJob(job, ports, { aiConsentTimeoutMs: 10 })
  check('⑦ 竞速+串行都没落地 ⇒ 作业进入 AI 兜底并如实失败（不是 done）',
    job.status === 'failed' && job.stage === 'ai-consent', JSON.stringify({ status: job.status, stage: job.stage }))
  check('⑦ AI 兜底没有被跳过（等待授权超时后才失败）', /等待授权超时/u.test(String(job.error)), String(job.error).slice(0, 140))
  check('⑦ 没写清单/lock/挂载行（没把失败路径当成功收口）',
    !('persisted' in job) && !existsSync(targetDir(NAME)), JSON.stringify({ persisted: job.persisted, target: existsSync(targetDir(NAME)) }))
}

// ⑧ 持久化判据也要能说清"包在 .ignored"（不能只报"清单里没有条目"）
{
  reset()
  seed(ignoredDir('pkg-ignored'), 'pkg-ignored', '1.0.0')
  const part = dependencyPart({ profileDir: PROFILE, packageName: 'pkg-ignored' })
  const sev = persistSeverity({ dependency: part })
  check('⑧ 清单没有条目 + 包在 .ignored ⇒ 原因码 dep-in-ignored（不是笼统的 dep-missing-entry）',
    part.code === 'dep-in-ignored' && /node_modules\/\.ignored|node_modules\\.ignored/u.test(String(part.reason)), JSON.stringify(part))
  check('⑧ 这个原因码被判成 critical（重启不会加载，必须报红）', sev.level === 'critical' && sev.critical.includes('dependency'), JSON.stringify(sev))
}

// ⑨ "补齐持久化"动作本身要能修 .ignored 状态：允许从 .ignored 恢复，并按 bundle 声明选对挂载层
{
  reset()
  const NAME = '@fake/bundle-demo'
  seed(ignoredDir(NAME), NAME, '5.36.1')
  const ignoredPkg = join(ignoredDir(NAME), 'package.json')
  const pkg = JSON.parse(readFileSync(ignoredPkg, 'utf8'))
  pkg.dsh = { bundle: { patch: './cordis.patch.yml' } }
  writeFileSync(ignoredPkg, JSON.stringify(pkg, null, 2), 'utf8')
  writeFileSync(join(ignoredDir(NAME), 'cordis.patch.yml'), '- insert:\n    - id: bundle-demo\n      name: \'@fake/bundle-demo\'\n', 'utf8')
  let captured = null
  const action = await runSuggestedAction({
    body: { action: 'persist-plugin', packageName: NAME, profile: 'web' },
    profileDir: PROFILE,
    registries: ['https://registry.fake'],
    deps: {
      ensurePersisted: async (args) => {
        captured = args
        return {
          persisted: true, before: { actual: {} }, notes: [], rowId: null, missing: [], declared: {},
          after: { actual: { spec: '5.36.1', lockEntry: '5.36.1', mountVia: 'bundle' }, parts: { dependency: { ok: true, form: 'version' }, lock: { ok: true }, mount: { ok: true } } },
        }
      },
    },
  })
  check('⑨ 清单里没有、但包在 .ignored ⇒ persist-plugin 不再 400，而是恢复后收口', action.ok === true, JSON.stringify({ ok: action.ok, error: action.error, reason: action.reason }))
  check('⑨ 恢复发生在收口前：正式位已有包、.ignored 已移走',
    existsSync(join(targetDir(NAME), 'package.json')) && !existsSync(ignoredDir(NAME)))
  check('⑨ 声明 dsh.bundle.patch ⇒ 收口 mode 必须是 bundle（不能写成 insert 行）', captured?.mode === 'bundle', JSON.stringify({ mode: captured?.mode }))
}

// ⑩ bundle 包的正确挂载层：旧 insert + disabled 行必须清掉，改由 dsh.profile.bundles 承担
{
  reset()
  const NAME = '@fake/bundle-clean'
  const patchPath = join(PROFILE, 'cordis.patch.yml')
  writeFileSync(join(PROFILE, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web', private: true,
    dsh: { profile: { bundles: [] } },
    dependencies: { [NAME]: '1.0.0' },
  }, null, 2), 'utf8')
  writeFileSync(patchPath, `- insert:\n    - id: bundle-clean\n      name: '${NAME}'\n- id: bundle-clean\n  disabled: true\n`, 'utf8')
  seed(targetDir(NAME), NAME, '1.0.0')
  const pkgPath = join(targetDir(NAME), 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  pkg.dsh = { bundle: { patch: './cordis.patch.yml' } }
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), 'utf8')
  writeFileSync(join(targetDir(NAME), 'cordis.patch.yml'), `- insert:\n    - id: bundle-clean-inner\n      name: '${NAME}'\n`, 'utf8')
  const fixed = await ensurePersisted({
    profileDir: PROFILE, patchPath, packageName: NAME, mode: 'bundle', taken: new Set(), registries: [],
    deps: { reconcile: async () => ({ lockUpdated: true, lockVerified: true, lockNote: null, depNote: null, suggestedActions: [] }) },
  })
  const manifest = JSON.parse(readFileSync(join(PROFILE, 'package.json'), 'utf8'))
  const patchText = readFileSync(patchPath, 'utf8')
  check('⑩ mode=bundle 时以 bundle 层为准（即使旧 insert 行让 mount 假通过）',
    fixed.after.parts.mount.via === 'bundle', JSON.stringify(fixed.after.parts.mount))
  check('⑩ 同名 insert + disabled 行都被清掉（不再压住 bundle 层）',
    !patchText.includes('bundle-clean') && !patchText.includes('disabled: true'), JSON.stringify(patchText))
  check('⑩ dsh.profile.bundles 里真的有这个包（正确挂载层）',
    Array.isArray(manifest.dsh?.profile?.bundles) && manifest.dsh.profile.bundles.includes(NAME), JSON.stringify(manifest.dsh?.profile?.bundles))
}

// ⑪ ensurePersisted 自己也要能从 .ignored 救援（不只安装通道/动作层）
{
  reset()
  const NAME = '@fake/ensure-rescue'
  writeFileSync(join(PROFILE, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web', private: true,
    dsh: { profile: { bundles: [] } }, dependencies: {},
  }, null, 2), 'utf8')
  writeFileSync(join(PROFILE, 'cordis.patch.yml'), '# fixture\n', 'utf8')
  seed(ignoredDir(NAME), NAME, '1.0.0')
  const fixed = await ensurePersisted({
    profileDir: PROFILE, patchPath: join(PROFILE, 'cordis.patch.yml'), packageName: NAME,
    mode: 'insert', taken: new Set(), registries: [],
    deps: {
      declare: async (profileDir, name, version) => {
        const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
        manifest.dependencies[name] = version
        writeFileSync(join(profileDir, 'package.json'), JSON.stringify(manifest, null, 2), 'utf8')
        return { changed: true, version, spec: version, form: 'version', lockSynced: false, lockNote: null, depNote: null, suggested: null }
      },
      reconcile: async () => ({ lockUpdated: true, lockVerified: true, lockNote: null, depNote: null, suggestedActions: [] }),
    },
  })
  const manifest = JSON.parse(readFileSync(join(PROFILE, 'package.json'), 'utf8'))
  check('⑪ ensurePersisted 先把 .ignored 恢复到正式位', existsSync(join(targetDir(NAME), 'package.json')) && !existsSync(ignoredDir(NAME)))
  check('⑪ 恢复后清单能按磁盘真实版本写回', manifest.dependencies[NAME] === '1.0.0', JSON.stringify(manifest.dependencies))
  check('⑪ notes 里如实记录这次救援', (fixed.notes ?? []).some((n) => n.includes('已从 node_modules/.ignored 恢复')), JSON.stringify(fixed.notes))
}

assert.ok(pass > 0)
console.log(`\n${fail === 0 ? 'ALL PASS' : `${fail} FAILED`}（PASS ${pass} / FAIL ${fail}）`)
process.exit(fail === 0 ? 0 : 1)
