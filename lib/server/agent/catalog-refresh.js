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

// refreshAgent 的缓存键：0.3 的 listScoped 是限制前 known，要先去掉我们自己的 deny 才是可见面。
export function visibleSchemaKey(schemas, restrictionHidden) {
  if (!Array.isArray(restrictionHidden) || restrictionHidden.length === 0) return schemaKey(schemas)
  const hidden = new Set(restrictionHidden)
  return schemaKey(schemas.filter((schema) => !hidden.has(schema.name)))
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

// 同一轮注册/卸载合并处理。真正切断跨轮回送靠快照与限制集合比较，不能只靠延时；
// 但启动期宿主可能逐条注册工具、每条都发 tools/change，跨 tick 的 queueMicrotask
// 合并不掉，于是每加一个工具就全量 rebuild catalog + O(n²) 分组（#35 的启动 CPU）。
// 固定窗口 debounce：窗口内只刷新一次，窗口结束后的新事件再开下一轮；刷新/限制
// 写入期间收到的事件排到窗口末尾，不丢失最后一次目录变化。
const DEFAULT_CATALOG_DEBOUNCE_MS = 300

export function onCatalogChange(runtime, refresh) {
  let timer = null
  let stopped = false
  const delay = Number(runtime.catalogDebounceMs)
  const wait = Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_CATALOG_DEBOUNCE_MS
  runtime.disposers.push(() => {
    stopped = true
    if (timer !== null) { clearTimeout(timer); timer = null }
  })
  const run = () => {
    timer = null
    if (stopped) return
    if (runtime.applying || runtime.refreshing) { schedule(); return }
    try { refresh(runtime, false) }
    catch (error) { runtime.lastError = String(error?.message ?? error) }
  }
  const schedule = () => {
    if (stopped || timer !== null) return
    timer = setTimeout(run, wait)
    if (typeof timer?.unref === 'function') timer.unref()
  }
  return schedule
}