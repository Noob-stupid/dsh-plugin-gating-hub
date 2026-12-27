import { readToolGovernanceConfig } from '../domain/tool-governance-store.js'
import { sendError, sendJson } from '../infra/httpd.js'
import { DEFAULT_DEEPSEEK_BASE_URL, GROUP_NAME_MODEL_RE, normalizeNamingTargets, readDeepSeekApiKey, suggestGroupNames } from '../agent/group-naming.js'

export async function routeToolGovernanceGroupNameSuggest(_req, res, rc) {
  const body = rc.body ?? {}
  const config = readToolGovernanceConfig().config
  if (config.modelNaming?.enabled !== true) {
    sendJson(res, 200, { ok: false, code: 'disabled', error: '模型起名未开启，请先在高级设置开启「模型起名建议」' })
    return
  }
  try { normalizeNamingTargets(body.targets) } catch (error) { sendError(res, 400, String(error?.message ?? error)); return }
  if (body.model !== undefined && body.model !== '' && (typeof body.model !== 'string' || !GROUP_NAME_MODEL_RE.test(body.model))) {
    sendError(res, 400, 'invalid model name')
    return
  }
  const model = (body.model || process.env.DEEPSEEK_MODEL || 'deepseek-flash')
  const baseUrl = process.env.DEEPSEEK_BASE_URL || DEFAULT_DEEPSEEK_BASE_URL
  const shareDescriptions = config.modelNaming.shareDescriptions === true && body.shareDescriptions === true
  const result = await suggestGroupNames({ targets: body.targets, apiKey: readDeepSeekApiKey(), baseUrl, model, shareDescriptions })
  sendJson(res, 200, result)
}
