/**
 * [INPUT]: 临时 DSH_HOME + 最小工具注册表（模拟 tool_search/activate 与普通工具的 tools/result）。
 * [OUTPUT]: 学习别名（信号 / 打分 / 落盘 / 裁剪 / 隔离）的回归断言。
 * [POS]: 验证「从使用中自动学习别名、实时生效」不误伤失败调用与真实数据目录。
 * [PROTOCOL]: Update this header on change.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'dsh-learning-'))
process.env.DSH_HOME = home

const {
  extractTerms,
  flushLearnedAliases,
  learnedAliasesFile,
  learnedBoost,
  learnedTermCount,
  learnActivation,
  learnToolSuccess,
  loadLearnedAliases,
} = await import('../lib/server/agent/learning.js')
const { searchCatalog, tokenize } = await import('../lib/server/agent/catalog.js')
const { selectActiveTools } = await import('../lib/server/agent/policy.js')

let failed = 0
function check(label, condition, extra) {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}

const TASK = '收录这个网址到我的资料库'
const TOOL = 'mcp__openviking__add_resource'
const OTHER = 'mcp__openviking__search_memories'
const tokens = tokenize(TASK)

// ① 信号与阈值：n=1 不生效，n=2 起 learnedBoost>0
loadLearnedAliases()
check('cold cache never boosts', learnedBoost(tokens, OTHER) === 0)
learnToolSuccess(TASK, OTHER)
check('first success (n=1) does not boost', learnedBoost(tokens, OTHER) === 0)
learnToolSuccess(TASK, OTHER)
const boost = learnedBoost(tokens, OTHER)
check('second success (n=2) starts boosting', boost > 0 && boost <= 6, String(boost))
check('learned term count grows after two successes', learnedTermCount() > 0, String(learnedTermCount()))
check('unrelated tool is untouched by learning', learnedBoost(tokens, TOOL) === 0)

// ② 实词抽取：只存词、不存整句、过滤停用词、最多 12 个（用没学过的任务文本）
const SAMPLE = '帮我把这个仓库的代码部署到服务器上，然后检查一下日志'
const terms = extractTerms(SAMPLE)
check('extractTerms returns task words only', terms.length > 0 && terms.every((term) => term.length >= 2), terms.join(','))
check('extractTerms never stores the whole sentence', !terms.includes(SAMPLE) && !terms.includes(SAMPLE.toLowerCase()))
check('stop words are filtered out', !terms.some((term) => ['这个', '我的', '然后', '一下', '帮'].includes(term)), terms.join(','))
const many = extractTerms('收录 网址 资料库 知识 记忆 笔记 偏好 回忆 项目 文件 目录 仓库 模型 数据 服务 插件 网络 搜索 图片 视频')
check('extractTerms caps at 12 words', many.length > 0 && many.length <= 12, String(many.length))
check('extractTerms tolerates empty input', extractTerms('').length === 0 && extractTerms(null).length === 0)

// ③ 打分挂钩：两次 activate 后，同一句任务的 selectActiveTools / tool_search 都看得见目标工具
const catalog = new Map()
const addTool = (name, description = 'OpenViking memory resource tool') => {
  catalog.set(name, { name, description, parameters: { type: 'object', properties: {} }, sourceKind: 'mcp', riskHints: ['write'], schemaBytes: 10 })
}
for (const name of ['mcp__openviking__search_memories', 'mcp__openviking__read_resource', 'mcp__openviking__add_resource', 'mcp__openviking__forget_resource', 'hw_run_simulation', 'connection_send']) addTool(name)
const select = (taskText, available = catalog) => selectActiveTools({ available, governanceTools: [], protectedTools: [], maxActiveTools: 12, taskText })
check('before activation the target tool stays hidden', !select(TASK).includes(TOOL), select(TASK).join(','))
learnActivation(TASK, [TOOL])
learnActivation(TASK, [TOOL])
check('two activations learn a >0 boost', learnedBoost(tokens, TOOL) >= 4, String(learnedBoost(tokens, TOOL)))
const visible = select(TASK)
check('learned alias brings the tool into the active set', visible.includes(TOOL), visible.join(','))
const found = searchCatalog(catalog, TASK, 20)
check('learned alias also ranks tool_search results', found.items.some((item) => item.name === TOOL), found.items.map((item) => item.name).join(','))
check('learning does not hijack an unrelated task', !select('给我讲讲影之刃零这个游戏的剧情').includes(TOOL), select('给我讲讲影之刃零这个游戏的剧情').join(','))

// ④ 落盘 round-trip：原子写、结构、不存整句、重载后仍生效
check('aliases file resolves under the injected DSH_HOME', learnedAliasesFile().startsWith(home) && learnedAliasesFile().includes('learned-aliases.json'), learnedAliasesFile())
check('flush writes the aliases file', flushLearnedAliases() === true && existsSync(learnedAliasesFile()))
const stored = JSON.parse(readFileSync(learnedAliasesFile(), 'utf8'))
check('file shape is { version, updatedAt, terms }', stored.version === 1 && Number.isFinite(stored.updatedAt) && stored.terms !== null && typeof stored.terms === 'object', JSON.stringify(Object.keys(stored)))
const storedText = readFileSync(learnedAliasesFile(), 'utf8')
check('file never contains the full task sentence', !storedText.includes(TASK) && !storedText.includes('收录这个网址到我的资料库'))
check('reload keeps the learned boost', loadLearnedAliases() !== null && learnedBoost(tokens, TOOL) >= 4, String(learnedBoost(tokens, TOOL)))

// ⑤ 加载裁剪：30 天未更新减半 / 归零清除，近期条目不动
const now = Date.now()
const staleAt = now - 40 * 24 * 60 * 60 * 1000
writeFileSync(learnedAliasesFile(), JSON.stringify({
  version: 1,
  updatedAt: now,
  terms: { 陈旧词: { stale_tool: { n: 4, at: staleAt }, dead_tool: { n: 1, at: staleAt }, fresh_tool: { n: 4, at: now } } },
}))
const decayed = loadLearnedAliases()
check('stale entry is halved on load', decayed.terms['陈旧词']?.stale_tool?.n === 2, JSON.stringify(decayed.terms['陈旧词']))
check('stale entry that decays to zero is cleared', decayed.terms['陈旧词']?.dead_tool === undefined, JSON.stringify(decayed.terms['陈旧词']))
check('fresh entry is untouched by decay', decayed.terms['陈旧词']?.fresh_tool?.n === 4)

// ⑥ 上限：term ≤200、每 term 工具 ≤8、n ≤20
const bigTerms = {}
for (let i = 0; i < 205; i += 1) {
  const tools = {}
  for (let j = 0; j < 12; j += 1) tools[`tool_${i}_${j}`] = { n: 99, at: now }
  bigTerms[`term${i}`] = tools
}
writeFileSync(learnedAliasesFile(), JSON.stringify({ version: 1, updatedAt: now, terms: bigTerms }))
const capped = loadLearnedAliases()
const termCount = Object.keys(capped.terms).length
const toolsPerTerm = Math.max(...Object.values(capped.terms).map((tools) => Object.keys(tools).length))
const maxWeight = Math.max(...Object.values(capped.terms).flatMap((tools) => Object.values(tools).map((value) => value.n)))
check('term cap is 200', termCount <= 200, String(termCount))
check('tools-per-term cap is 8', toolsPerTerm <= 8, String(toolsPerTerm))
check('weight cap is 20', maxWeight <= 20, String(maxWeight))
check('capped load never keeps the whole sentence either', !Object.keys(capped.terms).some((term) => term.includes('收录这个网址')))

// ⑦ runtime 集成：用户消息 → 成功结果学习、失败结果不学、activate 成功学习、state 暴露计数
const runtimeHome = mkdtempSync(join(tmpdir(), 'dsh-learning-runtime-'))
process.env.DSH_HOME = runtimeHome
loadLearnedAliases()

const { getToolGovernanceState, startToolGovernance, stopToolGovernance } = await import('../lib/server/agent/runtime.js')

function createHarness() {
  const globals = new Map()
  const listeners = new Map()
  const scoped = new Map()
  const emit = (event, ...args) => { for (const fn of listeners.get(event) ?? []) fn(...args) }
  const registry = {
    register(definition) {
      globals.set(definition.name, definition)
      return () => globals.delete(definition.name)
    },
    schemas(agent) {
      let defs = [...globals.values()]
      if (agent !== undefined) {
        const restrictions = scoped.get(agent.id)?.restrictions ?? []
        defs = defs.filter((definition) => restrictions.every((rule) => rule.deny === undefined || !rule.deny.includes(definition.name)))
      }
      return defs.map(({ name, description, parameters }) => ({ name, description, parameters }))
    },
    get(name, agent) {
      return this.schemas(agent).some((schema) => schema.name === name) ? globals.get(name) : undefined
    },
    restrict() { throw new Error('restrict requires scoped context') },
  }
  const agent = { id: 'learning-agent', ctx: {} }
  scoped.set(agent.id, { restrictions: [] })
  agent.ctx.tools = {
    restrict(filter) {
      const entry = { deny: filter.deny }
      scoped.get(agent.id).restrictions.push(entry)
      emit('tools/change')
      return () => {
        const index = scoped.get(agent.id).restrictions.indexOf(entry)
        if (index >= 0) scoped.get(agent.id).restrictions.splice(index, 1)
      }
    },
  }
  const services = { tools: registry, agents: { roots: () => [agent] } }
  const ctx = {
    get(name) { return services[name] },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => listeners.set(event, (listeners.get(event) ?? []).filter((item) => item !== fn))
    },
  }
  for (let i = 0; i < 3; i += 1) {
    registry.register({
      name: `learn_tool_${i}`,
      description: `Learned tool number ${i}`,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'string' }, render: () => [] },
      execute: async () => 'ok',
    })
  }
  return { agent, ctx, emit }
}

const harness = createHarness()
const dispose = startToolGovernance(harness.ctx, { legacyExistingAgents: false })
const runtimeTask = '收录这个网址到我的资料库'
harness.emit('agent/inbox/inserted', { agent: harness.agent, message: { role: 'user', content: [{ type: 'text', text: runtimeTask }] } })
for (let i = 0; i < 2; i += 1) harness.emit('tools/result', { agent: harness.agent, name: 'learn_tool_0', callId: `ok${i}` }, { isError: false })
check('runtime learns a successful non-governance tool', learnedBoost(tokens, 'learn_tool_0') > 0, String(learnedBoost(tokens, 'learn_tool_0')))
for (let i = 0; i < 2; i += 1) harness.emit('tools/result', { agent: harness.agent, name: 'learn_tool_1', callId: `bad${i}` }, { isError: true })
check('failed results are never learned', learnedBoost(tokens, 'learn_tool_1') === 0, String(learnedBoost(tokens, 'learn_tool_1')))
for (let i = 0; i < 2; i += 1) harness.emit('tools/result', { agent: harness.agent, name: 'plugin_console_tool_activate', callId: `act${i}` }, { isError: false, value: { activated: [TOOL] } })
check('successful activation learns its tool (+2 each)', learnedBoost(tokens, TOOL) >= 4, String(learnedBoost(tokens, TOOL)))
check('state agent row exposes learnedAliasCount', getToolGovernanceState().agents[0]?.learnedAliasCount > 0, String(getToolGovernanceState().agents[0]?.learnedAliasCount))
check('runtime learning is not blocked by tool results', getToolGovernanceState().summary.failedCalls === 2, JSON.stringify(getToolGovernanceState().summary))
dispose()
stopToolGovernance()

// ⑧ 隔离：全程只写临时目录，不碰真实 ~/.dsh
const insideHome = (file) => file.startsWith(home) || file.startsWith(runtimeHome)
check('every learned-aliases path stays inside a temp DSH_HOME', [home, runtimeHome].every((dir) => {
  process.env.DSH_HOME = dir
  return insideHome(learnedAliasesFile())
}), learnedAliasesFile())
process.env.DSH_HOME = home
// 清理是尽力而为：Windows 上 %TEMP% 的递归删除可能被安全软件部分拦截，不作为断言。
try { rmSync(runtimeHome, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }) } catch {}
try { rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }) } catch {}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
