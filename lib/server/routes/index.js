// L2 · routes —— 路由装配：前缀常量 + 两张路由表 + 宿主服务注入（ports）+ 分发入口 handle()
//
// 分层 Step 8c-3 从 lib/index.js 搬出，至此 index.js 只剩「插件元信息 + apply 装配」。
// 两个分发点的原因（勿合并）：ROUTES_EARLY 在 405 守卫**之前**（方法限定的只读接口，
// 如 GET /state —— 原实现里它们就在守卫前 return），ROUTES 在守卫 + readBody **之后**（能吃 body）。

import { aiEmpowerExecute, aiEmpowerPlan } from '../domain/ai-run.js'
import { detectAdoptablePending, detectCompat, frameworkCompatReportFor, rowIdModuleMap } from '../domain/compat.js'
import { backupProfileSnapshot, currentFrameworkVersion, detectFrameworkUpgrade, preflightDisableIncompatible } from '../domain/framework.js'
import { pnpmRemove, readExtraBundleRows, runInstallJob } from '../domain/install-job.js'
import { isProtectedModule, listEntries, webPort } from '../domain/runtime.js'
import { DEFAULT_SEARCH } from '../domain/sources.js'
import { runSuiteInstallJob } from '../domain/suite.js'
import { fetchJsonUrl } from '../infra/http.js'
import { readBody, sendError } from '../infra/httpd.js'
import { routeAiConsent, routeAiEmpowerCancel, routeAiEmpowerList, routeAiEmpowerPlan, routeAiEmpowerRun, routeAiEmpowerStatus } from './ai.js'
import { routeRunSuggested } from './actions.js'
import { routeComponentAutostart, routeComponentStart, routeComponentStatus, routeComponentStop, routeComponents, routeRepoClone, routeRepoLandConfig, routeRepoList, routeRepoOpen, routeRepoRemove } from './components.js'
import { routeCompatAck, routeCompatGateAction, routeCompatMode, routeCompatPendingForget, routeCompatStamp, routeCompatStatusGet, routeDeclareInstalled } from './compat.js'
import { routeSafeBoot } from './safe-boot.js'
// issue #22 ②③ 加法：用户备注 / 用户徽章 / 用户自建分组（独立文件，与插件列表完全解耦）
import { routeAnnotationsGet, routeAnnotationsPost } from './annotations.js'
import { routePatchAuditGet } from './patch-audit.js'
import { routePresetAuditGet } from './preset-audit.js'
import { routePresetContractGet } from './preset-contract.js'
// 0.5.84 加法（用户第 7 项）：<DSH_HOME>/plugin-console 的磁盘体检（只读）与**确认后**清理
import { routeDiskAudit, routeDiskCleanup } from './disk.js'
import { routeFrameworkUpgrade } from './framework-upgrade.js'
import { routeFrameworkCorePlan } from './framework-core.js'
import { routeFrameworkPreflight, routeFrameworkPreflightPatch } from './framework-preflight.js'
import { routeCheckUpdate, routeCompatGate, routeFrameworkCheck, routeFrameworkRelaunch, routeFrameworkRollback, routeFrameworkStatusClear, routeFrameworkUpgradeStatusGet, routeRestart } from './framework.js'
// issue #22 ① 加法：已安装插件「一键检测全部更新」（判据复用 routeCheckUpdate 那条唯一实现）
import { routeCheckUpdates } from './update-batch.js'
import { routeGithubLogin, routeGithubOpenLogin } from './github-login.js'
import { routeInstall, routeInstallStatus } from './install.js'
import { routeLockfileCheck, routeLockfileRepair } from './lockfile.js'
import { routeEnrich, routeMarketIndex, routeRepo, routeSearch, routeSubpackages } from './market.js'
import { routeRevokeForce } from './revoke-force.js'
import { routeAdaptUnlock, routeAdaptUnlockAll, routeCleanResiduals, routeSelfUpdate, routeToggle, routeUninstall } from './plugins.js'
import { routeSkillRemove, routeSkillToggle, routeSkillsInstalledGet } from './skills.js'
import { routeGiteeOauthCallbackGet, routeGiteeOauthUrlGet, routeRegistryScan, routeSources, routeSourcesGet } from './sources.js'
import { routeCompatExempt, routeDetails, routeDevRoots, routeLinksGet, routePinDevDir, routeStateGet } from './state.js'
// 0.5.87 加法：link 面板的写动作（补依赖/垫片 + 取消钉住）—— 判据在 domain 层，这里只做白名单与回包
import { routeLinkRepair, routeUnpinDevDir } from './link-actions.js'
// ★ 加法（用户 2026-11-04：功能包里的 [自更新] 开关）：控制台**只更新它自己**的自动更新。
//   写动作单独一条路由（能给这个动作腾行数的三个文件都在 600 行棘轮上，见 routes/self-auto-update.js 顶部）。
import { routeSelfAutoUpdate } from './self-auto-update.js'
// 0.5.111 加法：运行期卡顿防护（客户端空转上报 / 配置 / 清空）。
import { routeRuntimeGuardGet, routeRuntimeHealth } from './runtime-health.js'
import { routeToolGovernanceConfig, routeToolGovernanceReselect, routeToolGovernanceSessionMode, routeToolGovernanceTodos, routeToolGovernanceEvaluationGet, routeToolGovernanceEvaluationRun, routeToolGovernanceGroupAdopt, routeToolGovernanceGroupDelete, routeToolGovernanceGroupImport, routeToolGovernanceGroupRename, routeToolGovernancePlan, routeToolGovernanceSchemaPreview, routeToolGovernanceSchemaReportGet, routeToolGovernanceStateGet, routeToolGovernanceSuggestionsGet } from './tool-governance.js'
// 调度：进程内定时器（启动后约 2 分钟首检 + 每 intervalHours 一次，单飞、unref，异常只吞成一条记录）。
// 调度放在路由装配层：index.js 只保留插件元信息与 apply 装配。
import { startSelfAutoUpdateScheduler } from '../domain/self-auto-update.js'

const ROUTE_PREFIX = '/plugin-console'

const ROUTES_EARLY = [
  { methods: ['GET'], path: `${ROUTE_PREFIX}/state`, handler: routeStateGet },
  // link 开发式安装清单（0.5.54 加法）：纯只读，供面板渲染"已挂载 / 自足性 / 垫片 / 持久化"
  { methods: ['GET'], path: `${ROUTE_PREFIX}/links`, handler: routeLinksGet },
  // 兼容豁免（0.5.56 加法）：把"被跳过的 bundle"的三条出路之一做成真正可点的动作
  { methods: ['POST'], path: `${ROUTE_PREFIX}/compat-exempt`, handler: routeCompatExempt },
  // ★ 2026-10-18 改错（0.5.87）：`dev-roots` / `pin-dev-dir` 原来登记在这张表里，而这张表的 handler
  //   **收不到 body**（`handle()` 在 earlyHit 分支里只传 ctx/url/pathname/method/deps，readBody 在它之后）。
  //   真机后果：面板点「钉住」永远得到 `{"ok":false,"error":"没有提供目录"}`，注册开发区根也永远走 list 分支
  //   —— 典型的"接线了但死"。它们是 POST 写动作，本来就该在 readBody 之后 ⇒ 已移到下面的 ROUTES 表。
  { methods: ['GET'], path: `${ROUTE_PREFIX}/sources`, handler: routeSourcesGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/gitee-oauth-url`, handler: routeGiteeOauthUrlGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/gitee-oauth-callback`, handler: routeGiteeOauthCallbackGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/skills-installed`, handler: routeSkillsInstalledGet },  { methods: ['GET'], path: `${ROUTE_PREFIX}/framework-upgrade-status`, handler: routeFrameworkUpgradeStatusGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/compat-status`, handler: routeCompatStatusGet },
  // 只读体检（2026-09-30 改错：这两条**必须**住在守卫之前）。
  // 原实现把它们登记在守卫之后的 ROUTES 表里 → GET 在守卫处就被 405 掉，永远到不了 handler。
  // 真机现场（0.5.29 活体实例）：`GET /plugin-console/preset-audit` → 405「不支持的方法」，
  //   `POST` 同路径 → 404「未知接口」—— 两句都由 handle() 自己发出，说明**查表根本没参与**。
  // 判据：405 守卫 `if (method !== 'POST' && !(method === 'GET' && GET_COMPAT.has(pathname)))`
  //   跑在 ROUTES 查表之前，只放行 POST（外加 GET_COMPAT 白名单）→
  //   **任何声明 GET 的路由都必须登记在 ROUTES_EARLY**。该判据已固化进 tests/test-route-inventory.mjs。
  { methods: ['GET'], path: `${ROUTE_PREFIX}/patch-audit`, handler: routePatchAuditGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/preset-audit`, handler: routePresetAuditGet },
  // 0.5.111 加法：会话预设契约的每日只读体检（A 方案；不自动改写预设）。
  { methods: ['GET'], path: `${ROUTE_PREFIX}/preset-contract`, handler: routePresetContractGet },
  // 0.5.84 加法（用户第 7 项）：磁盘体检**只读** ⇒ 必须住在 405 守卫之前的表里（声明 GET 就要走得到）。
  { methods: ['GET'], path: `${ROUTE_PREFIX}/disk-audit`, handler: routeDiskAudit },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-relaunch`, handler: routeFrameworkRelaunch },
  // issue #22 ②③ 加法：注解**只读**（用户备注/徽章/分组）。纯只读 ⇒ 必须住在 405 守卫之前。
  { methods: ['GET'], path: `${ROUTE_PREFIX}/annotations`, handler: routeAnnotationsGet },
  // 0.5.111 加法：客户端哨兵启动时读一次「运行模式 + 阈值」；只读两个小 JSON，不触发指纹/预检。
  { methods: ['GET'], path: `${ROUTE_PREFIX}/runtime-guard`, handler: routeRuntimeGuardGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/tool-governance/state`, handler: routeToolGovernanceStateGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/tool-governance/suggestions`, handler: routeToolGovernanceSuggestionsGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/tool-governance/evaluation`, handler: routeToolGovernanceEvaluationGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/tool-governance/schema-report`, handler: routeToolGovernanceSchemaReportGet },

]

function routeDeps() {
  // fetchJson：registry 元数据取数的注入缝（默认就是真通道）。测试要断言「非 win32 拒绝且零副作用」
  // 时用它喂固定元数据，免得把网络与 CI 稳定性绑在一起（与其余 deps 同一种注入风格）。
  return { runInstallJob, runSuiteInstallJob, webPort, readExtraBundleRows, detectAdoptablePending, listEntries, detectCompat, detectFrameworkUpgrade, DEFAULT_SEARCH, aiEmpowerExecute, aiEmpowerPlan, backupProfileSnapshot, currentFrameworkVersion, frameworkCompatReportFor, isProtectedModule, pnpmRemove, preflightDisableIncompatible, rowIdModuleMap, fetchJson: fetchJsonUrl }
}

/**
 * `/compat-gate` 的**只增不改**分流（0.5.98 加法）。
 *
 * 为什么分流装在这一层：门控面板的写入口必须挂在**既有的 /compat-gate** 上（不新开路由，
 * 否则又要登记一份清单）；而那条路由的 handler（routes/framework.js#routeCompatGate）所在文件
 * 已顶格 600/600 行（tests/test-architecture-guard.mjs 的硬门槛），**一个字都不能加**。
 * 于是"分流"留在装配层，"动作实现"落在 routes/compat.js（适配门记录那一族）。
 *
 * 契约：body 里没有 `action`（或不是非空字符串）⇒ **逐字**走原来的总开关逻辑，
 * 既有请求/响应一字不变；带 `action` 才进动作分派那一族（0.5.98 删记录 / 0.5.100 按需检查）。
 */
async function routeCompatGateAny(req, res, rc) {
  const action = typeof rc.body?.action === 'string' ? rc.body.action : ''
  if (action !== '') return routeCompatGateAction(req, res, rc)
  return routeCompatGate(req, res, rc)
}

// JSON 顶层允许任意值，但所有 handler 都默认 body 是普通对象（直接解构 / 取字段）。
// 已核对 routes 下全部 rc.body 用法：没有路由依赖顶层数组 body（数组都嵌在对象字段里）。
// 因此 null / 数组 / 字符串 / 数字 / 布尔统一归一化成 {}，避免 `const { x } = null` 的
// TypeError 冒到 500（面板或脚本发一个 JSON null 就能触发）。合法对象原样传入。
function normalizeRequestBody(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

async function handle(ctx, req, res) {
  const url = new URL(req.url ?? '/', 'http://x')
  const pathname = url.pathname
  const method = req.method ?? 'GET'

  // GET 兼容白名单：只读且无副作用的接口允许 GET 调用
  // （market-index 曾被客户端以 GET 调用，落进 405 后错误被静默吞掉，导致静态索引长期未生效）
  const GET_COMPAT = new Set([`${ROUTE_PREFIX}/market-index`])
  // 守卫之前先命中「方法限定」的路由（原实现里它们就在 405 守卫之前返回）
  const earlyHit = ROUTES_EARLY.find((r) => r.methods.includes(method) && r.path === pathname)
  if (earlyHit) {
    await earlyHit.handler(req, res, { ctx, url, pathname, method, deps: routeDeps() })
    return
  }

  if (method !== 'POST' && !(method === 'GET' && GET_COMPAT.has(pathname))) {
    sendError(res, 405, '不支持的方法')
    return
  }

  const body = normalizeRequestBody(await readBody(req))

// ── 其余路由表（位于 405 守卫 + readBody 之后）──────────────────────────────

  // 守卫之后命中其余路由（这些能吃 body）
  const hit = ROUTES.find((r) => r.methods.includes(method) && r.path === pathname)
  if (hit) {
    await hit.handler(req, res, { ctx, url, pathname, method, body, deps: routeDeps() })
    return
  }

  // 软件源扫描：并发探测每个 npm 源的「可达性 / 延迟 / 该源上的最新版本」。
  // 用于判断主源是否最优（内网私服 vs 公共镜像），结果直接在前端软件源列表里显示。

  sendError(res, 404, `未知接口 ${pathname}`)
}

const ROUTES = [
  { methods: ['POST'], path: `${ROUTE_PREFIX}/details`, handler: routeDetails },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/registry-scan`, handler: routeRegistryScan },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/sources`, handler: routeSources },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/skill-remove`, handler: routeSkillRemove },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/skill-toggle`, handler: routeSkillToggle },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/install`, handler: routeInstall },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/install-status`, handler: routeInstallStatus },  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-check`, handler: routeFrameworkCheck },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/compat-gate`, handler: routeCompatGateAny },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/check-update`, handler: routeCheckUpdate },
  // issue #22 ① 加法：批量检测（已安装列表的「一键检测全部更新」）。
  // ★ 与 /check-update 共用同一个探针（probePackageUpdate），判据不分叉；并发上限在 domain/update-batch.js。
  { methods: ['POST'], path: `${ROUTE_PREFIX}/check-updates`, handler: routeCheckUpdates },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-upgrade`, handler: routeFrameworkUpgrade },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-preflight`, handler: routeFrameworkPreflight },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-core-plan`, handler: routeFrameworkCorePlan },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-preflight-patch`, handler: routeFrameworkPreflightPatch },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-status-clear`, handler: routeFrameworkStatusClear },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/compat-mode`, handler: routeCompatMode },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/compat-stamp`, handler: routeCompatStamp },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/compat-ack`, handler: routeCompatAck },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/declare-installed`, handler: routeDeclareInstalled },
  // 开发区根 + 钉住（0.5.57 加法）：允许注册自己的根；不允许任意目录；agent 发起需用户勾选（默认关）
  // ★ 0.5.87：从 ROUTES_EARLY 移到这里 —— 它们**吃 body**（见上方 ROUTES_EARLY 里的说明）。
  { methods: ['POST'], path: `${ROUTE_PREFIX}/dev-roots`, handler: routeDevRoots },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/pin-dev-dir`, handler: routePinDevDir },
  // link 面板的两个写动作（0.5.87 加法）：补依赖/垫片（kind 指定做哪件）、取消钉住（两段式）
  { methods: ['POST'], path: `${ROUTE_PREFIX}/link-repair`, handler: routeLinkRepair },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/unpin-dev-dir`, handler: routeUnpinDevDir },
  // 安全启动材料恢复入口（2026-09-29 加法 D3-①，0.5.32）：白名单动作 list / restore-last-good /
  // disable-suspects / mark-good；只认动作名，绝不接受命令串；服务起不来时走 scripts/safe-boot.mjs
  { methods: ['POST'], path: `${ROUTE_PREFIX}/safe-boot`, handler: routeSafeBoot },
  // issue #22 ②③ 加法：注解**写**动作（action = note / badges / group-*）。
  // 写盘纪律全在 domain/plugin-annotations.js（备份 → 原子写 → 读回核实 → 回滚），路由只映射状态码。
  { methods: ['POST'], path: `${ROUTE_PREFIX}/annotations`, handler: routeAnnotationsPost },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/framework-rollback`, handler: routeFrameworkRollback },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/restart`, handler: routeRestart },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/toggle`, handler: routeToggle },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/uninstall`, handler: routeUninstall },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/adapt-unlock`, handler: routeAdaptUnlock },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/revoke-force`, handler: routeRevokeForce },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/adapt-unlock-all`, handler: routeAdaptUnlockAll },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/clean-residuals`, handler: routeCleanResiduals },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/self-update`, handler: routeSelfUpdate },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/search`, handler: routeSearch },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/enrich`, handler: routeEnrich },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/repo`, handler: routeRepo },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/subpackages`, handler: routeSubpackages },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/market-index`, handler: routeMarketIndex },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/github-login`, handler: routeGithubLogin },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/github-open-login`, handler: routeGithubOpenLogin },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/ai-consent`, handler: routeAiConsent },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/ai-empower/plan`, handler: routeAiEmpowerPlan },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/ai-empower/status`, handler: routeAiEmpowerStatus },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/ai-empower/list`, handler: routeAiEmpowerList },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/ai-empower/run`, handler: routeAiEmpowerRun },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/ai-empower/cancel`, handler: routeAiEmpowerCancel },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/components`, handler: routeComponents },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/repo-clone`, handler: routeRepoClone },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/repo-list`, handler: routeRepoList },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/repo-land-config`, handler: routeRepoLandConfig },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/repo-remove`, handler: routeRepoRemove },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/repo-open`, handler: routeRepoOpen },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/component/autostart`, handler: routeComponentAutostart },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/component/start`, handler: routeComponentStart },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/component/stop`, handler: routeComponentStop },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/component/status`, handler: routeComponentStatus },
  // 依赖锁体检与重建（2026-09-27 加法）：check 纯只读；repair 必须由用户显式调用
  { methods: ['POST'], path: `${ROUTE_PREFIX}/lockfile-check`, handler: routeLockfileCheck },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/lockfile-repair`, handler: routeLockfileRepair },
  // 0.5.84 加法（用户第 7 项）：磁盘清理**默认只回计划**，confirm:true 才删（判据见 domain/disk-audit.js）
  { methods: ['POST'], path: `${ROUTE_PREFIX}/disk-cleanup`, handler: routeDiskCleanup },
  // 结构化建议动作（2026-09-27 加法）：只认白名单动作类型，argv 由服务端自拼（绝不接受命令字符串）
  { methods: ['POST'], path: `${ROUTE_PREFIX}/run-suggested`, handler: routeRunSuggested },
  // ★ 加法（用户 2026-11-04）：[自更新] 开关的读写 + 「立即检查」。
  //   只对控制台自己生效：请求体里的 packageName 只用于**拒绝**非自身的包名（判据在 domain 层）。
  { methods: ['POST'], path: `${ROUTE_PREFIX}/self-auto-update`, handler: routeSelfAutoUpdate },
  // ★ 0.5.111 加法（用户 2026-11-17）：运行期卡顿防护。客户端哨兵把“同一 WS 反复失败”上报到这里；
  //   本路由只记录与归因，**绝不禁用插件**（停用仍走 /toggle，用户点）。
  { methods: ['POST'], path: `${ROUTE_PREFIX}/runtime-health`, handler: routeRuntimeHealth },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/config`, handler: routeToolGovernanceConfig },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/reselect`, handler: routeToolGovernanceReselect },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/plan`, handler: routeToolGovernancePlan },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/todos`, handler: routeToolGovernanceTodos },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/session-mode`, handler: routeToolGovernanceSessionMode },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/group-import`, handler: routeToolGovernanceGroupImport },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/group-adopt`, handler: routeToolGovernanceGroupAdopt },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/group-rename`, handler: routeToolGovernanceGroupRename },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/group-delete`, handler: routeToolGovernanceGroupDelete },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/evaluation`, handler: routeToolGovernanceEvaluationRun },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/tool-governance/schema-preview`, handler: routeToolGovernanceSchemaPreview },

]

// ── 自更新调度（★ 加法）────────────────────────────────────────────────────────────
// 模块加载 = 插件启动：排一次首检（默认 2 分钟后），之后每 intervalHours 一轮。
// 三道保险，任何一道都不许省：
//   ① try/catch —— 调度起不来**绝不影响宿主启动**（用户红线：自动更新失败不能拖垮服务）；
//   ② 幂等 —— 重复加载只启动一次（startSelfAutoUpdateScheduler 自带 started 标记）；
//   ③ unref —— 定时器不阻塞进程退出（见 domain/self-auto-update.js#scheduleNext）。
try { startSelfAutoUpdateScheduler() } catch { /* 静默：调度器自己会把失败记成一条 lastResult */ }

export { ROUTE_PREFIX, handle }