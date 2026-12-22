/**
 * [INPUT]: todo-link 纯函数 + 模拟 session（snapshotEvents）。
 * [OUTPUT]: 清单回填 / 未完成项上下文 / 长指令不覆盖的断言。
 * [POS]: 钉住工具治理与树状 TODO 的联动口径。
 * [PROTOCOL]: Update this header on change.
 */
import { findTodoSuggestion, governanceTodoNoticeText, seedTodos, taskContext, todoContextOf } from '../lib/server/agent/todo-link.js'

let failed = 0
const check = (label, condition, extra) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}

const runtime = { sessionTodos: new Map() }
const session = {
  id: 's1',
  snapshotEvents: () => [
    { type: 'todo/write', data: { todos: [{ content: 'old', status: 'pending' }] } },
    { type: 'turn/start' },
    { type: 'todo/write', data: { todos: [
      { content: '读图纸', status: 'completed' },
      { content: '建白模', status: 'in_progress' },
      { content: '导出 GLB', status: 'pending' },
    ] } },
  ],
}
seedTodos(runtime, session)
const stored = runtime.sessionTodos.get('s1')
check('seed: turn/start clears the earlier list, latest todo/write wins', stored?.length === 3 && stored[0].content === '读图纸')
check('seed: only unfinished items enter task context', todoContextOf(runtime, session).includes('建白模') && !todoContextOf(runtime, session).includes('读图纸'))
const short = taskContext(runtime, { session }, '继续')
check('task: short instruction gains the todo context', short.startsWith('继续') && short.includes('导出 GLB'))
const long = taskContext(runtime, { session }, 'x'.repeat(140))
check('task: a long explicit instruction is not rewritten by the list', long.length === 140 && !long.includes('建白模'))
seedTodos(runtime, { id: 's2' })
check('seed: session without history is a no-op', !runtime.sessionTodos.has('s2'))

// ── 建议回写（task 3）：只匹配未完成项；只认长度 >= 3 的 token；绝不自动改 ──
const suggestRuntime = { sessionTodos: new Map([['s3', [
  { content: '读图纸', status: 'completed' },
  { content: '导出 GLB 模型', status: 'pending' },
  { content: '写 README', status: 'in_progress' },
]]]) }
const suggestion = findTodoSuggestion(suggestRuntime, { id: 's3' }, 'blender_export_glb', 'Export the GLB model from the scene')
check('suggest: 命中未完成项（GLB 词重叠），已完成项被跳过', suggestion?.index === 1 && suggestion?.tool === 'blender_export_glb', JSON.stringify(suggestion))
check('suggest: 无词重叠不误报', findTodoSuggestion(suggestRuntime, { id: 's3' }, 'gateway_ping', 'network latency probe') === null)
check('suggest: 短于 3 字符的 token 不算重叠', findTodoSuggestion({ sessionTodos: new Map([['s4', [{ content: 'ab cd', status: 'pending' }]]]) }, { id: 's4' }, 'ab_cd', '') === null)
check('suggest: 未知会话返回 null', findTodoSuggestion(suggestRuntime, { id: 'missing' }, 'blender_export_glb', '') === null)
const notice = governanceTodoNoticeText(3)
check('notice: 说明条数 / 首条 in_progress / 让模型用 todo_write 覆盖', notice.includes('3 条') && notice.includes('in_progress') && notice.includes('todo_write'), notice)

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
