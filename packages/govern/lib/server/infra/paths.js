import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 沿用既有 DSH_HOME；配置、学习记录、会话模式和事件仍由治理模块管理。
export function dshHome() {
  return process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
}

// 语义桥读取的是本包版本，不是控制台版本。
export function pluginRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
}
