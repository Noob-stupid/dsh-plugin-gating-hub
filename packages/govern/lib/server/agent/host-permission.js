/**
 * [INPUT]: 宿主权限档位（sandbox 模式 + 审批策略）、Agent 会话事件、工具治理配置。
 * [OUTPUT]: 会话宿主档位与受祖先权限约束的子任务规划档位。
 * [POS]: 规划模式默认跟随 DSH 的三档权限；读不到档位时退回面板里的手动设置。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */

import { isChildAgent, parentSessionIdOf } from './session-modes.js'

const SANDBOX_LEVELS = {
  'read-only': 'read-only',
  'workspace-write': 'workspace',
  'danger-full-access': 'full',
}

// 面板会按 Agent 反复读状态；同一会话只在事件增长后重新折一次。
const eventCache = new WeakMap()

function lastKnob(events, type, key) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== type) continue
    const value = event.data?.[key]
    if (typeof value === 'string' && value !== '') return value
  }
  return null
}

function serviceOf(ctx, name) {
  // 可选服务只走 ctx.get：属性访问在未 inject 时会直接抛。
  if (typeof ctx?.get !== 'function') return null
  try { return ctx.get(name) ?? null } catch { return null }
}

/**
 * 读会话的完整事件日志。
 * 真实 Session 没有 events 数组，官方读取口是 snapshotEvents()（旧版本有 ownEvents()）；
 * 保留 events 数组只用于测试夹具和早期形状。
 */
function sessionEvents(session) {
  if (session === null || session === undefined) return []
  const seq = typeof session.seq === 'number' ? session.seq : null
  const cached = eventCache.get(session)
  if (cached !== undefined && seq !== null && cached.seq === seq) return cached.events
  let events = []
  try {
    if (typeof session.snapshotEvents === 'function') events = session.snapshotEvents()
    else if (typeof session.ownEvents === 'function') events = session.ownEvents()
    else if (Array.isArray(session.events)) events = session.events
  } catch { events = [] }
  if (!Array.isArray(events)) events = []
  if (seq !== null) eventCache.set(session, { seq, events })
  return events
}

/** 预设名 → 它写入的 sandbox/approval 组合；custom/auto 等解析不了的预设返回 null。 */
function presetSpecOf(ctx, preset) {
  if (typeof preset !== 'string' || preset === '') return null
  const presets = serviceOf(ctx, 'permissionPresets')
  if (presets === null || typeof presets.resolve !== 'function') return null
  try { return presets.resolve(preset) ?? null } catch { return null }
}

function sandboxOf(ctx, session, events) {
  const fromEvents = lastKnob(events, 'sandbox/mode', 'mode')
  if (fromEvents !== null) return fromEvents
  const policy = serviceOf(ctx, 'sandboxPolicy')
  // 官方解析口：带 session 时把会话覆盖与部署默认一起折出来。
  try {
    if (policy !== null && typeof policy.resolve === 'function') {
      const resolved = policy.resolve(session === null || session === undefined ? undefined : { session })
      if (typeof resolved?.mode === 'string') return resolved.mode
    }
  } catch { /* 服务未就绪时继续走后面的兜底 */ }
  try {
    if (policy !== null && session !== null && session !== undefined && typeof policy.overrideOf === 'function') {
      const override = policy.overrideOf(session)
      if (typeof override === 'string') return override
    }
  } catch { /* 同上 */ }
  const shell = serviceOf(ctx, 'shell')
  return typeof shell?.sandboxMode === 'string' ? shell.sandboxMode : null
}

function approvalOf(ctx, session, events) {
  const fromEvents = lastKnob(events, 'approval/policy', 'policy')
  if (fromEvents !== null) return fromEvents
  const approval = serviceOf(ctx, 'approval')
  try {
    if (approval !== null && session !== null && session !== undefined && typeof approval.overrideOf === 'function') {
      const override = approval.overrideOf(session)
      if (typeof override === 'string') return override
    }
  } catch { /* 同上 */ }
  const fallback = approval?.config?.policy
  return typeof fallback === 'string' ? fallback : null
}

/**
 * 读 Agent 当前所处的宿主权限档位。
 * 会话事件（用户切档后立即生效）优先，其次走 sandboxPolicy/approval 的会话解析口，
 * 最后才退到部署默认值。
 */
function hostPermissionOf(ctx, agent) {
  const session = agent?.session ?? null
  const events = sessionEvents(session)
  const preset = lastKnob(events, 'permission/preset', 'preset')
  const presetSpec = presetSpecOf(ctx, preset)
  const sandbox = sandboxOf(ctx, session, events) ?? presetSpec?.sandbox ?? null
  const approval = approvalOf(ctx, session, events) ?? presetSpec?.approval ?? null
  return { sandbox, approval, preset, level: Object.hasOwn(SANDBOX_LEVELS, sandbox) ? SANDBOX_LEVELS[sandbox] : null }
}

// Only constrain the plugin planner. Never modify the host sandbox or grant a child
// capabilities its own session does not have. Re-read live parents after a permission change.
export function planningPermissionOf(runtime, agent) {
  const own = hostPermissionOf(agent?.ctx ?? runtime?.ctx, agent)
  if (!isChildAgent(agent)) return own
  const levels = ['read-only', 'workspace', 'full']
  const seen = new Set([agent?.id])
  const limited = { ...own, preset: null, child: true }
  const unavailable = { ...limited, level: null, sandbox: null, approval: null }
  let current = agent
  while (isChildAgent(current)) {
    const id = parentSessionIdOf(current)
    if (!id || seen.has(id)) return unavailable
    seen.add(id)
    const parent = runtime?.agentStates?.get(id)
    if (!parent?.agent || parent.semanticsEnabled === false) return unavailable
    current = parent.agent
    const host = hostPermissionOf(current.ctx ?? runtime?.ctx, current)
    if (!host.level || !limited.level) return unavailable
    if (levels.indexOf(host.level) < levels.indexOf(limited.level)) {
      limited.level = host.level
      limited.sandbox = host.sandbox
    }
    if (limited.approval === 'never' && host.approval !== 'never') limited.approval = host.approval
  }
  return limited
}

/** 档位 → 自动规划执行模式；读不到档位时返回 null，由调用方退回手动设置。 */
function planningModeForHost(host) {
  if (host?.level === 'read-only') return 'auto-read'
  if (host?.level === 'workspace' || host?.level === 'full') return 'auto-safe'
  return null
}

/** 宿主已经完全放权（审批策略 never）时，插件不再自己弹审批，直接交给宿主。 */
function hostNeverAsks(host) {
  return host?.approval === 'never'
}

export { hostNeverAsks, hostPermissionOf, planningModeForHost }
