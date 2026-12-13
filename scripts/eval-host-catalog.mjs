// 仅加载受信任安装中的官方插件，记录注册的 Schema，不调用工具或读取会话。
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const config = {
  fs: { readLimit: 100, readMaxLineLength: 1000, readMaxBytes: 65536, readStreamMinSize: 5000 },
  'fs-search': { globMaxResults: 100, grepMaxMatches: 100, grepMaxLineBytes: 200, searchMetaMaxBytes: 500, rawOutputMaxBytes: 3000, graceMs: 100, stderrMaxBytes: 2048, timeoutMs: 1000 },
  web: { search: true, fetch: true, searchMaxResults: 10, fetchTimeoutMs: 1000, searchTimeoutMs: 1000, fetchMaxOutputChars: 4000 },
  goal: {}, todo: {}, jobs: {}, 'ask-user': {}, skill: {}, 'subagent-control': {},
  workflow: { toolName: 'workflow', maxResultChars: 4096 },
}

export async function hostCatalog(hostPackage) {
  if (!hostPackage) throw new Error('Set DSH_HOST_PACKAGE_JSON to an installed DSH package.json')
  const host = createRequire(hostPackage)
  const schemas = []
  const ctx = {
    get: (name) => name === 'sandboxPolicy' ? { resolve: () => 'read-only' } : undefined,
    on: () => {}, effect: () => {}, inject: () => {},
    systemPrompt: { section: () => {} }, fs: { sandboxMode: 'read-only' },
    jobs: { attachController: () => {}, onJobDone: () => {} },
    tools: { register({ name, description, parameters }) {
      if (!name || schemas.some((s) => s.name === name)) throw new Error('Invalid or duplicate tool ' + name)
      schemas.push({ name, description, parameters })
      return () => {}
    } },
  }
  for (const [key, options] of Object.entries(config)) {
    const plugin = await import(pathToFileURL(host.resolve('@deepseek-ai/dsh-tool-' + key)))
    await plugin.apply(ctx, options)
  }
  return schemas
}

export const hostTasks = [
  ['读取配置文件', 'read'], ['写入新说明文件', 'write'], ['替换文件中的一段文字', 'edit'],
  ['按路径模式枚举所有 Markdown 文件', 'glob'], ['搜索仓库中的 TODO 文本', 'grep'],
  ['联网搜索最新版本', 'web_search'], ['读取指定网页正文', 'web_fetch'],
  ['查询当前目标', 'get_goal'], ['创建一个新的工作目标', 'create_goal'], ['更新目标进度', 'update_goal'],
  ['记录待办清单', 'todo_write'], ['查看后台任务的输出', 'job_output'], ['列出后台任务', 'job_list'],
  ['停止指定后台任务', 'job_kill'], ['请用户选择一个选项', 'ask_user_question'], ['加载指定技能的说明', 'skill'],
  ['向协作者发送一段消息', 'send_message'], ['中断正在执行的子任务', 'interrupt_agent'],
  ['编排多阶段工作流', 'workflow'], ['找出包含关键字的文件，再读第一份', 'grep', 'read'],
].map(([text, ...expected], i) => ({ id: 'H' + String(i + 1).padStart(2, '0'), text, expected }))
