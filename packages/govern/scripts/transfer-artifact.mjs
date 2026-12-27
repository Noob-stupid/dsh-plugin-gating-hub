// No uploads or model calls. Only export a snapshot the user marked public.
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { listArtifacts } from '../lib/server/agent/artifact-store.js'
import { portableArtifact, prepareTransfer } from '../lib/server/agent/artifact-transfer.js'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(['id', 'purpose', 'sensitivity', 'file', 'to', 'confirm'].map(k => [k, { type: 'string' }])),
})
try {
  const [action] = positionals
  if (positionals.length !== 1) throw new Error('Expected one action')
  if (action === 'list') console.log(JSON.stringify(listArtifacts(), null, 2))
  else if (action === 'export' && values.file) {
    const packet = portableArtifact(values)
    writeFileSync(values.file, JSON.stringify(packet), { flag: 'wx', mode: 0o600 })
    console.log(JSON.stringify({ file: values.file, checksum: packet.checksum }))
  } else if (action === 'preview' && values.confirm === undefined || action === 'stage' && values.confirm) {
    console.log(JSON.stringify(prepareTransfer(values), null, 2))
  } else throw new Error('Expected list, export --file, preview or stage --confirm')
} catch (error) { console.error(error.message); process.exitCode = 1 }
