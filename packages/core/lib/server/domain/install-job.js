// L1 · domain —— install-job.js（安装任务编排：多通道安装 + 套装补丁 + 适配门 + 收尾）。
import { dirname, join, resolve } from 'node:path'
import { aiRepair } from './ai-run.js'
import { maybeAutoAdaptCompat } from './compat.js'
import { getReposDir } from './repoland.js'
import { aiConsentFailureText, cleanupAttemptedCandidates, pnpmRemove } from './install-cleanup.js'
import { GIT_CHANNEL_BUDGET_MS, GIT_MIN_ATTEMPT_MS, GIT_SPEC_TIMEOUT_MS, gitChannelBudgetMs, noteChannel, formatBudgetMs } from './git-channel.js'
import { AI_CONSENT_TIMEOUT_MS, PNPM_INSTALL_TIMEOUT_MS, addBundleToManifest, backfillMissingDeps, curlManualInstall, detectBundleOnly, ensureBundlePatchIntegrity, githubReleaseInstall, pnpmInstall, raceInstallChannels, readGithubAuth, syncAggregateSubpackageVersions } from './install.js'
import { readBundlePatchRefNames, readExtraBundleRows } from './bundle-refs.js' // re-export（0.5.46 搬入；0.5.26 已搬 readBundlePatchRefNames）
import { classifyInstallFailure } from './install-diagnose.js'
import { jobLog } from './jobs.js'
import { gatePrivateRoot } from './repo-size.js'
// 0.5.87 搬出：单个候选包的通道序列（含版本闸）进了 domain/install-channels.js —— 导出名与调用点一字未变。
import { RELEASE_CHANNEL_BUDGET, tryCandidateChannels } from './install-channels.js'
// 0.5.87 新增：点了名的版本没装上时，用**同一份**文案如实说清（见 domain/install-version.js）。
import { versionMissOf, versionMissText } from './install-version.js'
import { settlePresetOutcome } from './preset-in-package.js'
import { verifyInstalledEntry } from './install-verify.js'
// 自更新兜底（2026-11-03 加法，见 domain/self-update-guard.js 顶部）：「自更新没落地」的那句话由它产出，
// 与通道层的 selfUpdate 报告同一份文案，别在作业里另写一套。
import { selfUpdateFailureText } from './self-update-guard.js'
// 通用超时/中断恢复（2026-11-04 加法，见 domain/install-recovery.js 顶部）：「安装把目录弄坏了」的那句话由它产出
import { installRecoveryFailureText } from './install-recovery.js'
// 覆盖式安装（2026-11-04 加法，见 domain/install-self-overlay.js 顶部现场）：成功时那一句如实文案由它产出
import { selfOverlayNote } from './install-self-overlay.js'
import { applyNpmNameHint, composeProbeFailureText, expandSubpackageCandidates, fetchRepoPackage, fetchRepoPackageEx, fetchSubdirPlugins, fetchSubpackageNames, npmNameHintForRepo, packageProbeErrorText, subpackageCandidates } from './market.js'
import { decideNoRootManifest } from './subdir-detect.js'
import { runSubdirInstallJob } from './subdir-install.js'
import { bindMarketDeps, probeRootManifest } from './manifest-probe.js' // 0.5.47 接线：抓清单的额外通道 + 通道身份
import { finalizeInstallPersistence } from './install-finalize.js'
import { stabilizeInstalledTarget } from './install-target.js'
import { readPatchState, syncNameFromNote } from './patch.js'
import { listEntries } from './runtime.js'
import { detectSkillRepo, runSkillInstallJob } from './skills.js'
import { orderedRegistries, readSources } from './sources.js'
import { reconcileLockfile } from './selfupdate.js'
import { fetchRepoMeta, runSuiteInstallJob, shouldRunSuiteInstall } from './suite.js'
import { execFileAsync } from '../infra/exec.js'
import { startTrashCleanup, trashScanRoots } from '../infra/fsx.js'
import { findPatchPath, packageNameOf, resolvePackageJson } from '../infra/paths.js'

/** 安装通道实现集合（默认真实实现；`ctx.get('installChannels')` 可覆盖 —— 只走可选读取，不走属性访问）。
 * 为什么留这个缝：通道守卫（哪些通道在懒惰展开之后仍应被尝试）正是 issue #3 的核心语义，
 * 用真实通道无法离线断言"谁被调用了"——单测注入桩函数即可把语义钉死（见 test-suite-detect.mjs ⑯）。
 * 注：注入桩在测试里必须以「provide 但未 inject」的方式喂进来（见 strict-ctx.mjs 的严格替身），
 * 否则替身与 cordis 语义不一致，这类缺陷还会再溜过去一次。 */
function channelImpls(ports) {
  const real = { pnpmInstall, curlManualInstall, raceInstallChannels, githubReleaseInstall, backfillMissingDeps, stabilizeInstalledTarget }
  //   生产路径上 ports 就是 cordis 的 ctx 代理，属性式读取未 inject 的名字会**同步抛**（0.3.59 每次安装
  //   都在这里失败）⇒ 正规写法是 ctx.get('installChannels')（可选读取，未声明也不抛）；普通对象（测试
  //   替身/窄接口）才回退属性访问。try/catch 保留 0.3.61 的兜底语义：宁可回落真实实现也别炸掉安装。
  let override = null
  try {
    override = typeof ports?.get === 'function' ? (ports.get('installChannels') ?? null) : (ports?.installChannels ?? null)
  } catch { override = null }
  if (override === null || typeof override !== 'object') return real
  const merged = { ...real, ...override }
  // 测试桩如果只替换了通道、却没有提供自己的落地复核，不能用真实复核去检查桩从未写过的目录；
  // 生产路径没有 override，真实复核始终生效。桩要测复核语义时显式注入 stabilizeInstalledTarget。
  if (typeof override.stabilizeInstalledTarget !== 'function') delete merged.stabilizeInstalledTarget
  return merged
}

async function runInstallJob(job, ports, deps = {}) {
  // 测试注入缝（2026-09-27，沿用 channelImpls 风格）：市场探测与两个时间预算可替换，只为离线断言
  // 「候选顺序、展开时机、预算边界」；生产调用方不传第三个参数，默认值与旧行为一致。
  const probes = {
    fetchRepoPackage,
    fetchRepoPackageEx,
    fetchSubpackageNames,
    fetchSubdirPlugins,
    subpackageCandidates,
    npmNameHint: npmNameHintForRepo,
    // 技能仓库探测 + 默认分支探测也进袋子（2026-10-13，**测试安全**）：这两处原本是直接调用，离线测试
    // 拦不住（本机实测会真的连 api.github.com/ghproxy/ghfast）。生产默认值与改动前逐字相同。
    detectSkillRepo, fetchRepoMeta,
    ...(deps.marketProbes ?? {}),
  }
  // 展开实现必须跟随**注入的** fetchSubpackageNames（否则注入的探测桩会被绕过、悄悄去打真网络 ——
  // 2026-09-27 全量测试实测到的一次 30 秒空等就是这么来的）
  if (deps.marketProbes?.expandSubpackages === undefined) {
    probes.expandSubpackages = (opts = {}) => expandSubpackageCandidates({ ...opts, deps: { fetchSubpackageNames: probes.fetchSubpackageNames } })
  }
  // ★ 0.5.47：额外通道的 deps **绑在袋子上**（套装判定先探一次 2 参调用并缓存，只在调用点传 deps 会被绕过）
  bindMarketDeps(probes, job, deps)
  const jobBudgetMs = Number.isFinite(deps.jobBudgetMs) && deps.jobBudgetMs > 0 ? deps.jobBudgetMs : 8 * 60 * 1000
  // 源码通道（体积门禁 + 稀疏取源码 + 预设装配）的注入缝：与 marketProbes 同一风格，生产调用方不传。
  const sourceDeps = deps.sourceDeps ?? {}
  const aiConsentTimeoutMs = Number.isFinite(deps.aiConsentTimeoutMs) && deps.aiConsentTimeoutMs > 0 ? deps.aiConsentTimeoutMs : AI_CONSENT_TIMEOUT_MS
  // ★ 子目录插件（2026-10-13 加法，第二轮）：用户点了「从这个子目录安装」⇒ 走专门的子目录通道
  //   （先落地该子目录，再按既有**本地目录来源** link: 装；判据与理由见 domain/subdir-install.js）。
  //   位置刻意放在**任何仓库根探测之前**：这条路本来就不该按根包去探（真机 Fei2411/DeepSeek-Bot
  //   根目录根本没有清单），否则会白跑一轮探测、还可能把结论带偏。
  //   `channels` 沿用本文件唯一那个通道注入缝（channelImpls），不在这里另立一个说法。
  if (typeof job.subdir === 'string' && job.subdir.trim() !== '') {
    await runSubdirInstallJob(job, ports, { ...deps, channels: channelImpls(ports) })
    job.finishedAt = Date.now()
    return
  }
  try {
    job.stage = 'preparing'
    // 2026-09-06 事故（室友机器）：对 deepseek-ai/deepseek-harness（框架本体仓库）点安装会按 bundle 规则
    // 注册其 patch，其中框架级行的包只存在于 npx 缓存/框架树 → profile 里不存在 → 整服务启动崩溃。直接拦截。
    const repoNorm = String(job.repo ?? '').toLowerCase().replace(/^git\+/u, '').replace(/\.git$/u, '')
    if (repoNorm === 'deepseek-ai/deepseek-harness') {
      job.status = 'failed'
      job.error = '这是 DSH 框架本体仓库，不能按插件安装（其组件引用框架内部包，安装后会导致服务启动失败）。如需升级框架请用「框架升级」按钮；如需生态插件请选择 dsh-plugin 插件仓库。'
      return
    }
    let candidates = [job.packageName].filter((name) => typeof name === 'string' && name !== '')
    let subpackageMode = false
    // ★ 市场索引的首选候选（批次 C-⑪）：索引带 npmName 时直接按包名走 registry，连"读根 package.json →
    // 展开子包"这一轮都省掉（本机 api.github.com 不可达时那条路根本走不通）。老索引无该字段 → 行为不变。
    if (candidates.length === 0 && job.repo) {
      const hinted = applyNpmNameHint(job, probes.npmNameHint(job.repo), noteChannel)
      if (hinted !== null) candidates = hinted
    }
    if (candidates.length === 0) {
      // 套装判定（0.5.19 改错，唯一入口在 suite.js 的 shouldRunSuiteInstall）：**先看根包是否已发布**，
      // 再按 .gitmodules 的**内容**判是否套装（不是"探测非 null"：代理/CDN 对不存在的文件会回 2xx 空 body、
      // 垃圾页，2026-09-19「未找到 .gitmodules」事故的口径不变）。根包/子包任一已发布到 registry 时优先
      // 插件通道 —— 真机 dsh-web：429 MB 套装克隆 vs 5.97 MB 的子包 @linxin666/dsh-web-all。
      if (await shouldRunSuiteInstall(job, probes) === true) {
        job.kind = 'suite'
        const suiteResult = await runSuiteInstallJob(job, ports)
    // 套装装配出的普通插件是 copyTree 铺进去的（不在 lock 里）→ 同样对账，避免之后被 pnpm 还原/清理
    if (Array.isArray(job.suiteInstalled) && job.suiteInstalled.length > 0 && suiteResult?.notASuite !== true) {
      try {
        const lock = await reconcileLockfile({ profileDir, packages: job.suiteInstalled.map((name) => ({ name })), registries })
        job.lockUpdated = lock.lockUpdated
        job.lockVersion = lock.lockVersion
        job.lockMethod = lock.method
        job.lockPackages = lock.packages
        if (lock.lockNote !== null) job.lockNote = lock.lockNote
        if (lock.depNote !== null) job.depNote = lock.depNote
      } catch {}
    }
        // clone 后才发现没有 .gitmodules（探测假阳性 / 仓库已重构）→ 回落普通安装，不给用户一个失败
        if (suiteResult?.notASuite !== true) return
        job.kind = 'plugin'
        job.suiteNote = suiteResult?.reason ?? '探测到的 .gitmodules 与仓库实际内容不符（不是 submodule 套装仓库），已自动回落普通插件安装'
      }
      // 仓库元数据（默认分支）探测搬进 suite.js 的 fetchRepoMeta（githubJson 与 curl 竞速 + 8s 降级，
      // 黑洞期不卡 40s；8s 而非 3s 的理由见那里的注释）。套装判定时已经探过一次 → 这里复用缓存，不重复联网。
      const meta = job.repoMeta !== undefined ? job.repoMeta : await fetchRepoMeta(job.repo)
      const branch = meta?.default_branch ?? 'main'
      job.defaultBranch = branch // 批次 B-⑥：后续读子包一律以它打头（默认分支是 dev 的仓库不再读不到子包）
      const rootProbe = await probeRootManifest({ job, probes, noteChannel, branch }) // 0.5.47 接线：额外通道 + 通道身份
      const { pkg, reason } = rootProbe
      if (pkg === null) {
        // 无 package.json：先探测是否技能仓库（含 SKILL.md）→ 自动转技能安装；
        // 2026-10-13 改错（用户实测 Fei2411/DeepSeek-Bot）：**根目录没有清单 ≠ 这个仓库不是插件**。
        // 真机该仓库根目录只有 docs/ + ds-bot/，而 ds-bot/package.json 同时带 dsh.client 与
        // dsh.bundle.patch —— 旧代码在这里直接下"不是插件"的结论，结论错、也没给用户下一步。
        // 现在先向下扫 1–2 层子目录（与 fetchSubpackageNames 的路径口径一致）：
        //   · 扫到带 dsh 标记的清单 → 明说"插件在 <子目录>/ 下"并给出可复制的安装写法；
        //   · 扫完确实没有 → 保持旧结论，但文案补上"已检查根目录与 N 层子目录"（诚实）。
        const skillProbe = await (probes.detectSkillRepo ?? detectSkillRepo)(job.repo, branch)
        if (skillProbe.hasSkill) {
          job.kind = 'skill'
          await runSkillInstallJob(job, ports)
          return
        }
        const decided = await decideNoRootManifest({
          repo: job.repo,
          branch,
          reason,
          probe: probes.fetchSubdirPlugins,
          baseText: composeProbeFailureText(rootProbe, packageProbeErrorText(job.repo, branch, reason)),
          source: job.source,
        })
        job.status = 'failed'
        job.hint = decided.hint
        job.error = decided.error
        job.subplugin = decided.subplugin
        if (decided.hint === 'subdir-plugin') return
        job.probeReason = reason
        return
      }
      if (pkg.private === true) {
        // 私有 monorepo 根：自动列出子包作为候选（把人工修复经验自动化），聚合包优先
        subpackageMode = true
        // 批次 D-①（2026-09-27 **改错**）：根包 private = 没发布到 npm → registry 通道必然 404。
        // 源码通道能不能走改由**仓库体积**判定（批次 A-③ 的一刀切把 dsh-routing-suite 的 preset
        // 子包一起禁掉了，而它只有 1334 KB）；note 由 gatePrivateRoot 写入（巨仓/尺寸未知都写清原因与出路）。
        await gatePrivateRoot(job, noteChannel, sourceDeps)
        // 2026-09-20 事故（用户点装 zhu1090093659/dsh-web，报"未发现子包"）：该仓库根包确实
        // private: true，但 main/dev 各有 22 个子包目录。失败原因是当时市场索引源全挂、网络受限，
        // subpackageCandidates() 读不到列表 —— 旧代码只有"有没有子包"一个出口，把**没读到**
        // 报成了**不存在**，直接把用户带偏。教训：探测失败必须与确定性结论分开表达。
        let subs = job.subpackageProbe !== undefined ? job.subpackageProbe : await probes.subpackageCandidates(job.repo, branch)
        if (subs.length === 0) {
          // 读不到时先换一条分支重试：meta 探测失败时 branch 恒为 main，而默认分支为 dev 的仓库
          // （本例 dsh-web 就是 dev 为默认分支）main 上的子包布局可能不同/为空；
          // 换分支几乎零成本，却能把"分支取错"这一类假失败挡在报错之前。
          const altBranch = branch === 'main' ? 'dev' : 'main'
          subs = await probes.subpackageCandidates(job.repo, altBranch)
          if (subs.length > 0) job.subpackageNote = `子包列表取自 ${altBranch} 分支（默认分支探测可能失败）`
        }
        if (subs.length === 0) {
          job.status = 'failed'
          // 文案要点：说清"这是读不到、不是没有"，并给出可直接复制的安装命令 ——
          // 用户看到"未发现子包"会去翻仓库找，而真相多半只是本次网络没读成。
          // 2026-09-20 演练发现：这里曾把示例写成固定包名 `@linxin666/dsh-web-all`，
          // 于是**任何**私有根仓库（如社区皮肤插件）报错都让用户去装别人家的全家桶 ——
          // 示例必须来自本次仓库（子包名占位或该仓库的 git 规格），不能借别人的包名。
          job.error = `仓库 ${job.repo} 的根包未发布到 npm（private: true：${pkg.name}），且本次没能读到它的子包列表（多为网络受限/超时，不代表没有子包）。请重试；或在「查看」详情里确认子包名后直接安装，例如：dsh plugin --profile web add <子包名>；若该仓库根包本身即可作为插件，也可直接：dsh plugin --profile web add github:${job.repo}`
          job.probeReason = 'subpackages-unreadable'
          return
        }
        candidates = subs
        job.subpackages = candidates
      } else {
        candidates = [pkg.name]
      }
      job.packageName = pkg.name
    }
    // 给了根包名但根包实际是 private 聚合仓库（如直接填 dsh-web-ui）：
    // 与仓库模式同路径——直接展开子包（聚合包优先），跳过 git 装根包的无意义尝试。
    // 批次 C-⑪：候选来自索引 npmName 时跳过这一步（该装哪个包索引已给答案，再问 GitHub 就把"省掉探测"白省了）
    if (!subpackageMode && job.repo && job.packageName !== null && job.npmNameHint === undefined) {
      const rootPkg = await probes.fetchRepoPackage(job.repo, 'main')
      if (rootPkg !== null && rootPkg.private === true) {
        subpackageMode = true
        await gatePrivateRoot(job, noteChannel, sourceDeps) // 批次 D-①：按仓库体积决定源码通道
        const subs = await probes.subpackageCandidates(job.repo, 'main', readGithubAuth().token)
        if (subs.length > 0) {
          // ★ D-⑤（真机验证发现的**第二个根因**）：用户**明确点的那一件**必须排最前 —— 卡片子包列表每件的
          // 按钮发 `{repo, packageName}`；旧代码把自动展开的子包统统排在它前面，第一件装成（或`已装在本地`
          // 命中）就 break：**点第三件装的却是第一件**。只有"没给包名"时才该聚合包优先（那条路不经过这里）。
          const requested = candidates.filter((n) => typeof n === 'string' && n !== '')
          candidates = [...requested, ...subs.filter((name) => !requested.includes(name))]
          job.subpackages = subs
        }
      }
    }
    job.stage = 'installing'
    const patchPath = findPatchPath(ports)
    const profileDir = dirname(patchPath)
    // 每次安装开始前：后台清掉上次留下的 `.trash-*` 降级目录（2026-09-26 加法；即发即忘、最多 20 个 / 单个 ≤1s，绝不阻塞本次安装）
    try { void startTrashCleanup({ roots: trashScanRoots({ profileDir, extra: [getReposDir()] }), log: (message) => jobLog(job, message) }) } catch {}
    const taken = new Set(listEntries(ports).map((entry) => entry.rowId))
    const patch = await readPatchState(patchPath)
    for (const id of [...patch.inserts, ...patch.disables, ...patch.forced]) taken.add(id)
    let installedName = null
    let lastError = null
    // 0.5.41：成功后由哪个**来源**装上的（`{ spec, origin, kind } | null`）—— 一路传到收口那一步
    let installedSource = null
    let expanded = false
    // 可配置软件源：主→备依次尝试（默认 npmmirror → npmjs，可增删自定义/内网源）
    const registries = orderedRegistries(readSources())
    const deadline = Date.now() + jobBudgetMs
    // 子包级进度（2026-09-20 真装实测：11 个子包的聚合仓库跑了 19 分钟，job.stage 一直停在
    // installing，面板只有一个不动的进度条）。candidateTotal/Index/Name 每轮开始时更新，
    // 由 installJobView 折算成 progress{index,total,name} 下发给面板。
    job.candidateTotal = candidates.length
    job.candidateDone = false
    // 通道实现与 release 反查预算（三条守卫各自的理由见 tryCandidateChannels 顶部注释）
    const ch = channelImpls(ports)
    const budget = { release: RELEASE_CHANNEL_BUDGET }
    for (let index = 0; index < candidates.length && installedName === null; index += 1) {
      if (Date.now() > deadline) break
      const name = candidates[index]
      job.candidateIndex = index + 1
      job.candidateName = name
      // Issue（2026-09-21/#3）：subpackageMode 只表达"优先装子包"，不再连坐禁用其它通道；
      // 它现在只服务 git 通道（release/curl/竞速都按包名施工，见 tryCandidateChannels 注释②）。
      // ⚠️ 本行必须在 `const name` **之后**求值：旧代码把它写在 name 声明之前，`name === job.packageName`
      // 一被求值就命中 TDZ（ReferenceError: Cannot access 'name' before initialization）——
      // 私有聚合根（subpackageMode=true 且 packageName 非空）安装必失败，且报错文案完全指不到真正原因。
      // 批次 A-③：再叠加 gitChannelBlocked —— 根包未发布（或首选候选来自索引）时不试 git（只 clone 整仓，纯白等）
      const repoChannelAllowed = (!subpackageMode || job.packageName === null || name === job.packageName) && job.gitChannelBlocked !== true
      // 懒惰展开的注入实现（只展开一次：expanded 由这里翻转，后续轮次传进去的就是 true）
      const expandSubpackages = async () => {
        if (expanded || !job.repo) return 0
        expanded = true
        // 批次 B-⑥：以**真实默认分支**打头（fetchSubpackageNames 内部再回退 main / master）
        const extra = await probes.expandSubpackages({ repo: job.repo, branch: job.defaultBranch ?? 'main', auth: readGithubAuth().token, existing: candidates })
        if (extra.length === 0) return 0
        candidates = [...candidates, ...extra]
        // 懒惰展开后候选变多：总数要跟着更新，否则面板会显示"第 9/1 个"
        job.candidateTotal = candidates.length
        if (!Array.isArray(job.subpackages)) job.subpackages = []
        for (const e of extra) if (!job.subpackages.includes(e)) job.subpackages.push(e)
        return extra.length
      }
      const attempt = await tryCandidateChannels({
        job, ch, name, profileDir, registries, repoChannelAllowed, budget,
        baseUrl: ports.baseUrl ?? null, expanded, deadline, sourceDeps,
        // 包互斥闸的排队上限（domain/install-lock.js#INSTALL_LOCK_WAIT_MS 是生产默认值；
        // 这里只是**单测注入缝**，生产调用方不传 deps.installLockWaitMs ⇒ undefined ⇒ 默认值）
        lockWaitMs: Number.isFinite(deps.installLockWaitMs) ? deps.installLockWaitMs : undefined,
        // 覆盖式安装（"目标就是本插件自己"那条路）的**单测注入缝**：元数据/下载/解包替身由此喂进去，
        // 生产调用方不传 ⇒ undefined ⇒ 用既有实现，行为一个字都不变（见 domain/install-self-overlay.js）
        selfOverlayDeps: deps.selfOverlayDeps ?? undefined,
        expand: (expanded || job.npmNameHint !== undefined) ? null : expandSubpackages,
      })
      installedName = attempt.installedName
      lastError = attempt.lastError
      if (installedName !== null) { installedSource = attempt.source ?? null; break }
    }
    // ★ 2026-11-04 加法（真机：详情页那颗「更新」走 /install ⇒ 0.5.105 的"自更新不走 pnpm"根本没被触发）：
    //   目标就是本插件自己、且**覆盖式安装已经铺上了** ⇒ 到此为止。下面那些收口步骤一个都不跑，因为
    //   `syncAggregateSubpackageVersions` / `ensureBundlePatchIntegrity` / `reconcileLockfile` / `ensurePersisted`
    //   都会去动包管理器或写 lock/清单（本轮的硬要求正是"零 pnpm + lock 一个字节都不变"）。
    //   `job.selfOverlay` 只由 domain/install-self-overlay.js 在**真的铺上**时写入（install-channels.js 也只在这条
    //   路上挂它）⇒ 装别的包、以及自更新的"覆盖没成 ⇒ 落回既有通道"两条路都永远进不到这里。
    if (installedName !== null && job.selfOverlay !== null && job.selfOverlay !== undefined) {
      job.candidateDone = true
      job.candidateName = installedName
      job.packageName = installedName
      // 只读装后校验（入口 / 补丁行 / bundle 引用）：只提示，不改任何判定 —— 与既有通道同一份判据
      job.entryCheck = verifyInstalledEntry(profileDir, installedName)
      job.installedVersion = job.selfOverlay.version ?? job.entryCheck?.version ?? null
      // 面板「已安装」那一行显示 curlNote；⚠️ 那句 lock 说明显示 lockNote（两点都如实，不静默）
      const overlayNote = selfOverlayNote(job.selfOverlay)
      if (overlayNote !== null) job.curlNote = overlayNote
      // lock 这一栏只报**事实**：本次没写 lock（`lockVersion` 留空 = 没读/未知，绝不把目标版本冒充成 lock 里的版本）
      job.lockUpdated = false
      job.lockNote = job.selfOverlay.lockNote ?? null
      job.status = 'done'
      return
    }
    // 预设收口（D-③ 源码装配成功 / D-⑥ 落地物里带预设）：能按预设收口就直接 return —— 见 preset-in-package.js
    // （这两条路都**没有 node_modules 插件**，写补丁行/声明依赖会让补丁行指向无入口模块 → 启动崩溃）。
    if (await settlePresetOutcome({ job, installedName, profileDir, repo: job.repo, deps: sourceDeps }) === true) return
    // ★ 2026-11-03 加法（真机两次事故：控制台自更新被打断 ⇒ 目录只剩 scripts/ 与 SECURITY.md）：
    //   **自更新校验不过 ⇒ 如实失败，且不清场、不进 AI 兜底。** 那一刻盘上要么是"刚从备份恢复好的旧版"、
    //   要么是"已改名挪开的残缺目录"——再让模型去"修"只会把刚恢复好的东西再动一遍；而清场
    //   （cleanupAttemptedCandidates）会把恢复回来的那一份也删掉，那才是真损失。
    //   位置刻意放在版本闸分支**之前**：自更新的缺口（被打断/半棵树/没落地）比"镜像 latest 陈旧"更具体，
    //   先说清是哪一种；失败原因、残缺目录位置与可直接复制运行的命令，全在 selfUpdate 里。
    //   非自更新作业永远进不到这里（job.selfUpdate 只由 domain/self-update-guard.js 写入）。
    if (installedName === null && job.selfUpdate != null && job.selfUpdate.verified !== true) {
      job.status = 'failed'
      job.stage = 'self-update-check'
      job.error = selfUpdateFailureText(job.selfUpdate)
      job.lastError = job.error
      return
    }
    // ★ 0.5.87（真机 2026-10-18 的根因收口）：**点名了版本却没装上**⇒ 如实失败，且**不清场**。
    // 为什么不清场：下面的失败路径会调 cleanupAttemptedCandidates，它会 rmSync 掉
    // `node_modules/<包名>` —— 而那一刻盘上放着的是用户**现在还能用**的旧版本（本例 0.1.6-alpha.1）。
    // 把它删掉才是真正的损失；清单 / lock / 挂载行一律不动（什么都没写成，也就谈不上"改坏清单"）。
    // 为什么不进 AI 兜底：这不是"哪一步坏了"，而是"目标那一版现在拿不到"（多为镜像 dist-tags.latest
    // 陈旧 / 版本刚发布镜像还没同步）——等 10 分钟授权再让模型乱试，只会把旧版本也搅乱。
    if (installedName === null && job.versionMiss != null) {
      job.status = 'failed'
      job.stage = 'version-check'
      job.error = versionMissText(job.versionMiss)
      job.diagnosis = {
        kind: 'version-not-reached',
        hint: '目标版本没有落到磁盘上：多半是镜像的 dist-tags.latest 仍指向旧版，或该版本尚未同步到镜像。'
          + '盘上现有的那一版已原样保留（未清理、未改清单）；换一个 registry 或稍后再试即可。',
        retry: 'later',
        packages: [job.versionMiss.packageName],
      }
      job.lastError = job.error
      // 盘上现在那一版（如实下发；面板不必再自己去读）
      job.installedVersion = job.versionMiss.actual
      return
    }
    if (installedName === null) {
      // ★ 2026-11-04 加法（真机：两个 pnpm 同时装同一个包 ⇒ 正式目录被清空）：**拿不到包互斥锁** ⇒ 如实失败，
      //   且**不进 AI 兜底**。理由与自更新/版本闸两条同源：这不是"哪一步坏了"，而是"这个包正被另一个作业装着"，
      //   让模型去"修"只会去动一个正被别人写着的目录（必然 EPERM，还要等 10 分钟授权）。
      //   `job.installLock.timeout` 只由 domain/install-lock.js 写入 ⇒ 非并发场景一个字节都不受影响。
      if (job.installLock !== null && job.installLock !== undefined && job.installLock.timeout === true) {
        job.status = 'failed'
        job.stage = 'install-lock'
        job.error = job.installLock.reason ?? `这个包正在安装中（${job.packageName ?? job.candidateName ?? '未知包'}），本次排队等待超时，已放弃`
        job.lastError = job.error
        job.diagnosis = { kind: 'package-locked', hint: '同一个包同一时刻只允许一个安装作业：等前一个结束后重试即可（不是网络问题）。', retry: null, packages: [job.packageName ?? job.candidateName].filter((n) => typeof n === 'string' && n !== '') }
        return
      }
      if (job.diagnosis == null) job.diagnosis = classifyInstallFailure(lastError?.message) // 分类提示兜底（加法）
      // 本地 AI 兜底会调用模型 API、产生费用：挂起等待用户明确同意后再执行
      job.stage = 'ai-consent'
      job.aiPending = { lastError: lastError?.message ?? null }
      // 等授权期间要能展示"为什么卡住、还能等多久"：请求时间 + 超时上限 + 最后一个确定性错误
      job.aiPendingSince = Date.now()
      job.aiConsentTimeoutMs = aiConsentTimeoutMs
      job.lastError = lastError?.message ?? null
      job.aiWait = new Promise((resolve) => { job.aiPending.resolver = resolve })
      const decision = await Promise.race([
        job.aiWait,
        new Promise((resolve) => setTimeout(() => resolve({ approved: false, timeout: true }), aiConsentTimeoutMs)),
      ])
      job.aiPending = null
      job.aiWait = null
      if (decision.approved === true) {
        await aiRepair(job, ports, profileDir, candidates, lastError?.message ?? null)
        // ★ 0.5.87：AI 兜底也必须过版本闸 —— 它只校验"候选包能解析/进了 bundle 层"（见 ai-run.js 顶部
        // 那段），**不认版本**。带版本的更新走完 AI 后如果盘上仍不是目标版本，就是同一种谎报：
        // 改成如实失败（保留它在盘上装出来的那一版，不清场）。
        if (job.status === 'done' && job.versionMiss == null) {
          const miss = versionMissOf(profileDir, String(job.packageName ?? ''), job, 'ai-repair')
          if (miss !== null) {
            job.versionMiss = miss
            job.status = 'failed'
            job.stage = 'version-check'
            job.error = versionMissText(miss)
            job.lastError = job.error
            job.installedVersion = miss.actual
          }
        }
      } else {
        job.status = 'failed'
        // 失败/取消时清场并如实汇报（见 cleanupAttemptedCandidates 注释）：
        // 不能让用户面对"面板说失败、磁盘上却留了半个包和 _tmp_ 残留"的糊涂账。
        // ★ 2026-11-04 加法：**恢复回来的那份不许清**（domain/install-recovery.js 刚把更新前的备份放回原位，
        //   那一刻盘上是用户**现在还能用**的旧版本；旧代码在这里把它一起删掉 —— 真机"正式目录被清空且再也回不来"
        //   的最后一刀就在这一行）。保护名单只来自本作业自己的恢复报告，其余候选照旧清场。
        const protect = job.installRecovery !== null && job.installRecovery !== undefined && job.installRecovery.healed === true
          && typeof job.installRecovery.packageName === 'string' ? [job.installRecovery.packageName] : []
        const leftovers = cleanupAttemptedCandidates(profileDir, candidates, { protect })
        job.leftovers = leftovers
        // ★ 失败路径 B 的文案（0.5.41 加法）：**只有如实失败 + 原因**。取样/下载本身失败时磁盘上
        // 什么都没有 ⇒ 没有任何东西可挂 ⇒ 面板**绝不**出现"回落成功 / 已安装 / 已启用"之类说法。
        // 这里把最后一次的真实失败原因接在既有文案之后（不改写、不掩盖），并保留既有诊断分类（可重试动作
        // 由面板的「重试」按钮与 diagnosis.hint 承担）。
        const reason = typeof lastError?.message === 'string' && lastError.message !== '' ? lastError.message : null
        // ★ 2026-11-04 加法：恢复/校验的结论单独接一句（绝不与"装上了"混在一起）
        const recoveryNote = installRecoveryFailureText(job.installRecovery)
        job.error = aiConsentFailureText(decision, leftovers, aiConsentTimeoutMs)
          + (reason === null ? '' : `；最后一次失败原因：${reason}`)
          + (recoveryNote === null ? '' : `；${recoveryNote}`)
      }
      return
    }
    // 装成功：进度标记完成（index 停在真正装上的那一轮，前端显示"第 i/n 个：<包名>"即为成功项）
    job.candidateDone = true
    job.candidateName = installedName
    job.packageName = installedName
    // ④ 装后校验（2026-09-26 加法，见 install-verify.js）：只**提示**、绝不改成功判定 ——
    // 入口文件缺失 / 补丁行指向别的包 / bundle 引用缺失 / 镜像未同步，都会写进 job.entryCheck 供面板显示
    job.entryCheck = verifyInstalledEntry(profileDir, installedName)
    // ★ 0.5.87：把**真正落到磁盘的版本**单独记在作业上（`job.version` 是请求点名的目标版本，两者
    // 必须分开：真机 2026-10-18 就是"version=目标版本、盘上还是旧版"却报成功）。取值复用上面那份
    // 只读校验结果，不再读第二遍盘。
    job.installedVersion = job.entryCheck?.version ?? null
    // 聚合包子包版本对齐（确保更新后所有子包也到新版声明版本）
    let syncedNames = []
    try {
      const synced = await syncAggregateSubpackageVersions(profileDir, installedName, registries)
      if (synced.length > 0) {
        syncedNames = synced.map(syncNameFromNote).filter((n) => n !== null)
        job.bundleNote = (job.bundleNote ? job.bundleNote + '；' : '') + `子包版本对齐：更新 ${synced.length} 个（${synced.join('、')}）`
      }
    } catch {}
    // 聚合包完整性保障（防崩）：bundle patch 引用的包缺失 → 补装；仍缺自动禁用该行。
    // 本次作业刚同步过版本的包（syncedNames）处于更新瞬时态，跳过"缺失自动禁用"判定。
    try {
      const integrity = await ensureBundlePatchIntegrity(profileDir, installedName, patchPath, [...syncedNames, installedName])
      if (integrity.checked > 0) {
        job.bundleNote = `聚合包完整性：检查 ${integrity.checked} 个引用`
          + (integrity.installed.length > 0 ? `，补装 ${integrity.installed.length} 个（${integrity.installed.join('、')}）` : '')
          + (integrity.disabled.length > 0 ? `，自动禁用缺失行 ${integrity.disabled.length} 个（${integrity.disabled.join('、')}）` : '')
          + (integrity.pending.length > 0 ? `，本次已同步包跳过缺失判定 ${integrity.pending.length} 个（${integrity.pending.join('、')}）` : '')
          + (integrity.missing.length > 0 ? `，仍缺失 ${integrity.missing.join('、')}（网络恢复后建议重新更新）` : '')
      }
    } catch {}
    // 框架升级适配门：更新完成后自动校验兼容性，通过则移除禁用块解锁启用
    try {
      const adapt = await maybeAutoAdaptCompat({ profileDir, packageName: installedName, syncedNames, patchPath, ports })
      if (adapt !== null && adapt.ran === true) job.compatNote = adapt.note
    } catch {}
    // lock 对账（2026-09-21，用户报告的自更新缺陷同源）：主包 + 本次被补装/对齐的聚合子包一起核对，
    // 一次 pnpm add 把漂移的包全写进 lock；对不上就留 lockNote，让面板如实告知（不假装成功）。
    // ★ 0.5.41：本次装上的包**有真实来源规格**时（取样通道 = curl/release 资产），这里的对账要**让开**：
    //   它只会按"registry 查无此包"的老判据写成 link:（还顺手复制进 plugin-src、留一句"已按 link: 形式记录"），
    //   而紧接着的收口会用真实来源规格（`pnpm add <spec>` 真装）把它声明对 —— 两处不再打架。
    try {
      // 同一个离线测试缝（见下方 `deps.persistDeps` 注释）：安装路径上"动 lock"的两处都归它，
      // 否则负控里这一处会先偷偷把 lock 写齐，收口那一步就再也测不出"未持久化"。
      const reconcile = typeof deps.persistDeps?.reconcile === 'function' ? deps.persistDeps.reconcile : reconcileLockfile
      const lockPackages = [installedName, ...syncedNames]
        .filter((name) => !(installedSource !== null && typeof installedSource.spec === 'string' && installedSource.spec !== '' && name === installedName))
        .map((name) => ({ name }))
      if (lockPackages.length > 0) {
        const lock = await reconcile({ profileDir, packages: lockPackages, registries })
        job.lockUpdated = lock.lockUpdated
        job.lockVersion = lock.lockVersion
        job.lockMethod = lock.method
        job.lockPackages = lock.packages
        if (lock.lockNote !== null) job.lockNote = lock.lockNote
        // 非常规来源（link:）写回说明：必须让用户看见（缺陷②最阴的地方就是"装完完全看不出问题"）
        if (lock.depNote !== null) job.depNote = lock.depNote
        // 写回没生效时的**结构化**建议动作（加法；老客户端忽略该字段，向后兼容）
        if (Array.isArray(lock.suggestedActions) && lock.suggestedActions.length > 0) job.suggestedAction = lock.suggestedActions[0]
      }
    } catch {}
    job.stage = 'configuring'
    // 2026-09-06 事故（i18n 更新变重复行）：@linxin666/dsh-i18n 声明了 dsh.bundle.patch，
    // 更新流程按「bundle 安装规则」把它追加进 bundles → 与全家桶内的 web-ui-i18n 行（同包）重复。
    // 防护：该包已被现有行提供 → 只更新包，不注册任何新行/bundle。
    const alreadyServed = listEntries(ports).some((e) => String(e.moduleName).startsWith(installedName)
      || String(e.moduleName) === installedName
      || packageNameOf(e.moduleName) === installedName)
    // ★ 2026-12-03 加法（真机：竞速赢家在收口前被 pnpm 移到 .ignored）：收口前最后复核正式安装位。
    //   目录不在 ⇒ 绝不写清单/lock/挂载行，更不能报 done；如实失败并交给面板重试。
    if (typeof ch.stabilizeInstalledTarget === 'function') {
      const stable = await ch.stabilizeInstalledTarget({
        profileDir, packageName: installedName, expectedVersion: job.version ?? null,
      })
      if (stable?.ok !== true) {
        job.status = 'failed'
        job.stage = 'verify-installed'
        job.error = `${installedName} 的正式安装位不可用：${stable?.reason ?? '原因未知'}。已停止收口，未写清单/lock/挂载行；请重试安装。`
        job.lastError = job.error
        job.diagnosis = {
          kind: 'install-target-missing',
          hint: '下载通道声称成功，但 node_modules/<包名> 不存在（常见于并行竞速/清理残留）。请重试；若仍失败请换用串行通道。',
          retry: 'later',
          packages: [installedName],
        }
        return
      }
    }
    // 安装收口（0.5.38 判据 / 0.5.41 接线）：**一次动作内**把该插件持久化 —— ① 清单 spec
    // ② pnpm-lock.yaml 条目 ③ 挂载行（cordis.patch.yml 的 insert 行 / dsh.profile.bundles 的 bundle 层）。
    // 判据与写入的唯一承担者是 domain/persist.js；结果 → 作业字段的唯一映射在 domain/install-finalize.js
    // （本轮把"本次装上的**真实来源规格**"一并带进去：取样通道 ⇒ `pnpm add <spec>` 真装；真装失败 ⇒
    // 回落 link: 并如实报「已装上（link 方式）· 真装失败：… · 可一键真装」）。
    let mode = 'insert'
    if (await detectBundleOnly(profileDir, installedName)) {
      mode = 'bundle'
      // 官方 dsh plugin add 行为：声明 dsh.bundle 的包追加为 profile bundle 层，
      // 其 cordis.patch.yml 在下次启动时参与组合（含皮肤包与 web-ui-settings 这类有入口的包）
      if (!alreadyServed) {
        // 通用防线（2026-09-06 事故：装 dsh-desktop 类插件时,其 bundle patch 引用 @deepseek-ai/dsh-root 等
        // 框架级行,包不在 profile node_modules → 注册后整服务启动崩溃）：
        // 注册前校验 bundle patch 引用的行模块全部可解析（**含 @deepseek-ai/* —— 正是室友崩塌的那些框架级包**）,
        // 缺失即拒绝注册并给出清单。
        const refs = readBundlePatchRefNames(profileDir, installedName)
        const missing = refs.filter((n) => resolvePackageJson(n, profileDir) === null)
        if (missing.length > 0) {
          job.status = 'failed'
          job.error = `该聚合包（${installedName}）的插件组引用以下未安装模块：${missing.join('、')}。若这些是框架内部包（@deepseek-ai/*）,该包不能作为插件安装（会导致服务启动失败）；若为本应随包安装的依赖,请重试或检查网络。已取消注册。`
          return
        }
        await addBundleToManifest(profileDir, installedName)
        job.bundle = true
      } else {
        job.bundleNote = (job.bundleNote ? job.bundleNote + '；' : '') + `${installedName} 已由已安装聚合包提供，仅更新包本身，不再注册重复行`
      }
    } else if (alreadyServed) {
      mode = 'served'
      job.note = `${installedName} 已由已安装条目提供，仅更新包本身，不重复注册`
    }
    await finalizeInstallPersistence({
      job, profileDir, patchPath, packageName: installedName, mode, taken, entries: listEntries(ports), registries,
      source: installedSource, deps: deps.persistDeps ?? {},
    })
    job.status = 'done'
  } catch (error) {
    job.status = 'failed'
    job.error = error instanceof Error ? error.message : String(error)
  } finally {
    job.finishedAt = Date.now()
  }
}
/** 读取用户额外 bundle（非官方模板）的补丁插入行 id 与包名，用于"额外插件"判定。
 * 实现在 domain/bundle-refs.js（2026-10-13 搬出，只搬移未改逻辑：那边与 insert 行解析同属一件事，
 * 这边腾出 600 行硬顶）；这里保留同名 re-export —— **对外导出名与调用点一个字都没变**。 */
export { readExtraBundleRows }

export { runInstallJob, pnpmRemove, cleanupAttemptedCandidates, aiConsentFailureText, tryCandidateChannels, channelImpls, RELEASE_CHANNEL_BUDGET, GIT_CHANNEL_BUDGET_MS, GIT_SPEC_TIMEOUT_MS, GIT_MIN_ATTEMPT_MS, gitChannelBudgetMs, noteChannel, formatBudgetMs }