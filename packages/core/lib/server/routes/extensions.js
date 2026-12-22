import { dirname } from 'node:path'
import { extensions } from '../domain/extensions.js'
import { sendJson, sendError } from '../infra/httpd.js'
import { findPatchPath } from '../infra/paths.js'

export async function routeExtensions(req, res, { ctx, method, body }) {
  if (method === 'POST' && (!req.headers?.origin || req.headers['x-console-intent'] !== 'manage-extensions' ||
      req.headers.origin !== 'http://' + req.headers.host || req.headers['content-type']?.split(';')[0].trim() !== 'application/json')) {
    sendError(res, 403, '需要从当前控制台确认操作。')
    return
  }
  try {
    const result = await extensions(ctx.get('pluginManager'), method === 'GET' ? undefined : body, process.env, { profileDir: dirname(findPatchPath(ctx)) })
    sendJson(res, 200, result)
  } catch (error) {
    sendError(res, error.status ?? 500, error.status ? error.message : '扩展目录或插件管理服务不可用：' + (error.code ?? 'unknown'))
  }
}
