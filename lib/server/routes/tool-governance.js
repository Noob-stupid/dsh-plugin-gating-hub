import { latestEvaluation, runGoldenEvaluation } from '../agent/evaluator.js'
import { applyToolGovernancePlan, getToolGovernanceSchemaReport, getToolGovernanceState, previewToolGovernancePlan, previewToolGovernanceSchemas, updateToolGovernanceConfig } from '../agent/runtime.js'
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

export { routeToolGovernanceConfig, routeToolGovernanceEvaluationGet, routeToolGovernanceSuggestionsGet, routeToolGovernanceEvaluationRun, routeToolGovernancePlan, routeToolGovernanceSchemaPreview, routeToolGovernanceSchemaReportGet, routeToolGovernanceStateGet }
