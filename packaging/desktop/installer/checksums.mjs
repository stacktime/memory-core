import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const output = path.resolve(here, '..', '..', '..', 'dist', 'installer')
const platform = process.argv[2] ?? 'linux'
const arch = process.argv[3] ?? 'x64'
const archPattern = arch === 'x64' ? /(x64|x86_64|amd64)/ : new RegExp(arch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
const files = fs.readdirSync(output)
  .filter((name) => name.startsWith('memory-core-setup-')
    && name.includes(`-${platform}-`)
    && archPattern.test(name)
    && !name.endsWith('.blockmap'))
  .sort()
const lines = []
for (const name of files) {
  const hash = crypto.createHash('sha256')
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(path.join(output, name))
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', resolve)
  })
  lines.push(`${hash.digest('hex')}  ${name}`)
}
fs.writeFileSync(path.join(output, `SHA256SUMS-${platform}-${arch}`), `${lines.join('\n')}\n`)
console.log(`wrote SHA256SUMS-${platform}-${arch}`)
