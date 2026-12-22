// L1 · domain —— install-channels.js（单个候选包的**通道尝试序列** + 版本闸；2026-10-18 从 install-job.js 搬出）
//
// 为什么单独成模块：install-job.js 贴着 600 行架构棘轮（tests/test-architecture-guard.mjs），而
// "一个候选包要按什么顺序试哪些通道、每条守卫为什么成立"本来就是一块自洽的策略。搬移只搬移未改逻辑
// （注释、判据、文案逐字保留），install-job.js 继续 re-export `tryCandidateChannels` 与
// `RELEASE_CHANNEL_BUDGET` —— **导出名与调用点一个字都没变**。
//
// 本轮（0.5.87）在这块里只改了一件事，见下方 ★ 版本号的两处注释：
//   ① 版本号（`job.version`）必须一路传到**按名下载**的通道（curl 的两条腿、pnpm 的两次重试）；
//   ② 通道说"装上了"之后要**核对落地版本**（版本闸）—— 落地版本 ≠ 点名版本不算成功。
import { cleanupStalePackageDir } from '../infra/fsx.js'
import { alreadyInstalledTarget } from './install-verify.js'
import { noteChannel, tryGitChannel } from './git-channel.js'
import { retryPnpmOnce } from './install-diagnose.js'
import { INSTALL_LOCK_TIMEOUT, withInstallLock } from './install-lock.js'
import { targetVersionOf, versionMissOf, versionMissText } from './install-version.js'
import { tryPresetSourceChannel } from './preset-source.js'
// 自更新兜底（2026-11-03 加法，见 domain/self-update-guard.js 顶部事故记录）：只在"装的包名 === 本插件自己"时接管
import { beginSelfUpdateGuard, selfUpdateFailureText, settleSelfUpdateGuard } from './self-update-guard.js'
// 覆盖式安装（2026-11-04 加法，见 domain/install-self-overlay.js 顶部现场）：`/install` 上"目标是自己"时**不跑通道序列**
import { runSelfOverlayInstall } from './install-self-overlay.js'
// 通用"超时/中断把目录弄坏 ⇒ 复核 + 恢复"（2026-11-04 加法，见 domain/install-recovery.js 顶部）：对**所有**包生效
import { withInstallRecovery } from './install-recovery.js'

/** release 通道的候选预算（issue #3）：release 通道现在按包名反查发布仓库，**每个候选**至少一次
 * `releases?per_page=10` 调用（第一梯队仓库没命中还要多试几个候选仓库），而候选可能有十几个
 * （聚合仓库懒惰展开后最多 19 个）——不封顶会把 8 分钟的作业时间预算吃光。
 * 只给前 N 个候选扫 release；排在后面的候选仍照走 curl/并行竞速（按包名施工，代价小）。 */
const RELEASE_CHANNEL_BUDGET = 3

/**
 * 通道声称"装上了"之后的**落地复核**（2026-12-03 加法；见 domain/install-target.js 顶部真机现场）。
 * 没有注入复核实现时直接跳过 —— 这是给离线测试的窄桩保留既有语义；生产 channelImpls 始终提供真实实现。
 * 复核失败返回 ok:false，调用方必须把它当成"本通道没装成"，继续后续通道或 AI 兜底。
 */
async function stabilizeChannelClaim(ch, { profileDir, packageName, expectedVersion = null, job = null } = {}) {
  const stabilize = typeof ch?.stabilizeInstalledTarget === 'function' ? ch.stabilizeInstalledTarget : null
  if (stabilize === null) return { ok: true, skipped: true, rescued: false, version: null }
  try {
    const result = await stabilize({ profileDir, packageName, expectedVersion })
    if (result?.ok === true) {
      if (result.rescued === true && job !== null) {
        noteChannel(job, `正式安装位缺失，已从 node_modules/.ignored 恢复 ${packageName}${result.version ? `@${result.version}` : ''}（竞速/清理残留）`)
      }
      return result
    }
    const reason = result?.reason ?? '正式安装位不可用'
    if (job !== null) noteChannel(job, `通道声称已装上，但落地复核失败：${packageName} —— ${reason}（已按本通道没装成处理）`)
    return { ok: false, rescued: false, reason }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    if (job !== null) noteChannel(job, `通道落地复核异常：${packageName} —— ${reason}（已按本通道没装成处理）`)
    return { ok: false, rescued: false, reason }
  }
}

/**
 * 单个候选的通道序列**外壳**（2026-11-04 起有两个壳，顺序如下）：
 *   ① 最外层 = **互斥**（domain/install-lock.js）：同一个 `profile + 包名` 同一时刻只允许一个安装作业，
 *      第二个排队等待（不同包照旧并行）。为什么放在最外层：整套通道（竞速 / 串行 pnpm / curl / release /
 *      git / 定向重试）动的都是**同一个** `node_modules/<包名>` 目录 —— 真机 2026-11-04 的事故就是
 *      两个 pnpm 同时装同一个包，pnpm 把正式目录改名成 `_tmp_` 后进程被杀，正式目录直接空掉。
 *   ② 里层 = **自更新兜底**（2026-11-03 加法）：只给"本插件自己的自更新"多加一层备份/校验/自愈，
 *      其余情况（所有别的包）**原样直通** —— `beginSelfUpdateGuard` 不成立就走
 *      `withInstallRecovery(...)`（通用恢复，见下），自更新那条路一个字节都不多走
 *      （tests/test-self-update-guard.mjs ⑤ 用"零备份 + 无 selfUpdate 字段 + 通道调用顺序不变"钉住）。
 *
 * 为什么自更新兜底包在整条序列外面，而不是包在某一次 pnpm 调用里面：真机事故（宿主读着插件自己的文件 ⇒ EPERM、
 * Windows 上 pnpm 先删旧目录再解包、删到一半被打断）里，**残缺态是整条序列结束时才看得见的**，
 * 而"哪条通道声称装上了"完全不可信（那一次 curl/pnpm 都回了成功）。所以：
 *   ① 进来先备份（复制，不打扰正在运行的目录）；
 *   ② 出去无论成败都校验一遍（try/catch 之后仍然跑 —— 这就是"pnpm 报失败也要校验"）；
 *   ③ 校验不过 ⇒ 把这次尝试**改判成没装上**（installedName=null + 如实错误），
 *      由 install-job.js 的自更新分支收口成可见失败（绝不报"更新成功"）。
 */
async function tryCandidateChannels(args) {
  const packageName = typeof args?.name === 'string' ? args.name : ''
  const profileDir = typeof args?.profileDir === 'string' ? args.profileDir : ''
  try {
    return await withInstallLock({
      profileDir, packageName, job: args?.job ?? null,
      // 排队上限默认 10 分钟（domain/install-lock.js#INSTALL_LOCK_WAIT_MS）；单测可传更小的值
      ...(Number.isFinite(args?.lockWaitMs) ? { waitMs: args.lockWaitMs } : {}),
      // 排队时留一行可读日志（面板的「通道备注」里看得到"在等谁"）
      onWait: ({ holder }) => {
        if (args?.job !== null && args?.job !== undefined && typeof args.job === 'object') {
          noteChannel(args.job, `同一个包正在被另一个作业安装${holder?.jobId ? `（${holder.jobId}）` : ''}：本次排队等待，不会同时动 node_modules/${packageName}`)
        }
      },
    }, async () => await runSelfUpdateGuarded(args))
  } catch (error) {
    if (error?.code !== INSTALL_LOCK_TIMEOUT) throw error
    // 排队超时 ⇒ 如实"没装成"（不改既有通道语义：调用方本来就按 installedName=null 处理失败）
    if (args?.job !== null && args?.job !== undefined && typeof args.job === 'object') {
      args.job.installLock = { ...(args.job.installLock ?? {}), ...(error.holder ?? {}), timeout: true, reason: error.message }
    }
    return { installedName: null, lastError: error }
  }
}

/** 自更新兜底那一层（原 tryCandidateChannels 的正文，逐字保留）—— 见上方 ② 的说明。 */
async function runSelfUpdateGuarded(args) {
  const inner = () => tryCandidateChannelsInner(args)
  const guardDeps = args?.selfUpdateDeps ?? {}
  const job = args?.job !== null && args?.job !== undefined && typeof args.job === 'object' ? args.job : null
  const namedVersion = targetVersionOf(args?.job, args?.name)
  const session = beginSelfUpdateGuard({
    packageName: args?.name, profileDir: args?.profileDir,
    targetVersion: namedVersion, deps: guardDeps,
  })
  // ★ 2026-11-04 加法（真机：详情页那颗「更新」走的是 `POST /install`，0.5.105 的"自更新不走 pnpm"根本没被触发）：
  //   目标 === 本插件自己 ⇒ 先走**覆盖式安装**（domain/install-self-overlay.js：下载 tarball → 只覆盖不清空 → 读回版本）。
  //   铺成了就**到此为止**：竞速 / pnpm / curl / release / preset / git / 定向重试一条都不启动（零 pnpm、不动 lock）。
  //   铺不成（离线 / 拿不到 tarball / 覆盖失败）⇒ 不改变任何既有语义，落回下面那段原路；别的包 `overlay === null`，
  //   同样一个字节都不多走（负控：tests/test-install-self-overlay.mjs ④）。
  const overlay = await runSelfOverlayInstall({
    job: args?.job ?? null, packageName: args?.name, profileDir: args?.profileDir,
    registries: args?.registries ?? [], deps: args?.selfOverlayDeps ?? {},
  })
  if (overlay !== null && overlay.ok === true) {
    // 收尾判据与既有自更新同源（settleSelfUpdateGuard）；`landed:true` 才允许它删本次备份（见那里的注释）
    const selfUpdate = settleSelfUpdateGuard(session, { targetVersion: overlay.targetVersion ?? namedVersion, deps: guardDeps, landed: true })
    if (job !== null) { job.selfUpdate = selfUpdate; job.selfOverlay = overlay }
    if (selfUpdate === null || selfUpdate.verified === true) return { installedName: args?.name, lastError: null, source: null }
    // 文件铺上了，但守卫的同一判据复核不过 ⇒ 如实失败（不在一份已经不对劲的新目录上继续施工）
    return { installedName: null, lastError: new Error(selfUpdateFailureText(selfUpdate) ?? '自更新校验未通过（原因未知）') }
  }
  if (overlay !== null && job !== null) {
    // 覆盖没成 ⇒ 如实说明"落回既有通道"，否则用户看到 pnpm 起来会以为改动没生效
    noteChannel(job, `覆盖式安装没成功（${overlay.reason ?? '原因未知'}），已回落既有通道序列`)
  }
  // ★ 2026-11-04 加法（见 domain/install-recovery.js 顶部现场）：不是自更新 ⇒ 走**通用**恢复那一层 ——
  //   对所有包生效（真机清空的不止控制台：用户的 dsh-workbuddy-connect 也被清空过）。
  //   为什么二选一、不叠加：两层用的都是同一个备份后缀（`.pre-update-<ts>`），叠在一起会互相把对方
  //   刚建好的那份 prune 掉；而自更新那条路的判据更强（还核对版本与入口文件），由它自己负责到底。
  //   `run(null)` = 没接管 ⇒ 用**原来的**通道对象跑（一个字节都不多走）；接管时换成"被杀即复核"的代理。
  if (session === null) {
    const runWith = (channels) => tryCandidateChannelsInner(channels === null || channels === undefined ? args : { ...args, ch: channels })
    return await withInstallRecovery({
      job: args?.job ?? null, name: args?.name, profileDir: args?.profileDir,
      targetVersion: namedVersion, ch: args?.ch ?? null, deps: args?.recoveryDeps ?? {},
    }, runWith)
  }
  let outcome = null
  let thrown = null
  try {
    outcome = await inner()
  } catch (error) {
    thrown = error
  }
  // ★ 2026-11-04 改错（用户红线：备份不许在失败路径上被清理）：`landed` 必须由这里**明说** ——
  //   "通道真的报了装上"才算这次落地；通道全失败 / 抛异常时目录可能原地没动，那时 verified 仍是 true，
  //   旧判据就会把备份删掉（真机 `bak=1` → 8 秒后 `bak=0`，随后 pnpm 把目录清空 ⇒ "自动恢复失败：备份目录不存在"）。
  const landed = thrown === null && outcome !== null && outcome !== undefined && typeof outcome.installedName === 'string' && outcome.installedName !== ''
  const selfUpdate = settleSelfUpdateGuard(session, { targetVersion: namedVersion, deps: guardDeps, landed })
  if (job !== null) job.selfUpdate = selfUpdate
  if (thrown !== null) throw thrown
  if (selfUpdate !== null && selfUpdate.verified === true) return outcome
  return { installedName: null, lastError: new Error(selfUpdateFailureText(selfUpdate) ?? '自更新校验未通过（原因未知）') }
}

/** 单个候选包的通道尝试序列（通道实现由 ch 注入；job.curlNote 等展示字段在此更新）。
 * 返回 { installedName, lastError }。三条守卫语义及理由（issue #3 要求逐条写清）：
 *
 * ① 并行竞速（pnpm‖curl）与 curl 手动通道：**始终可试，不判 expanded**。
 *    这两条都按 name 走 registry，与 job.repo、根包是否 private 毫无关系；懒惰展开只是让候选变多，
 *    没有任何理由让展开后的候选失去这两条通道。旧代码的 `!expanded` 会让展开后的所有候选
 *    直接跳到最后 → 子包只能靠 AI 兜底，正是 issue 报的"四分钟才装上"。
 *
 * ② GitHub release 通道：**不判 expanded，也不判 subpackageMode**（只受"是否反查到候选仓库"限制）。
 *    issue #3 之后它会按包名反查真实发布仓库——子包的产物常常发布在**另一个仓库**的 release 里
 *    （实测：dsh-routing-suite 的私根包 @dsh-external/dsh-super-injector，产物在 dsh-super-injector
 *    仓库的 release 资产里）。按 job.repo 判断"该不该试 release"因此不再成立，代价用预算封顶。
 *
 * ③ git 通道：**保留 repoChannelAllowed**（它只 clone `job.repo`，候选是子包时 clone 根仓库装不出子包，
 *    属无意义尝试）**并保留 !expanded**（同一作业里对同一个 job.repo 反复 clone 纯属浪费时间，
 *    级联顺序也不该被破坏）。 */
async function tryCandidateChannelsInner({ job, ch, name, profileDir, registries, repoChannelAllowed, budget, baseUrl = null, expanded = false, deadline = null, expand = null, sourceDeps = {} }) {
  const installSpec = (typeof job?.version === 'string' && job.version !== '' && name === job.packageName)
    ? `${name}@${job.version}`
    : name // ★ 0.5.81：规格与身份分离 —— name 仍是身份；点名包+指定版本时规格才带 @version
  // ★ 0.5.87 改错（真机 2026-10-18）：`installSpec` 只交给了 pnpm；**curl 的两条腿拿的都是裸包名**，
  //   于是"按 dist-tags.latest 下载"——而该 tag 在镜像上可能恰恰是**旧版**（真机
  //   @deepseek-ai/dsh-experimental-auto-review 的 latest = 0.1.6-alpha.1，而目标 0.2.1-rc.2）。
  //   结果：旧版被原样铺回去，作业却报"更新成功"。版本号必须传到底（curlManualInstall 的 exactVersion）。
  const exactVersion = targetVersionOf(job, name)
  // 声明行的目标 profile（0.5.28）：框架 0.1.7-rc.x 起预设不再靠目录发现，装配后必须往这个 profile 的补丁写 `preset-<id>` 行，否则用户看不见（见 preset-declare.js 顶部）。
  // 注：0.5.87 搬出时删掉了这里的 `const patchPath = join(profileDir, 'cordis.patch.yml')` ——
  // 它是一个**从未被读过**的局部量（预设声明早已改由 preset-declare.js 自己算路径），删掉不改任何行为。
  let installedName = null
  let lastError = null
  // 哪个通道声称装上了（只用于版本闸的如实告知，不参与任何判定）
  let lastChannel = null
  // 0.5.41 接线：这次成功装上的**来源**（`{ spec, origin, kind }`）—— 取样通道（curl tarball / GitHub
  // release 资产）知道真实下载地址，收口那一步据此走 `pnpm add <spec>` 真装；registry/git 通道都不填。
  let source = null
  // 加法优化：包已在 node_modules 且名字匹配时，不再重复安装/触发 EPERM，直接进入启用流程
  // （2026-09-27 搬进 install-verify.js#alreadyInstalledTarget；install-job.js 当时贴着 600 行架构硬顶）
  const already = alreadyInstalledTarget(profileDir, name, job)
  if (already !== null) {
    job.curlNote = already
    // ★ 0.5.87：这条短路（`update !== true` 且包已在盘上）同样要过版本闸 —— 请求若点名了版本、
    //   而盘上不是那一版，"已检测到本地已安装"就不能被当成"更新完成"。
    const missText = gateVersion(job, profileDir, name, 'local')
    if (missText === null) return { installedName: name, lastError: null }
    return { installedName: null, lastError: new Error(missText) }
  }
  // 通道 0：并行竞速（pnpm 与 curl 同时启动，先成功者生效；失败方 abort，不影响后续串行通道）——守卫①
  {
    try {
      // ★ 0.5.87：竞速里的 pnpm 腿要**带版本**的规格，curl 腿要**裸包名 + 目标版本**
      //   （旧代码把带 `@版本` 的规格同时塞给 curl —— 对 curl 那是非法包名，永远 404）
      const raced = await ch.raceInstallChannels(profileDir, installSpec, registries, {}, { packageName: name, exactVersion })
      if (raced) {
        // ★ 2026-12-03 加法：竞速赢家不等于"正式安装位还在" —— 先复核（并允许从 .ignored 救援）。
        //   复核不过 ⇒ 不设 installedName，继续走串行 pnpm/curl；全部失败则自然进入 AI 兜底。
        const expectedVersion = job.version ?? (raced.channel === 'curl' ? raced.info?.version ?? null : null)
        const stable = await stabilizeChannelClaim(ch, { profileDir, packageName: name, expectedVersion, job })
        if (stable.ok === true) {
          installedName = name
          lastChannel = raced.channel ?? 'race'
          if (raced.channel === 'curl') {
            const racedInfo = raced.info
            try {
              const stillMissing = await ch.backfillMissingDeps(profileDir, racedInfo.missingDeps, registries)
              job.curlNote = `已通过并行 curl 通道安装 v${racedInfo.version}${stillMissing.length > 0 ? `（依赖仍未补齐：${stillMissing.join('、')}，网络恢复后建议重新安装）` : '（捆绑依赖已补齐）'}`
            } catch (backfillError) {
              // 包已装好：补齐依赖失败只影响提示，绝不能因此把这次安装判成失败
              job.curlNote = `已通过并行 curl 通道安装 v${racedInfo.version}（捆绑依赖补齐失败：${backfillError instanceof Error ? backfillError.message : String(backfillError)}；网络恢复后建议重新安装）`
              noteChannel(job, `并行 curl 通道的依赖补齐失败（安装本身已成功）：${backfillError instanceof Error ? backfillError.message : String(backfillError)}`)
            }
            if (racedInfo.boxNote) job.curlNote += `（盒子验证：${racedInfo.boxNote}）`
            job.integrity = racedInfo.integrity ?? null // ④ 下载物摘要校验结果（加法；见 install-verify.js）
            // 0.5.41：curl tarball 是**取样通道**（物是解压铺进去的，不是包管理器装的）——
            // 真实来源规格（registry tarball URL）带回收口。registry 可解析时收口仍写版本号（不倒退）。
            source = { spec: racedInfo.sourceSpec ?? null, origin: 'sampled', kind: 'registry-tarball' }
          }
        } else {
          lastError = new Error(`并行竞速通道落地复核失败：${stable.reason ?? '正式安装位不可用'}`)
        }
      }
    } catch (raceError) {
      lastError = raceError
      noteChannel(job, `并行竞速通道异常（已继续尝试后续串行通道）：${raceError instanceof Error ? raceError.message : String(raceError)}`)
    }
  }
  // 通道 1..n：配置的软件源依次尝试（每源 90 秒封顶）
  let pnpmError = null
  for (let ri = 0; ri < registries.length && installedName === null; ri += 1) {
    try {
      await ch.pnpmInstall(profileDir, installSpec, registries[ri])
      installedName = name
      lastChannel = 'pnpm'
      break
    } catch (error) { lastError = error; pnpmError = error }
  }
  if (installedName === null) {
    // 通道 n+1：curl 手动安装（node 网络黑洞时 pnpm 下载卡死、curl 可用）——下载 registry tarball
    // 解压到 node_modules，零依赖包可完整安装。守卫①：不判 expanded。
    try {
      // ★ 0.5.87 改错（真机事故的**决定性**那一行）：这里过去只传裸包名，curlManualInstall 于是取
      //   `dist-tags.latest` —— 镜像上的 latest 是旧版时，装完就是**降级/原地不动**，而作业报成功。
      //   现在把点名版本作为 exactVersion 传进去（没点名时仍是 null ⇒ 既有行为一字不变）。
      const info = await ch.curlManualInstall(profileDir, name, registries, null, exactVersion)
      installedName = name
      lastChannel = 'curl'
      const stillMissing = await ch.backfillMissingDeps(profileDir, info.missingDeps, registries)
      job.curlNote = `已通过 curl 通道安装 v${info.version}${stillMissing.length > 0 ? `（依赖仍未补齐：${stillMissing.join('、')}，网络恢复后建议重新安装）` : '（捆绑依赖已补齐）'}`
      if (info.boxNote) job.curlNote += `（盒子验证：${info.boxNote}）`
      job.integrity = info.integrity ?? null // ④ 下载物摘要校验结果（加法；见 install-verify.js）
      // 0.5.41：同上（取样通道 ⇒ 带真实 tarball URL 回去真装）
      source = { spec: info.sourceSpec ?? null, origin: 'sampled', kind: 'registry-tarball' }
    } catch (curlError) {
      lastError = curlError
    }
  }
  if (installedName === null) {
    // 通道 n+1b：GitHub release 下载安装（npm 上不存在的包，例如只发 GitHub release 的社区插件）——
    // 按包名反查发布仓库 → 遍历最近 ≤10 条 release 的 assets 按包名挑产物 → 盒子验证 → 覆盖。
    // 守卫②：不判 expanded / subpackageMode（理由见本函数顶部注释）；预算封顶避免吃光作业时间。
    if (budget.release > 0) {
      budget.release -= 1
      try {
        const info = await ch.githubReleaseInstall(profileDir, job.repo ?? null, name, { baseUrl })
        installedName = name
        lastChannel = 'release'
        const stillMissing = await ch.backfillMissingDeps(profileDir, info.missingDeps, registries)
        // 如实记录来源：哪个仓库的哪条 release 的哪个资产（issue #3 明确要求，面板直接展示这句话）
        const from = typeof info.sourceNote === 'string' && info.sourceNote !== '' ? `（来源：${info.sourceNote}）` : ''
        job.curlNote = `已通过 GitHub release 通道安装 v${info.version ?? '?'}${from}${stillMissing.length > 0 ? `（依赖仍未补齐：${stillMissing.join('、')}，网络恢复后建议重新安装）` : '（捆绑依赖已补齐）'}`
        if (info.boxNote) job.curlNote += `（盒子验证：${info.boxNote}）`
        // 0.5.41 接线（**本轮的核心**）：GitHub release 资产（tarball URL）是取样通道 —— 把真实下载
        // 地址带回给收口，由 `pnpm add <url>` 真装（依赖与 peer 交给包管理器，与官方 dsh plugin add 同效）。
        source = { spec: info.sourceSpec ?? null, origin: 'sampled', kind: 'github-release' }
      } catch (ghError) {
        lastError = ghError
      }
    } else {
      // 预算用尽（批次 A-⑤）：原因**总是**记在 job 上供面板显示（旧代码只在 lastError === null 时写，用户看不出）
      noteChannel(job, `release 通道因预算跳过（本作业只对前 ${RELEASE_CHANNEL_BUDGET} 个候选做按包名反查+release 扫描）`)
      if (lastError === null) lastError = new Error(`release 通道候选预算已用尽（本作业只对前 ${RELEASE_CHANNEL_BUDGET} 个候选做按包名反查+release 扫描）`)
    }
  }
  // 懒惰展开（批次 A-③，2026-09-27 搬家）：**registry 类通道全部失败之后、git 通道之前**。
  // 旧顺序是"所有通道（含 git）都失败 → 才展开子包"：对"根包 private、未发布到 npm"的仓库
  // （真机 zhu1090093659/dsh-web）就是 registry 404 → 直接去 clone 那个 429 MB 的巨仓
  // （ghproxy 上 git 协议 0 B/s，白等且注定失败），而真正能装的聚合子包 @linxin666/dsh-web-all
  // （5.97 MB）连一次机会都没有。expand() 返回新增候选数；展开失败只记备注，绝不短路。
  if (installedName === null && expanded === false && typeof expand === 'function') {
    try {
      const added = await expand()
      if (added > 0) noteChannel(job, `registry 通道未命中，已自动展开仓库子包：新增 ${added} 个候选`)
    } catch (error) {
      noteChannel(job, `自动展开仓库子包失败（继续走后续通道）：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (installedName === null) {
    // 通道 n+1c（批次 D-③，2026-09-27 加法）：**预设型子包的源码装配** —— 真机 dsh-routing-suite 的第三件
    // dsh-router-standard 只存在于仓库源码里（npm 双 404、release 无资产），按包名的通道全试完才轮到它。
    const preset = await tryPresetSourceChannel({ job, name, source: job.source, deps: sourceDeps })
    if (preset.installed === true) { job.presetDone = true; job.presetNote = preset.note; installedName = name; lastChannel = 'preset-source' } else if (preset.error !== null && preset.error !== undefined) lastError = preset.error
  }
  if (installedName === null) {
    // 通道 n+2：git 通道（GitHub 走加速代理+直连；Gitee 走对应平台）——守卫③
    // 2026-09-27：实现搬进 domain/git-channel.js（独立预算 + 不得超过作业剩余预算；
    // install-job.js 有 600 行硬顶，见 test-architecture-guard.mjs），此处只保留调用与错误归并。
    const git = await tryGitChannel({ job, ch, name, profileDir, repoChannelAllowed, expanded, budget, deadline })
    installedName = git.installedName
    if (git.installedName !== null) lastChannel = 'git'
    if (git.lastError !== null) lastError = git.lastError
  }
  // ③ 失败分类 → 只对网络类超时用更长超时定向重试**一次**；其余分类只写 job.diagnosis 提示（见 install-diagnose.js）
  if (installedName === null && pnpmError !== null) {
    // ★ 0.5.87：重试也必须带版本（旧代码传裸包名 ⇒ 重试装回 latest＝旧版，却报"重试成功"）
    const retry = await retryPnpmOnce({ ch, profileDir, name, spec: installSpec, registries, pnpmError, job, baseTimeoutMs: 90000 })
    installedName = retry.installedName ?? installedName
    if (retry.installedName != null) lastChannel = 'pnpm-retry'
    if (retry.error != null) lastError = retry.error
  }
  if (installedName !== null) {
    // ★ 2026-12-03 加法：所有通道（不只竞速）在返回前都做一次落地复核 —— 正式安装位必须真实存在。
    //   如果通道声称成功但目录被 pnpm 移走/只剩半成品，这里会尝试从 .ignored 恢复；恢复不了就按
    //   "本通道没装成"处理（installedName=null），让后续串行通道或 AI 兜底接手。
    const stable = await stabilizeChannelClaim(ch, {
      profileDir, packageName: installedName, expectedVersion: job.version ?? null, job,
    })
    if (stable.ok !== true) {
      lastError = new Error(`通道 ${lastChannel ?? 'unknown'} 落地复核失败：${stable.reason ?? '正式安装位不可用'}`)
      installedName = null
    }
  }
  if (installedName !== null) {
    // ★ 0.5.87 版本闸（真机 2026-10-18 的根因缺口）：通道说"装上了"不算数，
    //   **落地版本 == 请求点名的版本**才算数。不相等 ⇒ 本次通道按"没装成"处理，并在 job.versionMiss
    //   上留下如实结论；一个通道都不达标时由 install-job.js 如实失败
    //   （**不清场**：清场会把用户正在用的旧版本删掉 —— 见那里的注释）。
    //   没点名版本（`job.version` 为空）时 versionMissOf 恒 null ⇒ 既有流程一字不变。
    const missText = gateVersion(job, profileDir, installedName, lastChannel)
    if (missText === null) return { installedName, lastError, source }
    installedName = null
    lastError = new Error(missText)
  }
  // Windows 原子替换失败（陈旧目录 / _tmp_ 残留）是 EPERM 类错误的根因：
  // 清理后用主源重试一次（把 AI 人工修复经验自动化，减少 AI 兜底触发）
  if (/EPERM|EACCES|rename/i.test(String(lastError?.message ?? ''))) {
    const cleaned = cleanupStalePackageDir(profileDir, name)
    if (cleaned > 0) {
      try {
        // ★ 0.5.87：同上 —— 重试一次也要带版本，否则等于"用 latest 覆盖掉用户点名的那一版"
        await ch.pnpmInstall(profileDir, installSpec, registries[0])
        // 这条重试同样是"通道声称装上了"，一样要过版本闸（口径统一，不留第二条谎报路径）
        const missText = gateVersion(job, profileDir, name, 'pnpm-retry')
        if (missText === null) {
          installedName = name
          lastChannel = 'pnpm-retry'
        } else {
          lastError = new Error(missText)
        }
      } catch (error) {
        lastError = error
      }
    }
  }
  return { installedName, lastError }
}

/** 版本闸的**唯一执行点**（通道声称"装上了"之后都要过一遍）：达标返回 null；
 * 不达标把结构化结论记在 `job.versionMiss` 上、把同一句话记进通道备注，并返回那段文案。
 * 预设源码装配（`job.presetDone`）刻意豁免：那条路本来就没有 node_modules 副本
 * （见 preset-in-package.js —— 写补丁行/声明依赖会让补丁行指向无入口模块）。 */
function gateVersion(job, profileDir, name, channel) {
  const miss = job?.presetDone === true ? null : versionMissOf(profileDir, name, job, channel)
  if (miss === null) return null
  job.versionMiss = miss
  const text = versionMissText(miss)
  noteChannel(job, text)
  return text
}

export { tryCandidateChannels, RELEASE_CHANNEL_BUDGET }
