// L1 · domain —— plugin-actions.js（**结构化建议动作的执行器**：白名单动作 + 服务端自拼 argv）
//
// 为什么单开一个模块（2026-09-27 加法 + 改错，用户明确要求「可执行的钉住/修复动作框」）：
//   · 面板过去只给一句文案（"要钉住请执行：dsh plugin … add …"），用户得自己开终端抄命令，
//     抄错一个字符就是另一种事故；而**让面板自由执行命令**又是绝不能开的口子。
//   · 所以接口只接受**结构化的动作类型 + 目标**（`{ action, packageName, version, profile }`），
//     命令行的每一个参数都由本模块的 ACTION_SPECS 自己拼 —— 客户端**没有任何位置**能传命令字符串。
//     出现 command/cmd/argv/args/exec/shell/script/run/spawn/bin 任一字段即 400（配套测试钉死）。
//   · `profile` 字段**只作回显**：服务端一律按当前实例的 profile 目录施工（绝不按请求体挑目录）。
//
// 动作表（唯一真源，新增动作必须同时进这张表与测试）：
//   · pin-dependency：把清单里的该包钉成 `link:<DSH_HOME>/plugin-src/<包名>`，再跑一次
//     `pnpm add <link:…>` 把 lock / node_modules 对齐（argv 由 infra/exec.js#pnpmAddArgs 产出）；
//   · reconcile-lock：只重写 pnpm-lock.yaml，复用 lockfile-health 的 repair（argv 由 repairArgsFor
//     唯一产出，**不带**任何绕过供应链闸的开关）；
//   · allow-builds（2026-09-27 加法，选项 2 的核心）：在 profile 的 pnpm-workspace.yaml 里
//     **补上具体包名**的构建放行项（domain/allow-builds.js：改前备份 + 写后读回核实 + 只动那几行）。
//     它**不跑任何命令**，更不下载/执行脚本 —— 只影响"pnpm 下次安装是否还会因未批准而报错"。
//     只有用户自己点「允许这些构建脚本」才会走到这里（绝不自动放行）。
//   · overwrite-preset（0.5.26 加法，修 F2 的"出路"）：预设装配**默认只补不覆盖**，
//     用户在面板上点「覆盖该预设」才走到这里 —— 按记录的源码出处**重新取一次源码**，
//     先整目录备份、再覆盖、写后读回核实（domain/preset-source.js#overwritePreset）。
//     它同样**不接受任何命令字符串**，也不跑 pnpm：只取源码 + 写 `.agent-presets/<name>`。
//
// 等待预算（2026-09-27 真机实测后的改错）：放行之后**第一次**安装会真的执行那些脚本
// （cloudflared 下二进制、cpu-features/ssh2 走 node-gyp 原生编译；本机实测 18m59.6s 才结束，exitCode=0）。
// 原先这里固定 180s，会把一次**成功**的安装杀成"失败"。所以：profile 处于"已放行但还没构建过"时，
// 改用更长的预算（ACTION_BUILD_TIMEOUT_MS），其余情况**保持 180s 不变**。
//
// 供应链闸的一次性放宽（写清代价，绝不静默）：pnpm 11 的 `minimumReleaseAge` 默认 24h，
// 本控制台自己刚发的版本 (<24h) 会让**任何** lockfile 校验失败 —— 连"把本地 link: 记进 lock"都做不成。
// 处理：第一次**原样跑**（不带任何放宽）；只有当失败原因**确定**是 ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION
// 时，才为**这一条命令**追加 `--config.minimumReleaseAge=0` 重试一次，并在结果里显式回报
// `relaxedReleaseAge: true`（面板原样展示）。绝不写进任何配置文件、绝不用它绕过错配的包名/版本。
//
// 分层：L1 domain —— 不认识 cordis ctx，IO/执行器一律可注入（便于离线单测）。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyAllowBuilds, pendingApprovedBuilds, readWorkspaceApprovals } from './allow-builds.js'
import { NPM_NAME_RE, sameSourceSpec, suggestedAllowBuildsAction } from './dep-source.js'
import { classifyInstallFailure, ignoredBuildsFrom } from './install-diagnose.js'
// 同一个 profile + 包名 的安装互斥（2026-11-04 加法，见 domain/install-lock.js 顶部现场）：
// 本模块的两个动作（pin-dependency / real-install）都会跑 `pnpm add`，动的就是 `node_modules/<包名>`
// 那一份目录 —— 与安装作业（domain/install-channels.js）必须串行，否则就是真机事故的重演。
import { withInstallLockOr } from './install-lock.js'
import { runLockfileRepair } from './lockfile-health.js'
import { pinProfileDependency, specOf } from './manifest.js'
import { ensurePersisted } from './persist.js'
import { detectBundleOnly } from './install.js'
import { ignoredState, stabilizeInstalledTarget } from './install-target.js'
import { lockVersion } from './selfupdate.js'
import { overwritePreset } from './preset-source.js'
import { isRealInstallSpec, readSourceSpec, recordSourceSpec } from './source-spec.js'
import { buildPnpmEnv, pnpmAddArgs, runPnpmWithFallback, unknownPnpmOption } from '../infra/exec.js'

const DEFAULT_REGISTRY = 'https://registry.npmmirror.com'
/** 动作白名单（客户端只能给这些 kind；执行分支与 argv 全在服务端）。
 *  0.5.41 登记（加法，不改既有动作）：`real-install` —— 来源型安装的"出路"：真装失败（回落 link:）后
 *  一键把**记录里的真实来源规格**再交给包管理器（`pnpm add <spec>`）。规格只从服务端记录读。 */
const ACTION_KINDS = ['pin-dependency', 'reconcile-lock', 'allow-builds', 'overwrite-preset', 'persist-plugin', 'real-install']
/** 一旦出现这些键就整条拒绝：本接口不存在"传命令"的位置。 */
const COMMAND_KEYS = ['command', 'cmd', 'argv', 'args', 'exec', 'execute', 'shell', 'script', 'run', 'spawn', 'bin', 'shellCommand']
const OUTPUT_LIMIT = 4000
/** pin 动作里 pnpm 那一步的等待上限（默认不变 = 180s）。 */
const ACTION_ADD_TIMEOUT_MS = 180000
/** 已放行但还没构建过时的等待上限（30 分钟）：真机构建实测 18m59.6s，180s 会把它杀成失败。 */
const ACTION_BUILD_TIMEOUT_MS = 1800000
/** A-② 里用户点名的 note 文案（**逐字**，配套断言钉死）。 */
const IGNORED_BUILDS_REACHED_NOTE = '依赖已钉住（清单+lock 已就位）；pnpm 因构建脚本未获批准而报错 —— 这不会执行任何脚本，也不影响加载；如需放行请点「允许这些构建脚本」'

/** 校验并翻译成结构化请求。返回 { ok, error, status, action, packageName, version, profile }。 */
function parseActionRequest(body) {
  const raw = body !== null && typeof body === 'object' ? body : {}
  for (const key of COMMAND_KEYS) {
    if (key in raw) {
      return { ok: false, status: 400, error: `不接受客户端传来的命令字符串（字段 ${key} 非法）：本接口只认结构化动作，命令行由服务端自己拼` }
    }
  }
  const action = typeof raw.action === 'string' ? raw.action.trim() : ''
  if (action === '') return { ok: false, status: 400, error: `缺少 action（只允许 ${ACTION_KINDS.join(' / ')}）` }
  if (!ACTION_KINDS.includes(action)) {
    return { ok: false, status: 400, error: `未知动作 ${action}（只允许 ${ACTION_KINDS.join(' / ')}）` }
  }
  const packageName = typeof raw.packageName === 'string' ? raw.packageName.trim() : ''
  if (action === 'pin-dependency' || action === 'persist-plugin' || action === 'real-install') {
    if (packageName === '') return { ok: false, status: 400, error: `${action} 需要 packageName` }
    if (packageName.length > 214 || !NPM_NAME_RE.test(packageName)) return { ok: false, status: 400, error: 'packageName 不是合法的 npm 包名' }
  }
  // allow-builds 的 packageName 可省略（缺省 = 放行当前被忽略的全部）；给了就必须是合法 npm 名。
  if (action === 'allow-builds' && packageName !== '' && (packageName.length > 214 || !NPM_NAME_RE.test(packageName))) {
    return { ok: false, status: 400, error: 'packageName 不是合法的 npm 包名' }
  }
  // overwrite-preset 用 presetName（**预设目录名**，不是 npm 包名）：必须是非空、无路径分隔符的短名字。
  // 这里只做**形状**校验；"这个预设到底存不存在 / 是不是本控制台装的"由执行体自己读盘判定（客户端说了不算）。
  const rawPreset = typeof raw.presetName === 'string' ? raw.presetName.trim() : ''
  if (action === 'overwrite-preset') {
    if (rawPreset === '') return { ok: false, status: 400, error: 'overwrite-preset 需要 presetName' }
    if (rawPreset.length > 120 || rawPreset === '.' || rawPreset === '..' || /[\\/]/u.test(rawPreset) || /[\u0000-\u001f]/u.test(rawPreset)) {
      return { ok: false, status: 400, error: 'presetName 不是合法的预设目录名（不得含路径分隔符或控制字符）' }
    }
  }
  const version = typeof raw.version === 'string' && raw.version.length <= 120 ? raw.version : null
  const profile = typeof raw.profile === 'string' && raw.profile.length <= 64 ? raw.profile : null
  return { ok: true, error: null, status: 200, action, packageName: packageName === '' ? null : packageName, version, profile, presetName: rawPreset === '' ? null : rawPreset }
}

/** 该包是否属于当前 profile（已声明在 dependencies / devDependencies / optionalDependencies 或
 *  `dsh.profile.bundles` 里）。**安全边界**：动作只对该 profile 自己认得的包生效，
 *  请求体说了不算（包名由客户端给，但"这个包属不属于这个 profile"必须服务端自己读盘判定）。 */
function isProfilePackage(profileDir, packageName) {
  try {
    const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      if (manifest?.[section] !== null && typeof manifest?.[section] === 'object' && packageName in manifest[section]) return true
    }
    const bundles = manifest?.dsh?.profile?.bundles
    return Array.isArray(bundles) && bundles.includes(packageName)
  } catch {
    return false
  }
}

/** 目标包是否已落在该 profile 的 node_modules 里（pin 的物理前提）。 */
function isInstalled(profileDir, packageName) {
  return existsSync(join(profileDir, 'node_modules', ...String(packageName).split('/'), 'package.json'))
}

function tail(text, limit = OUTPUT_LIMIT) {
  const s = typeof text === 'string' ? text : String(text ?? '')
  return s.length <= limit ? s : s.slice(-limit)
}

/** 供应链闸判据（只认 pnpm 自己的错误码/文案；认不出就绝不放宽）。 */
function isReleaseAgeBlock(message) {
  return /ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION|minimumReleaseAge/iu.test(String(message ?? ''))
}

/**
 * 过**包互斥闸**跑一次 pnpm（2026-11-04 加法）：动作会把 `node_modules/<包名>` 重写一遍，与安装作业
 * 动的是同一份目录 ⇒ 必须排队。拿不到锁 ⇒ 返回一份**如实失败**的结果（`locked: true` + reason），
 * 绝不降级成"不拿锁照样装"，也绝不报成功。
 */
async function runAddUnderLock({ profileDir, packageName, timeoutMs, run }) {
  return await withInstallLockOr(
    { profileDir, packageName },
    async () => ({ locked: false, result: await run() }),
    (error) => ({ locked: true, reason: error.message, result: { ok: false, exitCode: null, stdout: '', stderr: '', relaxedReleaseAge: false, error, argv: [] } }),
  )
}

/** 跑一次 pnpm（原样），必要时**只对这一条命令**放宽供应链闸并如实标记。
 *  返回 { ok, exitCode, stdout, stderr, relaxedReleaseAge, error }。
 *
 *  ★ 2026-09-27 CI 实测踩到（本函数的第一个版本）：这里直接拼 `pnpmAddArgs` 却没有 `runPnpmAdd` 的
 *    **未知选项降级** —— 而 CI 的 corepack 解析到 pnpm 12，`--fetch-timeout/--fetch-retries` 在 pnpm 12
 *    上是 `error: unexpected argument`（直接退出），于是"加固"变成了"动作跑不成"（真机 CI 红）。
 *    现在与 `infra/exec.js#runPnpmAdd` 同一条规矩：认不出这两个选项就去掉加固选项重试一次。 */
async function runAddWithReleaseAgeRetry({ profileDir, spec, registry, runAdd, timeoutMs = 180000 }) {
  const execOpts = { cwd: profileDir, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: buildPnpmEnv(registry) }
  const once = async (args) => {
    try {
      const out = await runAdd(args, { execOpts })
      return { ok: true, exitCode: 0, stdout: tail(out?.stdout), stderr: tail(out?.stderr), error: null, argv: args }
    } catch (error) {
      return {
        ok: false,
        exitCode: Number.isInteger(error?.code) ? error.code : 1,
        stdout: tail(error?.stdout),
        stderr: tail(error?.stderr ?? error?.message ?? String(error)),
        error: error instanceof Error ? error : new Error(String(error)),
        argv: args,
      }
    }
  }
  const attempt = async (extra) => {
    const first = await once([...pnpmAddArgs(spec, registry), ...extra])
    if (first.ok || !unknownPnpmOption(String(first.error?.message ?? ''))) return first
    // 加固选项不被该版本 pnpm 认识 → 去掉它们重试一次（绝不让加固变成"跑不成"）
    return once([...pnpmAddArgs(spec, registry, { fetchFlags: false }), ...extra])
  }
  const first = await attempt([])
  // 放宽条件**必须同时**成立：第一次真的失败了，且失败原因确定是供应链闸（文案/错误码认得出）
  const blocked = !first.ok && (isReleaseAgeBlock(first.stderr) || isReleaseAgeBlock(String(first.error?.message ?? '')))
  if (!blocked) return { ...first, relaxedReleaseAge: false }
  const retried = await attempt(['--config.minimumReleaseAge=0'])
  return { ...retried, relaxedReleaseAge: true }
}

/**
 * 执行一个结构化建议动作（**唯一入口**，路由只做鉴权/取 profileDir）。
 * 返回统一形状：{ ok, status, action, packageName, exitCode, command, stdout, stderr, relaxedReleaseAge,
 *                manifest: { before, after, changed, pinned }, lock: { entry, synced }, notes, reason, hint, detail }
 * `ok` = 目标状态**真的**达成（pin：清单是 link: **且** lock 里也有该 link 条目）；只达成一半时
 * `partial: true` 并如实说明哪一半没成 —— 绝不把"写了一半"报成成功。
 */
async function runSuggestedAction({ body, profileDir, registries = [], deps = {} } = {}) {
  const parsed = parseActionRequest(body)
  if (parsed.ok !== true) return { ok: false, status: parsed.status, action: null, error: parsed.error }
  const registry = (Array.isArray(registries) ? registries : []).find((r) => typeof r === 'string' && r.trim() !== '') ?? DEFAULT_REGISTRY
  const runAdd = typeof deps.runAdd === 'function' ? deps.runAdd : runPnpmWithFallback
  const pin = typeof deps.pin === 'function' ? deps.pin : pinProfileDependency
  const repair = typeof deps.repair === 'function' ? deps.repair : runLockfileRepair
  const base = {
    ok: false, status: 200, action: parsed.action, packageName: parsed.packageName, profile: parsed.profile,
    registry, exitCode: null, command: null, stdout: '', stderr: '', relaxedReleaseAge: false,
    manifest: null, lock: null, notes: [], reason: null, hint: null, detail: null,
    kind: parsed.action, ignoredBuilds: [], nextAction: null,
    locked: false, // 2026-11-04 加法：true = 这个包正被别的作业装着，本次**没有**启动 pnpm（如实失败）
  }
  if (parsed.action === 'allow-builds') {
    const applyAllow = typeof deps.applyAllow === 'function' ? deps.applyAllow : applyAllowBuilds
    const pending = pendingApprovedBuilds(profileDir)
    // 缺省 = 放行当前真被忽略的全部：优先用 pnpm 自己记的 ignoredBuilds（.modules.yaml），
    // 回落到 workspace 文件里的未决占位项。**绝不**接受客户端点名一个"当前没被忽略"的包。
    const blocked = pending.ignored.length > 0 ? pending.ignored : readWorkspaceApprovals(profileDir).blocked
    const targets = parsed.packageName === null ? blocked : [parsed.packageName]
    if (targets.length === 0) {
      return { ...base, ok: false, status: 400, error: '当前没有待批准的构建脚本（pnpm 没记录被忽略的构建，workspace 里也没有未决占位项），无需放行' }
    }
    if (parsed.packageName !== null && !blocked.includes(parsed.packageName)) {
      return { ...base, ok: false, status: 400, error: `${parsed.packageName} 不在当前被忽略的构建脚本名单里（${blocked.join('、') || '空'}），拒绝改写` }
    }
    const applied = await applyAllow({ profileDir, packages: targets, now: deps.now })
    return {
      ...base,
      ok: applied.ok === true,
      exitCode: applied.ok === true ? 0 : 1,
      // 展示/复制的命令 = pnpm 自己的等价命令（本动作**不执行**它；服务端只写文件）
      command: 'pnpm approve-builds',
      changed: applied.changed === true,
      added: Array.isArray(applied.added) ? applied.added : [],
      file: applied.file ?? null,
      form: applied.form ?? null,
      fallback: applied.fallback === true,
      sha256Before: applied.sha256Before ?? null,
      sha256After: applied.sha256After ?? null,
      backup: applied.backup ?? null,
      verified: applied.verified ?? null,
      allow: applied,
      notes: [applied.note, applied.reason].filter((n) => typeof n === 'string' && n !== ''),
      reason: applied.ok === true
        ? (applied.changed === true ? `已放行：${(applied.added ?? []).join('、') || '（无新增）'}` : (applied.reason ?? '无需改动'))
        : (applied.reason ?? '放行失败（未改动文件）'),
      detail: applied,
    }
  }
  if (parsed.action === 'overwrite-preset') {
    // ★ 0.5.26 加法（修 F2 的"出路"那一半）：预设装配**默认只补不覆盖**，覆盖必须由用户显式点这个动作。
    // 执行体在 domain/preset-source.js#overwritePreset：按记录**重新取一次源码** → 先整目录备份 →
    // 覆盖 → 写后读回核实。本动作**不认识任何命令字符串**（COMMAND_KEYS 已在最前面拦掉），
    // 也不跑 pnpm —— 只做"取源码 + 写 `.agent-presets/<name>`"这一件事。
    const overwrite = typeof deps.overwritePreset === 'function' ? deps.overwritePreset : overwritePreset
    let applied = null
    try {
      applied = await overwrite({ presetName: parsed.presetName, deps: deps.overwriteDeps ?? {} })
    } catch (error) {
      return { ...base, ok: false, status: 200, error: `覆盖预设失败：${error instanceof Error ? error.message : String(error)}` }
    }
    return {
      ...base,
      ok: applied?.ok === true,
      status: applied?.status ?? 200,
      exitCode: applied?.ok === true ? 0 : 1,
      // 展示/复制的命令 = 本控制台自己的等价入口（**本动作不执行任何命令行**；服务端只取源码 + 写文件）
      command: `dsh-plugin-console: overwrite-preset ${parsed.presetName}`,
      presetName: parsed.presetName,
      changed: (applied?.overwritten?.length ?? 0) + (applied?.added?.length ?? 0) > 0,
      added: Array.isArray(applied?.added) ? applied.added : [],
      overwritten: Array.isArray(applied?.overwritten) ? applied.overwritten : [],
      backup: applied?.backup ?? null,
      verified: applied?.verified ?? null,
      file: applied?.dest ?? null,
      notes: [applied?.note].filter((n) => typeof n === 'string' && n !== ''),
      reason: applied?.ok === true ? applied.reason : (applied?.error ?? '覆盖失败（文件未改动）'),
      error: applied?.ok === true ? undefined : (applied?.error ?? null),
      detail: applied,
    }
  }
  if (parsed.action === 'persist-plugin') {
    // 0.5.38 加法（用户诉求：「插件下载下来就不用 lock、重启也不会消失」）：把三处**一次补齐** ——
    //   ① 清单 spec（按磁盘真实形态：链接 → link:；真实目录 → 版本号；非 registry 来源照旧不猜）
    //   ② pnpm-lock.yaml 的条目（走既有对账通道）
    //   ③ 挂载行（已在 dsh.profile.bundles 的补 dsh.profile.bundles；否则追加 insert 行）
    // 与 pin-dependency 的边界：pin 只动"来源形态"这一件事（历史行为一个字不改），本动作是**收口**，
    // 且只在"确实缺"时才写；两者共用同一批写入器（patch.js / manifest.js / selfupdate.js），没有第二套。
    const name = parsed.packageName
    // ★ 2026-12-03 加法：真机失败现场会把包留在 node_modules/.ignored（下载成功、正式位没有）。
    //   这种状态正是"补齐持久化"要修的，不能再被"不在清单里"的旧守卫 400 掉。
    const ignored = ignoredState(profileDir, name)
    const physicallyHere = isInstalled(profileDir, name) || ignored.ok === true
    if (!isProfilePackage(profileDir, name) && !physicallyHere) {
      return { ...base, ok: false, status: 400, error: `${name} 不在本 profile 的清单（dependencies / dsh.profile.bundles）里，也找不到已下载的包，拒绝改动（先安装）` }
    }
    if (!isInstalled(profileDir, name)) {
      const rescued = await stabilizeInstalledTarget({ profileDir, packageName: name })
      if (rescued.ok !== true) {
        return { ...base, ok: false, status: 200, error: `${name} 不在正式安装位，且无法从 node_modules/.ignored 恢复：${rescued.reason ?? '原因未知'}` }
      }
    }
    // 包已回到正式位后才能正确判定挂载层：声明 dsh.bundle.patch 的包必须进 dsh.profile.bundles，
    // 不能沿用旧的固定 mode:'insert'（否则会写出一条错误的 insert 行）。
    const mode = (await detectBundleOnly(profileDir, name)) ? 'bundle' : 'insert'
    const ensure = typeof deps.ensurePersisted === 'function' ? deps.ensurePersisted : ensurePersisted
    let fixed = null
    try {
      fixed = await ensure({ profileDir, patchPath: join(profileDir, 'cordis.patch.yml'), packageName: name, mode, registries })
    } catch (error) {
      return { ...base, ok: false, status: 200, error: `持久化收口失败：${error instanceof Error ? error.message : String(error)}` }
    }
    const after = fixed?.after ?? null
    return {
      ...base,
      ok: fixed?.persisted === true,
      partial: fixed?.persisted !== true && (after?.parts?.dependency?.ok === true || after?.parts?.lock?.ok === true),
      exitCode: fixed?.persisted === true ? 0 : 1,
      command: `dsh-plugin-console: persist-plugin ${parsed.packageName}`,
      manifest: { before: fixed?.before?.actual?.spec ?? null, after: after?.actual?.spec ?? null, changed: fixed?.declared?.changed === true, pinned: after?.parts?.dependency?.form === 'link' },
      lock: { entry: after?.actual?.lockEntry ?? null, synced: after?.parts?.lock?.ok === true },
      patch: { rowId: fixed?.rowId ?? null, via: after?.actual?.mountVia ?? null },
      notes: Array.isArray(fixed?.notes) ? fixed.notes : [],
      reason: fixed?.persisted === true
        ? `${parsed.packageName} 已持久化：清单（${after?.actual?.spec ?? '?'}）+ lock（${after?.actual?.lockEntry ?? '?'}）+ 挂载（${after?.actual?.mountVia ?? '?'}）`
        : (fixed?.note ?? '仍有一处没就位'),
      missing: Array.isArray(fixed?.missing) ? fixed.missing : [],
      detail: { before: fixed?.before ?? null, after },
    }
  }
  if (parsed.action === 'reconcile-lock') {
    const view = await repair({ profileDir, registries: Array.isArray(registries) && registries.length > 0 ? registries : [registry] })
    const done = view?.action === 'repaired' || view?.action === 'noop'
    return {
      ...base,
      ok: done,
      exitCode: view?.action === 'failed' ? 1 : 0,
      command: view?.command ?? null,
      stderr: tail(view?.stderrTail),
      notes: [view?.reason].filter((n) => typeof n === 'string'),
      reason: view?.reason ?? null,
      hint: view?.hint ?? null,
      detail: view ?? null,
      lock: { entry: null, synced: view?.action === 'repaired' || view?.action === 'noop' },
    }
  }
  if (parsed.action === 'real-install') {
    // ★ 0.5.41 加法（来源型"一键真装"）：把**服务端记录里的真实来源规格**再交给包管理器装一次
    //   （`pnpm add <spec>`）—— 依赖与 peer 由 pnpm 保证，与官方 `dsh plugin add` 同一条通道。
    //   为什么规格必须从记录读：动作接口只接受 `{ action, packageName, profile }`，客户端**没有位置**
    //   传 spec 字符串（否则等于开了"任意来源/任意命令"的口子）；记录由安装时写入（domain/source-spec.js）。
    if (!isProfilePackage(profileDir, parsed.packageName)) {
      return { ...base, ok: false, status: 400, error: `${parsed.packageName} 不在本 profile 的清单（dependencies / dsh.profile.bundles）里，拒绝改动（先安装）` }
    }
    const record = readSourceSpec({ packageName: parsed.packageName, home: deps.home ?? null })
    if (record === null || isRealInstallSpec(record.spec) !== true) {
      return {
        ...base, ok: false, status: 400,
        error: `没有 ${parsed.packageName} 的来源规格记录（或记录的规格不能真装）：本动作只重放**这个实例装过的来源型包**的真实规格（tarball URL / git 族 / file:），registry 版本号与 link: 不在其列`,
      }
    }
    const before = await specOf(profileDir, parsed.packageName)
    // 过包互斥闸（见上方 runAddUnderLock）：拿不到锁 ⇒ 如实失败，连 pnpm 都不启动
    const runGuard = await runAddUnderLock({
      profileDir, packageName: parsed.packageName, timeoutMs: ACTION_ADD_TIMEOUT_MS,
      run: async () => await runAddWithReleaseAgeRetry({ profileDir, spec: record.spec, registry, runAdd, timeoutMs: ACTION_ADD_TIMEOUT_MS }),
    })
    const run = runGuard.result
    if (runGuard.locked === true) {
      return {
        ...base, ok: false, status: 200, locked: true, error: runGuard.reason, reason: runGuard.reason,
        command: `pnpm ${pnpmAddArgs(record.spec, registry).join(' ')}`,
        notes: ['这个包正在被另一个作业安装/更新：本次没有启动 pnpm，也没有动任何文件（排到队尾再试即可）。'],
      }
    }
    const after = await specOf(profileDir, parsed.packageName)
    const entry = lockVersion(profileDir, parsed.packageName)
    const failure = run.ok === true ? null : classifyInstallFailure(`${run.stderr}\n${String(run.error?.message ?? '')}`)
    const ignored = failure?.kind === 'ignored-builds'
    const ignoredBuilds = ignored === true ? ignoredBuildsFrom(run.stderr) : []
    // 真装结果记回记录（面板/报告据此看到"最近一次真装成没成"）——写失败只影响记录，绝不影响本次结论。
    recordSourceSpec({
      packageName: parsed.packageName,
      spec: record.spec,
      kind: record.kind ?? null,
      install: { ok: run.ok === true, error: run.ok === true ? null : String(run.error?.message ?? run.stderr ?? '').slice(0, 600) },
      home: deps.home ?? null,
    })
    // 与 pin 分支同一口径（A-② 语义）：清单里的 spec 已经是那条真实来源规格 ⇒ 目标状态已达成；
    // ERR_PNPM_IGNORED_BUILDS 这类报错一个脚本都不执行、也不影响加载，不算"没装上"。
    const reached = sameSourceSpec(profileDir, after, record.spec)
    const ok = run.ok === true || (ignored === true && reached)
    const notes = []
    if (run.relaxedReleaseAge) notes.push('本机 pnpm 的 24h 供应链闸（minimumReleaseAge）拦下了这次真装，已**仅对这一条命令**追加 --config.minimumReleaseAge=0 重试一次（有安全代价，未写进任何配置文件）。')
    if (ignored === true) notes.push(IGNORED_BUILDS_REACHED_NOTE)
    if (run.ok !== true && reached) notes.push(`pnpm 那一步没跑完（exitCode=${run.exitCode}），但清单里的 spec 已经是这条真实来源规格（${after}）—— 目标状态已达成，原始输出见 stderr。`)
    return {
      ...base,
      kind: ignored === true ? 'ignored-builds' : 'real-install',
      ignoredBuilds,
      nextAction: ignored === true ? suggestedAllowBuildsAction({ packages: ignoredBuilds, profile: parsed.profile, reason: 'pnpm 因构建脚本未获批准而报错' }) : null,
      ok,
      partial: ok !== true && reached,
      exitCode: run.exitCode,
      command: `pnpm ${pnpmAddArgs(record.spec, registry).join(' ')}`,
      stdout: run.stdout,
      stderr: run.stderr,
      relaxedReleaseAge: run.relaxedReleaseAge,
      spec: record.spec,
      manifest: { before, after, changed: before !== after, planned: record.spec, pinned: reached },
      lock: { entry: entry ?? null, synced: typeof entry === 'string' && entry !== '' },
      notes,
      failureKind: failure?.kind ?? null,
      reason: ok === true
        ? `${parsed.packageName} 已按真实来源规格真装：${record.spec}（依赖与 peer 由包管理器保证）`
        : `真装没跑成（exitCode=${run.exitCode}）：${record.spec} —— 清单当前是 ${after ?? '（无该条目）'}，原始输出见 stderr`,
    }
  }
  // pin-dependency
  if (!isProfilePackage(profileDir, parsed.packageName)) {
    return { ...base, ok: false, status: 400, error: `${parsed.packageName} 不在本 profile 的清单（dependencies / dsh.profile.bundles）里，拒绝改动` }
  }
  if (!isInstalled(profileDir, parsed.packageName)) {
    return { ...base, ok: false, status: 400, error: `${parsed.packageName} 没有装在当前 profile 的 node_modules 里，无法钉住（先安装）` }
  }
  const before = await specOf(profileDir, parsed.packageName)
  let pinned = null
  try {
    pinned = await pin(profileDir, parsed.packageName, {})
  } catch (error) {
    return { ...base, ok: false, status: 200, manifest: { before, after: before, changed: false, pinned: false }, reason: error instanceof Error ? error.message : String(error) }
  }
  const argv = pnpmAddArgs(pinned.spec, registry)
  // 等待预算：profile 若处于"已放行但还没构建过"，这一步会真的去构建（实测 18m59.6s）——用长预算；
  // 其余情况一个字都不变（仍是 180s）。
  const pendingBuilds = pendingApprovedBuilds(profileDir)
  const timeoutMs = Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0
    ? deps.timeoutMs
    : (pendingBuilds.pending === true ? ACTION_BUILD_TIMEOUT_MS : ACTION_ADD_TIMEOUT_MS)
  // 过包互斥闸（见上方 runAddUnderLock）：pin 的这一步会重铺 node_modules 里那一份 —— 必须与安装作业串行
  const runGuard = await runAddUnderLock({
    profileDir, packageName: parsed.packageName, timeoutMs,
    run: async () => await runAddWithReleaseAgeRetry({ profileDir, spec: pinned.spec, registry, runAdd, timeoutMs }),
  })
  const run = runGuard.result
  const after = await specOf(profileDir, parsed.packageName)
  const entry = lockVersion(profileDir, parsed.packageName)
  const lockSynced = typeof entry === 'string' && entry.startsWith('link:')
  // "钉住了"的判据：清单里该包**是 link: 形式**（不要求与计划的绝对路径逐字相同 —— pnpm 自己也可能把它
  // 规范化成相对路径，那同样是"不经 registry 解析"的来源型 spec，判据见 domain/dep-source.js#linkSpecIsIntact）
  const pinnedOk = typeof after === 'string' && after.startsWith('link:')
  const manifests = { before, after, changed: before !== after, planned: pinned.spec, pinned: pinnedOk }
  // 失败分类只认一份真源（install-diagnose 的规则表）：这里只关心"是不是构建脚本未获批准"。
  const failure = run.ok === true ? null : classifyInstallFailure(`${run.stderr}\n${String(run.error?.message ?? '')}`)
  const ignored = failure?.kind === 'ignored-builds'
  const ignoredBuilds = ignored === true ? ignoredBuildsFrom(run.stderr) : []
  const nextAction = ignored === true ? suggestedAllowBuildsAction({ packages: ignoredBuilds, profile: parsed.profile, reason: 'pnpm 因构建脚本未获批准而报错' }) : null
  const notes = []
  if (runGuard.locked === true) {
    // 拿不到包互斥锁：pnpm 一步都没启动。清单可能已经写成 link:（pin 的第一步），要把这半件事如实说清
    notes.push('这个包正在被另一个作业安装/更新：本次**没有启动 pnpm**，也没有动 node_modules 里那一份（排到队尾再试即可）。')
  }
  if (run.relaxedReleaseAge) notes.push('本机 pnpm 的 24h 供应链闸（minimumReleaseAge）拦下了这次 lock 校验，已**仅对这一条命令**追加 --config.minimumReleaseAge=0 重试一次（有安全代价，未写进任何配置文件）。')
  if (pendingBuilds.pending === true) {
    notes.push(`本 profile 已有放行项但还没构建过：本次 pnpm 那一步会真的执行构建脚本（本机实测约 19 分钟），`
      + `所以等待上限提到了 ${Math.round(timeoutMs / 60000)} 分钟，不会中途把一次**成功**的安装杀掉。`)
  }
  if (!run.ok && ignored === true) {
    // A-② 语义：清单与 lock 已到目标状态时，这类报错**不是失败** —— 它一个脚本都不执行、也不影响加载。
    // exitCode 如实回报（绝不抹成 0）；只把定性、涉及哪些包、以及出口（显式放行按钮）讲清楚。
    notes.push(manifests.pinned && lockSynced
      ? IGNORED_BUILDS_REACHED_NOTE
      : `清单与 lock 还没到目标状态，而 pnpm 又因构建脚本未获批准（ERR_PNPM_IGNORED_BUILDS）中止（exitCode=${run.exitCode}）：可先点「允许这些构建脚本」，再重跑本动作。`)
    if (ignoredBuilds.length > 0) notes.push(`被忽略的构建脚本涉及：${ignoredBuilds.join('、')}（exitCode=${run.exitCode} 如实回报，未抹成 0）。`)
  } else if (!run.ok) {
    // 其余"pnpm 那一步没跑成"的形态照旧如实记一句（2026-09-27 真机桌面端实例实测：corepack 在该进程里
    // 解析不到 → pnpm 那一步失败，而清单/lock 其实已达成目标；只留 stderr 会让用户自己猜发生了什么）
    notes.push(manifests.pinned
      ? (lockSynced
        ? `pnpm 那一步没跑完（exitCode=${run.exitCode}，原始输出见 stderr）：清单与 lock 已经是 link:，目标状态已达成。`
        : `清单已钉住（下次 pnpm 操作不会再 404），但 lock 没能对齐（exitCode=${run.exitCode}）：见 stderr。`)
      : `清单与 lock 都没改成功（exitCode=${run.exitCode}）：见 stderr（原始输出已原样回显）。`)
  }
  return {
    ...base,
    kind: ignored === true ? 'ignored-builds' : parsed.action,
    ignoredBuilds,
    nextAction,
    // 只有"清单真的是 link: **且** lock 里也有这条 link"才算成功；只成一半时 partial=true 并如实说明
    ok: manifests.pinned && lockSynced,
    partial: manifests.pinned && !lockSynced,
    locked: runGuard.locked === true,
    exitCode: run.exitCode,
    command: `pnpm ${argv.join(' ')}`,
    stdout: run.stdout,
    stderr: run.stderr,
    relaxedReleaseAge: run.relaxedReleaseAge,
    timeoutMs,
    manifest: manifests,
    lock: { entry: entry ?? null, synced: lockSynced },
    notes,
    failureKind: failure?.kind ?? null,
    reason: runGuard.locked === true
      ? runGuard.reason
      : (manifests.pinned
        ? (lockSynced ? `${parsed.packageName} 已钉住：清单与 pnpm-lock.yaml 都指向 link:${pinned.dir}` : `${parsed.packageName} 的清单已钉住，lock 未对齐`)
        : `${parsed.packageName} 的清单写回未生效（实际是 ${after ?? '（无该条目）'}）`),
  }
}

export { ACTION_ADD_TIMEOUT_MS, ACTION_BUILD_TIMEOUT_MS, ACTION_KINDS, COMMAND_KEYS, DEFAULT_REGISTRY, IGNORED_BUILDS_REACHED_NOTE, OUTPUT_LIMIT, isProfilePackage, isReleaseAgeBlock, parseActionRequest, runAddWithReleaseAgeRetry, runSuggestedAction }
