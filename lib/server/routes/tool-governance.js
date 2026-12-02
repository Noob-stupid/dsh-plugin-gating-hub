import { latestEvaluation, runGoldenEvaluation } from '../agent/evaluator.js'
import { applyToolGovernancePlan, getToolGovernanceSchemaReport, getToolGovernanceState, previewToolGovernancePlan, previewToolGovernanceSchemas, updateToolGovernanceConfig } from '../agent/runtime.js'
import { resolveGroupImport } from '../agent/group-import.js'
import { appendToolGovernanceAudit } from '../domain/tool-governance-store.js'
import { sendError, sendJson } from '../infra/httpd.js'

async function routeToolGovernanceStateGet(_req, res) {
  sendJson(res, 200, getToolGovernanceState())
}

async function routeToolGovernanceSchemaReportGet(_req, res) {
  sendJson(res, 200, getToolGovernanceSchemaReport())
}

async function routeToolGovernanceSchemaPreview(_req, res, rc) {
  sendJson(res, 200, previewToolGovernanceSchemas(rc.body?.descriptions))
}

async function routeToolGovernanceConfig(_req, res, rc) {
  const result = updateToolGovernanceConfig(rc.ctx, rc.body ?? {})
  if (!result.ok) {
    sendError(res, 400, result.error ?? '无法保存工具治理配置')
    return
  }
  sendJson(res, 200, result.state)
}

async function routeToolGovernancePlan(_req, res, rc) {
  const taskText = typeof rc.body?.taskText === 'string' ? rc.body.taskText.trim() : ''
  const result = rc.body?.apply === true
    ? applyToolGovernancePlan(rc.ctx, taskText)
    : { ok: true, plan: previewToolGovernancePlan(taskText) }
  sendJson(res, 200, result)
}

async function routeToolGovernanceGroupImport(_req, res, rc) {
  const report = getToolGovernanceSchemaReport()
  const known = new Set((report.items ?? []).map((item) => item.name))
  const resolved = resolveGroupImport(known, rc.body?.group)
  if (!resolved.ok) {
    sendError(res, 400, resolved.error ?? 'invalid group')
    return
  }
  if (rc.body?.apply === true && resolved.group.members.length > 0) {
    const state = getToolGovernanceState()
    const current = Array.isArray(state.config?.capabilityGroups) ? state.config.capabilityGroups : []
    const merged = [...current.filter((group) => group.id !== resolved.group.id), resolved.group]
    const result = updateToolGovernanceConfig(rc.ctx, { capabilityGroups: merged })
    if (!result.ok) {
      sendError(res, 400, result.error ?? 'cannot save capability group')
      return
    }
    sendJson(res, 200, { ok: true, group: resolved.group, missing: resolved.missing, state: result.state })
    return
  }
  sendJson(res, 200, { ok: true, group: resolved.group, missing: resolved.missing })
}

async function routeToolGovernanceSuggestionsGet(_req, res) {
  const state = getToolGovernanceState()
  sendJson(res, 200, { ok: true, status: state.status, items: state.compositeSuggestions ?? [] })
}

async function routeToolGovernanceEvaluationGet(_req, res) {
  sendJson(res, 200, { ok: true, evaluation: latestEvaluation() })
}

async function routeToolGovernanceEvaluationRun(_req, res) {
  const evaluation = runGoldenEvaluation()
  appendToolGovernanceAudit({ action: 'evaluate', tasks: evaluation.summary?.count ?? 0, recall: evaluation.summary?.recall ?? null })
  sendJson(res, 200, { ok: true, evaluation })
}

export { routeToolGovernanceConfig, routeToolGovernanceEvaluationGet, routeToolGovernanceGroupImport, routeToolGovernanceSuggestionsGet, routeToolGovernanceEvaluationRun, routeToolGovernancePlan, routeToolGovernanceSchemaPreview, routeToolGovernanceSchemaReportGet, routeToolGovernanceStateGet }
