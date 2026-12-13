import { createHash } from 'node:crypto'
import { buildCatalog } from './catalog.js'

// 宿主可能异步回送 restrict 引发的 tools/change。比较完整参数而非长度，
// 参数改名、描述变更和同名工具替换都需要重算。无法序列化时保守刷新。
export function schemaKey(schemas) {
  try {
    const view = schemas.map(({ name, description, parameters }) => [name, description, parameters])
    return createHash('sha256').update(JSON.stringify(view)).digest('hex')
  } catch { return null }
}

export function updateCatalog(runtime, force) {
  // 0.3：目录来自 unscoped getAll()，由 host-tools 适配；旧宿主仍走 schemas()。
  const schemas = typeof runtime.listAll === 'function' ? runtime.listAll() : runtime.tools.schemas()
  const key = schemaKey(schemas)
  if (!force && key !== null && key === runtime.catalogKey) return false
  runtime.catalog = buildCatalog(schemas)
  runtime.catalogKey = key
  return true
}

// 同一轮注册/卸载合并处理。真正切断跨轮回送靠快照与限制集合比较，不能只靠延时。
export function onCatalogChange(runtime, refresh) {
  let pending = false
  let stopped = false
  runtime.disposers.push(() => { stopped = true })
  return () => {
    if (pending || stopped || runtime.applying || runtime.refreshing) return
    pending = true
    queueMicrotask(() => {
      pending = false
      if (stopped) return
      try { refresh(runtime, false) }
      catch (error) { runtime.lastError = String(error?.message ?? error) }
    })
  }
}