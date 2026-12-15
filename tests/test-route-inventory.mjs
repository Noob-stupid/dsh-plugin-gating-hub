// Step 0 行为基线①：路由清单 + 响应字段 + 安全中间件（拆分前钉死，防止结构变更悄悄丢接口/改字段）
//
// 为什么要有它：历史上 `market-index` 的 405 就这样藏了两周——路由悄悄失效没人发现。
// 拆分（L0-L3 分层、45 条 if 分支改成表驱动）最容易犯的错就是"漏搬一条路由"或"顺手改了响应字段"。
// 本测试把当前 48 条路由、13 条只读接口的响应字段、4 类安全校验全部固化为断言：
//   · 路由清单必须与源码完全一致（新增/删除都要同步改这里）
//   · 只读接口的 status 与顶层字段必须逐字段一致（改名即失败）
//   · 环回 / Host / 同源写保护 / 405 方法门禁行为不变
import { mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync, existsSync, symlinkSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const HOME = join(ROOT, '.testdir', 'route-inventory-home')
process.env.DSH_HOME = HOME
rmSync(HOME, { recursive: true, force: true })
const profileDir = join(HOME, 'profiles', 'web')
mkdirSync(join(profileDir, 'node_modules', '@fake', 'demo'), { recursive: true })
writeFileSync(join(profileDir, 'cordis.patch.yml'), '# baseline\n', 'utf8')
writeFileSync(join(profileDir, 'node_modules', '@fake', 'demo', 'package.json'), JSON.stringify({ name: '@fake/demo', version: '1.0.0', main: 'index.js' }), 'utf8')
writeFileSync(join(profileDir, 'node_modules', '@fake', 'demo', 'index.js'), 'export const ok = true\n', 'utf8')
mkdirSync(join(HOME, 'plugin-console'), { recursive: true })

const cordisUrl = pathToFileURL(join(profileDir, 'cordis.yml')).href
const ctx = {
  baseUrl: cordisUrl,
  loader: {
    entries: () => [
      { id: 'include', options: { name: 'cordis:include', group: true, config: { path: cordisUrl } } },
      { id: 'include:demo', options: { name: '@fake/demo' }, disabled: false, fiber: { state: 2 } },
      { id: 'include:plugin-console', options: { name: '@noob-stupid/dsh-plugin-console' }, disabled: false, fiber: { state: 2 } },
    ],
  },
  webServer: { register: (route) => { globalThis.__route = route; return () => {} } },
  effect: (fn) => { try { fn() } catch {}; return () => {} },
}
const mod = await import('../lib/index.js')
mod.apply(ctx)
const route = globalThis.__route

const fakeReq = (method, pathname, body) => ({
  method, url: pathname, socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3080' },
  signal: { aborted: false, addEventListener: () => {} },
  [Symbol.asyncIterator]() {
    const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    let i = 0
    return { next: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { value: undefined, done: true }) }
  },
})
const fakeRes = () => { const r = { status: 0, body: null }; r.writeHead = (s) => { r.status = s }; r.end = (p) => { r.body = p }; return r }
const call = async (method, path, body) => { const r = fakeRes(); await route.handler(fakeReq(method, path, body), r); return { status: r.status, json: r.body === null ? null : JSON.parse(r.body) } }

let failed = 0
const check = (label, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ' — ' + extra}`)
  if (!cond) failed += 1
}

// ── ① 路由清单：与源码逐条对齐（48 条）────────────────────────────────────────
const ROUTES = [
  '/state', '/sources', '/gitee-oauth-url', '/gitee-oauth-callback', '/framework-upgrade-status',
  '/framework-relaunch', '/skills-installed', '/details', '/toggle', '/uninstall', '/search', '/enrich',
  '/repo', '/subpackages', '/registry-scan', '/market-index', '/framework-check', '/compat-gate',
  '/adapt-unlock',
  '/revoke-force', '/adapt-unlock-all', '/check-update', '/framework-upgrade', '/framework-rollback',
  '/clean-residuals', '/self-update', '/install', '/skill-remove', '/skill-toggle', '/install-status',
  '/ai-consent', '/ai-empower/plan', '/ai-empower/status', '/ai-empower/list', '/ai-empower/run',
  '/ai-empower/cancel', '/components', '/repo-clone', '/repo-list', '/repo-land-config', '/repo-remove',
  '/repo-open', '/component/autostart', '/component/start', '/component/stop', '/component/status', '/restart',
  '/github-login',
  '/github-open-login',
  '/framework-preflight',
  '/framework-preflight-patch',
  // 门控常驻化（2026-09-24）：触发源从「我们的升级动作」换成「环境指纹变化」——
  // 官方桌面端自带升级器 / 官方只发桌面端时，门控仍能守门
  '/framework-status-clear',
  '/compat-status',
  '/compat-mode',
  '/compat-stamp',
  '/declare-installed',
  // link 开发式安装清单（0.5.54 加法）：纯只读
  '/links',
  // 兼容豁免写入（0.5.56 加法）：把被跳过 bundle 的出路做成可点动作
  '/compat-exempt',
  // 开发区根 + 钉住（0.5.57 加法）
  '/dev-roots',
  '/pin-dev-dir',
  // link 面板的写动作（0.5.87 加法）：定点补齐（deps/shims）+ 取消钉住（两段式）
  '/link-repair',
  '/unpin-dev-dir',
  // 依赖锁体检 / 重建（2026-09-27 加法）：check 只读，repair 必须显式调用
  '/lockfile-check',
  '/lockfile-repair',
  // issue #22 ① 加法：已安装插件「一键检测全部更新」—— 与 /check-update 共用同一个探针（判据不分叉）
  '/check-updates',
  // issue #22 ②③ 加法：用户备注 / 用户徽章 / 用户自建分组（GET 只读 + POST 写，同一个路径）
  '/annotations',
  // 0.5.84 加法（用户第 7 项）：<DSH_HOME>/plugin-console 的磁盘体检（只读）与**确认后**清理
  '/disk-audit',
  '/disk-cleanup',
  // 结构化建议动作（2026-09-27 加法）：只认白名单动作类型，argv 由服务端自拼
  '/run-suggested',
  // 补丁体检（2026-09-28 加法）：只读；补丁里引用的包在当前框架树里是否还在（真机事故：
  // 框架 0.2.0-rc.1 移除 worker-thread 后，补丁旧包名 → workflowEngine 无提供方 → 老会话 resume 失败）
  '/patch-audit',
  // 预设声明行体检（2026-09-28 加法）：只读；磁盘预设 ↔ profile 声明行 对账
  '/preset-audit',
  // 兼容提示可手动关闭（2026-09-28 加法）：按版本 ack + 展示模式（只影响展示，不改 supported）
  '/compat-ack',
  // 安全启动材料（2026-09-29 加法 D3，0.5.32）：白名单动作 list / restore-last-good /
  // disable-suspects / mark-good（自动禁用的回滚本钱由它兑现）
  '/safe-boot',
  // ★ 加法（用户 2026-11-04 第 2 项）：功能包里的 [自更新] 开关（toggle / set-enabled / check / check-now）。
  //   只对控制台自己生效；判据全在 domain/self-auto-update.js。
  '/self-auto-update',
  '/runtime-health',
  '/runtime-guard',
  '/preset-contract',
  '/tool-governance/state',
  '/tool-governance/config',
  '/tool-governance/plan',
  '/tool-governance/todos',
  '/tool-governance/session-mode',
  '/tool-governance/schema-report',
  '/tool-governance/schema-preview',
  '/tool-governance/evaluation',
  '/tool-governance/suggestions',
  '/tool-governance/group-import',
  '/tool-governance/group-adopt',
  '/tool-governance/reselect',
  '/tool-governance/group-delete',
  '/tool-governance/group-rename',
  '/framework-core-plan',
]
// 分层后路由可能写在 lib/server/routes/**（表项）或 index.js（内联分支）—— 两种写法都要认
const walkSrc = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const f = join(dir, e.name)
  return e.isDirectory() ? walkSrc(f) : (e.name.endsWith('.js') ? [readFileSync(f, 'utf8')] : [])
})
const src = [readFileSync(join(ROOT, '..', 'lib', 'index.js'), 'utf8'), ...walkSrc(join(ROOT, '..', 'lib', 'server'))].join('\n')
const found = new Set()
for (const m of src.matchAll(/path(?:name === |: )`\$\{ROUTE_PREFIX\}([^`]*)`/gu)) found.add(m[1])
const missing = ROUTES.filter((p) => !found.has(p))
const extra = [...found].filter((p) => !ROUTES.includes(p))
check(`路由清单完整（${ROUTES.length} 条）`, missing.length === 0, missing.length === 0 ? '全部命中' : `缺失: ${missing.join(', ')}`)
check('没有未登记的新路由（新增必须同步更新本清单）', extra.length === 0, extra.length === 0 ? '无新增' : `未登记: ${extra.join(', ')}`)

// ── ② 只读接口：status + 顶层响应字段逐字段固化 ───────────────────────────────
const SCHEMAS = [
  // 2026-09-24：门控面板要显示「具体是哪些插件」→ /state 新增 gating 明细块
  // 2026-10-15（0.5.53）：新增 skippedBundles（被框架整层跳过的 bundle —— 过去完全不可见，
  //   用户看到的是"插件静默消失"）。契约变化 ⇒ 这里必须同步，正是本套存在的意义。
  // 0.5.84：新增 lockAutofix（清单↔lock 口径不一致的后台自动对账状态：在跑/已修/失败原因/冷却）。
  //   同样是契约变化 ⇒ 清单同步。注意它**不阻塞** /state（派发后立即返回，见 domain/lock-autofix.js）。
  ['GET', '/plugin-console/state', undefined, 200, ['compat', 'compatGate', 'compatPending', 'components', 'entries', 'framework', 'frameworkDiagnosis', 'gating', 'github', 'health', 'host', 'installJobs', 'lockAutofix', 'ok', 'patch', 'patchHeal', 'patchPath', 'pendingRestart', 'recentFailures', 'rollback', 'runtimeHealth', 'selfAutoUpdate', 'selfVersion', 'skippedBundles', 'versionGate']],
  ['GET', '/plugin-console/sources', undefined, 200, ['giteeStatus', 'ok', 'sources']],
  // link 开发式安装清单（0.5.54）：纯只读；items 每项含 target/ready/垫片/持久化
  ['GET', '/plugin-console/links', undefined, 200, ['count', 'error', 'items', 'ok', 'readyCount']],
  ['GET', '/plugin-console/skills-installed', undefined, 200, ['ok', 'pluginSkills', 'skills']],
  ['GET', '/plugin-console/framework-upgrade-status', undefined, 200, ['message', 'ok', 'status']],
  ['POST', '/plugin-console/details', { entryId: 'include:demo' }, 200, ['entryId', 'meta', 'moduleName', 'ok', 'readme', 'rowId']],
  ['POST', '/plugin-console/compat-gate', {}, 200, ['compatGate', 'ok']],
  // 兼容豁免写入（0.5.56）：缺参时必须是 400 且带可读原因（不能 500）
  ['POST', '/plugin-console/compat-exempt', {}, 400, ['details', 'error', 'ok']],
  // link 面板的写动作（0.5.87）：只对**本 profile 的 link:/file: 依赖**生效 ——
  // 拿一个清单里没有的包名 ⇒ 必须是 400「不是 link:/file: 依赖」（绝不对任意包名动手）。
  ['POST', '/plugin-console/link-repair', { packageName: 'not-a-link-dep' }, 400, ['error', 'ok']],
  // 取消钉住的第一段是**只读计划**：同一条判据 ⇒ 400 + 明细（spec=null 说明没读到任何来源）
  ['POST', '/plugin-console/unpin-dev-dir', { packageName: 'not-a-link-dep' }, 400, ['details', 'error', 'ok']],
  // 2026-09-23：面板改成「可选版本列表」→ 契约新增 alpha / tagDefault / versions 三个字段
  ['POST', '/plugin-console/framework-check', {}, 200, ['alpha', 'checkedAt', 'current', 'latest', 'next', 'ok', 'registryError', 'tagDefault', 'target', 'versions']],
  ['POST', '/plugin-console/ai-empower/list', {}, 200, ['ok', 'tasks']],
  ['POST', '/plugin-console/ai-empower/status', {}, 404, ['error', 'ok']],
  ['POST', '/plugin-console/install-status', {}, 404, ['error', 'ok']],
  ['POST', '/plugin-console/repo-list', {}, 200, ['dir', 'ok', 'repos']],
  ['POST', '/plugin-console/components', {}, 200, ['components', 'ok']],
  // 依赖锁体检（2026-09-27 加法）：夹具 profile 没有 package.json / pnpm-lock.yaml，
  // 因此这条**不打 registry**（清单里没有依赖要探测），响应是确定性的。字段逐字段钉死。
  // sourceLinked（0.5.21 改错配套）：来源型依赖（link:/file:/URL/git）不进探测、单列出来。
  ['POST', '/plugin-console/lockfile-check', {}, 200, ['checkedAt', 'hint', 'lockfile', 'manifestDeps', 'ok', 'outdated', 'packages404', 'problems', 'profileDir', 'registry', 'repair', 'sourceLinked', 'supplyChainAge']],
  // 2026-09-27 加法：结构化建议动作 —— 传 `command` 这类任意命令字符串**必须 400**（且不执行任何东西）。
  // github-login 只测"形状不合法"这条不触网的路径：合法 token 会真的打 GitHub，测试不能依赖网络
  ['POST', '/plugin-console/github-login', { token: '' }, 400, ['error', 'ok']],
  // github-open-login 不能进这张表：它的响应随环境分两种形状（成功 {ok,started,status} / 不可用
  // {ok,started,reason}），逐字段钉死必然误报；更要紧的是**它会真的去 fetch 本机 web 端口**，
  // 而某个 profile 装了 dsh-github-login 且 exe 就在该插件自己的 dist/ 下，
  // 默认端口 3080 又正是本机在跑的宿主 —— 真调一次会弹出登录窗口，测试不该有可见副作用。
  // 所以它改用下面的「②c 弱断言」：把端口临时指到没人监听的空端口，走真实的降级分支。
  // 0.5.30 加法（2026-09-28）：两条**只读体检**接口，靠 GET 调用（诊断/子代理直接 curl）。
  // 夹具 profile 里补丁只有一行注释、且没有 .agent-presets 目录 → 两条都走「零行 / 无需体检」的确定分支。
  // ⚠ 这两行同时是**方法契约的回归断言**：路由若被登记到 405 守卫之后（真机曾经的实现），
  //   这里拿到的会是 405「不支持的方法」而不是 200 —— 契约断言与下面的 ②a-1 判据互为双保险。
  ['GET', '/plugin-console/preset-audit', undefined, 200, ['blockers', 'error', 'missing', 'ok', 'orphan', 'patchPath', 'presetCount', 'presetsRoot', 'stale', 'targetMissing']],
  ['GET', '/plugin-console/patch-audit', undefined, 200, ['bases', 'blockerCount', 'blockers', 'ok', 'patchPath', 'rows', 'warningCount', 'warnings']],
  // issue #22 ① 加法：批量检测的**入参校验**分支（不传 packageNames ⇒ 400，零网络；测试不该依赖 registry）
  // 响应字段固定为这四项：ok / error / code(可选) —— 这里只钉"是 400 且带可读原因"，不钉多余字段。
  ['POST', '/plugin-console/check-updates', {}, 400, ['error', 'ok']],
  // issue #22 ②③ 加法：注解（用户备注/徽章/分组）。夹具里没有注解文件 ⇒ 空结构、零副作用、可预期。
  // GET 只读：ok 恒 true，形状固定（坏文件时 ok:false + error，但字段一个不少）。
  ['GET', '/plugin-console/annotations', undefined, 200, ['emptyFile', 'error', 'exists', 'file', 'groups', 'ok', 'plugins', 'repaired', 'stats', 'updatedAt', 'version']],
  // POST 写：**domain 层校验失败**（note 不是字符串）⇒ 400，但**仍回整份状态**（面板据此重绘，不必再拉一次）。
  // 注：不传 action 的那条走的是"缺参数"提前返回（只有 ok/error），不在这张表里钉。
  ['POST', '/plugin-console/annotations', { action: 'note', packageName: 'not-installed-pkg', note: 123 }, 400, ['action', 'backup', 'changed', 'deleted', 'error', 'file', 'group', 'groups', 'index', 'key', 'movedFrom', 'ok', 'plugins', 'removedFrom', 'stats']],
  // ★ 加法（用户 2026-11-04 第 2 项）：[自更新] 的写入口。**不认识的 action ⇒ 400 + 可读原因**
  //   （绝不 200 假装做过什么）；顺便钉住"入参校验先于任何副作用"这条契约。
  ['POST', '/plugin-console/self-auto-update', { action: 'not-an-action' }, 400, ['error', 'ok']],
  ['GET', '/plugin-console/tool-governance/state', undefined, 200, ['ok', 'enabled', 'status', 'error', 'lastError', 'conflicts', 'conflictCount', 'config', 'catalogCount', 'compositeCount', 'compositeConflicts', 'capabilityGroupCount', 'capabilityGroups', 'rollout', 'hostPermission', 'hostApproval', 'hostSandbox', 'hostPreset', 'semanticBridge', 'effectivePlanningMode', 'selectedSessionId', 'mode', 'compatCount', 'fullCount', 'capEnforced', 'compositeSuggestions', 'groupProposals', 'proposalUsage', 'schemaUsage', 'todos', 'sharedPool', 'sharedPoolMax', 'sharedPoolTotal', 'sharedCandidates', 'descriptionOverridesCodeModeUnsupported', 'warnings', 'summary', 'agents']],
  ['GET', '/plugin-console/tool-governance/state?sessionId=missing', undefined, 200, ['ok', 'enabled', 'status', 'error', 'lastError', 'conflicts', 'conflictCount', 'config', 'catalogCount', 'compositeCount', 'compositeConflicts', 'capabilityGroupCount', 'capabilityGroups', 'rollout', 'hostPermission', 'hostApproval', 'hostSandbox', 'hostPreset', 'semanticBridge', 'effectivePlanningMode', 'selectedSessionId', 'mode', 'compatCount', 'fullCount', 'capEnforced', 'compositeSuggestions', 'groupProposals', 'proposalUsage', 'schemaUsage', 'todos', 'sharedPool', 'sharedPoolMax', 'sharedPoolTotal', 'sharedCandidates', 'descriptionOverridesCodeModeUnsupported', 'warnings', 'summary', 'agents']],
  ['POST', '/plugin-console/tool-governance/todos', {}, 400, ['error', 'ok']],
  ['POST', '/plugin-console/tool-governance/session-mode', {}, 400, ['error', 'ok']],
  ['POST', '/plugin-console/tool-governance/config', { maxActiveTools: 8 }, 200, ['ok', 'enabled', 'status', 'error', 'lastError', 'conflicts', 'conflictCount', 'config', 'catalogCount', 'compositeCount', 'compositeConflicts', 'capabilityGroupCount', 'capabilityGroups', 'rollout', 'hostPermission', 'hostApproval', 'hostSandbox', 'hostPreset', 'semanticBridge', 'effectivePlanningMode', 'selectedSessionId', 'mode', 'compatCount', 'fullCount', 'capEnforced', 'compositeSuggestions', 'groupProposals', 'proposalUsage', 'schemaUsage', 'todos', 'sharedPool', 'sharedPoolMax', 'sharedPoolTotal', 'sharedCandidates', 'descriptionOverridesCodeModeUnsupported', 'warnings', 'summary', 'agents']],
  ['POST', '/plugin-console/tool-governance/plan', { taskText: '生成网页调研报告' }, 200, ['ok', 'plan']],
  ['GET', '/plugin-console/tool-governance/schema-report', undefined, 200, ['ok', 'status', 'items', 'summary']],
  ['POST', '/plugin-console/tool-governance/schema-preview', { descriptions: {} }, 200, ['ok', 'items', 'unknown']],
  ['GET', '/plugin-console/tool-governance/suggestions', undefined, 200, ['ok', 'status', 'items']],
  ['POST', '/plugin-console/tool-governance/group-import', { group: { id: 'probe', members: ['definitely_missing_tool'] } }, 200, ['ok', 'group', 'missing']],
  ['POST', '/plugin-console/tool-governance/group-adopt', { proposalId: 'not-a-proposal' }, 404, ['ok', 'error']],
  ['POST', '/plugin-console/tool-governance/group-rename', { id: 'nope', label: 'x' }, 400, ['ok', 'error']],
  ['POST', '/plugin-console/tool-governance/group-delete', { id: 'nope' }, 400, ['ok', 'error']],
  ['POST', '/plugin-console/framework-core-plan', {}, 200, ['ok', 'rows', 'writable', 'note', 'frameworkRoot', 'frameworkPackages']],
  ['GET', '/plugin-console/tool-governance/evaluation', undefined, 200, ['ok', 'evaluation']],
  ['POST', '/plugin-console/tool-governance/evaluation', {}, 200, ['ok', 'evaluation']],
]
for (const [method, path, body, wantStatus, wantKeys] of SCHEMAS) {
  const r = await call(method, path, body)
  const keys = r.json === null ? [] : Object.keys(r.json).sort()
  const same = r.status === wantStatus && JSON.stringify(keys) === JSON.stringify([...wantKeys].sort())
  check(`响应契约 ${method} ${path.replace('/plugin-console', '')}`, same, `status=${r.status} keys=${keys.join(',')}`)
}

// ── ②a-1 方法契约：路由**声明的方法**必须真的"走得到"（2026-09-28 真机 405 事故的固化）──────
// 真机现场（0.5.29 活体实例）：`GET /plugin-console/preset-audit` 与 `.../patch-audit` 恒 405
// 「不支持的方法」，而 `POST` 同路径恒 404「未知接口」—— 两句都是 handle() 自己发出的话，
// 说明**查表根本没参与**：405 来自守卫
//     if (method !== 'POST' && !(method === 'GET' && GET_COMPAT.has(pathname))) → 405
// 它跑在 `ROUTES` 查表**之前**，而两条新接口被登记进了守卫之后那张表 → GET 永远到不了 handler。
// 判据比"路由清单里有没有这条"更严：**任何声明 GET 的路由都必须住在守卫之前（ROUTES_EARLY），
// 或进 GET_COMPAT 白名单**；否则它声明的那个方法根本走不到（只有 POST 能过守卫）。
{
  const routerSrc = readFileSync(join(ROOT, '..', 'lib', 'server', 'routes', 'index.js'), 'utf8')
  const earlySrc = routerSrc.slice(routerSrc.indexOf('const ROUTES_EARLY'), routerSrc.indexOf('function routeDeps'))
  const lateSrc = routerSrc.slice(routerSrc.indexOf('const ROUTES = ['))
  const declsOf = (block) => [...block.matchAll(/\{\s*methods:\s*\[([^\]]+)\],\s*path:\s*`\$\{ROUTE_PREFIX\}([^`]*)`/gu)]
    .map((m) => ({ methods: m[1].split(',').map((s) => s.trim().replace(/['"]/gu, '')).filter(Boolean), path: m[2] }))
  const early = declsOf(earlySrc)
  const late = declsOf(lateSrc)
  const compat = new Set([...((routerSrc.match(/const GET_COMPAT = new Set\(\[([^\]]*)\]/u) ?? [])[1] ?? '')
    .matchAll(/`\$\{ROUTE_PREFIX\}([^`]*)`/gu)].map((m) => m[1]))

  const unreachable = late.filter((d) => d.methods.includes('GET') && !compat.has(d.path))
  check('★ 方法契约：声明 GET 的路由不许登记在 405 守卫之后的表里（preset-audit/patch-audit 恒 405 的根因）',
    unreachable.length === 0,
    unreachable.length === 0
      ? `守卫前的表 ${early.length} 条 / 守卫后的表 ${late.length} 条，声明的方法都可达`
      : `GET 会被 405 拦死，永远到不了 handler：${unreachable.map((d) => d.path).join(', ')}`)

  // 反向（客户端↔服务端对齐）：client.js 的 call(path, body) —— **无 body → fetch(path, {}) = GET；
  // 有 body → POST**。每个调用点用的方法都必须被路由声明，且真的能过守卫。
  // （这正是不该只靠"路由清单"的原因：清单只查路径存在，不查"那个方法走得到"。）
  const earlyPaths = new Set(early.map((d) => d.path))
  const all = [...early, ...late]
  const clientSrc = readFileSync(join(ROOT, '..', 'lib', 'client.js'), 'utf8')
  const used = new Map()
  for (const m of clientSrc.matchAll(/call\(\s*["'`]\/plugin-console\/([\w\-/]*)["'`](\s*[,)])/gu)) {
    const path = '/' + m[1]
    const method = m[2].trim() === ')' ? 'GET' : 'POST'
    if (!used.has(path)) used.set(path, new Set())
    used.get(path).add(method)
  }
  const bad = []
  for (const [path, methods] of used) {
    for (const method of methods) {
      if (!all.some((d) => d.path === path && d.methods.includes(method))) bad.push(`${method} ${path}（路由表没有声明这个方法）`)
      else if (method === 'GET' && !earlyPaths.has(path) && !compat.has(path)) bad.push(`GET ${path}（不在守卫前的表/白名单里 → 恒 405）`)
    }
  }
  check(`★ 方法契约：client.js 每个调用点的方法都被路由声明且真的走得到（${used.size} 个调用点）`,
    bad.length === 0, bad.length === 0 ? '全部对齐（无 body → GET；有 body → POST）' : bad.join('; '))

  // 方法唯一性：两条只读接口**只认 GET** —— POST 不许被当成"另一种调用方式"悄悄放行
  for (const p of ['/plugin-console/preset-audit', '/plugin-console/patch-audit']) {
    const r = await call('POST', p, {})
    check(`★ 方法唯一性：POST ${p.replace('/plugin-console', '')} 不被接受（只读接口只声明 GET）`,
      r.status !== 200, `status=${r.status}`)
  }
}

// ── ②a-2 POST 路由必须**真的收到 body**（0.5.87 改错）──────────────────────────
// 真机缺陷（2026-10-18）：`/dev-roots` 与 `/pin-dev-dir` 被登记进了 ROUTES_EARLY，而 handle() 的
//   earlyHit 分支**不传 body、也不调 readBody**（readBody 在 405 守卫之后）。于是：
//     · POST /dev-roots {action:'add',dir} 永远走 list 分支（注册根这个能力**根本用不了**）；
//     · POST /pin-dev-dir {dir} 永远返回 403「没有提供目录」（面板点「钉住」必失败）。
//   这类"接线了但死"只能靠真发一次带 body 的请求才能发现 —— 契约表与路由清单当时都是绿的。
// 判据：带 body 的 POST 必须**产出与 body 一致的结果**（正控）—— 两条都真的读了 body。
{
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const probeRoot = join(HOME, 'dev-roots-probe')
  mkdirSync(probeRoot, { recursive: true })
  const added = await call('POST', '/plugin-console/dev-roots', { action: 'add', dir: probeRoot })
  check('★ POST /dev-roots 真的吃到了 body（action=add 被识别并写进登记表）',
    added.status === 200 && Array.isArray(added.json?.roots)
    && added.json.roots.some((r) => String(r).toLowerCase().replace(/\\/gu, '/').endsWith('/dev-roots-probe')),
    `status=${added.status} roots=${JSON.stringify(added.json?.roots)?.slice(0, 200)}`)
  const listed = await call('POST', '/plugin-console/dev-roots', { action: 'list' })
  check('POST /dev-roots 的 list 分支照旧可用（回归）', listed.status === 200 && Array.isArray(listed.json?.roots))

  // pin 的**只读计划**段：目标必须在已注册的根里（默认根 = <DSH_HOME>/plugin-src）
  const pinDir = join(HOME, 'plugin-src', 'pin-probe')
  mkdirSync(pinDir, { recursive: true })
  writeFileSync(join(pinDir, 'package.json'), JSON.stringify({ name: 'pin-probe', version: '0.1.0', dsh: { bundle: {} } }), 'utf8')
  const planned = await call('POST', '/plugin-console/pin-dev-dir', { dir: pinDir })
  check('★ POST /pin-dev-dir 真的吃到了 body（拿到 dir ⇒ 200 + 只读计划；过去恒 403「没有提供目录」）',
    planned.status === 200 && planned.json?.applied === false && planned.json?.packageName === 'pin-probe',
    `status=${planned.status} body=${JSON.stringify(planned.json)?.slice(0, 200)}`)
  check('★ 计划段绝不写清单（两段式：确认才动）',
    !existsSync(join(profileDir, 'package.json')) || !String(readFileSync(join(profileDir, 'package.json'), 'utf8')).includes('pin-probe'),
    '只读计划阶段就把 pin-probe 写进了 profile 清单')
}

// ── ②a-0 依赖锁体检必须是**只读**的（2026-09-27 加法）─────────────────────────────
// 契约字段已在上面钉死；这里钉住行为边界：体检报告"lock 不在/与清单对不上"，
// 但**不创建 pnpm-lock.yaml、不碰 package.json**（写盘只允许由用户显式调 /lockfile-repair 触发）。
{
  const lockPath = join(profileDir, 'pnpm-lock.yaml')
  const manifestPath = join(profileDir, 'package.json')
  const manifestBefore = existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : null
  const r = await call('POST', '/plugin-console/lockfile-check', {})
  check('★ lockfile-check 报告 lock 缺失（夹具里确实没有 pnpm-lock.yaml）',
    r.json?.lockfile?.present === false && r.json?.outdated?.lockfileMissing === true && r.json?.ok === false,
    `lockfile=${JSON.stringify(r.json?.lockfile)} outdated=${JSON.stringify(r.json?.outdated)?.slice(0, 80)}`)
  check('★ lockfile-check 认为可以重建（无 fetch-404 / 不可达依赖时 applicable=true）',
    r.json?.repair?.applicable === true && r.json?.repair?.blockedBy?.length === 0
    && String(r.json?.repair?.command).startsWith('install --lockfile-only'),
    JSON.stringify(r.json?.repair))
  check('★ lockfile-check 是只读的：没有写出 pnpm-lock.yaml、没有改 package.json',
    !existsSync(lockPath) && (existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : null) === manifestBefore,
    `lock=${existsSync(lockPath)}`)
  check('lockfile-check 的问题清单带分类与短句 hint（面板只放短句）',
    Array.isArray(r.json?.problems) && r.json.problems.length > 0
    && r.json.problems.every((p) => typeof p.kind === 'string' && typeof p.hint === 'string' && p.hint.length > 10 && Array.isArray(p.packages)),
    JSON.stringify((r.json?.problems ?? []).map((p) => p.kind)))
}

// ── ①b 门控面板必须能看到「具体是哪些插件」（2026-09-24 用户要求）─────────────
// 用户原话：「门控面板应该可以显示是哪些，有列表数据」。此前 /state 只下发 pending 行、
// 且只有 rowId/checkNote，面板也只显示一句「当前待适配：N 行」——看得到数量，看不到是谁。
// 这一节真造一份 compat-pending.json（一条 pending + 一条 adopted），验证 /state 把它们变成可读明细。
{
  const cpDir = join(HOME, 'plugin-console')
  mkdirSync(cpDir, { recursive: true })
  writeFileSync(join(cpDir, 'compat-pending.json'), JSON.stringify({
    frameworkVersion: '0.1.5-rc.2',
    upgradeFrom: '0.1.5-rc.1',
    pending: [
      { rowId: 'include:demo', moduleName: '@fake/demo', version: '1.0.0', status: 'pending', check: 'unknown', checkNote: '启动失败隔离（safe-mode）：启动日志命中，服务曾被它拖垮', source: 'boot-quarantine', forcedAt: 1790218032109 },
      { rowId: 'web-ui-pet', moduleName: null, version: null, status: 'pending', check: 'unknown', checkNote: '升级预扫判定不适配', source: 'upgrade-prescan' },
      { rowId: 'web-ui-market', moduleName: '@fake/demo/market', version: '0.3.14', status: 'adopted', check: 'unknown', checkNote: '源码扫描无已删除 API 引用', adoptedAt: 1789996822423 },
    ],
  }, null, 2), 'utf8')

  const st = await call('GET', '/plugin-console/state', undefined)
  const g = st.json?.gating ?? null
  check('/state 带 gating 明细块', g !== null && typeof g === 'object', `gating=${g === null ? 'null' : 'ok'}`)
  check('gating 分开统计 pending / adopted 两侧', g?.pendingCount === 2 && g?.adoptedCount === 1, `pending=${g?.pendingCount} adopted=${g?.adoptedCount}`)
  const p0 = (g?.pending ?? [])[0] ?? {}
  check('pending 行带名字（moduleName 缺失时回落到可读条目名）',
    p0.name === '@fake/demo' && (g?.pending ?? [])[1]?.name === 'web-ui-pet',
    `name0=${p0.name} name1=${(g?.pending ?? [])[1]?.name}`)
  check('pending 行带原因与来源（面板要显示"为什么被拦"）',
    typeof p0.note === 'string' && p0.note.includes('启动失败隔离') && p0.source === 'boot-quarantine', `note=${String(p0.note).slice(0, 30)} source=${p0.source}`)
  check('adopted 行也在（用户要能核对历史上动过哪些行）',
    (g?.adopted ?? [])[0]?.name === '@fake/demo/market' && (g?.adopted ?? [])[0]?.version === '0.3.14')
  const gateClient = readFileSync(join(ROOT, '..', 'lib', 'client.js'), 'utf8')
  check('门控面板渲染 gating 明细（不再只有一句数量）',
    gateClient.includes('state.data.gating') && gateClient.includes('gateRows.pending') && gateClient.includes('gateRows.adopted'))
  rmSync(join(cpDir, 'compat-pending.json'), { force: true })
}

// ── ②b /install-status 命中真实任务必须 200（防 installJobView 漏 import 复发）─────
// 事故（2026-09-19，live 实测）：routes/install.js 用了 installJobView(job) 却没有 import
// → ReferenceError → /install-status 恒 500（轮询 90 次全 500，安装进度卡刷不出来），
// 而上面的契约表只测了 jobId 为空的 404 早返回分支，命不中出错那一行 → 测试与守卫双双漏过。
{
  const { installJobs } = await import('../lib/server/state.js')
  installJobs.set('job-inventory-1', {
    id: 'job-inventory-1', repo: 'owner/demo', source: 'github', packageName: null, status: 'installing',
    stage: 'preparing', error: null, startedAt: 1, finishedAt: null, entryId: null, bundle: false, ai: false,
    aiNote: null, subpackages: null, lastError: null, update: false, kind: 'plugin',
  })
  const r = await call('POST', '/plugin-console/install-status', { jobId: 'job-inventory-1' })
  check('install-status 命中真实任务 → 200（不是 500）',
    r.status === 200 && r.json?.ok === true && r.json?.jobId === 'job-inventory-1' && r.json?.status === 'installing',
    `status=${r.status} body=${JSON.stringify(r.json)?.slice(0, 140)}`)
  const view = r.json ?? {}
  check('install-status 视图字段完整（kind/curlNote/suiteNote）',
    view.kind === 'plugin' && view.stage === 'preparing' && 'suiteNote' in view && 'curlNote' in view,
    `kind=${view.kind} stage=${view.stage} keys=${Object.keys(view).length}`)
  installJobs.delete('job-inventory-1')
  // 同一类漏 import（守卫补洞后新发现）：routes/ai.js 用了 aiJobView 却没有 import
  // → /ai-empower/status 命中真实任务时必然 500；老契约表同样只测了 jobId 为空的 404 分支。
  const { aiJobs } = await import('../lib/server/domain/ai.js')
  aiJobs.set('ai-inventory-1', { id: 'ai-inventory-1', source: 'local', status: 'running', stage: 'planning', error: null })
  const a = await call('POST', '/plugin-console/ai-empower/status', { jobId: 'ai-inventory-1' })
  check('ai-empower/status 命中真实任务 → 200（不是 500）',
    a.status === 200 && a.json?.ok === true && a.json?.jobId === 'ai-inventory-1' && a.json?.status === 'running',
    `status=${a.status} body=${JSON.stringify(a.json)?.slice(0, 140)}`)
  aiJobs.delete('ai-inventory-1')
}

// ── ②b-2 子包级进度 + AI 授权请求必须能被面板看到（2026-09-20 真装实测缺口）──────────
// 真实事故：装聚合仓库 CAPTAIN1275/dsh-ui-web（11 个子包）从点下到失败整整 19 分钟，job.stage 一直
// 停在 installing —— 面板只有一个不动的进度，用户不知道在装第几个、还剩几个；确定性通道全失败后
// 服务端挂起等授权（stage=ai-consent），前端却没有醒目提示，用户干等 10 分钟被「等待授权超时」取消。
// 这一节把「服务端必须下发什么」钉死：progress{index,total,name,done} 与
// aiConsent{pending,since,timeoutMs,lastError}，以及同意/取消两条决策路径真的送达等待中的任务。
{
  const { installJobView, AI_CONSENT_TIMEOUT_MS } = await import('../lib/server/domain/install.js')
  const { installJobs } = await import('../lib/server/state.js')

  // ① 聚合安装进行中：第 3/11 个，正在试 @captain1275/dsh-full-stats
  const running = installJobView({
    id: 'job-progress-1', repo: 'CAPTAIN1275/dsh-ui-web', packageName: null, status: 'installing', stage: 'installing',
    candidateTotal: 11, candidateIndex: 3, candidateName: '@captain1275/dsh-full-stats', candidateDone: false,
  })
  check('★ installJobView 暴露子包级 progress（第 i/n 个 + 当前候选名）',
    JSON.stringify(running.progress) === JSON.stringify({ channel: 'subpackage', phase: 'install', index: 3, total: 11, name: '@captain1275/dsh-full-stats', done: false }),
    JSON.stringify(running.progress))
  check('新增字段不破坏既有契约（jobId/kind/curlNote/suiteNote/subpackages 仍在）',
    running.jobId === 'job-progress-1' && running.kind === 'plugin' && running.curlNote === null
    && 'suiteNote' in running && 'subpackages' in running && running.status === 'installing',
    `keys=${Object.keys(running).length}`)
  // ② 还没进候选循环 → progress 为 null（不许编造"第 0/0 个"）
  check('未开始候选循环时 progress 为 null（不编造 0/0）',
    installJobView({ id: 'job-x', status: 'installing', stage: 'preparing' }).progress === null)
  // ③ 套装通道：clone / 装配两阶段共用同一个 progress 字段（channel=suite）
  const suiteView = installJobView({ id: 'job-s', status: 'installing', stage: 'detecting', suiteProgress: { phase: 'clone', index: 2, total: 4, name: 'injector', done: false } })
  check('★ 套装进度也走 progress 字段（channel=suite · clone 阶段 · 第 i/n 个子模块）',
    JSON.stringify(suiteView.progress) === JSON.stringify({ channel: 'suite', phase: 'clone', index: 2, total: 4, name: 'injector', done: false }),
    JSON.stringify(suiteView.progress))
  // ④ 装成功后必须标记完成（否则面板会一直显示"正在装第 i 个"）
  const doneView = installJobView({ id: 'job-done', status: 'done', candidateTotal: 11, candidateIndex: 5, candidateName: '@a/five', candidateDone: true })
  check('装上后 progress.done = true（index 停在真正成功的那一轮）',
    doneView.progress.done === true && doneView.progress.index === 5 && doneView.progress.total === 11,
    JSON.stringify(doneView.progress))
  // ⑤ aiConsent 形状固定（前端直接读 job.aiConsent.pending / since / timeoutMs / lastError）
  const idle = installJobView({ id: 'job-idle', status: 'installing', stage: 'installing' })
  check('aiConsent 字段形状固定（pending/since/timeoutMs/lastError 恒在）',
    JSON.stringify(Object.keys(idle.aiConsent).sort()) === JSON.stringify(['lastError', 'pending', 'since', 'timeoutMs'])
    && idle.aiConsent.pending === false && idle.aiConsent.since === null && idle.aiConsent.lastError === null,
    JSON.stringify(idle.aiConsent))
  check('未等待时 timeoutMs 仍是真实上限（10 分钟），不是 undefined',
    idle.aiConsent.timeoutMs === AI_CONSENT_TIMEOUT_MS && AI_CONSENT_TIMEOUT_MS === 600000, String(idle.aiConsent.timeoutMs))

  // ⑥ 真造一个「等授权」现场，走真路由：/install-status 必须能给出 pending + 卡在第几个子包
  const consentJobOf = (id, extra) => ({
    id, repo: 'CAPTAIN1275/dsh-ui-web', source: 'github', packageName: null, status: 'installing', stage: 'ai-consent',
    error: null, startedAt: Date.now(), finishedAt: null, entryId: null, bundle: false, ai: false, aiNote: null,
    subpackages: ['@captain1275/dsh-full-stats'], lastError: 'pnpm 通道：EPERM', update: false, kind: 'plugin',
    candidateTotal: 11, candidateIndex: 11, candidateName: '@captain1275/dsh-last', candidateDone: false,
    ...extra,
  })
  let resolver = null
  const waited = new Promise((resolve) => { resolver = resolve })
  const since = Date.now()
  installJobs.set('job-consent-1', consentJobOf('job-consent-1', {
    aiPending: { lastError: 'pnpm 通道：EPERM', resolver }, aiPendingSince: since, aiConsentTimeoutMs: 600000, aiWait: waited,
  }))
  const status = await call('POST', '/plugin-console/install-status', { jobId: 'job-consent-1' })
  const consent = status.json?.aiConsent
  check('★ 等授权期间 /install-status 下发 aiConsent.pending === true（带 since / timeoutMs / lastError）',
    status.status === 200 && consent?.pending === true && consent?.since === since
    && consent?.timeoutMs === 600000 && consent?.lastError === 'pnpm 通道：EPERM',
    `status=${status.status} aiConsent=${JSON.stringify(consent)}`)
  check('★ 等授权期间进度仍在（面板能显示卡在第 11/11 个子包）',
    status.json?.progress?.index === 11 && status.json?.progress?.total === 11 && status.json?.progress?.name === '@captain1275/dsh-last',
    JSON.stringify(status.json?.progress))
  const approve = await call('POST', '/plugin-console/ai-consent', { jobId: 'job-consent-1', approved: true })
  const decision = await waited
  check('★ 同意 → 200 且等待中的任务收到 approved:true（随后继续走 aiRepair）',
    approve.status === 200 && approve.json?.approved === true && decision.approved === true,
    `status=${approve.status} body=${JSON.stringify(approve.json)} decision=${JSON.stringify(decision)}`)
  check('同意后任务离开等待态（aiWait/aiPending 清空，视图 pending=false）',
    installJobs.get('job-consent-1').aiWait === null && installJobs.get('job-consent-1').aiPending === null
    && installJobView(installJobs.get('job-consent-1')).aiConsent.pending === false)

  // ⑦ 取消路径：approved:false → 任务收到"不授权"，runInstallJob 据此走失败清场分支
  let resolver2 = null
  const waited2 = new Promise((resolve) => { resolver2 = resolve })
  installJobs.set('job-consent-2', consentJobOf('job-consent-2', {
    aiPending: { lastError: 'curl 通道：404', resolver: resolver2 }, aiPendingSince: Date.now(), aiConsentTimeoutMs: 600000, aiWait: waited2,
  }))
  const deny = await call('POST', '/plugin-console/ai-consent', { jobId: 'job-consent-2', approved: false })
  const decision2 = await waited2
  check('★ 取消 → 200 且任务收到 approved:false（runInstallJob 走失败清场分支）',
    deny.status === 200 && decision2.approved === false, `status=${deny.status} decision=${JSON.stringify(decision2)}`)
  // 不在等待态的任务不许被"授权"（否则一个 jobId 就能触发模型调用）
  installJobs.set('job-consent-3', consentJobOf('job-consent-3', { stage: 'installing' }))
  const bogus = await call('POST', '/plugin-console/ai-consent', { jobId: 'job-consent-3', approved: true })
  check('非等待态的任务 → 400 拒绝授权（不能凭 jobId 触发模型调用）',
    bogus.status === 400 && String(bogus.json?.error).includes('AI 授权'), `status=${bogus.status} error=${bogus.json?.error}`)

  // ⑧ 失败文案（纯函数）：超时 / 取消两条路径的措辞 + 清场汇报都必须如实
  const { aiConsentFailureText } = await import('../lib/server/domain/install-job.js')
  const timeoutText = aiConsentFailureText({ approved: false, timeout: true }, { cleaned: ['@a/one'], failed: [] })
  check('★ 超时失败文案：说清 10 分钟超时 + 清掉了什么',
    timeoutText.includes('等待授权超时（10 分钟）') && timeoutText.includes('已清理本次落盘残留：@a/one'),
    timeoutText)
  const cancelText = aiConsentFailureText({ approved: false }, { cleaned: [], failed: [{ name: '@a/two', path: 'C:/p/node_modules/@a/two', error: 'EPERM' }] })
  check('★ 取消失败文案：说清用户取消 + 没清掉的那项与路径',
    cancelText.startsWith('用户取消本地 AI 兜底') && cancelText.includes('有 1 项没能清理') && cancelText.includes('C:/p/node_modules/@a/two'),
    cancelText)
  for (const id of ['job-consent-1', 'job-consent-2', 'job-consent-3']) installJobs.delete(id)
}

// ── ②c /github-open-login：弱断言（只钉 200 与字段名，不追究完整字段集合）─────────────
// 这条路由是"唤起 dsh-github-login 的登录窗口"，成败取决于外挂插件在不在、有没有 exe、
// 平台支不支持，所以响应有两种形状：成功 {ok,started,status} / 不可用 {ok,started,reason}。
// 弱断言 = 状态码 200（**绝不允许 500**：不可用不是错误）+ ok 恒为 true + started 是布尔
//          + started:false 时必须给非空 reason（前端要把这句话念给用户）。
// 为了既跑真实链路又不弹窗：把 webServer.port 临时指到一个刚探测出的空端口 —— Host 校验与
// 目标地址同源（都用 webPort(ctx)），所以这次调用必然连接被拒（毫秒级），落进降级分支。
{
  const { createServer } = await import('node:net')
  const emptyPort = await new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const p = probe.address().port
      probe.close(() => resolve(p))
    })
  })
  const r = fakeRes()
  ctx.webServer.port = emptyPort
  try {
    const q = fakeReq('POST', '/plugin-console/github-open-login', {})
    q.headers = { host: `127.0.0.1:${emptyPort}` }
    await route.handler(q, r)
  } finally {
    delete ctx.webServer.port
  }
  const body = r.body === null ? null : JSON.parse(r.body)
  check('响应契约 POST /plugin-console/github-open-login → 200（不可用也不能 500）',
    r.status === 200, `status=${r.status} body=${String(r.body)?.slice(0, 160)}`)
  check('响应契约 github-open-login：有 ok 与 started 字段',
    body !== null && body.ok === true && typeof body.started === 'boolean', `body=${JSON.stringify(body)?.slice(0, 160)}`)
  check('响应契约 github-open-login：started:false 时 reason 是非空字符串',
    body !== null && (body.started === true || (typeof body.reason === 'string' && body.reason !== '')),
    `started=${body?.started} reason=${body?.reason}`)
}

// ── ②d /uninstall 接受 jobId：撤销「已安装但尚未生效」的安装 ─────────────────────
// 2026-09-20 真装真卸演练实测的产品缺口：装完一个 bundle 型插件后 /install 返回 entryId: null、
// /state 里新增 loader 条目 = 0（要重启才被加载），而旧 /uninstall 只按**运行中** loader 条目
// 查找 → 恒 404「没有名为 X 的插件条目」，于是刚装错的插件在重启前无法从面板卸载。
// 这里钉死三件事：① /uninstall 接受 { jobId } 这种入参形态；② /state 输出含 pendingRestart；
// ③ 撤销真的把补丁行 / bundles 清单清干净，并回报 verified（回读核实，不是"删完就报成功"）。
{
  const { installJobs } = await import('../lib/server/state.js')
  const manifestPath = join(profileDir, 'package.json')
  const readPatchText = () => readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8')
  const readBundles = () => JSON.parse(readFileSync(manifestPath, 'utf8')).dsh.profile.bundles
  const PKG = '@fake/pending-widget'
  const JOB = 'job-pending-1'
  // 夹具 = 一次「已安装但尚未生效」的 bundle 型安装留下的现场：
  //   patch 里的 insert 行（appendInsert 写的）+ bundles 清单（addBundleToManifest 写的）+ 任务记录
  writeFileSync(manifestPath, JSON.stringify({
    name: 'dsh-profile-web', private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', PKG, '@linxin666/dsh-web-all'] } },
  }, null, 2) + '\n', 'utf8')
  writeFileSync(join(profileDir, 'cordis.patch.yml'),
    `${readPatchText()}- insert:\n    - id: pending-widget\n      name: '${PKG}'\n- id: pending-widget\n  disabled: true\n`, 'utf8')
  installJobs.set(JOB, {
    id: JOB, repo: 'fake/pending-widget', source: 'github', packageName: PKG, status: 'done',
    stage: 'configuring', error: null, startedAt: 1, finishedAt: 2, entryId: null, bundle: true,
    ai: false, aiNote: null, subpackages: null, lastError: null, update: false, kind: 'plugin',
  })

  // ① /state 必须能表达「装了但还没生效」（前端据此显示徽标 + 删除按钮）
  const stateBefore = await call('GET', '/plugin-console/state')
  const pending = stateBefore.json?.pendingRestart
  const row = Array.isArray(pending) ? pending.find((j) => j.jobId === JOB) : null
  check('★ /state 输出 pendingRestart（已安装·重启后生效）',
    Array.isArray(pending) && row !== null && row.packageName === PKG && row.bundle === true,
    `pendingRestart=${JSON.stringify(pending)}`)
  check('pendingRestart 行字段固定（jobId/repo/packageName/bundle/finishedAt）',
    row !== null && JSON.stringify(Object.keys(row).sort()) === JSON.stringify(['at', 'bundle', 'finishedAt', 'jobId', 'packageName', 'persisted', 'repo']),
    row === null ? '（没有该任务）' : Object.keys(row).join(','))

  // ② /uninstall 接受 { jobId }（旧代码在这里返回 400「entryId 无效」）
  const undo = await call('POST', '/plugin-console/uninstall', { jobId: JOB })
  check('★ /uninstall 接受 { jobId } 入参形态（不再要求 entryId）',
    undo.status === 200 && undo.json?.ok === true && undo.json?.removed === 'pending-install',
    `status=${undo.status} body=${JSON.stringify(undo.json)?.slice(0, 200)}`)
  check('撤销响应：packageName / restart:false / verified 三项齐全',
    undo.json?.packageName === PKG && undo.json?.restart === false
    && undo.json?.verified?.patchClean === true && undo.json?.verified?.bundlesClean === true && undo.json?.verified?.packageGone === true
    && undo.json?.warn === null && undo.json?.uninstallError === null,
    `verified=${JSON.stringify(undo.json?.verified)} warn=${undo.json?.warn} uninstallError=${undo.json?.uninstallError}`)
  check('撤销后补丁里不再出现该包（insert 行与 disabled 覆盖块都清掉）',
    !readPatchText().includes(PKG) && !/- id: pending-widget/u.test(readPatchText()), JSON.stringify(readPatchText()))
  check('撤销后 bundles 只少这一项（保留顺序与其余项）',
    JSON.stringify(readBundles()) === JSON.stringify(['@deepseek-ai/dsh-base', '@linxin666/dsh-web-all']), JSON.stringify(readBundles()))
  check('撤销的行 id 如实回报（rowIds）',
    Array.isArray(undo.json?.rowIds) && undo.json.rowIds.includes('pending-widget'), JSON.stringify(undo.json?.rowIds))

  // ③ 撤销过的任务不再出现在 pendingRestart 里（否则前端会一直显示一个删不掉的幽灵行）
  const stateAfter = await call('GET', '/plugin-console/state')
  check('撤销后 /state 的 pendingRestart 不再含该任务',
    Array.isArray(stateAfter.json?.pendingRestart) && !stateAfter.json.pendingRestart.some((j) => j.jobId === JOB),
    JSON.stringify(stateAfter.json?.pendingRestart))

  // ④ 入参校验与安全护栏（与 entry 分支同规格：@deepseek-ai/* · 受保护模块 · 控制台自身）
  const bad = async (label, body, wantStatus, wantWord) => {
    const r = await call('POST', '/plugin-console/uninstall', body)
    check(label, r.status === wantStatus && String(r.json?.error ?? '').includes(wantWord),
      `status=${r.status} error=${r.json?.error}`)
  }
  await bad('无 entryId 也无 jobId → 400', {}, 400, 'entryId 无效')
  await bad('jobId 不存在 → 404（说明任务不存在，不是 entryId 无效）', { jobId: 'job-nope' }, 404, '没有这个安装任务')
  await bad('entryId 找不到 + jobId 不存在 → 404 也是"没有这个安装任务"',
    { entryId: 'include:nope', jobId: 'job-nope' }, 404, '没有这个安装任务')
  installJobs.set('job-installing-1', { id: 'job-installing-1', repo: 'a/b', packageName: '@fake/installing', status: 'installing', stage: 'installing', entryId: null, bundle: false })
  await bad('任务未完成（installing）→ 400 如实说明还在进行中', { jobId: 'job-installing-1' }, 400, '还在进行中')
  installJobs.set('job-noname-1', { id: 'job-noname-1', repo: 'a/b', packageName: '', status: 'done', entryId: null, bundle: false })
  await bad('任务没有包名 → 400 如实说明', { jobId: 'job-noname-1' }, 400, '没有记录包名')
  installJobs.set('job-official-1', { id: 'job-official-1', repo: 'deepseek-ai/x', packageName: '@deepseek-ai/dsh-web-app', status: 'done', entryId: null, bundle: true })
  await bad('@deepseek-ai/* 官方包 → 403（与 entry 分支同护栏）', { jobId: 'job-official-1' }, 403, '框架官方包')
  installJobs.set('job-self-1', { id: 'job-self-1', repo: 'noob-stupid/x', packageName: '@noob-stupid/dsh-plugin-console', status: 'done', entryId: 'plugin-console', bundle: true })
  await bad('控制台自身 → 400 禁止自删', { jobId: 'job-self-1' }, 400, '控制台自身')
  installJobs.set('job-live-1', { id: 'job-live-1', repo: 'fake/demo', packageName: '@fake/demo', status: 'done', entryId: null, bundle: false })
  await bad('包已在运行中的 loader 里（重启已完成）→ 400 指路按条目删除', { jobId: 'job-live-1' }, 400, '已经在运行中的插件列表里')
  // entryId 优先：两者都传且 entry 存在时仍走原来的 entry 分支（demo 行不是用户安装的行 → 400 不可删除）
  await bad('同时传 entryId 与 jobId 时 entry 分支优先（行为不变）',
    { entryId: 'include:demo', jobId: 'job-live-1' }, 400, '不是用户安装的额外插件')
  for (const id of ['job-installing-1', 'job-noname-1', 'job-official-1', 'job-self-1', 'job-live-1']) installJobs.delete(id)

  // ⑤ 反向保险：普通「条目删除」成功后，同包名的 pendingRestart 记录必须一并作废 ——
  //    否则重启后从列表里删掉的插件会在面板上留一行删不掉的「已安装·重启后生效」幽灵行。
  const baseEntries = ctx.loader.entries
  ctx.loader.entries = () => [...baseEntries(), { id: 'include:ghost', options: { name: '@fake/ghost-pkg' }, disabled: false, fiber: { state: 2 } }]
  writeFileSync(join(profileDir, 'cordis.patch.yml'), `${readPatchText()}- insert:\n    - id: ghost\n      name: '@fake/ghost-pkg'\n`, 'utf8')
  installJobs.set('job-ghost-1', {
    id: 'job-ghost-1', repo: 'fake/ghost-pkg', source: 'github', packageName: '@fake/ghost-pkg', status: 'done',
    stage: 'configuring', error: null, startedAt: 1, finishedAt: 2, entryId: 'ghost', bundle: false,
    ai: false, aiNote: null, subpackages: null, lastError: null, update: false, kind: 'plugin',
  })
  const ghost = await call('POST', '/plugin-console/uninstall', { entryId: 'include:ghost' })
  check('entry 分支：删掉用户安装的行并成功卸载包（uninstallError 为空）',
    ghost.status === 200 && ghost.json?.removed === 'entry' && ghost.json?.uninstallError === null,
    `status=${ghost.status} body=${JSON.stringify(ghost.json)}`)
  ctx.loader.entries = baseEntries // 补丁行已删 → HMR 重组后 loader 里不再有这个条目
  const stateGhost = await call('GET', '/plugin-console/state')
  check('★ entry 分支删除后 pendingRestart 不作假（同包名任务一并作废，不留幽灵行）',
    Array.isArray(stateGhost.json?.pendingRestart) && !stateGhost.json.pendingRestart.some((j) => j.jobId === 'job-ghost-1'),
    JSON.stringify(stateGhost.json?.pendingRestart))
  installJobs.delete('job-ghost-1')
}

// ── ②e 撤销的"如实汇报"：删不干净必须带 warn + 路径（不许 500、不许假成功）─────────
// 本机实测过 rmSync/pnpm 在受限环境里会静默落空甚至抛错（见 infra/fsx.js removeDirVerified 注释），
// 所以 domain/revoke.js 的三个子项都回读核实。这里用注入的 pnpmRemove 桩钉死两条路径。
{
  const { revokePendingInstall } = await import('../lib/server/domain/revoke.js')
  const manifestPath = join(profileDir, 'package.json')
  const patchPath = join(profileDir, 'cordis.patch.yml')
  const STUCK = '@fake/stuck-pkg'
  const stuckDir = join(profileDir, 'node_modules', '@fake', 'stuck-pkg')
  mkdirSync(stuckDir, { recursive: true })
  writeFileSync(join(stuckDir, 'package.json'), JSON.stringify({ name: STUCK, version: '1.0.0' }), 'utf8')
  writeFileSync(manifestPath, JSON.stringify({
    name: 'dsh-profile-web', private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', STUCK] } },
  }, null, 2) + '\n', 'utf8')
  writeFileSync(patchPath, `${readFileSync(patchPath, 'utf8')}- insert:\n    - id: stuck-pkg\n      name: '${STUCK}'\n`, 'utf8')
  const job = { id: 'job-stuck-1', packageName: STUCK, entryId: 'stuck-pkg', bundle: true, status: 'done' }

  const failed = await revokePendingInstall(job, { profileDir, patchPath, pnpmRemove: async () => { throw new Error('模拟 pnpm 失败：EPERM') } })
  const warnText = String(failed.warn).replace(/\\/gu, '/') // Windows 路径分隔符归一后再断言
  check('★ 包删不掉时：ok 仍可判成功，但 verified.packageGone=false + warn 说清哪项没干净与目录路径',
    failed.verified.patchClean === true && failed.verified.bundlesClean === true && failed.verified.packageGone === false
    && warnText.includes('包目录仍在') && warnText.includes(STUCK) && warnText.includes(String(stuckDir).replace(/\\/gu, '/'))
    && String(failed.uninstallError).includes('模拟 pnpm 失败'),
    `verified=${JSON.stringify(failed.verified)} warn=${failed.warn}`)

  const okUndo = await revokePendingInstall(job, {
    profileDir, patchPath,
    pnpmRemove: async (dir, name) => rmSync(join(dir, 'node_modules', ...name.split('/')), { recursive: true, force: true }),
  })
  check('★ 包真删掉后：verified 三项为 true 且不带 warn',
    okUndo.verified.patchClean === true && okUndo.verified.bundlesClean === true && okUndo.verified.packageGone === true && okUndo.warn === null,
    `verified=${JSON.stringify(okUndo.verified)} warn=${okUndo.warn}`)
  // 反面对照：目录已不在、但 manifest 还引用它（pnpm add 会写 dependencies）→ 仍需 pnpm remove 清依赖
  let calls = 0
  writeFileSync(manifestPath, JSON.stringify({ name: 'dsh-profile-web', private: true, dependencies: { [STUCK]: '^1.0.0' } }, null, 2) + '\n', 'utf8')
  const depOnly = await revokePendingInstall({ id: 'job-dep-1', packageName: STUCK, entryId: null, bundle: false },
    { profileDir, patchPath, pnpmRemove: async () => { calls += 1 } })
  check('目录已不在但 manifest 仍引用 → 仍调 pnpm remove（否则 package.json 留下幽灵依赖）',
    calls === 1 && depOnly.verified.packageGone === true, `calls=${calls} verified=${JSON.stringify(depOnly.verified)}`)

  // bundle 型的行由**包内** cordis.patch.yml 提供，profile 补丁里没有 insert 块、只可能有
  // `- id: X` + disabled 覆盖块 —— 归属只能从包内补丁反查（bundleOwnRowIds），
  // 且必须只清自己家的行（聚合包补丁常引用别人家的包）。
  const BUNDLE = '@fake/bundle-pkg'
  const bundleDir = join(profileDir, 'node_modules', '@fake', 'bundle-pkg')
  mkdirSync(bundleDir, { recursive: true })
  writeFileSync(join(bundleDir, 'package.json'), JSON.stringify({ name: BUNDLE, version: '1.0.0' }), 'utf8')
  writeFileSync(join(bundleDir, 'cordis.patch.yml'),
    `- insert:\n    - id: whale\n      name: '${BUNDLE}'\n    - id: other\n      name: '@linxin666/dsh-web-all'\n`, 'utf8')
  writeFileSync(patchPath, `${readFileSync(patchPath, 'utf8')}- id: whale\n  disabled: true\n- id: other\n  disabled: true\n`, 'utf8')
  const bundleUndo = await revokePendingInstall(
    { id: 'job-bundle-1', packageName: BUNDLE, entryId: null, bundle: true },
    {
      profileDir, patchPath,
      pnpmRemove: async (dir, name) => rmSync(join(dir, 'node_modules', ...name.split('/')), { recursive: true, force: true }),
    },
  )
  const patchAfterBundle = readFileSync(patchPath, 'utf8')
  check('★ bundle 型：清掉自带 patch 归属行的 disabled 覆盖块，且不碰别人家的行',
    bundleUndo.verified.patchClean === true && bundleUndo.verified.packageGone === true
    && !/- id: whale/u.test(patchAfterBundle) && /- id: other\r?\n {2}disabled: true/u.test(patchAfterBundle),
    JSON.stringify(patchAfterBundle))
}

// ── ③ 安全中间件：环回 / Host / 同源写保护 / 方法门禁 ─────────────────────────
{
  const r = fakeRes()
  const q = fakeReq('GET', '/plugin-console/state')
  q.socket.remoteAddress = '10.0.0.5'
  await route.handler(q, r)
  check('非环回一律 403', r.status === 403, `status=${r.status}`)
}
{
  const r = fakeRes()
  const q = fakeReq('GET', '/plugin-console/state')
  q.headers = { host: 'evil.example' }
  await route.handler(q, r)
  check('非法 Host 一律 403', r.status === 403, `status=${r.status}`)
}
{
  const r = fakeRes()
  const q = fakeReq('POST', '/plugin-console/toggle', { entryId: 'include:demo', enabled: false })
  q.headers = { host: '127.0.0.1:3080', origin: 'https://evil.example' }
  await route.handler(q, r)
  check('跨站写请求 403（Origin）', r.status === 403, `status=${r.status}`)
}
{
  const r = fakeRes()
  const q = fakeReq('POST', '/plugin-console/toggle', { entryId: 'include:demo', enabled: false })
  q.headers = { host: '127.0.0.1:3080', 'sec-fetch-site': 'cross-site' }
  await route.handler(q, r)
  check('跨站写请求 403（Sec-Fetch-Site）', r.status === 403, `status=${r.status}`)
}
{
  const r = await call('GET', '/plugin-console/toggle')
  check('POST-only 路由用 GET 访问 → 405', r.status === 405, `status=${r.status}`)
}
{
  // GET_COMPAT 白名单当前只有 market-index（只读且无副作用），市场索引用 GET 也必须能进
  const r = await call('GET', '/plugin-console/market-index')
  check('只读白名单：GET market-index 不被 405 拦', r.status !== 405, `status=${r.status}`)
}

// ── 自更新必须写进 lockfile（2026-09-20 用户实测缺陷）─────────────────────────────
// 现象：一键更新只把文件铺进 node_modules、不写 pnpm-lock.yaml，之后任何 pnpm 操作都会把它还原成
// lock 里钉住的旧版本（用户侧看到"升级成功、重启后还是旧版"）。
// ★ 2026-11-04 改法（用户拍板「自更新彻底不走 pnpm」）：先 pnpm update / pnpm add 那两步已经删掉，
//   现在的口径是「下载 tarball → 只覆盖解包 → 回读核实 → 补 lock」；本段钉死这四条：
//   ① 自更新一次 pnpm 都不调用（注入的 runPnpm / pnpmAdd 桩是负控探针）
//   ② 覆盖落地后回读核实通过（lock 与安装版本都是新版、method=manual-overlay）
//   ③ 既有 curl 兜底通道落地后**也会**把 lock 补齐（不再只是"重启后会被还原"）
//   ④ 两条腿都没成时如实报 lockUpdated=false + 可复制的 dsh 命令
{
  const { isRegistryRange, lockVersion, selfUpdateToLatest } = await import('../lib/server/domain/selfupdate.js')
  const PKG = '@noob-stupid/dsh-plugin-console'
  const fix = join(ROOT, '.testdir', 'selfupdate-fixture')
  const nmPkg = join(fix, 'node_modules', '@noob-stupid', 'dsh-plugin-console')
  mkdirSync(nmPkg, { recursive: true })
  writeFileSync(join(fix, 'package.json'), JSON.stringify({ dependencies: { [PKG]: '^0.3.47' } }, null, 2), 'utf8')
  writeFileSync(join(nmPkg, 'package.json'), JSON.stringify({ name: PKG, version: '0.3.47' }), 'utf8')
  const lockText = (v) => [
    "lockfileVersion: '9.0'",
    '',
    'importers:',
    '',
    '  .:',
    '    dependencies:',
    `      '${PKG}':`,
    '        specifier: ^0.3.47',
    `        version: ${v}`,
    "      '@noob-stupid/dsh-plugin-console-extra':",
    '        specifier: ^9.9.9',
    '        version: 9.9.9',
    '',
    'packages:',
    '',
    `  ${PKG}@${v}:`,
    '    resolution: {integrity: sha512-x}',
    '',
    '  @noob-stupid/dsh-plugin-console-extra@9.9.9:',
    '    resolution: {integrity: sha512-y}',
    '',
  ].join('\n')
  writeFileSync(join(fix, 'pnpm-lock.yaml'), lockText('0.3.47'), 'utf8')

  check('★ spec 判定：registry 范围才允许 pnpm update（git/file 来源不算）',
    isRegistryRange('^0.3.47') && isRegistryRange('~1.2.3') && isRegistryRange('0.3.47') && isRegistryRange('>=1')
    && !isRegistryRange('git+https://github.com/Noob-stupid/dsh-plugin-hub.git') && !isRegistryRange('file:../x') && !isRegistryRange(null))
  check('★ lock 版本解析：从 importers 段读到被钉住的版本，且不被同前缀包误导',
    lockVersion(fix, PKG) === '0.3.47', String(lockVersion(fix, PKG)))

  const bump = (v) => {
    writeFileSync(join(fix, 'pnpm-lock.yaml'), lockText(v), 'utf8')
    writeFileSync(join(nmPkg, 'package.json'), JSON.stringify({ name: PKG, version: v }), 'utf8')
  }
  // 覆盖那条腿的桩：元数据（带 integrity）+ 下载（真写一个非空文件）+ 解包（直接造 package/，不依赖系统 tar）
  const overlayDeps = (version) => ({
    env: {},
    tmpDir: () => { const dir = join(ROOT, '.testdir', 'selfupdate-work'); mkdirSync(dir, { recursive: true }); return dir },
    fetchJson: async () => ({ 'dist-tags': { latest: version }, versions: { [version]: { dist: { tarball: 'https://registry.example/pkg.tgz', integrity: 'sha512-new==' } } } }),
    download: async (u, dest) => { writeFileSync(dest, 'tgz'); return undefined },
    extract: async (tgz, dir) => {
      const pkgDir = join(dir, 'package')
      mkdirSync(join(pkgDir, 'lib'), { recursive: true })
      writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: PKG, version, main: './lib/index.js' }), 'utf8')
      writeFileSync(join(pkgDir, 'lib', 'index.js'), 'export const ok = 2\n', 'utf8')
    },
  })
  // 负控探针：自更新若又跑起 pnpm，这两条会抛（用例立刻红）
  const noPnpm = () => { throw new Error('自更新不该再调用 pnpm') }
  const okResult = await selfUpdateToLatest({
    profileDir: fix, latest: '0.3.55', registries: ['https://registry.example'],
    curlManualInstall: async () => { throw new Error('覆盖成功时不该走到 curl 兜底') },
    runPnpm: noPnpm, pnpmAdd: noPnpm,
    copyDeps: overlayDeps('0.3.55'),
  })
  check('★ 覆盖解包落地后回读核实通过（lock 与安装版本都是新版、method=manual-overlay）',
    okResult.method === 'manual-overlay' && okResult.lockUpdated === true && okResult.lockVersion === '0.3.55' && okResult.lockNote === null,
    JSON.stringify(okResult))
  check('★ 自更新一次 pnpm 都没调用（负控探针没被触发；两个 pnpm 桩只会抛）',
    okResult.ok === true && okResult.tarball?.ok === true && okResult.copy?.channel === 'overlay', JSON.stringify({ ok: okResult.ok, copy: okResult.copy?.channel }))

  // 既有 curl 兜底通道：覆盖拿不到 tarball 时接管 —— 它同样不走 pnpm，而且落地后**也**会把 lock 补齐
  writeFileSync(join(fix, 'pnpm-lock.yaml'), lockText('0.3.47'), 'utf8')
  writeFileSync(join(nmPkg, 'package.json'), JSON.stringify({ name: PKG, version: '0.3.47' }), 'utf8')
  const fallbackOk = await selfUpdateToLatest({
    profileDir: fix, latest: '0.3.55', registries: ['https://registry.example'],
    curlManualInstall: async () => { bump('0.3.55'); return { version: '0.3.55' } },
    runPnpm: noPnpm, pnpmAdd: noPnpm,
    copyDeps: { env: {} }, // 没网：元数据拿不到 ⇒ 覆盖没得可用 ⇒ 走既有 curl 通道
  })
  check('★ 既有 curl 兜底通道落地后也把 lock 补齐（lockUpdated=true、method=manual-copy、不再只是"会被还原"）',
    String(fallbackOk.method).includes('manual-copy') && fallbackOk.lockUpdated === true && fallbackOk.lockVersion === '0.3.55',
    JSON.stringify({ method: fallbackOk.method, lockUpdated: fallbackOk.lockUpdated, lockVersion: fallbackOk.lockVersion, lockNote: fallbackOk.lockNote }))

  // 两条腿都没成 ⇒ 如实报（lock 仍是旧版），并给出可复制的 dsh 命令
  writeFileSync(join(fix, 'pnpm-lock.yaml'), lockText('0.3.47'), 'utf8')
  writeFileSync(join(nmPkg, 'package.json'), JSON.stringify({ name: PKG, version: '0.3.47' }), 'utf8')
  const fallback = await selfUpdateToLatest({
    profileDir: fix, latest: '0.3.55', registries: ['https://registry.example'],
    curlManualInstall: async () => { throw new Error('模拟 curl 通道也失败') },
    runPnpm: noPnpm, pnpmAdd: noPnpm,
    copyDeps: { env: {} },
  })
  check('★ 覆盖与兜底都没成时如实报 lockUpdated=false + 说明会被 pnpm 还原',
    fallback.lockUpdated === false && fallback.installedVersion === '0.3.47'
    && typeof fallback.lockNote === 'string' && fallback.lockNote.includes('未写入 pnpm-lock.yaml') && fallback.lockNote.includes('0.3.47'),
    String(fallback.lockNote))
  check('兜底响应给出可复制的 dsh 命令', fallback.command.includes('dsh plugin --profile') && fallback.command.includes(`${PKG}@0.3.55`), fallback.command)
}

// ── 多包 lock 对账（2026-09-21：非 pnpm 通道装的包 + 套装装配 + 聚合子包都要写进 lock）──────────
{
  const { reconcileLockfile } = await import('../lib/server/domain/selfupdate.js')
  const fix = join(ROOT, '.testdir', 'reconcile-multi-fixture')
  const pkgs = ['@drill/pkg-a', '@drill/pkg-b']
  for (const p of pkgs) mkdirSync(join(fix, 'node_modules', ...p.split('/')), { recursive: true })
  const writeLock = (map) => writeFileSync(join(fix, 'pnpm-lock.yaml'), ['lockfileVersion: \'9.0\'', '', 'importers:', '', '  .:', '    dependencies:',
    ...pkgs.map((p) => `      '${p}':\n        specifier: ^1.0.0\n        version: ${map[p] ?? '1.0.0'}`), '', 'packages:', '',
    ...pkgs.map((p) => `  ${p}@${map[p] ?? '1.0.0'}:\n    resolution: {integrity: sha512-x}`), ''].join('\n'), 'utf8')
  const setVer = (p, v) => writeFileSync(join(fix, 'node_modules', ...p.split('/'), 'package.json'), JSON.stringify({ name: p, version: v }), 'utf8')

  // 场景一：两个包都漂移（装了 2.0.0 / lock 记 1.0.0）→ 一次 pnpm add 带两个 spec 对齐
  // （fetchJson 桩：这两个包在 registry 上"可解析到 2.0.0"，即正常 registry 来源包）
  const resolvableAt2 = async () => ({ versions: { '2.0.0': {} }, 'dist-tags': { latest: '2.0.0' } })
  writeLock({})
  setVer(pkgs[0], '2.0.0')
  setVer(pkgs[1], '2.0.0')
  let calls = []
  const r1 = await reconcileLockfile({
    profileDir: fix,
    packages: pkgs.map((name) => ({ name })),
    registries: ['https://registry.example'],
    fetchJson: resolvableAt2,
    pnpmAdd: async (dir, spec) => { calls.push(spec); writeLock({ [pkgs[0]]: '2.0.0', [pkgs[1]]: '2.0.0' }) },
  })
  check('★ 多包对账：一次 pnpm add 传数组 spec（不是逐包串行）',
    calls.length === 1 && Array.isArray(calls[0]) && calls[0].length === 2 && calls[0][0] === '@drill/pkg-a@2.0.0', JSON.stringify(calls))
  check('★ 多包对账：对齐后 lockUpdated=true 且逐包 aligned=true',
    r1.lockUpdated === true && r1.lockNote === null && r1.packages.every((p) => p.aligned === true), JSON.stringify(r1.packages))

  // 场景二：一个包始终对不上 → lockNote 逐包列出 + 可复制命令
  writeLock({ [pkgs[0]]: '2.0.0', [pkgs[1]]: '1.0.0' })
  setVer(pkgs[0], '2.0.0')
  setVer(pkgs[1], '2.0.0')
  const r2 = await reconcileLockfile({
    profileDir: fix,
    packages: pkgs.map((name) => ({ name })),
    registries: ['https://registry.example'],
    fetchJson: resolvableAt2,
    pnpmAdd: async () => { throw new Error('模拟 pnpm 失败') },
  })
  check('★ 对不上时如实报 lockUpdated=false 并逐包说清（含可复制命令）',
    r2.lockUpdated === false && typeof r2.lockNote === 'string' && r2.lockNote.includes('@drill/pkg-b') && r2.lockNote.includes('dsh plugin --profile'), String(r2.lockNote).slice(0, 120))
  check('对齐失败的包在 packages 里 aligned=false（不谎报）', r2.packages.some((p) => p.aligned === false), JSON.stringify(r2.packages))
}

// ── 缺陷②：依赖来源写回 —— release/URL 来源**绝不能**写成不可解析的裸版本号 ──────────────────
// 背景（用户 issue 草案「缺陷②」实测）：release 通道装的包只存在于 GitHub release，npm 上查无此包；
// 旧 reconcileLockfile 一律 `pnpm add <name>@<installed>`，pnpm 见"已装版本满足新 spec"就静默把
// package.json 改写成裸版本号（EXIT=0）→ lock 一重建就 ERR_PNPM_FETCH_404，而报错指向 npm registry。
// 修法：写回前先探 registry（不可解析 → 物化到 <DSH_HOME>/plugin-src + 写 link:），并保持其它来源不变。
{
  const { reconcileLockfile, lockVersion } = await import('../lib/server/domain/selfupdate.js')
  const fix = join(ROOT, '.testdir', 'dep-source-fixture')
  const releaseOnly = '@dsh-external/dsh-super-injector'
  const notFound = async () => { const e = new Error('Response code 404 (Not Found)'); e.statusCode = 404; throw e }
  const resolvable = (version) => async () => ({ versions: { [version]: {} }, 'dist-tags': { latest: version } })
  const putInstalled = (name, version) => {
    mkdirSync(join(fix, 'node_modules', ...name.split('/')), { recursive: true })
    writeFileSync(join(fix, 'node_modules', ...name.split('/'), 'package.json'),
      JSON.stringify({ name, version, main: 'index.js' }), 'utf8')
    writeFileSync(join(fix, 'node_modules', ...name.split('/'), 'index.js'), 'export const ok = true\n', 'utf8')
  }
  const setManifest = (deps) => writeFileSync(join(fix, 'package.json'),
    JSON.stringify({ name: 'dep-source-fix', private: true, dependencies: deps }, null, 2), 'utf8')
  const specNow = (name) => {
    try { return JSON.parse(readFileSync(join(fix, 'package.json'), 'utf8')).dependencies?.[name] ?? null } catch { return null }
  }
  const writeLockText = (text) => writeFileSync(join(fix, 'pnpm-lock.yaml'), text, 'utf8')
  const importerLock = (name, specifier, version) => [
    "lockfileVersion: '9.0'", '', 'importers:', '', '  .:', '    dependencies:',
    `      '${name}':`, `        specifier: ${specifier}`, `        version: ${version}`,
    '', 'packages:', '',
  ].join('\n')
  const capture = () => { const acc = []; return { acc, add: async (dir, spec) => { acc.push(...(Array.isArray(spec) ? spec : [spec])) } } }
  /** 忠实模拟 `pnpm add <spec>` 的副作用：把 pnpm 收到的 spec 原样写回 manifest 的 dependencies。
   *  这正是缺陷②的机制 —— 旧代码递给 pnpm 的是 `<name>@<版本>`，pnpm 就把它写成裸版本号。 */
  const captureAndApply = (name) => {
    const acc = []
    return {
      acc,
      add: async (dir, spec) => {
        const list = Array.isArray(spec) ? spec : [spec]
        acc.push(...list)
        for (const s of list) {
          const manifest = JSON.parse(readFileSync(join(fix, 'package.json'), 'utf8'))
          const deps = manifest.dependencies ?? {}
          deps[name] = s.startsWith(`${name}@`) ? s.slice(name.length + 1) : s
          writeFileSync(join(fix, 'package.json'), JSON.stringify({ ...manifest, dependencies: deps }, null, 2), 'utf8')
        }
      },
    }
  }

  // ① registry 404 + manifest 无条目（release 通道首次安装）：0.5.39 起 `reconcileLockfile` **只**负责
  //    lock —— 清单没有声明时它一个字节都不写（lock 条目不能单独存在），如实说明 + 下发给「钉住」动作；
  //    声明本身由既有声明通路负责（declareProfileDependency / persist 收口，见 test-persist-pipeline）。
  rmSync(fix, { recursive: true, force: true })
  mkdirSync(fix, { recursive: true })
  setManifest({})
  putInstalled(releaseOnly, '0.3.3')
  const c1 = captureAndApply(releaseOnly)
  const r1 = await reconcileLockfile({
    profileDir: fix, packages: [{ name: releaseOnly }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c1.add, fetchJson: notFound,
  })
  check('★ 缺陷②：非 registry 来源**一次 pnpm add 都没跑**（不再用完整安装当持久化手段）',
    c1.acc.length === 0, JSON.stringify(c1.acc))
  check('★ 缺陷②：清单没有声明时如实说明 + 下发「钉住」动作（绝不凭空写 lock 条目、也不写裸版本号）',
    typeof r1.depNote === 'string' && r1.depNote.includes('没有这个依赖的声明')
    && r1.suggestedActions[0]?.payload?.action === 'pin-dependency' && r1.lockUpdated === false,
    `${String(r1.depNote).slice(0, 110)}｜action=${r1.suggestedActions[0]?.payload?.action}`)
  check('★ 缺陷②：物化到 <DSH_HOME>/plugin-src/<包名> 且是完整包（link: 计划的目标真的存在）',
    existsSync(join(fix, 'plugin-src', ...releaseOnly.split('/'), 'package.json')), '')

  // ② registry 可解析 → 仍写版本号（不误伤正常 registry 来源包；**这条路径一个字未改**）
  // 先把现场复位成"正常的 registry 来源包"：manifest 是版本号、lock 解析到旧版本
  writeLockText(importerLock(releaseOnly, '0.3.3', '0.3.2'))
  setManifest({ [releaseOnly]: '0.3.3' })
  const c2 = capture()
  await reconcileLockfile({
    profileDir: fix, packages: [{ name: releaseOnly }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c2.add, fetchJson: resolvable('0.3.3'),
  })
  check('★ 缺陷②：registry 可解析时仍写 <name>@<版本>（正常包不受影响）',
    c2.acc.length === 1 && c2.acc[0] === `${releaseOnly}@0.3.3`, JSON.stringify(c2.acc))

  // ③ 已被旧代码污染（manifest 裸版本号 + lock 解析到 URL）→ 自愈成 link:（清单走既有写入器，
  //    lock 走定点写入；都不再经过 pnpm add）
  writeLockText(importerLock(releaseOnly, '0.3.3', 'https://example.com/pkg-0.3.3.tgz'))
  setManifest({ [releaseOnly]: '0.3.3' })
  check('★ 缺陷②：lock 里能读到 URL 形态的解析（旧实现读到 `https` 截断值）',
    lockVersion(fix, releaseOnly) === 'https://example.com/pkg-0.3.3.tgz', String(lockVersion(fix, releaseOnly)))
  const c3 = captureAndApply(releaseOnly)
  const r3 = await reconcileLockfile({
    profileDir: fix, packages: [{ name: releaseOnly }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c3.add, fetchJson: notFound,
    deps: { verifyLock: async () => ({ verified: true, via: 'stub', reason: null }) },
  })
  check('★ 缺陷②：已污染状态（裸版本号 spec + URL 解析）被自愈为 link:（pnpm add 一次都没跑）',
    c3.acc.length === 0 && String(specNow(releaseOnly)).startsWith('link:'), `${JSON.stringify(c3.acc)}/${specNow(releaseOnly)}`)
  check('★ 缺陷②：自愈后的 specifier 不是「不可解析的裸版本号」',
    !/^\d+\.\d+\.\d+/u.test(String(specNow(releaseOnly))), String(specNow(releaseOnly)))
  check('★ 缺陷②：lock 的那条 importer 也随之变成 link:（specifier 与清单逐字相同）',
    String(lockVersion(fix, releaseOnly)).startsWith('link:')
    && readFileSync(join(fix, 'pnpm-lock.yaml'), 'utf8').includes(`        specifier: ${specNow(releaseOnly)}`),
    String(lockVersion(fix, releaseOnly)))

  // ④ manifest 是 tarball URL → 归整成 link:（pnpm 10 对 direct-URL 重写 lock 会丢 integrity）
  writeLockText(importerLock(releaseOnly, 'https://example.com/pkg-0.3.3.tgz', 'https://example.com/pkg-0.3.3.tgz'))
  setManifest({ [releaseOnly]: 'https://example.com/pkg-0.3.3.tgz' })
  const c4 = captureAndApply(releaseOnly)
  await reconcileLockfile({
    profileDir: fix, packages: [{ name: releaseOnly }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c4.add, fetchJson: notFound,
    deps: { verifyLock: async () => ({ verified: true, via: 'stub', reason: null }) },
  })
  check('★ 缺陷②：tarball URL 来源被归整成 link:（不再留下 URL 死循环形态；pnpm add 未跑）',
    c4.acc.length === 0 && String(specNow(releaseOnly)).startsWith('link:'), `${JSON.stringify(c4.acc)}/${specNow(releaseOnly)}`)

  // ⑤ git 来源：**来源绝不被改写**；而 git+ 的 lock 记录不止 importer 一行（还要 packages 里的 sha/解析），
  //    本地无法确定 ⇒ 0.5.39 起一个字节都不写（也不用 pnpm add 顶替），如实报未写入 + 给「钉住」出路。
  const gitSpec = 'git+https://github.com/Noob-stupid/dsh-plugin-hub.git'
  putInstalled('dsh-git-probe', '0.0.1')
  writeLockText(importerLock('dsh-git-probe', gitSpec, 'github.com/Noob-stupid/dsh-plugin-hub/abc123'))
  setManifest({ 'dsh-git-probe': gitSpec })
  const lockBeforeGit = readFileSync(join(fix, 'pnpm-lock.yaml'), 'utf8')
  const c5 = captureAndApply('dsh-git-probe')
  const r5 = await reconcileLockfile({
    profileDir: fix, packages: [{ name: 'dsh-git-probe' }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c5.add, fetchJson: notFound,
  })
  check('★ 缺陷②：git 来源保持 git+ 规格（来源不与改写；pnpm add 未跑、lock 未被伪造）',
    c5.acc.length === 0 && String(specNow('dsh-git-probe')) === gitSpec && readFileSync(join(fix, 'pnpm-lock.yaml'), 'utf8') === lockBeforeGit,
    `${JSON.stringify(c5.acc)}/${specNow('dsh-git-probe')}`)
  check('★ 缺陷②：git 来源的 lock 无法本地确定时**如实报未写入**（不假装成功）+ 下发钉住动作',
    r5.lockUpdated === false && /未写入 lock/u.test(String(r5.depNote)) && r5.suggestedActions[0]?.payload?.action === 'pin-dependency',
    `${String(r5.depNote).slice(0, 110)}｜action=${r5.suggestedActions[0]?.payload?.action}`)
  // ⑤b dist-tag 规格（latest）：registry 来源，但必须**保留标签**，
  //     绝不能原样丢给 pnpm（`pnpm add latest` 会去装一个名叫 latest 的包）
  putInstalled('dsh-tag-probe', '1.4.0')
  writeLockText(importerLock('dsh-tag-probe', 'latest', '1.3.0'))
  setManifest({ 'dsh-tag-probe': 'latest' })
  const c5b = captureAndApply('dsh-tag-probe')
  await reconcileLockfile({
    profileDir: fix, packages: [{ name: 'dsh-tag-probe' }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c5b.add, fetchJson: resolvable('1.4.0'),
  })
  check('★ 缺陷②：dist-tag 规格保留标签（写 dsh-tag-probe@latest，不是裸 latest、也不是钉成版本号）',
    c5b.acc.length === 1 && c5b.acc[0] === 'dsh-tag-probe@latest', JSON.stringify(c5b.acc))
  const c5c = captureAndApply('dsh-tag-probe')
  setManifest({ 'dsh-tag-probe': 'latest' })
  await reconcileLockfile({
    profileDir: fix, packages: [{ name: 'dsh-tag-probe' }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c5c.add, fetchJson: notFound,
    deps: { verifyLock: async () => ({ verified: true, via: 'stub', reason: null }) },
  })
  check('★ 缺陷②：dist-tag 但 registry 查无此包 → 同样走 link:（不写 latest 也不写版本号；pnpm add 未跑）',
    c5c.acc.length === 0 && String(specNow('dsh-tag-probe')).startsWith('link:'), `${JSON.stringify(c5c.acc)}/${specNow('dsh-tag-probe')}`)

  // ⑥ lock 里已是 link 解析、且链接**真的**还在 → 视为已对齐（不白跑 pnpm add、不假报未写入 lock）
  const linkTarget = join(fix, 'plugin-src', ...releaseOnly.split('/'))
  mkdirSync(join(linkTarget, 'lib'), { recursive: true })
  writeFileSync(join(linkTarget, 'package.json'), JSON.stringify({ name: releaseOnly, version: '0.3.3', main: 'lib/index.js' }), 'utf8')
  writeFileSync(join(linkTarget, 'lib', 'index.js'), 'export const ok = true\n', 'utf8')
  const linkSpec = `link:${linkTarget.replace(/\\/gu, '/')}`
  rmSync(join(fix, 'node_modules', ...releaseOnly.split('/')), { recursive: true, force: true })
  symlinkSync(linkTarget, join(fix, 'node_modules', ...releaseOnly.split('/')), 'junction')
  // 真机几何形态：lock 里的 version 是**相对 profile 目录**的（0.5.39 起判据要求它指向同一目标）
  const relLink = relative(fix, linkTarget).split('\\').join('/')
  writeLockText(importerLock(releaseOnly, linkSpec, `link:${relLink}`))
  setManifest({ [releaseOnly]: linkSpec })
  const c6 = captureAndApply(releaseOnly)
  const r6 = await reconcileLockfile({
    profileDir: fix, packages: [{ name: releaseOnly }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c6.add, fetchJson: notFound,
  })
  check('★ 缺陷②：link 链接仍在时判为对齐（不再白跑 pnpm add、不再假报未写入 lock）',
    c6.acc.length === 0 && r6.lockUpdated === true && r6.lockNote === null && r6.method === null,
    JSON.stringify({ calls: c6.acc, lockUpdated: r6.lockUpdated, note: r6.lockNote }))
  check('★ lockVersion 能读 importers 段的 version（含 link:/URL 形态，旧实现在 specifier 行 break）',
    lockVersion(fix, releaseOnly) === `link:${relLink}`, String(lockVersion(fix, releaseOnly)))

  // ⑦ release 通道「先删再铺」把链接换成真实目录（新版）→ 必须判为漂移、重新物化 + **只补 lock 条目**，
  //    否则下一次 pnpm 操作会按 lock 重建链接，把刚更新上去的版本还原成 plugin-src 里的旧副本
  const nmPkg = join(fix, 'node_modules', ...releaseOnly.split('/'))
  rmSync(nmPkg, { recursive: true, force: true })
  mkdirSync(join(nmPkg, 'lib'), { recursive: true })
  writeFileSync(join(nmPkg, 'package.json'), JSON.stringify({ name: releaseOnly, version: '0.4.0', main: 'lib/index.js' }), 'utf8')
  writeFileSync(join(nmPkg, 'lib', 'index.js'), 'export const v = "0.4.0"\n', 'utf8')
  writeLockText(importerLock(releaseOnly, linkSpec, 'link:C:/nowhere/stale'))
  const c7 = captureAndApply(releaseOnly)
  const r7 = await reconcileLockfile({
    profileDir: fix, packages: [{ name: releaseOnly }], registries: ['https://registry.example'],
    home: fix, pnpmAdd: c7.add, fetchJson: notFound,
    deps: { verifyLock: async () => ({ verified: true, via: 'stub', reason: null }) },
  })
  check('★ 缺陷②：链接被打断（release 通道更新）→ 判为漂移，**只补那条 lock 条目**（不跑 pnpm add）',
    c7.acc.length === 0 && String(lockVersion(fix, releaseOnly)) === `link:${relLink}`,
    `calls=${JSON.stringify(c7.acc)} lock=${lockVersion(fix, releaseOnly)}`)
  check('★ 缺陷②：重放前把**新副本**刷进了 plugin-src（否则更新会被还原成旧版）',
    JSON.parse(readFileSync(join(linkTarget, 'package.json'), 'utf8')).version === '0.4.0',
    JSON.parse(readFileSync(join(linkTarget, 'package.json'), 'utf8')).version)
  check('★ 缺陷②：链接没就位时**不谎报对齐**，且如实说"链接尚未就位"（而不是"没写进 lock"）',
    r7.lockUpdated === false && /链接尚未就位/u.test(String(r7.lockNote)) && !/没写进 pnpm-lock\.yaml/u.test(String(r7.lockNote)),
    String(r7.lockNote).slice(0, 140))
  check('★ 缺陷②：重放后再次对账即判为对齐（幂等；夹具把链接恢复成真链接）', await (async () => {
    rmSync(nmPkg, { recursive: true, force: true })
    symlinkSync(linkTarget, nmPkg, 'junction')
    const c8 = captureAndApply(releaseOnly)
    const r8 = await reconcileLockfile({
      profileDir: fix, packages: [{ name: releaseOnly }], registries: ['https://registry.example'],
      home: fix, pnpmAdd: c8.add, fetchJson: notFound,
    })
    return c8.acc.length === 0 && r8.lockUpdated === true
  })(), '')
}

rmSync(HOME, { recursive: true, force: true })
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
