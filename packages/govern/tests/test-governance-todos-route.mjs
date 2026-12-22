/**
 * [INPUT]: 假 agents 服务 + 假 res；写 todo 路由。
 * [OUTPUT]: 计划写清单的落盘、校验与拒绝断言；写入成功后排队的一次性模型提醒。
 * [POS]: 钉住工具治理 → 树状 TODO 的写方向（强联动）。
 * [PROTOCOL]: Update this header on change.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dsh-todo-route-'))
const { routeToolGovernanceTodos } = await import('../lib/server/routes/tool-governance.js')
const { takePendingTodoNotice } = await import('../lib/server/agent/runtime.js')

let failed = 0
const check = (label, condition, extra) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}${extra === undefined ? '' : ` — ${extra}`}`)
  if (!condition) failed += 1
}
const appended = []
const agent = { id: 's-live', session: { append: (type, data) => appended.push({ type, data }) } }
const ctx = { get: (name) => (name === 'agents' ? { list: () => [agent] } : undefined) }
const call = async (body) => {
  const res = { code: 0, data: null, writeHead(code) { this.code = code }, end(body) { this.data = JSON.parse(body) } }
  await routeToolGovernanceTodos({}, res, { body, ctx })
  return res
}

let res = await call({ sessionId: 's-live', todos: [{ content: '建白模', status: 'in_progress' }, { content: '导出 GLB' }, { content: '' }] })
check('write: 200 and count', res.code === 200 && res.data.count === 2, JSON.stringify(res.data))
check('write: appends a todo/write event', appended.length === 1 && appended[0].type === 'todo/write' && appended[0].data.todos[1].status === 'pending')
const notice = takePendingTodoNotice('s-live')
check('write: 写入后给模型排一条一次性提醒（含条数）', notice?.count === 2, JSON.stringify(notice))
check('write: 提醒只消费一次', takePendingTodoNotice('s-live') === null)
res = await call({ sessionId: 's-missing', todos: [{ content: 'x' }] })
check('write: unknown live session is 404', res.code === 404, String(res.code))
check('write: 404 不排提醒', takePendingTodoNotice('s-missing') === null)
res = await call({ sessionId: 's-live', todos: [] })
check('write: empty list is 400', res.code === 400, String(res.code))
res = await call({ todos: [{ content: 'x' }] })
check('write: missing sessionId is 400', res.code === 400, String(res.code))
check('write: only one valid event was appended', appended.length === 1, String(appended.length))

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
