import { latestEvaluation, runGoldenEvaluation } from '../agent/evaluator.js'
import { applyToolGovernancePlan, getToolGovernanceSchemaReport, noteGovernanceTodoWrite, setSessionGovernanceMode, getToolGovernanceState, previewToolGovernancePlan, previewToolGovernanceSchemas, reselectToolGovernance, updateToolGovernanceConfig } from '../agent/runtime.js'
import { normalizeGroupInput, resolveGroupImport } from '../agent/group-import.js'
import { buildImportManifest, buildShareGroup, collectRuntimeToolPackages, memberNamesOf } from '../agent/group-share.js'
import { listAllSchemas } from '../agent/host-tools.js'
import { listAgents } from '../agent/agent-list.js'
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

function liveGroupContext(rc) {
  const state = getToolGovernanceState()
  const known = new Set((getToolGovernanceSchemaReport().items ?? []).map((item) => item.name))
  let tools = null
  try { tools = typeof rc.ctx?.get === 'function' ? rc.ctx.get('tools') : null } catch { tools = null }
  // 装完新插件后宿主注册表已更新、治理目录可能还在防抖窗口内：两边并集作为「当前已可用」。
  try { for (const item of listAllSchemas(tools)) if (typeof item?.name === 'string') known.add(item.name) } catch {}
  return { state, known, tools }
}

async function routeToolGovernanceGroupExport(_req, res, rc) {
  const id = typeof rc.body?.id === 'string' ? rc.body.id.trim() : ''
  if (!/^[A-Za-z0-9_.:-]{1,80}$/u.test(id)) {
    sendError(res, 400, 'valid group id is required')
    return
  }
  const { state, tools } = liveGroupContext(rc)
  const configGroups = Array.isArray(state.config?.capabilityGroups) ? state.config.capabilityGroups : []
  const runtimeGroups = Array.isArray(state.capabilityGroups) ? state.capabilityGroups : []
  const configGroup = configGroups.find((group) => group.id === id)
  const runtimeGroup = runtimeGroups.find((group) => group.id === id)
  if (configGroup === undefined && runtimeGroup === undefined) {
    sendError(res, 400, 'group not found')
    return
  }
  const manifestMembers = configGroup?.importManifest?.sourceMembers
  const members = Array.isArray(manifestMembers) && manifestMembers.length > 0
    ? memberNamesOf({ members: manifestMembers })
    : (Array.isArray(configGroup?.members) && configGroup.members.length > 0 ? memberNamesOf({ members: configGroup.members }) : memberNamesOf(runtimeGroup))
  if (members.length === 0) {
    sendError(res, 400, 'group has no members to export')
    return
  }
  const label = configGroup?.label ?? runtimeGroup?.label ?? id
  const share = buildShareGroup({ id, label, members }, {
    runtimePackages: collectRuntimeToolPackages(tools, members),
    declaredPlugins: configGroup?.importManifest?.declaredPlugins,
  })
  sendJson(res, 200, { ok: true, group: share, text: JSON.stringify(share) })
}

async function routeToolGovernanceGroupImport(_req, res, rc) {
  const { known, tools } = liveGroupContext(rc)
  const normalized = normalizeGroupInput(rc.body?.group)
  const runtimePackages = normalized === null ? undefined : collectRuntimeToolPackages(tools, normalized.members)
  const resolved = resolveGroupImport(known, rc.body?.group, { runtimePackages })
  if (!resolved.ok) {
    sendError(res, 400, resolved.error ?? 'invalid group')
    return
  }
  const importManifest = buildImportManifest(normalized.members, rc.body.group.plugins)
  if (rc.body?.apply === true && resolved.group.members.length > 0) {
    const state = getToolGovernanceState()
    const current = Array.isArray(state.config?.capabilityGroups) ? state.config.capabilityGroups : []
    const imported = { ...resolved.group, origin: 'import', importManifest }
    const merged = [...current.filter((group) => group.id !== resolved.group.id), imported]
    const result = updateToolGovernanceConfig(rc.ctx, { capabilityGroups: merged })
    if (!result.ok) {
      sendError(res, 400, result.error ?? 'cannot save capability group')
      return
    }
    sendJson(res, 200, { ok: true, group: resolved.group, missing: resolved.missing, importManifest, state: result.state })
    return
  }
  sendJson(res, 200, { ok: true, group: resolved.group, missing: resolved.missing, importManifest })
}

async function routeToolGovernanceGroupRecheck(_req, res, rc) {
  const id = typeof rc.body?.id === 'string' ? rc.body.id.trim() : ''
  const { state, known, tools } = liveGroupContext(rc)
  const current = Array.isArray(state.config?.capabilityGroups) ? state.config.capabilityGroups : []
  const target = current.find((group) => group.id === id)
  if (id === '' || target === undefined) {
    sendError(res, 400, 'unknown custom group')
    return
  }
  let sourceMembers
  let declaredPlugins = target.importManifest?.declaredPlugins
  if (rc.body?.group !== undefined) {
    const override = normalizeGroupInput(rc.body.group)
    if (override === null || override.id !== target.id) {
      sendError(res, 400, 'invalid group override for recheck')
      return
    }
    sourceMembers = override.members
    if (rc.body.group.plugins !== undefined) declaredPlugins = rc.body.group.plugins
  } else {
    sourceMembers = Array.isArray(target.importManifest?.sourceMembers) && target.importManifest.sourceMembers.length > 0
      ? target.importManifest.sourceMembers
      : target.members
  }
  const previousMembers = memberNamesOf({ members: target.members })
  sourceMembers = [...new Set([...memberNamesOf({ members: sourceMembers }), ...previousMembers])].slice(0, 50)
  const resolved = resolveGroupImport(known, { id: target.id, label: target.label, members: sourceMembers, plugins: declaredPlugins }, {
    runtimePackages: collectRuntimeToolPackages(tools, sourceMembers),
  })
  const members = [...new Set([...previousMembers, ...resolved.group.members])].slice(0, 50)
  const importManifest = buildImportManifest(sourceMembers, declaredPlugins)
  const updated = { ...target, members, importManifest }
  const saved = await saveCapabilityGroups(rc, current.map((group) => group.id === id ? updated : group))
  if (!saved.ok) {
    sendError(res, 400, saved.error)
    return
  }
  sendJson(res, 200, { ok: true, group: updated, added: members.filter((name) => !previousMembers.includes(name)), missing: resolved.missing, state: saved.state })
}


// 强联动：把治理计划显式写进会话的 todo_write 清单（与官方 todos 投影同源）。

// 把某个 compat 会话就地升级为完整治理（用户显式点击）。
async function routeToolGovernanceSessionMode(_req, res, rc) {
  const sessionId = typeof rc.body?.sessionId === 'string' ? rc.body.sessionId : ''
  const mode = typeof rc.body?.mode === 'string' ? rc.body.mode : ''
  if (sessionId === '' || mode === '') {
    sendError(res, 400, 'sessionId and mode are required')
    return
  }
  const result = setSessionGovernanceMode(sessionId, mode)
  if (!result.ok) {
    sendError(res, 400, result.error)
    return
  }
  sendJson(res, 200, result)
}
async function routeToolGovernanceTodos(_req, res, rc) {
  const sessionId = typeof rc.body?.sessionId === 'string' ? rc.body.sessionId : ''
  const raw = Array.isArray(rc.body?.todos) ? rc.body.todos : null
  if (sessionId === '' || raw === null) {
    sendError(res, 400, 'sessionId and todos are required')
    return
  }
  const todos = raw.slice(0, 50).map((item) => ({
    content: String(item?.content ?? '').trim().slice(0, 200),
    status: item?.status === 'completed' || item?.status === 'in_progress' ? item.status : 'pending',
  })).filter((item) => item.content !== '')
  if (todos.length === 0) {
    sendError(res, 400, 'todos must contain at least one non-empty item')
    return
  }
  const agents = typeof rc.ctx?.get === 'function' ? rc.ctx.get('agents') : undefined
  const agent = listAgents(agents).find((item) => item?.id === sessionId)
  if (agent === undefined) {
    sendError(res, 404, 'session not found or not live')
    return
  }
  try {
    agent.session.append('todo/write', { todos })
  } catch (error) {
    sendError(res, 400, 'cannot write todo list: ' + String(error?.message ?? error))
    return
  }
  // 一次性提醒模型：清单是面板写的，不是它的 todo_write（模型看不到 todo/write 事件）。
  try { noteGovernanceTodoWrite(sessionId, todos) } catch { /* 提醒失败不影响写入结果 */ }
  appendToolGovernanceAudit({ action: 'write-todos', count: todos.length })
  sendJson(res, 200, { ok: true, count: todos.length, todos })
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

async function routeToolGovernanceReselect(_req, res, rc) {
  const sessionId = typeof rc.body?.sessionId === 'string' ? rc.body.sessionId : ''
  if (sessionId === '') { sendError(res, 400, 'sessionId required'); return }
  if (!reselectToolGovernance(sessionId)) { sendError(res, 404, 'session not found or not live'); return }
  sendJson(res, 200, getToolGovernanceState(sessionId))
}

export { routeToolGovernanceConfig, routeToolGovernanceSessionMode, routeToolGovernanceReselect, routeToolGovernanceTodos, routeToolGovernanceEvaluationGet, routeToolGovernanceGroupAdopt, routeToolGovernanceGroupDelete, routeToolGovernanceGroupExport, routeToolGovernanceGroupImport, routeToolGovernanceGroupRecheck, routeToolGovernanceGroupRename, routeToolGovernanceSuggestionsGet, routeToolGovernanceEvaluationRun, routeToolGovernancePlan, routeToolGovernanceSchemaPreview, routeToolGovernanceSchemaReportGet, routeToolGovernanceStateGet }