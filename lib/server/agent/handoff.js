// 用户显式预约的单次本地交接。会话号只用于防串件，不是 OS 用户之间的权限边界。
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dshHome } from '../infra/paths.js'

const dir = () => join(dshHome(), 'plugin-console', 'handoffs')
const limit = 256 * 1024
const digest = (value) => createHash('sha256').update(value).digest('hex')
function requestFile(from, composite) {
  return join(dir(), digest(JSON.stringify([from, composite])) + '.request')
}
function ticketFile(ticket) {
  if (!/^[a-f0-9-]{36}$/u.test(ticket)) throw new Error('Invalid ticket')
  return join(dir(), ticket + '.json')
}
function read(file) {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size > limit) throw new Error('Invalid handoff file')
  return JSON.parse(readFileSync(file, 'utf8'))
}
function save(file, data) {
  const text = JSON.stringify(data)
  if (Buffer.byteLength(text) > limit) throw new Error('Handoff exceeds 256 KiB')
  writeFileSync(file, text, { flag: 'wx', mode: 0o600 })
}
export function armHandoff({ from, to, composite, step, field, confirmed }, now = Date.now()) {
  if (confirmed !== true || from === to || ![from, to, composite, step, field].every((s) => typeof s === 'string' && s.trim() && s.length <= 160))
    throw new Error('Confirm one named field and specify different source and destination sessions')
  const request = { from, to, composite, step, field, ticket: randomUUID(), expires: now + 15 * 60_000 }
  mkdirSync(dir(), { recursive: true, mode: 0o700 })
  if (!lstatSync(dir()).isDirectory()) throw new Error('Expected local handoff directory')
  const file = requestFile(from, composite)
  if (existsSync(file) && read(file).expires <= now) unlinkSync(file)
  save(file, request)
  return { ticket: request.ticket, expires: request.expires }
}

export function offerHandoff(from, definition, values, now = Date.now()) {
  if (!from) return
  const file = requestFile(from, definition.name)
  if (!existsSync(file)) return
  const request = read(file)
  if (request.from !== from || request.composite !== definition.name) throw new Error('Handoff source mismatch')
  if (request.expires <= now) { unlinkSync(file); return }
  const source = definition.steps.find((step) => step.id === request.step)?.produces?.[request.field]
  if (!['text', 'json', 'value'].includes(source) || !Object.hasOwn(values[request.step] ?? {}, request.field))
    throw new Error('Ineligible handoff field; full results and content cannot be exported')
  const path = ticketFile(request.ticket)
  const value = values[request.step][request.field]
  if (value === undefined || value?.sensitive === true) throw new Error('Sensitive or missing artifact')
  save(path, { to: request.to, expires: now + 86400000, value })
  unlinkSync(file)
}

export function receiveHandoff(ticket, to, now = Date.now()) {
  const file = ticketFile(ticket)
  const data = read(file)
  if (!to || data.to !== to) throw new Error('Destination mismatch')
  if (!Number.isFinite(data.expires) || data.expires <= now) { unlinkSync(file); throw new Error('Expired handoff') }
  // 原子认领，防止两个消费者同时成功。
  const claimed = file + '.' + randomUUID()
  renameSync(file, claimed)
  try { return data.value } finally { unlinkSync(claimed) }
}

export function cancelHandoff({ from, composite, ticket }) {
  const path = ticketFile(ticket)
  const pending = requestFile(from, composite)
  if (existsSync(pending) && read(pending).ticket === ticket) unlinkSync(pending)
  if (existsSync(path)) unlinkSync(path)
}
