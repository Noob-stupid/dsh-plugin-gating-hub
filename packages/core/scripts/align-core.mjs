// 只操作显式指定的停机 profile。无 --confirm 永远只读。
import { parseArgs } from 'node:util'
import { previewAlignment, applyAlignment } from '../lib/server/domain/core-alignment.js'
const { values } = parseArgs({ options: {
  profile: { type: 'string' }, framework: { type: 'string' }, name: { type: 'string' }, confirm: { type: 'string' },
} })
try {
  if (!values.profile || !values.framework || !values.name) throw new Error('Usage: --profile <stopped profile dir> --framework <framework node_modules> --name @deepseek-ai/dsh-... [--confirm <digest>]')
  const result = values.confirm ? applyAlignment(values) : previewAlignment(values)
  console.log(JSON.stringify(result, null, 2))
} catch (error) { console.error(error.message); process.exitCode = 1 }
