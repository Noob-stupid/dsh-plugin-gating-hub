import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCoreRowPlan } from '../domain/core-rows.js'
import { sendError, sendJson } from '../infra/httpd.js'

function profileDirOf(ctx) {
  try {
    const baseUrl = typeof ctx?.baseUrl === 'string' ? ctx.baseUrl : ''
    if (baseUrl.startsWith('file:')) return dirname(fileURLToPath(baseUrl))
  } catch {}
  return null
}

function dshDirOf(ctx) {
  for (const base of [ctx?.baseUrl ?? 'file:///', join(process.cwd(), 'package.json')]) {
    try {
      const require = createRequire(base)
      return dirname(require.resolve('@deepseek-ai/dsh/package.json'))
    } catch {}
  }
  return null
}

async function routeFrameworkCorePlan(_req, res, rc) {
  const profileDir = profileDirOf(rc.ctx)
  if (profileDir === null) {
    sendJson(res, 200, { ok: true, rows: [], writable: false, frameworkRoot: null, note: '无法解析当前 profile 目录，仅返回空预览' })
    return
  }
  let patchText = ''
  try { patchText = readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8') } catch {}
  const entries = rc.deps?.listEntries?.(rc.ctx) ?? []
  const plan = buildCoreRowPlan({ dshDir: dshDirOf(rc.ctx), profileDir, patchText, entries })
  sendJson(res, 200, plan)
}

export { routeFrameworkCorePlan }
