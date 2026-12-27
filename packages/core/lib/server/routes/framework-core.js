import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCoreRowPlan } from '../domain/core-rows.js'
import { prepareOfflineAlignment } from '../domain/core-align-prepare.js'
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

// 只读离线预检（绝不 applyAlignment、绝不 spawn）：HTTP ok 表示接口受理成功；prepare.ok 表示预检是否放行。
async function routeFrameworkCoreAlignPrepare(_req, res, rc) {
  const body = rc.body !== null && typeof rc.body === 'object' && !Array.isArray(rc.body) ? rc.body : {}
  for (const key of ['profileDir', 'frameworkDir', 'packageName']) {
    const value = body[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'string') { sendError(res, 400, key + ' 必须是字符串'); return }
    if (value.length > 500) { sendError(res, 400, key + ' 长度不能超过 500 字符'); return }
  }
  // runningProfileDir 永远取服务端当前宿主 profile，不接受 body 覆盖（防绕过“运行中 profile 拒写”门）。
  const runningProfileDir = profileDirOf(rc.ctx)
  const targetProfile = typeof body.profileDir === 'string' && body.profileDir.trim() !== '' ? body.profileDir : runningProfileDir
  const prepare = prepareOfflineAlignment({
    profileDir: targetProfile,
    frameworkDir: typeof body.frameworkDir === 'string' ? body.frameworkDir : '',
    packageName: typeof body.packageName === 'string' ? body.packageName : '',
    runningProfileDir,
  })
  sendJson(res, 200, { ok: true, prepare })
}

export { routeFrameworkCorePlan, routeFrameworkCoreAlignPrepare }
