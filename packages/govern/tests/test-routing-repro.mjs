/**
 * [INPUT]: eval/routing-repro 的 fixture + 默认策略与手动共享两个隔离 worker 的输出。
 * [OUTPUT]: 精确验证改写（≥10/13）、意图泛化与负例边界、近期、显式激活、默认硬上限和历史共享容量。
 * [POS]: 把同事的 DSH 工具选择实验复现包固化为回归。
 * [PROTOCOL]: Update this header on change.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual as equal } from 'node:util'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const REPRO = join(ROOT, 'eval', 'routing-repro')
const { activateFirst, hardware, governance, reverseRequests } = JSON.parse(readFileSync(join(REPRO, 'fixture.json'), 'utf8'))
const simulation = 'hw_run_simulation'
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.DSH_HOME
delete env.DSH_PROFILE
delete env.DSH_PROFILE_DIR
// 复现包测的是逐任务选型策略；#36 的粘住选择默认开启，这里显式关闭以保持策略基准可比。
env.PLUGIN_CONSOLE_STICKY_SELECTION = '0'
function runScenario(scenario) {
  const run = spawnSync(process.execPath, [join(REPRO, 'run.mjs'), '--worker', 'baseline', scenario], { cwd: ROOT, encoding: 'utf8', env, timeout: 120000 })
  if (run.status !== 0) {
    console.log('FAIL worker', scenario, run.status, String(run.error ?? run.stderr).slice(0, 500))
    process.exit(1)
  }
  return JSON.parse(run.stdout)
}
const current = runScenario('regression')
const historical = runScenario('manual-shared')
let failed = 0
const check = (label, condition, extra) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}
const hits = rows => rows.filter(row => row.missing.length === 0).map(row => row.id)
const activation = (activated, deferred = []) => ({
  activated, unavailable: [], hidden: [], deferred, effectiveNextStep: deferred.length === 0,
})
const visibleIncludes = (sample, names) => names.every(name => sample?.visible.includes(name))
for (const [label, data] of [['default', current], ['historical manual sharing', historical]]) {
  check(`${label}: original tasks stay 13/13`, hits(data.original).length === 13)
  check(`${label}: paraphrases reach at least 10/13`, hits(data.paraphrase).length >= 10)
  check(`${label}: recent-only coverage stays 7/8`, hits(data.recentOnly.rows).length === 7)
  check(`${label}: exact 3/3, 6/6, 9/9 activations stay visible after subsequent tasks`,
    equal(data.switches.map(s => s.count), activateFirst) && data.switches.every(s => {
      if (s.count === 0) return s.result === null
      const names = hardware.slice(0, s.count)
      return equal(s.result, activation(names)) && visibleIncludes(s.immediate, names)
        && s.rows.length === 8 && s.rows.every(row => visibleIncludes(row, names))
    }), JSON.stringify(data.switches.map(s => s.result)))
  check(`${label}: reverse starts with all 9 hardware tools active and reactivation succeeds`,
    equal(data.reverseInitial.result, activation(hardware)) && visibleIncludes(data.reverseInitial, hardware)
      && equal(data.reverse[0], activation(reverseRequests[0])) && visibleIncludes(data.reverseExposures[0], hardware))
}

check('default: circuit simulation paraphrase actually selects the simulation tool',
  current.paraphrase.some(row => row.id === 'hw-sim' && visibleIncludes(row, [simulation]) && !row.missing.length))
check('default: unrelated / action-only / object-only Chinese prompts do not expose simulation',
  current.simulationNegatives.length === 4 && current.simulationNegatives.every(row => !row.visible.includes(simulation)))
const currentNine = current.switches.at(-1).rows
const currentExposures = [
  ...current.original, ...current.paraphrase, ...current.simulationNegatives, ...current.recentOnly.rows,
  ...current.switches.flatMap(s => s.immediate ? [s.immediate, ...s.rows] : s.rows),
  current.reverseInitial, ...current.reverseExposures,
]
check('default: no fixture tool becomes shared without explicit config or telemetry evidence',
  equal(current.shared, []) && equal(current.sharedEntries, []) && currentExposures.every(row => equal(row.shared, [])))
check('default: the real visible governed set includes three control tools and stays within the hard cap of 12',
  current.maxActiveTools === 12 && governance.length === 3 && currentExposures.every(row => row.capEnforced
    && equal(new Set(row.governance), new Set(governance)) && row.visible.length + row.governance.length <= 12))
check('default: nine active hardware tools fill the remaining slots; no task is accidentally covered',
  currentNine.length === 8 && !hits(currentNine).length
    && currentNine.every(row => equal(new Set(row.visible), new Set(hardware))))
check('default: reverse memory search and find are both deferred, neither is visible',
  current.reverse.length === 2 && equal(current.reverse[1], activation([], reverseRequests[1]))
    && reverseRequests[1].every(name => !current.reverseExposures[1].visible.includes(name)), JSON.stringify(current.reverse[1]))

check('historical: only the explicitly shared simulation tool is exempt from the selection budget',
  historical.maxActiveTools === 12 && equal(historical.shared, [simulation]) && historical.sharedEntries[0]?.reasons.includes('manual'))
const historicalNine = historical.switches.at(-1).rows
check('historical: one task slot at nine explicit activations covers exactly 3/8',
  historicalNine.length === 8 && equal(hits(historicalNine), ['mem-read', 'peer-msg', 'peer-status'])
    && historicalNine.every(row => row.visible.filter(name => !hardware.includes(name)).length === 1), JSON.stringify(hits(historicalNine)))
const [search, find] = reverseRequests[1]
check('historical: reverse memory search activates and only find is deferred',
  historical.reverse.length === 2 && equal(historical.reverse[1], activation([search], [find]))
    && visibleIncludes(historical.reverseExposures[1], [search]) && !historical.reverseExposures[1].visible.includes(find), JSON.stringify(historical.reverse[1]))

// 通用意图规则验证：用与 fixture 改写不同的同义措辞检验泛化，并验证无关表述不误选。
const { selectActiveTools } = await import('../lib/server/agent/policy.js')
const { buildCatalog } = await import('../lib/server/agent/catalog.js')
const { buildCapabilityCatalog, buildCapabilityGroups } = await import('../lib/server/agent/capability.js')
const { schemas: fixtureSchemas } = JSON.parse(readFileSync(join(REPRO, 'fixture.json'), 'utf8'))
const intentAvailable = buildCatalog(fixtureSchemas.filter(s => !governance.includes(s.name)))
const intentCapabilities = buildCapabilityCatalog(intentAvailable)
const intentGroups = buildCapabilityGroups(intentCapabilities)
const selectForText = taskText => selectActiveTools({
  available: intentAvailable, governanceTools: governance, maxActiveTools: 12, taskText,
  capabilities: intentCapabilities, capabilityGroups: intentGroups,
})
const generalizationCases = [
  ['peer declare synonym', '把默认重试次数写进双方共同遵守的规则里', ['connection_declare']],
  ['board inventory synonym', '帮我看看开发板上都接了哪些元器件', ['hw_get_assembly']],
  ['rewire and save synonym', '把传感器的信号引脚连到 E4 并帮我存盘', ['hw_edit_assembly', 'hw_save_project']],
  ['peer progress synonym', '队友这会儿忙啥呢，任务改到哪了', ['connection_peer_work']],
  ['peer conventions synonym', '我们谈好的接口字段叫什么，帮忙核对一下', ['connection_conventions']],
]
check('generalization: different-wording intent synonyms select their target tools',
  generalizationCases.every(([, text, expected]) => visibleIncludes({ visible: selectForText(text) }, expected)),
  JSON.stringify(generalizationCases.map(([id, text]) => [id, selectForText(text)])))
const negativeCases = [
  ['resource url alone does not pull assembly edit', '把这个网址的说明列一下', ['hw_edit_assembly', 'hw_run_simulation']],
  ['database connect is not hardware wiring', '把数据库连接到服务器并保存配置', ['hw_edit_assembly', 'hw_save_project', 'hw_run_simulation']],
  ['roundtable simulation is not circuit simulation', '模拟一次团队圆桌讨论', [simulation]],
]
check('generalization: resource URL / database connect / meeting simulation do not misfire',
  negativeCases.every(([, text, forbidden]) => forbidden.every(name => !selectForText(text).includes(name))),
  JSON.stringify(negativeCases.map(([id, text]) => [id, selectForText(text)])))

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)