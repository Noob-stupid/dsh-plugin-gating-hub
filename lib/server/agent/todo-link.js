/**
 * [INPUT]: 治理运行时 + 会话（snapshotEvents / session 事件里的 todo/write）；工具名与描述（建议回写）。
 * [OUTPUT]: 未完成 TODO 文本、合并后的任务上下文、attach 时的清单回填、面板写入提醒文案、建议回写匹配。
 * [POS]: 工具治理与 DSH 树状 TODO（todo_write / todos 投影）之间的唯一联动层。
 * [PROTOCOL]: Update this header on change.
 */

function openTodosOf(runtime, session) {
  const todos = runtime.sessionTodos?.get(session?.id)
  return Array.isArray(todos)
    ? todos.filter((item) => item !== null && typeof item === 'object' && item.status !== 'completed')
    : []
}

function todoContextOf(runtime, session) {
  const open = openTodosOf(runtime, session)
  if (open.length === 0) return ''
  return open.slice(0, 8)
    .map((item) => '- [' + String(item.status ?? 'pending') + '] ' + String(item.content ?? '').slice(0, 160))
    .join('\n')
}

// 长指令本身就是完整任务描述时不让旧清单改写它；短指令/“继续”类才用清单补上下文。
function taskContext(runtime, agent, base) {
  const text = String(base ?? '')
  const todos = todoContextOf(runtime, agent?.session)
  if (todos === '' || text.length >= 120) return text
  return [text, todos].filter((part) => part.trim() !== '').join('\n')
}

// attach 时从会话历史补一份当前清单（subagent / 重启后也能看到）。
function seedTodos(runtime, session) {
  if (session === null || session === undefined || typeof session.id !== 'string') return
  let events = []
  try {
    events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : (Array.isArray(session.events) ? session.events : [])
  } catch { return }
  let todos = []
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.type === 'turn/start') todos = []
    else if (event?.type === 'todo/write' && Array.isArray(event.data?.todos)) todos = event.data.todos
  }
  if (todos.length > 0) runtime.sessionTodos.set(session.id, todos)
}

// ── 建议回写（只建议，绝不自动改）──────────────────────────────────────────────
// 工具名/描述与未完成 TODO 做词重叠匹配：只认长度 >= 3 的 token，避免 the/for 这类噪声。
const TODO_TOKEN_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'this', 'that', 'tool', 'tools',
  'file', 'files', 'run', 'get', 'set', 'use', 'using', 'plugin', 'data', 'value', 'result', 'return', 'returns',
  'output', 'input', 'args', 'your', 'you', 'are', 'was', 'will', 'can', 'not', 'all', 'any', 'one', 'two', 'new',
  'old', 'add', 'map', 'list', 'item', 'items', 'type', 'text', 'name', 'names', 'path', 'paths', 'content', 'current',
  'information', 'source', 'sources', 'produce', 'produces', 'create', 'generate'])

function todoTokens(text) {
  const tokens = new Set()
  const source = String(text ?? '').toLowerCase()
  for (const part of source.replace(/[\u4e00-\u9fff]+/gu, ' ').split(/[^a-z0-9]+/u)) {
    if (part.length >= 3 && !TODO_TOKEN_STOP.has(part)) tokens.add(part)
  }
  // 中文没有空格：整段 >= 3 字的连续汉字与其中任意 3 字窗口都算 token。
  for (const run of source.match(/[\u4e00-\u9fff]+/gu) ?? []) {
    if (run.length >= 3) tokens.add(run)
    for (let i = 0; i + 3 <= run.length; i += 1) tokens.add(run.slice(i, i + 3))
  }
  return tokens
}

// 在会话未完成 TODO 里找与本次工具最相关的一条；同一工具由调用方去重。
function findTodoSuggestion(runtime, session, tool, description) {
  const sessionId = typeof session?.id === 'string' ? session.id : null
  if (sessionId === null || typeof tool !== 'string' || tool === '') return null
  const todos = runtime?.sessionTodos?.get(sessionId)
  if (!Array.isArray(todos)) return null
  const wanted = todoTokens(tool)
  for (const token of todoTokens(description)) wanted.add(token)
  if (wanted.size === 0) return null
  for (let index = 0; index < todos.length; index += 1) {
    const item = todos[index]
    if (item === null || typeof item !== 'object' || item.status === 'completed') continue
    for (const token of todoTokens(item.content)) {
      if (wanted.has(token)) return { index, tool }
    }
  }
  return null
}

// 面板写入清单后给模型的一次性提醒：todo/write 事件模型看不到，所以走 pre-step 补一条 user 消息。
function governanceTodoNoticeText(count) {
  return '工具治理把当前计划写入了任务清单（' + String(count) + ' 条，首条 in_progress）；这是面板写入，不是你的 todo_write，如需调整请调用 todo_write 覆盖。'
}

export { findTodoSuggestion, governanceTodoNoticeText, openTodosOf, seedTodos, taskContext, todoContextOf }
