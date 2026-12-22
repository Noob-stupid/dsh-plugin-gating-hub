/** 从加载器读取 webserver 监听端口（默认 3080）。 */
export function webPort(ports) {
  // 优先取运行时真实监听端口（自定义 --port / 系统分配端口也能正确校验 Host）
  try {
    const ws = ports.webServer
    if (ws && typeof ws.port === 'number' && ws.port > 0) return ws.port
  } catch {}
  for (const entry of ports.loader.entries()) {
    if (entry.options?.name === '@deepseek-ai/dsh-host-webserver') {
      const port = entry.options?.config?.port
      if (typeof port === 'number' && port > 0) return port
    }
  }
  return 3080
}
