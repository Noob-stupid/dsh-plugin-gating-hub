// 白屏诊断只读固定的本机首页，不跟随跳转、不保存页面或凭据。
import { get } from 'node:http'

export function detectUiFailure(port, { timeout = 3000, maxBytes = 32768 } = {}) {
  return new Promise((resolve) => {
    let done = false
    const chunks = []
    let bytes = 0
    const finish = (check) => {
      if (done) return
      done = true
      clearTimeout(timer)
      const match = check && /Failed to load plugins?\b|plugins? failed to (?:load|import)\b|插件加载失败/iu.exec(Buffer.concat(chunks).toString('utf8'))
      resolve({ port, failed: Boolean(match), snippet: match ? match[0] : null })
      req.destroy()
    }
    const req = get({ host: '127.0.0.1', port, path: '/', agent: false }, (res) => {
      res.on('error', () => finish(false))
      res.on('aborted', () => finish(false))
      res.on('data', (chunk) => {
        const piece = chunk.subarray(0, maxBytes - bytes)
        bytes += piece.length
        chunks.push(piece)
        if (bytes >= maxBytes) finish(true)
      })
      res.on('end', () => finish(true))
    })
    req.on('error', () => finish(false))
    const timer = setTimeout(() => finish(false), timeout)
  })
}

// 首次启动只记录时间。正常时低频巡检，异常时在下一周期复核，同一端口连续命中才报告。
export function createUiMonitor({ now = Date.now, interval = 600000 } = {}) {
  let due = now() + interval
  let previousPort = null
  let pending = false
  let generation = 0
  function reset() {
    generation++
    previousPort = null
    due = now() + interval
  }
  async function poll(probe, report) {
    if (pending || now() < due) return
    pending = true
    const start = generation
    try {
      const hit = await probe()
      if (generation !== start) return
      if (hit?.failed && previousPort === hit.port) {
        reset()
        report(hit)
      } else if (hit?.failed) previousPort = hit.port
      else reset()
    } catch { reset() }
    finally { pending = false }
  }
  return { reset, poll }
}
