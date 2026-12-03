// L1 · domain —— install.js（插件安装/卸载全链路：pnpm / curl 手动 / GitHub Release 三通道 + 包盒校验 + 套装补丁完整性；分层 Step 5 从 lib/index.js 搬出，只搬移未改逻辑）
// 分层分组：L1 · domain（边界由 tests/test-architecture-guard.mjs 断言）

import { readFileSync, writeFileSync, existsSync, rmSync, readdirSync, mkdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { sanitizePatchText } from './patch.js'
import { orderedRegistries, readSources } from './sources.js'
import { runPnpmAdd, execFileAsync } from '../infra/exec.js'
import { copyTree, queuedWrite } from '../infra/fsx.js'
import { fetchJsonUrl } from '../infra/http.js'
import { dshHome, resolvePackageJson } from '../infra/paths.js'
import { downloadReleaseArtifact, releaseInstallTarget, selectReleaseInstall } from './release-source.js'
import { verifyTarballDigest } from './install-verify.js'
import { presetJobView } from './preset-install.js'
import { readBundlePatchRefNames } from './bundle-refs.js'
// 盒子验证（装前静态校验）2026-10-18 搬进 install-box.js（本文件贴着 600 行硬顶）；名字与语义一字未变。
import { parseBundlePatchRefs, verifyPackageBox } from './install-box.js'

/** bundle 包判定：声明 dsh.bundle 的包一律按官方 `dsh plugin add` 行为追加为
 * profile bundle 层（其 cordis.patch.yml 的插入行在下次启动时组合进树）。
 * 无论有没有 JS 入口都走 bundle 层——皮肤包（无入口）与 web-ui-settings
 * （有入口）都是这样安装的，当作插件条目 insert 会漏掉它们的 bundle 补丁。 */
async function detectBundleOnly(profileDir, packageName) {
  try {
    const pkgPath = resolvePackageJson(packageName, profileDir)
    if (pkgPath === null) throw new Error('not found')
    const pkg = JSON.parse(await readFile(pkgPath, 'utf8'))
    return typeof pkg.dsh?.bundle?.patch === 'string'
  } catch {
    return false
  }
}

/** 把包追加进 profile 的 dsh.profile.bundles 层（与官方 dsh plugin add 的 reconcile 一致）。 */
async function addBundleToManifest(profileDir, packageName) {
  return queuedWrite(async () => {
    const manifestPath = join(profileDir, 'package.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    const bundles = manifest.dsh?.profile?.bundles ?? []
    if (!bundles.includes(packageName)) {
      bundles.push(packageName)
      manifest.dsh = { ...(manifest.dsh ?? {}), profile: { ...(manifest.dsh?.profile ?? {}), bundles } }
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
    }
  })
}

/** 官方 profile 模板自带的 bundle（其余 bundle 视为用户额外添加）。 */
const DEFAULT_BUNDLES = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']

/** 读取用户额外 bundle 的插入行归属表：行 id / 包名 → 所属 bundle 包名。 */
async function readExtraBundleOwners(profileDir) {
  const owners = new Map()
  try {
    const manifest = JSON.parse(await readFile(join(profileDir, 'package.json'), 'utf8'))
    const bundles = manifest.dsh?.profile?.bundles ?? []
    for (const pkg of bundles) {
      if (DEFAULT_BUNDLES.includes(pkg)) continue
      try {
        const pk = resolvePackageJson(pkg, profileDir)
        const dir = dirname(pk ?? join(profileDir, 'node_modules', ...String(pkg).split('/'), 'package.json'))
        const text = await readFile(join(dir, 'cordis.patch.yml'), 'utf8')
        const lines = text.split(/\r?\n/u)
        let inInsert = false
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index]
          if (/^- insert:\s*$/u.test(line)) {
            inInsert = true
            continue
          }
          if (/^- /u.test(line)) inInsert = false
          if (!inInsert) continue
          const idMatch = line.match(/^ {4}- id: ([A-Za-z0-9_.-]+)\s*$/u)
          if (!idMatch) continue
          owners.set(idMatch[1], pkg)
          const nameMatch = (lines[index + 1] ?? '').match(/^ {6}name: ['"]([^'"]+)['"]\s*$/u)
          if (nameMatch) owners.set(nameMatch[1], pkg)
        }
      } catch {}
    }
  } catch {}
  return owners
}

/** 从 profile manifest 移除一个 bundle。 */
async function removeBundleFromManifest(profileDir, bundlePkg) {
  return queuedWrite(async () => {
    const manifestPath = join(profileDir, 'package.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    const bundles = manifest.dsh?.profile?.bundles ?? []
    const next = bundles.filter((name) => name !== bundlePkg)
    if (next.length !== bundles.length) {
      manifest.dsh = { ...(manifest.dsh ?? {}), profile: { ...(manifest.dsh?.profile ?? {}), bundles: next } }
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
    }
  })
}

/**
 * 读取 dsh-github-login（独立登录工具）写入的 GitHub 令牌文件。
 * 只对外暴露登录状态（login），绝不下发令牌本身。
 */
function readGithubAuth() {
  try {
    const data = JSON.parse(readFileSync(join(dshHome(), 'github-auth.json'), 'utf8'))
    if (data && typeof data.token === 'string' && data.token) {
      return { loggedIn: true, login: typeof data.login === 'string' && data.login && data.login !== 'unknown' ? data.login : null, token: data.token }
    }
  } catch {}
  return { loggedIn: false, login: null, token: null }
}

/** 安装通道的 pnpm 默认超时（毫秒）。install-job.js 的定向重试要按它算出"更长超时"，故导出为常量。 */
const PNPM_INSTALL_TIMEOUT_MS = 90000

/**
 * 插件安装：与官方 `dsh plugin add` 使用同一管理器——corepack → pnpm add。
 * profile 目录由 pnpm 管理；若用 npm 写入会与 pnpm 的目录重建互相破坏
 * （曾导致入口链接丢失、DSH 启动崩溃）。registry 走国内镜像。
 * 2026-09-26：执行细节（健壮性 env + pnpm add 选项 + 不支持选项时降级）搬进 infra/exec.js#runPnpmAdd，
 * 本函数保持"一个通道入口"的角色，签名与成功/失败语义不变（`deps` 只是单测注入口）。
 */
async function pnpmInstall(profileDir, spec, registry = 'https://registry.npmmirror.com', timeout = PNPM_INSTALL_TIMEOUT_MS, signal = null, deps = {}) {
  await runPnpmAdd({ profileDir, spec, registry, timeout, signal, deps })
}

/**
 * curl 手动安装通道：node 网络黑洞（pnpm 下载卡死：socket hang up / TIMEOUT / downloaded 0）时，
 * curl 与系统 tar 仍可用——用 curl 下载 registry tarball、解压到 profile 的 node_modules。
 * 零依赖包可完整安装；带依赖包记录未补齐列表（不阻塞，供面板提示）。
 * 返回 { version, missingDeps }；失败抛错由调用方落入 next 通道。
 */
async function curlManualInstall(profileDir, packageName, registries, signal = null, exactVersion = null) {
  let meta = null
  let metaError = null
  for (const reg of registries) {
    try {
      const encoded = packageName.startsWith('@')
        ? `@${encodeURIComponent(packageName.slice(1).split('/')[0])}%2f${encodeURIComponent(packageName.split('/').slice(1).join('/'))}`
        : encodeURIComponent(packageName)
      meta = await fetchJsonUrl(`${reg}/${encoded}`)
      if (meta) break
    } catch (error) {
      metaError = error
    }
  }
  if (!meta || typeof meta !== 'object') throw new Error(`curl 通道：无法获取 registry 元数据（${metaError?.message ?? '未知'}）`)
  const version = exactVersion ?? meta['dist-tags']?.latest ?? null
  const tarball = version ? meta.versions?.[version]?.dist?.tarball ?? null : null
  if (!version || !tarball) throw new Error('curl 通道：registry 无 dist-tags.latest / tarball')
  const bin = process.platform === 'win32' ? 'curl.exe' : 'curl'
  const tmp = join(tmpdir(), `pc-curl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`)
  mkdirSync(tmp, { recursive: true })
  try {
    const tgz = join(tmp, 'pkg.tgz')
    await execFileAsync(bin, ['-s', '-L', '-m', '60', '-o', tgz, tarball], { timeout: 70000, windowsHide: true, ...(signal ? { signal } : {}) })
    // ④ 下载物摘要（加法）：算 sha256 并与 registry 元数据的 dist.integrity/shasum 比对；拿不到摘要就如实记
    // "来源无摘要，未校验"，**绝不因此拒装**（见 domain/install-verify.js 顶部两条硬规矩）
    const integrity = verifyTarballDigest(tgz, meta.versions?.[version]?.dist)
    await execFileAsync('tar', ['-xzf', tgz, '-C', tmp], { timeout: 30000, windowsHide: true, ...(signal ? { signal } : {}) })
    let pkgPath = join(tmp, 'package')
    if (!existsSync(join(pkgPath, 'package.json'))) {
      const candidates = readdirSync(tmp, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => join(tmp, d.name))
      pkgPath = candidates.find((p) => existsSync(join(p, 'package.json'))) ?? pkgPath
    }
    if (!existsSync(join(pkgPath, 'package.json'))) throw new Error('curl 通道：解压后未找到含 package.json 的目录')
    // 盒子实验：解压后先验证，通过才覆盖正式位置（失败保留旧版本，服务不中断）
    const box = verifyPackageBox(pkgPath, profileDir, packageName)
    const pkg = JSON.parse(readFileSync(join(pkgPath, 'package.json'), 'utf8'))
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.peerDependencies ?? {}) }
    const missingDeps = Object.keys(deps).filter((d) => !existsSync(join(profileDir, 'node_modules', d)))
    const target = join(profileDir, 'node_modules', packageName)
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
    mkdirSync(dirname(target), { recursive: true })
    copyTree(pkgPath, target)
    // 落真实安装时间标记：npm tarball 内文件 mtime 是固定时间戳（1985-10-26，可复现构建），
    // 解压后 package.json 的 mtime 不可靠，面板安装日期优先读此标记
    try {
      writeFileSync(join(target, '.dsh-installed-at'), String(Date.now()), 'utf8')
    } catch {}
    return { version, missingDeps, boxNote: box.note, integrity, sourceSpec: tarball }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** 安装通道并行竞速：pnpm 与 curl 同时尝试，先成功者生效；失败方被 abort 不干扰。
 *
 * ★ 2026-09-22 挂起根因修复（issue #3 发现）：旧实现只挂「成功」与「120 秒兜底」两个出口 ——
 * `waitSuccess` 把失败**吞成永不 settle 的 Promise**（本意是"一条失败不代表放弃另一条"，是对的），
 * 但两条通道**都已失败**时（包根本没发布到 registry，pnpm 与 curl 都是秒级 404）就没有出口了，
 * 只能空等满 120 秒。现场表现：装一个不存在的子包，每个候选白等 2 分钟；
 * 聚合仓库展开出 3 个候选就是 6 分钟，作业 8 分钟预算被吃光后掉进 AI 兜底再等 10 分钟授权 ——
 * e2e（test-suite-install.mjs）看起来就是"永不结束"。
 * 修法：补上第三个出口 —— 两条通道都 settle（无论成败）即刻收工；同时把定时器清掉，
 * 否则每次竞速都会留下一个 120 秒的挂起定时器，拖住进程退出。
 * 第 4 个参数是可选注入（单测用：把两条通道换成桩，才能离线断言"都失败 → 立刻收工"的时延语义；
 * capMs 也只是给单测缩短兜底时长，生产一律用默认 120 秒）。
 *
 * ★ 0.5.87 改错（真机 2026-10-18）：第 1 个规格参数**同时喂给两条腿**是错的 —— pnpm 要的是
 * `name@version`，而 curl 要的是**裸包名 + 目标版本**（`pkg@1.2.3` 对 curl 是非法包名，必然 404）。
 * 第 5 个参数是可选扩展 `{ packageName, exactVersion }`：给了就按它跑 curl 腿（没给则与旧行为逐字相同：
 * 用 `name` 当包名、不传版本 ⇒ 取 dist-tags.latest）。旧调用点与旧单测一个都不用改。 */
async function raceInstallChannels(profileDir, name, registries, impls = {}, opts = {}) {
  const runPnpm = typeof impls.pnpmInstall === 'function' ? impls.pnpmInstall : pnpmInstall
  const runCurl = typeof impls.curlManualInstall === 'function' ? impls.curlManualInstall : curlManualInstall
  const capMs = Number.isFinite(impls.capMs) && impls.capMs > 0 ? impls.capMs : 120000
  // curl 腿的包名/版本（见上方 ★）：只认非空字符串，其余一律回落旧形态
  const curlName = typeof opts.packageName === 'string' && opts.packageName !== '' ? opts.packageName : name
  const curlVersion = typeof opts.exactVersion === 'string' && opts.exactVersion !== '' ? opts.exactVersion : null
  const controller = new AbortController()
  const signal = controller.signal
  const pnpmTask = (async () => {
    let lastError = null
    for (const registry of registries) {
      try {
        await runPnpm(profileDir, name, registry, 90000, signal)
        return { channel: 'pnpm', info: null }
      } catch (error) {
        lastError = error
        if (signal.aborted) throw error
      }
    }
    throw lastError ?? new Error('pnpm 通道失败')
  })()
  const curlTask = (async () => {
    const info = await runCurl(profileDir, curlName, registries, signal, curlVersion)
    return { channel: 'curl', info }
  })()
  const waitSuccess = (promise) => promise.then((value) => ({ value }), () => new Promise(() => {}))
  // ★ 2026-12-03 改错（真机：竞速赢家写进正式目录后，失败方仍在清理，把它移到 node_modules/.ignored）：
  //   赢家产生后只调用 controller.abort() 不够 —— abort 是异步的，失败方（尤其 pnpm）可能已经开始了
  //   "把多余包移到 .ignored" 的收尾。这里在返回前**有界等待两条腿都 settle**；等不到就拒绝收口，
  //   让上层按"本通道没装成"继续串行通道或 AI 兜底，绝不在可能仍被写入的目录上报成功。
  const waitSettled = async (promise, ms) => {
    let settleTimer = null
    try {
      return await Promise.race([
        promise.then(() => true),
        new Promise((resolve) => { settleTimer = setTimeout(() => resolve(false), ms) }),
      ])
    } finally {
      if (settleTimer !== null) clearTimeout(settleTimer)
    }
  }
  // 两条通道都跑完（含都失败）→ 立即以 null 收工；仍有通道在跑时才等 capMs 兜底
  const bothSettled = Promise.allSettled([pnpmTask, curlTask]).then(() => null)
  let timer = null
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), capMs) })
  try {
    const winner = await Promise.race([waitSuccess(pnpmTask), waitSuccess(curlTask), bothSettled, timeout])
    controller.abort()
    // 无论有没有赢家，都必须等两条腿都 settle：超时路径若直接返回 null，上层会立刻启动串行通道，
    // 与仍在收尾的旧通道并发写同一个 node_modules —— 那正是本次要根除的双写。等不到就如实抛错。
    const settled = await waitSettled(bothSettled, 4000)
    if (settled !== true) {
      throw new Error(`并行竞速通道在 4000ms 内没有全部退出（拒绝在可能仍被写入的 node_modules 上继续收口：${name}）`)
    }
    return winner ? winner.value : null
  } finally {
    if (timer !== null) clearTimeout(timer)
    controller.abort()
  }
}

/**
 * 捆绑依赖补装（事故教训：dsh-web-ui-all 更新后 17 个捆绑依赖缺失 → 服务加载崩溃）：
 * curl/GitHub 通道只解压主包，这里逐个补装直接依赖（pnpm → curl 依次尝试）。
 * 返回仍缺失的依赖列表。
 * 安全护栏（事故教训）：@deepseek-ai/* 框架内部包**绝不补装**——它们由框架依赖树管理
 * （正确版本随 @deepseek-ai/dsh 一起安装），npm 上这些内部包的 dist-tags.latest 是远古
 * 版本（如 dsh-host-webserver@0.0.1-rc.1），无版本约束补装会覆盖框架正确版本，
 * 导致 webServer 等服务起不来、整个 profile 启动崩溃。
 */
async function backfillMissingDeps(profileDir, deps, registries) {
  const stillMissing = []
  for (const dep of deps) {
    if (/^@deepseek-ai\//u.test(dep)) continue // 框架内部包：跳过（宿主提供）
    if (existsSync(join(profileDir, 'node_modules', dep))) continue
    let ok = false
    try {
      await pnpmInstall(profileDir, dep, registries[0], 60000)
      ok = existsSync(join(profileDir, 'node_modules', dep))
    } catch {}
    if (!ok) {
      try {
        await curlManualInstall(profileDir, dep, registries)
        // 判断目标是否实际安装（修复：旧代码用 depInfo.missingDeps.length===0 判断
        // "该依赖自身无依赖"，只要目标依赖带依赖就误报缺失——即使 curl 已成功安装）
        ok = existsSync(join(profileDir, 'node_modules', dep))
      } catch {}
    }
    if (!ok) stillMissing.push(dep)
  }
  return stillMissing
}

/**
 * GitHub release 下载安装通道（npm 上不存在的包，例如只发 GitHub release 的社区插件）。
 * issue #3 起不再"只用 job.repo + releases/latest"：
 *   ① 按包名反查真实发布仓库（显式 repo → 已装包 package.json.repository → npm 元数据 → GitHub 搜索包名）；
 *   ② 遍历候选仓库最近 ≤10 条 release，把每条 release 的 assets 全列出，**按包名匹配**挑选产物；
 *   ③ 所有候选都没有匹配 asset 时，退回老行为（最新 tag 的 codeload 源码 tarball）——很多插件仓库
 *      只打 tag 不发 asset，删掉这条路会让它们从"能装"变成"装不上"；盒子验证照旧把关包名。
 * 选源/挑选的纯逻辑与只读探测在 domain/release-source.js；本函数只做下载、盒子验证、落盘。
 * 签名向后兼容：第 4 个参数是可选扩展（baseUrl/registries/token），旧调用点不受影响。
 * 返回里的 sourceNote 如实写明"哪个仓库的哪条 release 的哪个 asset"（面板原样展示给用户）。
 */
async function githubReleaseInstall(profileDir, repo, packageName, options = {}) {
  const auth = readGithubAuth()
  const token = typeof options.token === 'string' && options.token !== '' ? options.token : (auth.token ?? null)
  const registries = Array.isArray(options.registries) && options.registries.length > 0
    ? options.registries
    : orderedRegistries(readSources())
  const plan = await selectReleaseInstall({ repo, packageName, baseUrl: options.baseUrl ?? null, profileDir, registries, token })
  const bin = process.platform === 'win32' ? 'curl.exe' : 'curl'
  const tmp = join(tmpdir(), `pc-gh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`)
  mkdirSync(tmp, { recursive: true })
  try {
    const tgz = join(tmp, 'pkg.tgz')
    let version = null
    let sourceNote = null
    // 0.5.41 接线：把**真实下载地址**带回给调用方（收口那一步据此走 `pnpm add <url>` 真装：
    // 依赖与 peer 交给包管理器，而不是只挂一个目录 —— 见 domain/manifest.js#declareProfileDependency）。
    let downloadUrl = null
    if (plan.ok) {
      const url = plan.asset?.browser_download_url
      if (typeof url !== 'string' || url === '') throw new Error(`GitHub 通道：asset ${plan.file} 没有下载地址（接口未返回 browser_download_url）`)
      await downloadReleaseArtifact(url, tgz, { bin })
      downloadUrl = url
      version = plan.version ?? null
      sourceNote = `${plan.repo} 的 release ${plan.release?.tag_name ?? '（无 tag）'} 的资产 ${plan.file}`
    } else if (plan.sourceFallback !== null) {
      const srcRepo = plan.sourceFallback.repo
      const tag = plan.sourceFallback.tag
      // codeload 官方源码 tarball（已验证本机可用 200）。GitHub 黑洞期由上层通道兜底
      // （pnpm/git 通道），此处失败即报错保留旧版本。
      downloadUrl = `https://codeload.github.com/${srcRepo}/tar.gz/refs/tags/${encodeURIComponent(tag)}`
      await downloadReleaseArtifact(downloadUrl, tgz, { bin })
      version = String(tag).replace(/^v/iu, '')
      sourceNote = `${srcRepo} 的 release ${tag} 源码 tarball（该仓库没有任何与包名匹配的资产）`
    } else {
      // 清单式错误：说清试过哪些仓库、各自有哪些 release/asset（issue #3 的排查要求）
      throw new Error(plan.message)
    }
    await execFileAsync('tar', ['-xzf', tgz, '-C', tmp], { timeout: 60000, windowsHide: true })
    // 顶层目录名两种形态：asset（npm pack 产物）= package/，源码 tarball = {repo}-{sha}/ → 统一找含 package.json 的目录
    const subdirs = readdirSync(tmp, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => join(tmp, d.name))
    const pkgPath = subdirs.find((d) => existsSync(join(d, 'package.json')))
    if (!pkgPath) throw new Error('GitHub 通道：tarball 内未找到 package.json')
    // 目标位置：宿主插件（面板自身，部署在宿主根层 node_modules）→ 覆盖自身所在目录；普通插件 → profile
    const target = releaseInstallTarget(profileDir, packageName)
    // 盒子实验：静态验证通过才覆盖（失败保留旧版本）。引用检查根用目标目录（宿主插件在根层）
    const box = verifyPackageBox(pkgPath, profileDir, packageName, dirname(target))
    const pkg = JSON.parse(readFileSync(join(pkgPath, 'package.json'), 'utf8'))
    // 只统计 dependencies（peerDependencies 是宿主契约，不补装——见 curlManualInstall 注释）
    const deps = { ...(pkg.dependencies ?? {}) }
    const missingDeps = Object.keys(deps).filter((d) => !existsSync(join(profileDir, 'node_modules', d)))
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
    mkdirSync(dirname(target), { recursive: true })
    copyTree(pkgPath, target)
    // 版本号对齐（防死循环）：产物内 package.json version 可能滞后于 release tag
    // （历史发布只打 tag 不改 version），改写为选定版本 → 下次检测 latest===current → "已是最新"
    try {
      const targetPkgPath = join(target, 'package.json')
      const targetPkg = JSON.parse(readFileSync(targetPkgPath, 'utf8'))
      if (typeof version === 'string' && version !== '' && targetPkg.version !== version) {
        targetPkg.version = version
        writeFileSync(targetPkgPath, JSON.stringify(targetPkg, null, 4), 'utf8')
      }
    } catch {}
    try {
      writeFileSync(join(target, '.dsh-installed-at'), String(Date.now()), 'utf8')
    } catch {}
    return { version, missingDeps, boxNote: box.note, source: 'github', sourceNote, sourceSpec: downloadUrl }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/**
 * 聚合包完整性保障（事故教训）：dsh-web-ui-all 更新后捆绑依赖缺失，其 bundle patch
 * （cordis.patch.yml）引用的包未安装 → 服务加载崩溃。
 * 读已装包的 bundle patch → 检查每个 insert 引用的包是否存在 → 缺失补装（pnpm/curl）→
 * 仍缺则在用户 patch 层自动禁用该行（防崩兜底）+ 返回报告供面板提示。
 * 注：`readBundlePatchRefNames`（读 insert 引用清单）0.5.26 搬进 domain/bundle-refs.js ——
 * 本文件贴着 600 行架构硬顶，而那块是自洽的只读逻辑；这里 re-export 保持接口不变。
 */

async function ensureBundlePatchIntegrity(profileDir, pkgName, userPatchPath, transientAllow = []) {
  const report = { checked: 0, installed: [], disabled: [], missing: [], pending: [] }
  try {
    const pkgJsonPath = join(profileDir, 'node_modules', pkgName, 'package.json')
    if (!existsSync(pkgJsonPath)) return report
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'))
    const patchRel = pkg.dsh?.bundle?.patch
    if (typeof patchRel !== 'string') return report
    const bundlePatch = join(profileDir, 'node_modules', pkgName, patchRel)
    if (!existsSync(bundlePatch)) return report
    const text = readFileSync(bundlePatch, 'utf8')
    // 解析 insert 引用（与 readExtraBundleOwners 同构）：- insert: 块下 - id: xxx + name: '包名'
    const refs = []
    const lines = text.split(/\r?\n/u)
    let inInsert = false
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (/^- insert:\s*$/u.test(line)) { inInsert = true; continue }
      if (/^- /u.test(line) && !/^ {4}- /u.test(line)) inInsert = false
      if (!inInsert) continue
      const idM = line.match(/^ {4}- id: ([A-Za-z0-9_.-]+)\s*$/u)
      if (!idM) continue
      const nameM = (lines[i + 1] ?? '').match(/^ {6}name: ['"]([^'"]+)['"]\s*$/u)
      if (nameM) refs.push({ id: idM[1], name: nameM[1] })
    }
    report.checked = refs.length
    if (refs.length === 0) return report
    const registries = orderedRegistries(readSources())
    for (const ref of refs) {
      // 框架内部包跳过（事故教训：npm 上 @deepseek-ai/* 的 dist-tags.latest 是远古版本，
      // 无版本约束补装会覆盖框架正确版本导致服务崩溃——见 backfillMissingDeps 注释）
      if (/^@deepseek-ai\//u.test(ref.name)) continue
      if (existsSync(join(profileDir, 'node_modules', ref.name))) continue
      // 2026-09-06 加固：本次作业刚完成版本同步的包（transientAllow）此刻缺失=更新中途的瞬时态
      // （pnpm 原子替换/替换失败窗口），不应按"缺失→自动禁用"处理——跳过本次判定，下次校验时再检查。
      if (transientAllow.includes(ref.name)) {
        report.pending.push(ref.name)
        continue
      }
      let ok = false
      try {
        await pnpmInstall(profileDir, ref.name, registries[0], 60000)
        ok = existsSync(join(profileDir, 'node_modules', ref.name))
      } catch {}
      if (!ok) {
        try { await curlManualInstall(profileDir, ref.name, registries); ok = true } catch {}
      }
      if (ok) {
        report.installed.push(ref.name)
      } else {
        report.missing.push(ref.name)
        // 自动禁用该行（用户 patch 层，防服务加载崩溃）
        try {
          const userPatch = readFileSync(userPatchPath, 'utf8')
          if (!userPatch.includes(`id: ${ref.id}`)) {
            // issue #7 防护：清理顶层 [] 占位符后再追加（模板初始文件直接追加会生成非法 YAML）
            const clean = sanitizePatchText(userPatch)
            const next = clean.length === 0 || clean.endsWith('\n') ? clean : `${clean}\n`
            writeFileSync(userPatchPath, `${next}- id: ${ref.id}\n  disabled: true\n`, 'utf8')
            report.disabled.push(ref.id)
          }
        } catch {}
      }
    }
  } catch {}
  return report
}

/** 本地 AI 兜底授权的等待上限（10 分钟）：超时即视为用户未授权（见 install-job.js 的 ai-consent 段）。 */
const AI_CONSENT_TIMEOUT_MS = 600000

function installJobView(job) {
  return {
    jobId: job.id,
    repo: job.repo,
    packageName: job.packageName,
    status: job.status,
    stage: job.stage,
    error: job.error,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    entryId: job.entryId ?? null,
    bundle: job.bundle ?? false,
    ai: job.ai ?? false,
    aiNote: job.aiNote ?? null, version: job.version ?? null, // ★ 0.5.82：目标版本一并投影
    // ★ 0.5.87（真机 2026-10-18）：上面那个是**请求点名的目标版本**，不等于装上了什么 ——
    // 本次真正落到磁盘的版本 + 版本闸的结论（`versionMiss` 非空 ⇒ 目标版本没装上，作业必为 failed）。
    // 面板拿到这两项才分得清"更新到 0.2.1-rc.2"与"报了个目标版本号、盘上还是旧版"。
    installedVersion: job.installedVersion ?? null, versionMiss: job.versionMiss ?? null,
    subpackages: job.subpackages ?? null,
    source: job.source ?? 'github',
    curlNote: job.curlNote ?? null,
    bundleNote: job.bundleNote ?? null,
    lockUpdated: job.lockUpdated ?? null,
    lockVersion: job.lockVersion ?? null,
    lockNote: job.lockNote ?? null,
    depNote: job.depNote ?? null, // 依赖来源写回说明（缺陷②：release 专属包按 link: 记录时给出可见解释，绝不静默）
    // 通道备注（2026-09-27 加法）：通道"为什么没试/为什么只试了一部分"如实下发（release/git 预算用尽、根包未发布禁 git…）
    channelNotes: Array.isArray(job.channelNotes) && job.channelNotes.length > 0 ? job.channelNotes : null,
    compatNote: job.compatNote ?? null,
    kind: job.kind ?? 'plugin',
    skillName: job.skillName ?? null,
    skillDir: job.skillDir ?? null,
    skillNote: job.skillNote ?? null,
    suiteReport: job.suiteReport ?? null,
    // 预设装配结果（2026-09-27 批次 D-③ 加法；0.5.26 起"预设那几项"整簇搬进
    // preset-install.js#presetJobView —— 本文件贴着 600 行架构硬顶，且"预设通道要下发什么"
    // 本来就该跟它的产出者放在一起）。套装备注与仓库体积仍是本文件的老字段，照旧在这里下发。
    suiteNote: job.suiteNote ?? null, repoSize: job.repoSize ?? null,
    ...presetJobView(job),
    hint: job.hint ?? null,
    // 子目录插件识别结果（2026-10-13 加法，真机 Fei2411/DeepSeek-Bot：插件在 ds-bot/ 而不是仓库根）：
    // 下发结构化字段而不只塞进 error 文案 —— 面板要能**单独显示**（哪个子目录、包名、哪些 dsh 标记）。
    subplugin: job.subplugin ?? null,
    // 子包级/套装级进度（2026-09-20 真装实测缺口：11 个子包的聚合仓库跑了 19 分钟，面板只显示
    // "安装中"，用户不知道在装第几个、还剩几个）。子包通道来自 install-job.js 候选循环维护的
    // candidateXxx；套装通道来自 suite.js 维护的 suiteProgress（clone/装配两阶段）。
    progress: job.suiteProgress
      ? { channel: 'suite', ...job.suiteProgress }
      : job.candidateTotal > 0
        ? { channel: 'subpackage', phase: 'install', index: job.candidateIndex ?? 0, total: job.candidateTotal, name: job.candidateName ?? null, done: job.candidateDone === true }
        : null,
    // 授权请求（等本地 AI 兜底同意）：面板要显示倒计时 + 同意/取消，所以时间与最后错误一起下发
    aiConsent: { pending: job.aiPending != null, since: job.aiPendingSince ?? null, timeoutMs: job.aiConsentTimeoutMs ?? AI_CONSENT_TIMEOUT_MS, lastError: job.aiPending?.lastError ?? job.lastError ?? null },
    // 失败分类提示（2026-09-26 加法）：{ kind, hint, retry }（可能带 retried/retryTimeoutMs），
    // 由 install-diagnose.js 的纯函数产出；只影响展示与"是否已定向重试"的可见性，不参与成功判定
    diagnosis: job.diagnosis ?? null,
    // 装后校验与下载物摘要（2026-09-26 加法，见 install-verify.js）：**只提示**，不改变既有成功判定
    entryCheck: job.entryCheck ?? null, integrity: job.integrity ?? null,
    // 持久化判据（0.5.38 加法，见 domain/persist.js）：`persisted:false` ⇒ 面板必须报「未持久化」
    // （重启/任何一次 pnpm 操作后可能消失）并给出「补齐持久化」动作 —— 绝不报"安装成功"。
    persisted: job.persisted ?? null, persistNote: job.persistNote ?? null, persist: job.persist ?? null,
    // 「其实已经装上了」的核实结果（0.5.47 加法，见 install-verify.js#installedEvidence）：失败作业由路由在下发前**现查**三处覆盖。
    installedEvidence: job.installedEvidence ?? null,
    // 自更新保护结果（2026-11-03 加法，见 domain/self-update-guard.js 顶部事故记录）：只对"本插件自己"的
    // 更新会出现，**非自更新作业恒 null**（既有契约一字不改）。`verified:false` ⇒ 作业必为 failed 且 job.error
    // 已写清原因/残缺目录/手动命令；`healed:true` ⇒ 已从备份恢复成更新前的版本（那不是"更新成功"）。
    selfUpdate: job.selfUpdate ?? null,
    // 覆盖式安装的结果（2026-11-04 加法，见 domain/install-self-overlay.js 顶部现场）：**只有**
    // "目标就是本插件自己、且真的用覆盖式铺上了"时才非 null（装别的包恒 null，既有契约一字不改）。
    // 里面如实写明：铺了几个文件 / 原地保留几个 / lock 一个字节都没动（含那句 lockNote）。
    selfOverlay: job.selfOverlay ?? null,
    // 同一个包互斥的结果（2026-11-04 加法，见 domain/install-lock.js 顶部现场）：`queued:true` ⇒ 本次在排队
    // 等前一个作业（有 `waitedMs` 就能看出等了多久）；`timeout:true` ⇒ 排队超时、本次**没装**（job.error 已写清）。
    // 非并发场景恒 null（既有契约一字不改）。
    installLock: job.installLock ?? null,
    // 通用"超时/中断把目录弄坏 ⇒ 复核 + 恢复"的结论（2026-11-04 加法，见 domain/install-recovery.js 顶部）：
    // `verified:false` ⇒ 这次尝试被改判成"没装上"（job.error 已写清原因/残缺目录/手动命令）；
    // `healed:true` ⇒ 已从更新前的备份（或 pnpm 暂存目录）恢复成旧版 —— **那不是更新成功**。
    // 只在"安装前目录里就有一份完整副本"时出现（首次安装 / link: 安装恒 null，既有契约一字不改）。
    installRecovery: job.installRecovery ?? null,
    // 抓清单那一轮的**通道身份** + 本地落地落点（0.5.47 加法，见 domain/manifest-probe.js）：
    // 面板据此显示"清单经 npm 镜像 / 本地落地 / 直连读到的"，本地命中时给出「从本地安装」的落点。
    probe: job.probe ?? null, localDir: job.localDir ?? null, localHint: job.localHint ?? null,
  }
}

/** 「从 GitHub Release 下载预构建 tgz 装配」已搬到 domain/release-source.js（与 #3 的 release 源解析同族）。 */

async function syncAggregateSubpackageVersions(profileDir, packageName, registries) {
  const pkgPath = join(profileDir, 'node_modules', packageName, 'package.json')
  if (!existsSync(pkgPath)) return []
  let pkg = null
  try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) } catch { return [] }
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.peerDependencies ?? {}) }
  const updated = []
  for (const dep of Object.keys(deps)) {
    if (dep.startsWith('@deepseek-ai/')) continue
    const spec = String(deps[dep] ?? '').replace(/^[\^~>=< ]+/u, '')
    if (!spec) continue
    const currentPath = join(profileDir, 'node_modules', dep, 'package.json')
    if (!existsSync(currentPath)) {
      try {
        await curlManualInstall(profileDir, dep, registries, null, spec)
        updated.push(`${dep}@${spec}（新装）`)
      } catch {}
      continue
    }
    try {
      const current = JSON.parse(readFileSync(currentPath, 'utf8'))
      if (current.version === spec) continue
      await curlManualInstall(profileDir, dep, registries, null, spec)
      updated.push(`${dep}@${spec}`)
    } catch {}
  }
  return updated
}

export { AI_CONSENT_TIMEOUT_MS, PNPM_INSTALL_TIMEOUT_MS, DEFAULT_BUNDLES, detectBundleOnly, addBundleToManifest, removeBundleFromManifest, readExtraBundleOwners, readGithubAuth, pnpmInstall, curlManualInstall, raceInstallChannels, verifyPackageBox, parseBundlePatchRefs, backfillMissingDeps, githubReleaseInstall, readBundlePatchRefNames, ensureBundlePatchIntegrity, syncAggregateSubpackageVersions, installJobView }
