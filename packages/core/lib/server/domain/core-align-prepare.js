// L1 · domain —— 离线单包核心行对齐的「预检 + 命令生成」（纯只读，绝不写文件、绝不 spawn、绝不调 applyAlignment）
//
// 为什么不直接在线热写（见 routes/framework-core.js 的路由壳）：
//   ① applyAlignment 全同步 fs，在宿主进程里跑会阻塞事件循环，且改的是正在运行的 profile → Windows EBUSY / ESM 混杂；
//   ② 桌面版包根在 app.asar 里：asar 内的 align-core.mjs 路径给用户拿 node 直接跑会失败，app.asar 也不是独立框架目录；
//   ③ 因此这里只做只读预检与命令文本拼装，由用户在「停止目标 profile 服务后」的独立终端执行。
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CORE_PACKAGE_NAME_RE, previewAlignment } from './core-alignment.js'
import { hasFrameworkBin } from './framework-root-gate.js'
import { pluginRoot } from '../infra/paths.js'

const RUNNING_REASON = '当前 profile 正在运行，请换停机 profile 或用独立终端在停止服务后执行'
const ASAR_RE = /app\.asar/iu
const SCRIPT_REL = ['node_modules', '@noob-stupid', 'dsh-plugin-console', 'scripts', 'align-core.mjs']

const realOrAbs = (dir) => { try { return realpathSync(dir) } catch { return resolve(dir) } }
const samePath = (a, b) => (process.platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b)
const isDir = (dir) => { try { return statSync(dir).isDirectory() } catch { return false } }
const quoteArg = (text) => '"' + String(text).replace(/"/gu, '\\"') + '"'

function usableScript(candidate) {
  if (typeof candidate !== 'string' || candidate === '' || ASAR_RE.test(candidate)) return null
  const real = realOrAbs(candidate)
  if (ASAR_RE.test(real)) return null
  try { return statSync(real).isFile() ? real : null } catch { return null }
}

/**
 * 纯只读预检：返回结构化结果，所有不通过原因收集进 reasons（不因单个错误 throw）。
 * ok=true 仅当全部安全边界判据通过；confirmDigest 仅在 previewAlignment（只读 snapshot）可算出时预填。
 */
function prepareOfflineAlignment(options = {}) {
  const opts = options !== null && typeof options === 'object' ? options : {}
  const rawProfile = typeof opts.profileDir === 'string' ? opts.profileDir.trim() : ''
  const rawFramework = typeof opts.frameworkDir === 'string' ? opts.frameworkDir.trim() : ''
  const pkgName = typeof opts.packageName === 'string' ? opts.packageName.trim() : ''
  const rawRunning = typeof opts.runningProfileDir === 'string' ? opts.runningProfileDir.trim() : ''
  const rawScript = typeof opts.alignScriptPath === 'string' ? opts.alignScriptPath.trim() : ''
  const reasons = []
  const warnings = []
  const profileAbs = rawProfile !== '' ? resolve(rawProfile) : ''
  const profileReal = profileAbs !== '' ? realOrAbs(profileAbs) : ''
  const frameworkAbs = rawFramework !== '' ? resolve(rawFramework) : ''
  let effectiveFramework = null
  let scriptReal = null
  let profilePkg = null

  try {
    if (profileAbs === '') {
      reasons.push('必须提供停机目标 profileDir（绝对路径）')
    } else if (rawRunning !== '' && (samePath(profileReal, realOrAbs(rawRunning)) || samePath(profileAbs, resolve(rawRunning)))) {
      reasons.push(RUNNING_REASON)
    }
    for (const [label, value] of [['profileDir', rawProfile], ['frameworkDir', rawFramework], ['alignScriptPath', rawScript]]) {
      if (/[\r\n]/u.test(value)) reasons.push(label + ' 包含非法换行符')
    }

    // profileDir 与 package.json / pnpm-lock.yaml 完整性（只读）
    if (profileAbs !== '') {
      if (!isDir(profileReal)) reasons.push('profileDir 不存在或不是目录：' + profileReal)
      else {
        try {
          const parsed = JSON.parse(readFileSync(join(profileReal, 'package.json'), 'utf8'))
          if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) reasons.push('package.json 顶层不是 JSON 对象：' + join(profileReal, 'package.json'))
          else profilePkg = parsed
        } catch {
          reasons.push('package.json 不存在或不是合法 JSON（可能损坏）：' + join(profileReal, 'package.json'))
        }
        try {
          const lockFile = join(profileReal, 'pnpm-lock.yaml')
          const st = lstatSync(lockFile)
          if (!st.isFile() || readFileSync(lockFile, 'utf8').trim() === '') reasons.push('pnpm-lock.yaml 为空或不是常规文件（已损坏）')
        } catch (error) {
          if (error && error.code !== 'ENOENT') reasons.push('pnpm-lock.yaml 读取失败（可能损坏）')
        }
      }
    }

    // packageName：白名单形态（拒绝路径穿越/子路径）+ 必须是 dependencies 直接依赖
    if (!CORE_PACKAGE_NAME_RE.test(pkgName)) {
      reasons.push('packageName 必须是合法的 @deepseek-ai/dsh-* 包名（拒绝路径穿越、子路径或空值）')
    } else if (profilePkg !== null) {
      const deps = profilePkg.dependencies
      if (deps === null || typeof deps !== 'object' || Array.isArray(deps) || typeof deps[pkgName] !== 'string' || deps[pkgName].trim() === '') {
        reasons.push('packageName 不在 profile 的 package.json dependencies 直接依赖中：' + pkgName)
      }
    }

    // frameworkDir：拒绝 app.asar 与 symlink；兼容传「框架根目录」或「其 node_modules 目录」，统一归一成 snapshot 的 node_modules 根
    if (frameworkAbs === '') {
      reasons.push('需要指定目标框架目录 frameworkDir（含 @deepseek-ai/dsh/lib/bin.js 的 node_modules 目录，或含 node_modules 子目录的框架根）')
    } else if (ASAR_RE.test(frameworkAbs) || ASAR_RE.test(realOrAbs(frameworkAbs))) {
      reasons.push('frameworkDir 指向 app.asar 内部，不能作为独立离线框架目录使用：' + rawFramework)
    } else if (!isDir(frameworkAbs)) {
      reasons.push('frameworkDir 不存在或不是目录：' + frameworkAbs)
    } else {
      const frameworkReal = realOrAbs(frameworkAbs)
      if (lstatSync(frameworkAbs).isSymbolicLink()) {
        reasons.push('frameworkDir 不能是符号链接（symlink）：' + frameworkAbs)
      } else if (hasFrameworkBin(frameworkReal)) {
        if (ASAR_RE.test(frameworkReal)) reasons.push('frameworkDir 解析后指向 app.asar，拒绝使用')
        else effectiveFramework = frameworkReal
      } else {
        const nested = join(frameworkReal, 'node_modules')
        if (hasFrameworkBin(nested) && !lstatSync(nested).isSymbolicLink() && !ASAR_RE.test(realOrAbs(nested))) effectiveFramework = realOrAbs(nested)
        else reasons.push('frameworkDir 下缺少框架入口 @deepseek-ai/dsh/lib/bin.js（或 node_modules/@deepseek-ai/dsh/lib/bin.js），请指定独立框架目录')
      }
    }

    // alignScriptPath：显式路径失效（含 app.asar）时回退到目标 profile 里已安装插件的磁盘副本；未显式传时先试包根再试 profile 副本
    const profileScript = profileReal !== '' ? join(profileReal, ...SCRIPT_REL) : ''
    scriptReal = rawScript !== ''
      ? usableScript(rawScript) ?? usableScript(profileScript)
      : usableScript(join(pluginRoot(), 'scripts', 'align-core.mjs')) ?? usableScript(profileScript)
    if (scriptReal === null) {
      reasons.push(rawScript !== '' && ASAR_RE.test(rawScript)
        ? 'alignScriptPath 位于 app.asar 内，且目标 profile 下没有可替代的执行脚本磁盘副本（' + join(...SCRIPT_REL.slice(1)) + '）'
        : '找不到可脱离 app.asar 直接在终端运行的 align-core.mjs 磁盘脚本（请显式传入已安装插件磁盘副本里的 scripts/align-core.mjs）')
    }
  } catch (error) {
    reasons.push('预检过程中出现异常（已安全停止，未做任何写入）：' + String(error?.message ?? error))
  }

  // 只读预计算 confirmDigest：仅在基本安全边界全部通过时调用 previewAlignment（内部只读 snapshot，不写盘不 spawn）。
  // 最小夹具缺 node_modules 本地包/lock/cordis.patch.yml 或 Already aligned 时，不阻塞 ok=true，只写 warnings 并用占位模板。
  let confirmDigest = null
  if (reasons.length === 0 && scriptReal !== null && effectiveFramework !== null) {
    try {
      const plan = previewAlignment({ profile: profileReal, framework: effectiveFramework, name: pkgName })
      if (plan && typeof plan.digest === 'string' && plan.digest !== '') confirmDigest = plan.digest
    } catch (error) {
      warnings.push('未预计算 confirmDigest（' + String(error?.message ?? error) + '）；请先运行预览命令取得最新 digest')
    }
  }
  const previewCommand = scriptReal !== null && profileReal !== '' && frameworkAbs !== '' && pkgName !== ''
    ? `node ${quoteArg(scriptReal)} --profile ${quoteArg(profileReal)} --framework ${quoteArg(effectiveFramework ?? frameworkAbs)} --name ${quoteArg(pkgName)}`
    : ''
  const applyCommandTemplate = previewCommand === ''
    ? ''
    : confirmDigest !== null ? `${previewCommand} --confirm ${quoteArg(confirmDigest)}` : `${previewCommand} --confirm <先运行预览命令取得的 digest>`
  if (confirmDigest !== null) warnings.push('若之后目录有变动需重新预览（当前 --confirm digest 只对生成时的磁盘状态有效）')
  warnings.push('本预检只读：不会自动关闭或重启服务，也不会写任何文件；请在停止目标 profile 服务后于终端执行，且脚本不会代替你运行 pnpm install')

  return {
    ok: reasons.length === 0,
    reasons,
    profileDir: profileReal !== '' ? profileReal : rawProfile,
    frameworkDir: effectiveFramework ?? frameworkAbs,
    packageName: pkgName,
    previewCommand,
    applyCommandTemplate,
    warnings,
    confirmDigest,
  }
}

export { prepareOfflineAlignment }
