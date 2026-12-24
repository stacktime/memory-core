import fs from 'node:fs'
import path from 'node:path'
import { projectRoot } from '../../../src/config.mjs'

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : fallback
}

const platform = arg('platform', process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux')
const arch = arg('arch', platform === 'macos' ? 'arm64' : 'x64')
const version = JSON.parse(fs.readFileSync(path.join(projectRoot, 'adapters/dsh/plugin/package.json'), 'utf8')).version
const source = path.join(projectRoot, 'dist', 'desktop', `memory-core-${version}-${platform}-${arch}`)
const payload = path.join(projectRoot, 'packaging', 'desktop', 'installer', 'payload')

if (!fs.existsSync(source)) throw new Error(`missing desktop bundle: ${source}`)
fs.rmSync(payload, { recursive: true, force: true })
fs.mkdirSync(payload, { recursive: true })
fs.cpSync(path.join(source, 'app'), path.join(payload, 'app'), { recursive: true })
fs.cpSync(path.join(source, 'runtime'), path.join(payload, 'runtime'), { recursive: true })
console.log(`payload ready: ${payload}`)
