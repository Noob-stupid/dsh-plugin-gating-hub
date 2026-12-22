// L1 · domain —— install-target.js（通道声称"装上了"之后的**唯一落地复核**；2026-12-03 加法）
//
// 真机现场（2026-12-03，profile=web，包=dsh-connect-workbuddy@5.36.1）：
//   · 并行竞速里 curl 腿先把包写进 node_modules/dsh-connect-workbuddy（.dsh-installed-at=16:08:33.505）；
//   · pnpm 腿随后在中断/清理时把它当"多余包"移到 node_modules/.ignored/dsh-connect-workbuddy（16:08:36）；
//   · 通道却已经把 installedName 报成成功，收口时正式安装位已经不存在 ⇒ dependency / lock 都补不出来。
//
// 本模块只做一件事：通道说成功之后，**以正式安装位的事实为准**复核；若正式位缺失/半成品，
// 而 .ignored 里有一份同名（必要时同版本）的新包，就把它恢复回正式位（只移动、不伪造版本）。
// 复核失败必须如实返回 ok:false，由调用方按"本通道没装成"继续后续通道 —— 绝不在错误位置上报成功。
//
// 为什么单独成模块：install.js 已贴着 600 行架构棘轮；这里的判据要同时被 install-channels 与
// install-job 复用，放独立 L1 domain 文件最稳（无 cordis ctx、无网络、全部可注入/离线测试）。
import { existsSync, readFileSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

const DEFAULT_ATTEMPTS = 8
const DEFAULT_INTERVAL_MS = 200

/** 包名拆成路径段（支持 @scope/name；绝不做路径规范化之外的猜测）。 */
function packageParts(packageName) {
  return String(packageName).split('/').filter((x) => x !== '')
}

/** 正式安装位：<profile>/node_modules/<包名>。 */
function targetDirOf(profileDir, packageName) {
  return join(String(profileDir), 'node_modules', ...packageParts(packageName))
}

/** pnpm 的"多余包隔离区"：<profile>/node_modules/.ignored/<包名>。 */
function ignoredDirOf(profileDir, packageName) {
  return join(String(profileDir), 'node_modules', '.ignored', ...packageParts(packageName))
}

/** 读某个目录里的 package.json；失败只返回结构化原因，绝不抛。 */
function readPackageAt(dir) {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (pkg === null || typeof pkg !== 'object') return { ok: false, reason: 'package.json 不是对象' }
    return {
      ok: true,
      name: typeof pkg.name === 'string' ? pkg.name : null,
      version: typeof pkg.version === 'string' && pkg.version !== '' ? pkg.version : null,
      pkg,
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

/** 读一个安装位（正式位 / .ignored 副本）的真实状态；只有包名对得上才算可用。 */
function stateOf(dir, packageName, label) {
  if (!existsSync(dir)) return { ok: false, reason: `${label}不存在` }
  const pkg = readPackageAt(dir)
  if (!pkg.ok) return { ok: false, reason: `${label}的 package.json 不可读：${pkg.reason}` }
  if (pkg.name !== packageName) {
    return { ok: false, reason: `${label}的包名是 ${pkg.name ?? '（空）'}，不是 ${packageName}` }
  }
  return { ok: true, dir, version: pkg.version }
}

function targetState(profileDir, packageName) {
  return stateOf(targetDirOf(profileDir, packageName), packageName, '正式安装位')
}

function ignoredState(profileDir, packageName) {
  return stateOf(ignoredDirOf(profileDir, packageName), packageName, 'node_modules/.ignored 副本')
}

/**
 * 把 .ignored 里的同名副本恢复到正式安装位。
 * 只在包名匹配、且（传了 expectedVersion 时）版本匹配时动作；目标半成品先清掉再 rename（同卷原子）。
 * 返回 { ok, rescued, version, from, reason }，任何失败都不抛。
 */
function rescueIgnoredToTarget(profileDir, packageName, expectedVersion = null) {
  const ignored = ignoredState(profileDir, packageName)
  if (ignored.ok !== true) return { ok: false, rescued: false, reason: ignored.reason }
  if (expectedVersion !== null && ignored.version !== expectedVersion) {
    return {
      ok: false,
      rescued: false,
      reason: `node_modules/.ignored 副本版本是 ${ignored.version ?? '（未知）'}，期望 ${expectedVersion}`,
    }
  }
  const target = targetDirOf(profileDir, packageName)
  try {
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
    mkdirSync(dirname(target), { recursive: true })
    renameSync(ignored.dir, target)
    const after = targetState(profileDir, packageName)
    if (after.ok !== true) return { ok: false, rescued: false, reason: `从 .ignored 恢复后复核失败：${after.reason}` }
    return { ok: true, rescued: true, version: after.version, from: ignored.dir }
  } catch (error) {
    return { ok: false, rescued: false, reason: `从 .ignored 恢复失败：${error instanceof Error ? error.message : String(error)}` }
  }
}

/**
 * 有界复核正式安装位；必要时从 .ignored 救援。返回 { ok, rescued, version, dir, reason }。
 * attempts/intervalMs/sleep 只为离线测试注入；生产默认 8×200ms（给 pnpm 收尾留出时间）。
 */
async function stabilizeInstalledTarget({
  profileDir,
  packageName,
  expectedVersion = null,
  attempts = DEFAULT_ATTEMPTS,
  intervalMs = DEFAULT_INTERVAL_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const name = typeof packageName === 'string' ? packageName.trim() : ''
  if (name === '') return { ok: false, rescued: false, reason: 'packageName 为空' }
  const expected = typeof expectedVersion === 'string' && expectedVersion !== '' ? expectedVersion : null
  let lastReason = null
  for (let i = 0; i < attempts; i += 1) {
    const target = targetState(profileDir, name)
    if (target.ok === true && (expected === null || target.version === expected)) {
      return { ok: true, rescued: false, version: target.version, dir: target.dir }
    }
    lastReason = target.ok === true
      ? `正式安装位版本是 ${target.version ?? '（未知）'}，期望 ${expected}`
      : target.reason
    const rescue = rescueIgnoredToTarget(profileDir, name, expected)
    if (rescue.ok === true) return rescue
    lastReason = `${lastReason}；${rescue.reason}`
    if (i < attempts - 1) await sleep(intervalMs)
  }
  return { ok: false, rescued: false, reason: lastReason ?? '正式安装位不可用，且没有可恢复的 .ignored 副本' }
}

export { packageParts, targetDirOf, ignoredDirOf, targetState, ignoredState, rescueIgnoredToTarget, stabilizeInstalledTarget }
