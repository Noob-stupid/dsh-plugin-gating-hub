import { latestEvaluation, runGoldenEvaluation } from '../agent/evaluator.js'
import { applyToolGovernancePlan, getToolGovernanceSchemaReport, getToolGovernanceState, previewToolGovernancePlan, previewToolGovernanceSchemas, updateToolGovernanceConfig } from '../agent/runtime.js'
import { resolveGroupImport } from '../agent/group-import.js'
import { appendToolGovernanceAudit } from '../domain/tool-governance-store.js'
import { sendError, sendJson } from '../infra/httpd.js'

async function routeToolGovernanceStateGet(req, res) {
  // 面板传 ?sessionId= 精确取当前会话那份治理状态；不带时维持原来的全局代表。
  const sessionId = new URL(req.url ?? '/', 'http://x').searchParams.get('sessionId')
  sendJson(res, 200, getToolGovernanceState(sessionId))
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

async function saveCapabilityGroups(rc, next) {
  const result = updateToolGovernanceConfig(rc.ctx, { capabilityGroups: next })
  if (!result.ok) return { ok: false, error: result.error ?? 'cannot save capability groups' }
  return { ok: true, state: result.state }
}

async function routeToolGovernanceGroupAdopt(_req, res, rc) {
  const proposalId = typeof rc.body?.proposalId === 'string' ? rc.body.proposalId : ''
  const state = getToolGovernanceState()
  const proposal = (state.groupProposals ?? []).find((item) => item.id === proposalId)
  if (proposal === undefined) {
    sendError(res, 404, 'proposal not found')
    return
  }
  const current = Array.isArray(state.config?.capabilityGroups) ? state.config.capabilityGroups : []
  const label = typeof rc.body?.label === 'string' && rc.body.label.trim() !== '' ? rc.body.label.trim().slice(0, 60) : proposal.label
  let next = current
  if (proposal.kind === 'new' || proposal.kind === 'merge') {
    const id = 'custom:' + proposal.id.replace(/[^A-Za-z0-9_.:-]+/gu, '-').slice(0, 60)
    next = [...current.filter((group) => group.id !== id), { id, label, members: proposal.members, origin: 'proposal', adoptedAt: Date.now(), evidence: proposal.evidence }]
  } else if (proposal.kind === 'remove') {
    const target = current.find((group) => group.id === proposal.groupId)
    if (target === undefined) {
      sendError(res, 400, 'only custom groups can be edited; adopt a custom group first')
      return
    }
    const members = (target.members ?? []).filter((name) => name !== proposal.member)
    next = members.length >= 2
      ? current.map((group) => group.id === target.id ? { ...group, members } : group)
      : current.filter((group) => group.id !== target.id)
  }
  const saved = await saveCapabilityGroups(rc, next)
  if (!saved.ok) {
    sendError(res, 400, saved.error)
    return
  }
  sendJson(res, 200, { ok: true, applied: proposal.id, state: saved.state })
}

async function routeToolGovernanceGroupRename(_req, res, rc) {
  const id = typeof rc.body?.id === 'string' ? rc.body.id : ''
  const label = typeof rc.body?.label === 'string' ? rc.body.label.trim().slice(0, 60) : ''
  const state = getToolGovernanceState()
  const current = Array.isArray(state.config?.capabilityGroups) ? state.config.capabilityGroups : []
  if (id === '' || label === '' || !current.some((group) => group.id === id)) {
    sendError(res, 400, 'unknown custom group or empty label')
    return
  }
  const target = current.find((group) => group.id === id)
  const updated = { ...target, label }
  if (rc.body.members !== undefined) {
    if (JSON.stringify(rc.body.previousMembers) !== JSON.stringify(target.members)) {
      sendError(res, 409, 'group changed; refresh before editing')
      return
    }
    const members = rc.body.members
    const known = new Set([...target.members, ...getToolGovernanceSchemaReport().items.map((item) => item.name)])
    if (!Array.isArray(members) || !members.length || members.length > 50 || new Set(members).size !== members.length
      || members.some((name) => typeof name !== 'string' || !known.has(name) || !/^[A-Za-z0-9_-]{1,64}$/u.test(name))) {
      sendError(res, 400, 'select 1–50 distinct registered tools')
      return
    }
    updated.members = members
    if (JSON.stringify(members) !== JSON.stringify(target.members)) delete updated.adoptedAt
  }
  const saved = await saveCapabilityGroups(rc, current.map((group) => group.id === id ? updated : group))
  if (!saved.ok) {
    sendError(res, 400, saved.error)
    return
  }
  sendJson(res, 200, { ok: true, state: saved.state })
}

async function routeToolGovernanceGroupDelete(_req, res, rc) {
  const id = typeof rc.body?.id === 'string' ? rc.body.id.trim() : ''
  const state = getToolGovernanceState()
  const current = Array.isArray(state.config?.capabilityGroups) ? state.config.capabilityGroups : []
  const target = current.find((group) => group.id === id)
  if (id === '' || target === undefined) {
    sendError(res, 400, 'unknown custom group')
    return
  }
  if ((target.kind ?? 'custom') !== 'custom') {
    sendError(res, 400, 'only custom groups can be deleted')
    return
  }
  const saved = await saveCapabilityGroups(rc, current.filter((group) => group.id !== id))
  if (!saved.ok) {
    sendError(res, 400, saved.error)
    return
  }
  sendJson(res, 200, { ok: true, deleted: id, state: saved.state })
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
    const imported = { ...resolved.group, origin: 'import' }
    const merged = [...current.filter((group) => group.id !== resolved.group.id), imported]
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

export { routeToolGovernanceConfig, routeToolGovernanceEvaluationGet, routeToolGovernanceGroupAdopt, routeToolGovernanceGroupDelete, routeToolGovernanceGroupImport, routeToolGovernanceGroupRename, routeToolGovernanceSuggestionsGet, routeToolGovernanceEvaluationRun, routeToolGovernancePlan, routeToolGovernanceSchemaPreview, routeToolGovernanceSchemaReportGet, routeToolGovernanceStateGet }
