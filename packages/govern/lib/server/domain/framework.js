import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/** 当前运行框架版本（@deepseek-ai/dsh package.json）。 */
export function currentFrameworkVersion(ports) {
  // 桌面端以运行中的 CLI 为准；profile 下的副本可能滞后，独立包本身不依赖 dsh。
  const root = process.env.DSH_INSTALL_DIR?.trim()
  if (root) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
      if (pkg?.name === '@deepseek-ai/dsh' && typeof pkg.version === 'string') return pkg.version
    } catch {}
  }
  try {
    const require = createRequire(ports?.baseUrl ?? 'file:///')
    const pkgPath = require.resolve('@deepseek-ai/dsh/package.json')
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    return typeof pkg.version === 'string' ? pkg.version : null
  } catch {
    return null
  }
}
