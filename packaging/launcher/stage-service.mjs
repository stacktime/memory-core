import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const target = path.join(here, 'service')
const items = [
  'bin',
  'src',
  'config',
  'adapters',
  'package.json',
  'package-lock.json',
  '.npmrc',
  'packaging/fetch-model.mjs',
]

fs.rmSync(target, { recursive: true, force: true })
fs.mkdirSync(target, { recursive: true })
for (const item of items) {
  const source = path.join(root, item)
  if (!fs.existsSync(source)) continue
  const destination = path.join(target, item)
  fs.cpSync(source, destination, { recursive: true })
}
const pluginDir = path.join(target, 'adapters', 'dsh', 'plugin')
if (fs.existsSync(pluginDir)) {
  for (const name of fs.readdirSync(pluginDir)) {
    if (name.endsWith('.tgz')) fs.rmSync(path.join(pluginDir, name), { force: true })
  }
}
fs.writeFileSync(path.join(target, '.service-version'), '0.3.18\n')
console.log(`staged service -> ${target}`)
