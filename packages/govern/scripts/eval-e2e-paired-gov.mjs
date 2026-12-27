// 直接 import 本仓库 packages/govern/lib/server/agent/ 生产治理模块（按本文件位置解析，不硬编码绝对路径）。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ALL_SCHEMAS, CORE_TOOLS } from './eval-e2e-paired-schemas.mjs'

const GOVERN_PKG = join(dirname(fileURLToPath(import.meta.url)), '..')
export const AGENT_LIB_DIR = join(GOVERN_PKG, 'lib', 'server', 'agent')
const mod = (name) => pathToFileURL(join(AGENT_LIB_DIR, name)).href
const { buildCatalog, searchCatalog } = await import(mod('catalog.js'))
const { buildCapabilityCatalog, buildCapabilityGroups } = await import(mod('capability.js'))
const { selectActiveTools } = await import(mod('policy.js'))

export const sha256File = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
export function currentCodeSha() {
  return {
    policy: sha256File(join(AGENT_LIB_DIR, 'policy.js')),
    catalog: sha256File(join(AGENT_LIB_DIR, 'catalog.js')),
    capability: sha256File(join(AGENT_LIB_DIR, 'capability.js')),
  }
}

export const catalog = buildCatalog(ALL_SCHEMAS)
export const capabilities = buildCapabilityCatalog(catalog)
export const capabilityGroups = buildCapabilityGroups(capabilities)
export const GOV_TOOL_NAMES = ['plugin_console_tool_search']
export const MAX_ACTIVE_TOOLS = 12

export function runSelectActiveTools(taskPrompt, activatedTools = []) {
  return selectActiveTools({
    available: catalog,
    governanceTools: GOV_TOOL_NAMES,
    baselineTools: [],
    protectedTools: CORE_TOOLS,
    hiddenTools: [],
    maxActiveTools: MAX_ACTIVE_TOOLS,
    taskText: taskPrompt,
    capabilities,
    capabilityGroups,
    capabilityOptions: { enabled: true, autoGroup: true, smartSelection: true, maxGroupTools: 4 },
    activatedTools,
  })
}

export { searchCatalog, selectActiveTools }
