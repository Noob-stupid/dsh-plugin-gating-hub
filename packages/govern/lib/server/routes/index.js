import { readBody, sendError } from '../infra/httpd.js'
import {
  routeToolGovernanceStateGet,
  routeToolGovernanceSuggestionsGet,
  routeToolGovernanceEvaluationGet,
  routeToolGovernanceSchemaReportGet,
  routeToolGovernanceConfig,
  routeToolGovernanceReselect,
  routeToolGovernancePlan,
  routeToolGovernanceTodos,
  routeToolGovernanceSessionMode,
  routeToolGovernanceGroupImport,
  routeToolGovernanceGroupExport,
  routeToolGovernanceGroupRecheck,
  routeToolGovernanceGroupAdopt,
  routeToolGovernanceGroupRename,
  routeToolGovernanceGroupDelete,
  routeToolGovernanceEvaluationRun,
  routeToolGovernanceSchemaPreview,
} from './tool-governance.js'
import { routeToolGovernanceGroupNameSuggest } from './group-name-suggest.js'
import { routeToolGovernanceArtifactRead, routeToolGovernanceArtifactsList } from './artifacts.js'

// WebServer 先匹配精确路径，再取最长的整段前缀；不占用控制台其他接口。
export const ROUTE_PREFIX = '/plugin-console/tool-governance'

const ROUTES_EARLY = [
  { methods: ['GET'], path: `${ROUTE_PREFIX}/state`, handler: routeToolGovernanceStateGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/suggestions`, handler: routeToolGovernanceSuggestionsGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/evaluation`, handler: routeToolGovernanceEvaluationGet },
  { methods: ['GET'], path: `${ROUTE_PREFIX}/schema-report`, handler: routeToolGovernanceSchemaReportGet },
]

const ROUTES = [
  { methods: ['POST'], path: `${ROUTE_PREFIX}/config`, handler: routeToolGovernanceConfig },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/reselect`, handler: routeToolGovernanceReselect },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/plan`, handler: routeToolGovernancePlan },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/todos`, handler: routeToolGovernanceTodos },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/session-mode`, handler: routeToolGovernanceSessionMode },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/group-import`, handler: routeToolGovernanceGroupImport },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/group-export`, handler: routeToolGovernanceGroupExport },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/group-recheck`, handler: routeToolGovernanceGroupRecheck },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/group-adopt`, handler: routeToolGovernanceGroupAdopt },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/group-rename`, handler: routeToolGovernanceGroupRename },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/group-delete`, handler: routeToolGovernanceGroupDelete },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/evaluation`, handler: routeToolGovernanceEvaluationRun },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/schema-preview`, handler: routeToolGovernanceSchemaPreview },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/group-name-suggest`, handler: routeToolGovernanceGroupNameSuggest },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/artifacts-list`, handler: routeToolGovernanceArtifactsList },
  { methods: ['POST'], path: `${ROUTE_PREFIX}/artifact-read`, handler: routeToolGovernanceArtifactRead },
]

function normalizeRequestBody(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export async function handle(ctx, req, res, signal) {
  const url = new URL(req.url ?? '/', 'http://x')
  const pathname = url.pathname
  const method = req.method ?? 'GET'

  // 保留原分派顺序：只读接口不读取请求体，其余只接受 POST。
  const earlyHit = ROUTES_EARLY.find((r) => r.methods.includes(method) && r.path === pathname)
  if (earlyHit) return earlyHit.handler(req, res, { ctx, url, pathname, method })
  if (method !== 'POST') return sendError(res, 405, '不支持的方法')

  const body = normalizeRequestBody(await readBody(req))
  // 已进入的写请求可能跨过卸载；旧 /config 不能再次拉起治理或覆盖新配置。
  if (signal?.aborted) return sendError(res, 503, '工具治理已卸载')
  const hit = ROUTES.find((r) => r.methods.includes(method) && r.path === pathname)
  if (!hit) return sendError(res, 404, `未知接口 ${pathname}`)
  return hit.handler(req, res, { ctx, url, pathname, method, body })
}
