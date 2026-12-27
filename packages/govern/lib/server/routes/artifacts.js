import { sendError, sendJson } from '../infra/httpd.js'
import { listArtifacts, readArtifact } from '../agent/artifact-store.js'

export async function routeToolGovernanceArtifactsList(_req, res, rc) {
  const limit = rc.body?.limit
  if (limit !== undefined && (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 1 || limit > 200)) {
    sendError(res, 400, 'limit must be an integer between 1 and 200')
    return
  }
  sendJson(res, 200, { ok: true, items: listArtifacts({ limit: limit ?? 50 }) })
}

export async function routeToolGovernanceArtifactRead(_req, res, rc) {
  const id = rc.body?.id
  if (typeof id !== 'string' || id.trim() === '') { sendError(res, 400, 'id is required'); return }
  const result = readArtifact({ id: id.trim() })
  if (!result.ok) {
    const status = /Invalid artifact id/u.test(result.error) ? 400 : 200
    sendJson(res, status, result)
    return
  }
  sendJson(res, 200, result)
}
