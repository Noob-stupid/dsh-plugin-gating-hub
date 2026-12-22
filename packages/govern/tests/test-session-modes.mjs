/**
 * [INPUT]: 临时 DSH_HOME + session-modes 纯函数。
 * [OUTPUT]: 同框架沿用 full、换框架回落 compat、容量上限的断言。
 * [POS]: 防止插件重载把打开着的 full 会话误判成 compat。
 * [PROTOCOL]: Update this header on change.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-session-modes-'))
const { readSessionModes, rememberSessionMode, rememberedLegacy } = await import('../lib/server/agent/session-modes.js')

let failed = 0
const check = (label, condition, extra) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}

rememberSessionMode('0.3.0-rc.1', 's-full', false)
rememberSessionMode('0.3.0-rc.1', 's-compat', true)
let record = readSessionModes()
check('same framework keeps a full session full', rememberedLegacy(record, '0.3.0-rc.1', 's-full') === false)
check('same framework keeps a compat session compat', rememberedLegacy(record, '0.3.0-rc.1', 's-compat') === true)
check('unknown session defaults to compat', rememberedLegacy(record, '0.3.0-rc.1', 's-new') === true)
check('framework change resets every session to compat', rememberedLegacy(record, '0.3.1-rc.1', 's-full') === true)
check('record stores the framework version', record.framework === '0.3.0-rc.1', String(record.framework))
rememberSessionMode('0.3.0-rc.1', 's-upgraded', false)
record = readSessionModes()
check('explicit upgrade is remembered', rememberedLegacy(record, '0.3.0-rc.1', 's-upgraded') === false)
rememberSessionMode('0.3.1-rc.1', 's-next', false)
record = readSessionModes()
check('new framework drops old session modes', record.framework === '0.3.1-rc.1' && Object.keys(record.sessions).length === 1, JSON.stringify(Object.keys(record.sessions)))

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
