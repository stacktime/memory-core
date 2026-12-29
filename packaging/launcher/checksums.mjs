import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const output = path.resolve(here, '..', '..', 'dist', 'launcher')
const files = fs.readdirSync(output).filter((name) => /\.(exe|zip)$/.test(name)).sort()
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
fs.writeFileSync(path.join(output, 'SHA256SUMS-windows-x64'), `${lines.join('\n')}\n`)
console.log('wrote SHA256SUMS-windows-x64')
