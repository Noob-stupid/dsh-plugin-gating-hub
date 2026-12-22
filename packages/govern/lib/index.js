import { startToolGovernance } from './server/agent/runtime.js'
import { webPort } from './server/domain/runtime.js'
import { isAllowedWriteOrigin, isLoopback, sendError } from './server/infra/httpd.js'
import { ROUTE_PREFIX, handle } from './server/routes/index.js'

export const name = '@noob-stupid/dsh-plugin-tool-govern'
export const inject = ['webServer', 'loader']

// plugin-console-tool-govern 未启用时不执行 apply。包内开关仅停策略，保留用于重新开启的接口。
export function apply(ctx) {
  ctx.effect(() => startToolGovernance(ctx), 'plugin-console-tool-govern: runtime')
  ctx.effect(() => {
    const lifetime = new AbortController()
    const route = {
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: async (req, res) => {
        if (!isLoopback(req.socket?.remoteAddress ?? '')) {
          sendError(res, 403, '仅允许本机访问')
          return
        }
        const port = webPort(ctx)
        const host = typeof req.headers?.host === 'string' ? req.headers.host : ''
        if (![`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host)) {
          sendError(res, 403, 'Host 校验失败（仅允许本机访问）')
          return
        }
        // 安全护栏（issue #9）：写路由必须是本机同源请求，防止恶意网页跨站驱动敏感操作。
        const method = req.method ?? 'GET'
        if (method !== 'GET' && method !== 'HEAD' && !isAllowedWriteOrigin(req, port)) {
          sendError(res, 403, '跨站请求被拒绝（Origin/Sec-Fetch-Site 校验）')
          return
        }
        try {
          await handle(ctx, req, res, lifetime.signal)
        } catch (error) {
          sendError(res, 500, error instanceof Error ? error.message : String(error))
        }
      },
    }
    const unregister = ctx.webServer.register(route)
    return () => {
      lifetime.abort()
      return unregister()
    }
  }, 'plugin-console-tool-govern: routes')
}
