import { parseArgs } from 'node:util'
import { armHandoff, cancelHandoff, receiveHandoff } from '../lib/server/agent/handoff.js'
const { values, positionals: [action] } = parseArgs({ allowPositionals: true, options: {
  from: { type: 'string' }, to: { type: 'string' }, ticket: { type: 'string' }, composite: { type: 'string' },
  step: { type: 'string' }, field: { type: 'string' }, confirmed: { type: 'boolean' },
} })
try {
  if (action === 'arm') console.log(JSON.stringify(armHandoff(values)))
  else if (action === 'receive') console.log(JSON.stringify(receiveHandoff(values.ticket, values.to)))
  else if (action === 'cancel') cancelHandoff(values)
  else throw new Error('Expected arm, receive or cancel')
} catch (error) { console.error(error.message); process.exitCode = 1 }
