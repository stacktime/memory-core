import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import { ZipArchive } from 'archiver'
import AdmZip from 'adm-zip'
import { projectRoot } from '../../src/config.mjs'

const VERSION = JSON.parse(
  fs.readFileSync(path.join(projectRoot, 'adapters/dsh/plugin/package.json'), 'utf8'),
).version
const NODE_VERSION = process.version
const DIST = path.join(projectRoot, 'dist', 'desktop')

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : fallback
}

const platform = arg('platform', process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux')
const arch = arg('arch', platform === 'macos' ? 'arm64' : 'x64')
const includeModel = !process.argv.includes('--no-model')
const noArchive = process.argv.includes('--no-archive')

function log(message) {
  console.log(`[desktop build] ${message}`)
}

function copy(source, target) {
  fs.cpSync(source, target, { recursive: true, dereference: true })
}

async function download(url, target) {
  log(`download ${url}`)
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`download failed: ${response.status}`)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const stream = fs.createWriteStream(target)
  await new Promise((resolve, reject) => {
    response.body.pipeTo(new WritableStream({
      write(chunk) { stream.write(chunk) },
      close() { stream.end(resolve) },
      abort(reason) { reject(reason) },
    })).catch(reject)
  })
}

async function prepareRuntime(bundle) {
  const runtime = path.join(bundle, 'runtime')
  fs.mkdirSync(runtime, { recursive: true })
  if (platform === 'linux' && arch === 'x64') {
    fs.copyFileSync(process.execPath, path.join(runtime, 'node'))
    fs.chmodSync(path.join(runtime, 'node'), 0o755)
    return
  }
  const temp = path.join(bundle, '.node-temp')
  fs.mkdirSync(temp, { recursive: true })
  if (platform === 'windows') {
    const url = `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-win-${arch}.zip`
    const zipPath = path.join(temp, 'node.zip')
    await download(url, zipPath)
    new AdmZip(zipPath).extractAllTo(temp, true)
    const source = path.join(temp, `node-${NODE_VERSION}-win-${arch}`, 'node.exe')
    fs.copyFileSync(source, path.join(runtime, 'node.exe'))
    fs.rmSync(temp, { recursive: true, force: true })
    return
  }
  if (platform === 'macos') {
    const url = `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-darwin-${arch}.tar.gz`
    const tarPath = path.join(temp, 'node.tar.gz')
    await download(url, tarPath)
    execFileSync('tar', ['-xzf', tarPath, '-C', temp], { stdio: 'inherit' })
    const source = path.join(temp, `node-${NODE_VERSION}-darwin-${arch}`, 'bin', 'node')
    fs.copyFileSync(source, path.join(runtime, 'node'))
    fs.chmodSync(path.join(runtime, 'node'), 0o755)
    fs.rmSync(temp, { recursive: true, force: true })
    return
  }
  throw new Error(`unsupported runtime target: ${platform}-${arch}`)
}

function patchSharp(app) {
  if (platform === 'linux') return
  const file = path.join(app, 'node_modules', '@huggingface', 'transformers', 'dist', 'transformers.node.mjs')
  if (!fs.existsSync(file)) return
  const source = fs.readFileSync(file, 'utf8')
  const patched = source.replace(
    'import sharp from "sharp";',
    'let sharp = null; try { sharp = (await import("sharp")).default; } catch {}',
  )
  if (patched === source) throw new Error('sharp import patch point not found')
  fs.writeFileSync(file, patched)
}

function writeWrappers(bundle) {
  const shell = `#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
exec ./runtime/node ./app/bin/install.mjs --bundled "$@"
`
  if (platform === 'windows') {
    fs.writeFileSync(path.join(bundle, 'install.bat'), `@echo off\r
cd /d "%~dp0"\r
"runtime\\node.exe" "app\\bin\\install.mjs" --bundled %*\r
pause\r
`)
    return
  }
  const name = platform === 'macos' ? 'install.command' : 'install.sh'
  fs.writeFileSync(path.join(bundle, name), shell, { mode: 0o755 })
  fs.chmodSync(path.join(bundle, name), 0o755)
}

async function archiveBundle(bundle, output) {
  if (platform === 'windows') {
    const stream = fs.createWriteStream(output)
    const archive = new ZipArchive({ zlib: { level: 9 } })
    await new Promise((resolve, reject) => {
      stream.on('close', resolve)
      archive.on('error', reject)
      archive.pipe(stream)
      archive.directory(bundle, path.basename(bundle))
      archive.finalize()
    })
  } else {
    execFileSync('tar', ['-czf', output, '-C', path.dirname(bundle), path.basename(bundle)], { stdio: 'inherit' })
  }
}

async function writeChecksums() {
  const files = fs.readdirSync(DIST)
    .filter((name) => name.endsWith('.tar.gz') || name.endsWith('.zip'))
    .sort()
  const lines = []
  for (const name of files) {
    const hash = crypto.createHash('sha256')
    await new Promise((resolve, reject) => {
      const stream = fs.createReadStream(path.join(DIST, name))
      stream.on('data', (chunk) => hash.update(chunk))
      stream.on('error', reject)
      stream.on('end', resolve)
    })
    lines.push(`${hash.digest('hex')}  ${name}`)
  }
  fs.writeFileSync(path.join(DIST, 'SHA256SUMS'), `${lines.join('\n')}\n`)
}

async function build() {
  const bundle = path.join(DIST, `memory-core-${VERSION}-${platform}-${arch}`)
  fs.rmSync(bundle, { recursive: true, force: true })
  const app = path.join(bundle, 'app')
  fs.mkdirSync(app, { recursive: true })
  copy(path.join(projectRoot, 'bin'), path.join(app, 'bin'))
  copy(path.join(projectRoot, 'src'), path.join(app, 'src'))
  copy(path.join(projectRoot, 'node_modules'), path.join(app, 'node_modules'))
  fs.mkdirSync(path.join(app, 'config'), { recursive: true })
  fs.copyFileSync(path.join(projectRoot, 'config', 'default.json'), path.join(app, 'config', 'default.json'))
  fs.copyFileSync(path.join(projectRoot, 'package.json'), path.join(app, 'package.json'))
  for (const doc of ['INSTALL.md', 'README.md']) {
    if (fs.existsSync(path.join(projectRoot, doc))) fs.copyFileSync(path.join(projectRoot, doc), path.join(app, doc))
  }
  fs.mkdirSync(path.join(app, 'adapters', 'dsh', 'plugin'), { recursive: true })
  for (const file of fs.readdirSync(path.join(projectRoot, 'adapters', 'dsh', 'plugin'))) {
    if (file.endsWith('.tgz')) {
      fs.copyFileSync(
        path.join(projectRoot, 'adapters', 'dsh', 'plugin', file),
        path.join(app, 'adapters', 'dsh', 'plugin', file),
      )
    }
  }
  if (includeModel) {
    copy(
      path.join(projectRoot, 'data', 'models', 'qwen3-embedding-0.6b'),
      path.join(app, 'data', 'models', 'qwen3-embedding-0.6b'),
    )
  }
  patchSharp(app)
  await prepareRuntime(bundle)
  writeWrappers(bundle)
  if (!noArchive) {
    const ext = platform === 'windows' ? 'zip' : 'tar.gz'
    const output = path.join(DIST, `memory-core-${VERSION}-${platform}-${arch}.${ext}`)
    await archiveBundle(bundle, output)
    log(`artifact: ${output}`)
  }
  await writeChecksums()
  log(`bundle: ${bundle}`)
}

if (platform === 'all') {
  for (const target of [
    ['linux', 'x64'],
    ['windows', 'x64'],
    ['macos', 'arm64'],
  ]) {
    const child = execFileSync(process.execPath, [
      new URL(import.meta.url).pathname,
      '--platform', target[0],
      '--arch', target[1],
      ...(includeModel ? [] : ['--no-model']),
      ...(noArchive ? ['--no-archive'] : []),
    ], { stdio: 'inherit' })
  }
} else {
  await build()
}
