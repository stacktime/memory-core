import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import yaml from 'js-yaml'
import { projectRoot } from '../src/config.mjs'

function parseArgs(argv) {
  const out = {
    profile: 'web',
    model: true,
    service: true,
    plugin: true,
    bundled: false,
    rotate: false,
    dryRun: false,
    mirror: 'https://hf-mirror.com',
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--profile') out.profile = argv[++i]
    else if (arg === '--no-model') out.model = false
    else if (arg === '--no-service') out.service = false
    else if (arg === '--no-plugin') out.plugin = false
    else if (arg === '--bundled') out.bundled = true
    else if (arg === '--rotate-token') out.rotate = true
    else if (arg === '--token') out.token = argv[++i]
    else if (arg === '--dry-run') out.dryRun = true
    else if (arg === '--mirror') out.mirror = argv[++i]
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const home = os.homedir()
const dshHome = process.env.DSH_HOME || path.join(home, '.dsh')
const credentialsPath = path.join(dshHome, '.credentials.yaml')
const localConfigPath = path.join(projectRoot, 'config', 'local.json')
const modelDir = path.join(projectRoot, 'data', 'models', 'qwen3-embedding-0.6b')
let baseUrl = 'http://127.0.0.1:7801'

function log(message) {
  console.log(`[memory-core install] ${message}`)
}

function run(command, commandArgs, options = {}) {
  log(`$ ${command} ${commandArgs.join(' ')}`)
  const cmdScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)
  const executable = cmdScript ? (process.env.ComSpec ?? 'cmd.exe') : command
  const args = cmdScript
    ? ['/d', '/s', '/c', [command, ...commandArgs].map((value) => {
        const text = String(value)
        return /[\s"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
      }).join(' ')]
    : commandArgs
  execFileSync(executable, args, { stdio: 'inherit', ...options, shell: false })
}

function commandName(name) {
  if (process.platform !== 'win32') return name
  if (name === 'npm' || name === 'dsh') return `${name}.cmd`
  if (name === 'curl') return 'curl.exe'
  return name
}

function stamp() {
  return new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
}

function backup(file) {
  if (!fs.existsSync(file)) return null
  const target = `${file}.bak-install-${stamp()}`
  fs.copyFileSync(file, target)
  fs.chmodSync(target, 0o600)
  return target
}

function findDshBinary() {
  const explicit = process.env.DSH_BIN
  if (explicit && fs.existsSync(explicit)) return explicit
  const candidates = []
  if (process.platform === 'win32') {
    candidates.push(
      path.join(process.env.APPDATA ?? '', 'npm', 'dsh.cmd'),
      path.join(process.env.ProgramFiles ?? '', 'nodejs', 'dsh.cmd'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'dsh', 'dsh.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'pnpm', 'dsh.cmd'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Volta', 'bin', 'dsh.exe'),
      path.join(home, '.volta', 'bin', 'dsh.exe'),
      path.join(home, 'scoop', 'shims', 'dsh.cmd'),
      path.join(process.env.ProgramData ?? '', 'chocolatey', 'bin', 'dsh.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Links', 'dsh.exe'),
    )
  } else {
    candidates.push(
      '/opt/homebrew/bin/dsh',
      '/usr/local/bin/dsh',
      path.join(home, '.local', 'bin', 'dsh'),
      path.join(home, '.npm-global', 'bin', 'dsh'),
      path.join(home, '.volta', 'bin', 'dsh'),
      path.join(home, '.asdf', 'shims', 'dsh'),
      path.join(home, '.bun', 'bin', 'dsh'),
      path.join(home, '.local', 'share', 'pnpm', 'dsh'),
      '/snap/bin/dsh',
    )
  }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  try {
    const locator = process.platform === 'win32' ? 'where' : 'which'
    const bin = execFileSync(locator, ['dsh'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0]
    if (bin && fs.existsSync(bin)) return fs.realpathSync(bin)
  } catch {
    // fall through to the directory scan
  }
  const roots = process.platform === 'win32'
    ? [path.join(process.env.LOCALAPPDATA ?? '', 'Programs'), process.env.ProgramFiles ?? '']
    : process.platform === 'darwin'
      ? ['/Applications', path.join(home, 'Applications')]
      : ['/opt', '/usr/local', path.join(home, '.local')]
  const names = process.platform === 'win32' ? ['dsh.cmd', 'dsh.exe', 'dsh'] : ['dsh']
  const visit = (dir, depth) => {
    if (!dir || depth < 0 || !fs.existsSync(dir)) return null
    for (const name of names) {
      const candidate = path.join(dir, name)
      if (fs.existsSync(candidate)) return candidate
    }
    if (depth === 0) return null
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const found = visit(path.join(dir, entry.name), depth - 1)
        if (found) return found
      }
    } catch {}
    return null
  }
  for (const root of roots) {
    const found = visit(root, 4)
    if (found) return found
  }
  return null
}

async function health() {
  try {
    const res = await fetch(`${baseUrl}/v1/health`, { signal: AbortSignal.timeout(1500) })
    return res.ok
  } catch {
    return false
  }
}

async function waitHealth(seconds = 15) {
  for (let i = 0; i < seconds * 2; i += 1) {
    if (await health()) return true
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

function ensureLocalConfig(token) {
  const existing = fs.existsSync(localConfigPath)
    ? JSON.parse(fs.readFileSync(localConfigPath, 'utf8'))
    : {}
  const next = {
    ...existing,
    server: {
      host: '127.0.0.1',
      port: 7801,
      ...(existing.server ?? {}),
      token,
    },
  }
  if (args.dryRun) {
    log(`would write ${localConfigPath} (server.token set)`)
    return
  }
  const saved = backup(localConfigPath)
  if (saved) log(`config backup: ${saved}`)
  fs.mkdirSync(path.dirname(localConfigPath), { recursive: true })
  fs.writeFileSync(localConfigPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
  fs.chmodSync(localConfigPath, 0o600)
  log(`updated ${localConfigPath}`)
}

function refreshBaseUrl() {
  try {
    const cfg = JSON.parse(fs.readFileSync(localConfigPath, 'utf8'))
    const host = cfg.server?.host && cfg.server.host !== '0.0.0.0' ? cfg.server.host : '127.0.0.1'
    const port = Number(cfg.server?.port ?? 7801)
    baseUrl = `http://${host}:${port}`
  } catch {}
}

function readLocalToken() {
  try {
    return JSON.parse(fs.readFileSync(localConfigPath, 'utf8')).server?.token ?? null
  } catch {
    return null
  }
}

function ensureCredential() {
  let doc = { version: 1, refs: {}, records: {} }
  if (fs.existsSync(credentialsPath)) {
    const parsed = yaml.load(fs.readFileSync(credentialsPath, 'utf8'))
    if (parsed && typeof parsed === 'object') doc = parsed
  }
  doc.version = 1
  doc.refs = doc.refs ?? {}
  let token = args.token || process.env.MEMORY_CORE_TOKEN || doc.refs.MEMORY_CORE_TOKEN || readLocalToken()
  if (!token || args.rotate) token = crypto.randomBytes(32).toString('hex')
  doc.refs.MEMORY_CORE_TOKEN = token
  if (!args.dryRun) {
    fs.mkdirSync(path.dirname(credentialsPath), { recursive: true })
    const saved = backup(credentialsPath)
    if (saved) log(`credentials backup: ${saved}`)
    fs.writeFileSync(credentialsPath, yaml.dump(doc, { lineWidth: -1 }), { mode: 0o600 })
    fs.chmodSync(credentialsPath, 0o600)
    log(`credential MEMORY_CORE_TOKEN stored in ${credentialsPath}`)
  } else {
    log(`would store credential MEMORY_CORE_TOKEN in ${credentialsPath}`)
  }
  return token
}

function localToken() {
  let token = args.token || process.env.MEMORY_CORE_TOKEN || readLocalToken()
  if (!token) token = crypto.randomBytes(32).toString('hex')
  return token
}

function fetchModel() {
  if (!args.model) {
    log('skip embedding model (FTS-only)')
    return
  }
  if (fs.existsSync(path.join(modelDir, 'onnx', 'model_quantized.onnx'))) {
    log('embedding model already present')
    return
  }
  try {
    execFileSync(commandName('curl'), ['--version'], { stdio: 'ignore' })
  } catch {
    log('curl not found; skip model download')
    return
  }
  const base = `${args.mirror}/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main`
  fs.mkdirSync(path.join(modelDir, 'onnx'), { recursive: true })
  for (const file of ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'added_tokens.json', 'vocab.json', 'merges.txt']) {
    const target = path.join(modelDir, file)
    if (fs.existsSync(target)) continue
    log(`download ${file}`)
    execFileSync(commandName('curl'), ['-fL', '--retry', '5', '--retry-all-errors', `${base}/${file}`, '-o', target], { stdio: 'inherit' })
  }
  log('download qwen3 model_quantized.onnx (~601MB)')
  execFileSync(commandName('curl'), [
    '-fL', '--retry', '10', '--retry-all-errors', '-C', '-',
    `${base}/onnx/model_quantized.onnx`,
    '-o', path.join(modelDir, 'onnx', 'model_quantized.onnx'),
  ], { stdio: 'inherit' })
}

function installPlugin(dshBin) {
  if (!args.plugin) {
    log('skip plugin install')
    return
  }
  const pluginDir = path.join(projectRoot, 'adapters', 'dsh', 'plugin')
  if (!args.bundled) run(commandName('npm'), ['pack'], { cwd: pluginDir })
  const tgz = fs.readdirSync(pluginDir)
    .filter((name) => name.endsWith('.tgz'))
    .sort((a, b) => fs.statSync(path.join(pluginDir, b)).mtimeMs - fs.statSync(path.join(pluginDir, a)).mtimeMs)
    .at(0)
  if (!tgz) throw new Error('plugin package was not created')
  run(dshBin ?? commandName('dsh'), ['plugin', '--profile', args.profile, 'add', path.join(pluginDir, tgz)], {
    cwd: projectRoot,
  })
  log(`plugin ${tgz} installed into profile ${args.profile}`)
}

function installWindowsStartup() {
  const runtimeNode = path.join(projectRoot, '..', 'runtime', 'node.exe')
  const supervisorScript = path.join(projectRoot, 'bin', 'supervise.mjs')
  const vbs = `Set sh = CreateObject("WScript.Shell")\r
sh.Run """${runtimeNode}"" ""${supervisorScript}""", 0, False\r
`
  const appVbs = path.join(projectRoot, 'start-memory-core.vbs')
  fs.writeFileSync(appVbs, vbs, { mode: 0o600 })
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
  const startupDir = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
  fs.mkdirSync(startupDir, { recursive: true })
  const startupVbs = path.join(startupDir, 'memory-core.vbs')
  fs.writeFileSync(startupVbs, vbs, { mode: 0o600 })
  log(`Windows startup entry: ${startupVbs}`)
  spawn('wscript.exe', [appVbs], { detached: true, stdio: 'ignore' }).unref()
}

function systemdAvailable() {
  try {
    execFileSync('systemctl', ['--user', 'show-environment'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function installSystemd() {
  const dir = path.join(home, '.config', 'systemd', 'user')
  const file = path.join(dir, 'memory-core.service')
  const unit = `[Unit]
Description=Memory Core local memory service
After=network.target

[Service]
Type=simple
WorkingDirectory=${projectRoot}
ExecStart=${process.execPath} ${path.join(projectRoot, 'bin', 'server.mjs')}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
`
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, unit, { mode: 0o644 })
  log(`systemd user unit: ${file}`)
  run('systemctl', ['--user', 'daemon-reload'])
  run('systemctl', ['--user', 'enable', '--now', 'memory-core.service'])
  try {
    run('loginctl', ['enable-linger', process.env.USER || os.userInfo().username], { stdio: 'ignore' })
  } catch {
    log('loginctl enable-linger unavailable; service may stop after logout (run it manually if needed)')
  }
}

function installLaunchd() {
  const dir = path.join(home, 'Library', 'LaunchAgents')
  const file = path.join(dir, 'com.memory-core.service.plist')
  const esc = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.memory-core.service</string>
  <key>ProgramArguments</key><array><string>${esc(process.execPath)}</string><string>${esc(path.join(projectRoot, 'bin', 'server.mjs'))}</string></array>
  <key>WorkingDirectory</key><string>${esc(projectRoot)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${esc(path.join(projectRoot, 'data', 'service.log'))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(projectRoot, 'data', 'service.log'))}</string>
</dict></plist>
`
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, plist)
  log(`launchd agent: ${file}`)
  try { run('launchctl', ['unload', file], { stdio: 'ignore' }) } catch {}
  run('launchctl', ['load', '-w', file])
}

async function startSupervisor() {
  const logPath = path.join(projectRoot, 'data', 'supervisor.log')
  fs.mkdirSync(path.dirname(logPath), { recursive: true })
  const fd = fs.openSync(logPath, 'a', 0o600)
  const child = spawn(process.execPath, [path.join(projectRoot, 'bin', 'supervise.mjs')], {
    cwd: projectRoot,
    env: process.env,
    detached: true,
    stdio: ['ignore', fd, fd],
  })
  child.unref()
  fs.closeSync(fd)
  log(`supervisor started pid=${child.pid}; log: ${logPath}`)
}

async function installService() {
  if (!args.service) {
    log('skip service install')
    return
  }
  if (await health()) {
    log(`service already healthy at ${baseUrl}; skip starting another instance`)
    return
  }
  if (process.platform === 'win32') {
    installWindowsStartup()
  } else if (process.platform === 'linux' && systemdAvailable()) {
    installSystemd()
  } else if (process.platform === 'darwin') {
    installLaunchd()
  } else {
    await startSupervisor()
  }
  if (await waitHealth(20)) {
    log(`service healthy at ${baseUrl}`)
  } else {
    log('service did not become healthy; check data/supervisor.log or system service logs')
  }
}

async function main() {
  const [nodeMajor, nodeMinor, nodePatch] = process.versions.node.split('.').map(Number)
  const supported = (nodeMajor === 24 && (nodeMinor > 22 || (nodeMinor === 22 && nodePatch >= 3)))
    || (nodeMajor === 26 && (nodeMinor > 13 || (nodeMinor === 13 && nodePatch >= 1)))
  if (!supported) {
    throw new Error('Node.js 24.22.3+ or 26.13.1+ is required')
  }
  const dshBin = findDshBinary()
  if (args.plugin && !dshBin) throw new Error('dsh is not installed; use --no-plugin for a core-only install')
  log(`project: ${projectRoot}`)
  log(`DSH_HOME: ${dshHome}`)
  if (!args.dryRun && !args.bundled) run(commandName('npm'), ['install'], { cwd: projectRoot })
  if (!args.dryRun) {
    if (!args.bundled) fetchModel()
    else if (fs.existsSync(path.join(modelDir, 'onnx', 'model_quantized.onnx'))) {
      log('bundled embedding model found')
    } else {
      log('bundled model missing; FTS-only')
    }
  } else if (args.model) {
    log(`would prepare embedding model in ${modelDir}`)
  } else {
    log('would skip embedding model (FTS-only)')
  }
  const token = dshBin ? ensureCredential() : localToken()
  ensureLocalConfig(token)
  refreshBaseUrl()
  if (!args.dryRun) {
    installPlugin(dshBin)
  } else if (args.plugin) {
    log(`would install plugin into profile ${args.profile}`)
  } else {
    log('would skip plugin install')
  }
  if (!args.dryRun) {
    await installService()
  } else if (args.service) {
    log('would install/start persistent service')
  } else {
    log('would skip service install')
  }
  log('done; refresh the DSH settings page and open Memory Core')
}

await main()
