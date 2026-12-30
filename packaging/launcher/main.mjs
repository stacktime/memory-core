import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, net, session, shell } from 'electron'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isWin = process.platform === 'win32'
const installRoot = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'MemoryCore')
const appDir = path.join(installRoot, 'app')
const runtimeDir = path.join(installRoot, 'runtime')
const modelDir = path.join(installRoot, 'models', 'qwen3-embedding-0.6b')
const runtimeNode = path.join(runtimeDir, isWin ? 'node.exe' : 'node')
const runtimeNpm = path.join(runtimeDir, isWin ? 'npm.cmd' : 'bin/npm')
const sourceVersion = '0.3.22'
const sourceUrls = [
  `https://codeload.github.com/stacktime/memory-core/zip/refs/tags/v${sourceVersion}`,
  `https://github.com/stacktime/memory-core/archive/refs/tags/v${sourceVersion}.zip`,
]
const pluginUrl = `https://github.com/stacktime/memory-core/releases/download/v${sourceVersion}/dsh-memory-core-${sourceVersion}.tgz`
const supportedNode = (version) => {
  const [maj, min, patch] = String(version).replace(/^v/, '').split('.').map(Number)
  return (maj === 24 && (min > 22 || (min === 22 && patch >= 3)))
    || (maj === 26 && (min > 13 || (min === 13 && patch >= 1)))
}

let chosenDsh = null
let serviceProcess = null

function logFile(message) {
  try {
    const dir = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'MemoryCore')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'launcher.log'), `[${new Date().toISOString()}] ${message}\n`)
  } catch {}
}

function crash(error) {
  logFile(error?.stack ?? String(error))
  if (app.isReady()) {
    try { dialog.showErrorBox('Memory Core Launcher 启动失败', `${error?.message ?? error}\n\n日志：${path.join(process.env.LOCALAPPDATA ?? '', 'MemoryCore', 'launcher.log')}`) } catch {}
  }
}

process.on('uncaughtException', crash)
process.on('unhandledRejection', (error) => crash(error instanceof Error ? error : new Error(String(error))))

function extraPath() {
  const values = (process.env.PATH ?? '').split(path.delimiter)
  if (isWin) {
    values.unshift(
      path.join(process.env.APPDATA ?? '', 'npm'),
      path.join(process.env.ProgramFiles ?? '', 'nodejs'),
      path.join(process.env.LOCALAPPDATA ?? '', 'pnpm'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Volta', 'bin'),
    )
  }
  return [...new Set(values.filter(Boolean))].join(path.delimiter)
}

function which(name) {
  try {
    const locator = isWin ? 'where' : 'which'
    const out = spawnSync(locator, [name], { encoding: 'utf8', env: { ...process.env, PATH: extraPath() } })
    if (out.status !== 0) return null
    return String(out.stdout).trim().split(/\r?\n/)[0] || null
  } catch {
    return null
  }
}

function versionOf(command) {
  try {
    const out = spawnSync(command, ['--version'], { encoding: 'utf8', env: { ...process.env, PATH: extraPath() } })
    return out.status === 0 ? String(out.stdout).trim().split(/\s+/).pop() : null
  } catch {
    return null
  }
}

function dshPath() {
  if (chosenDsh && fs.existsSync(chosenDsh)) return chosenDsh
  if (process.env.DSH_BIN && fs.existsSync(process.env.DSH_BIN)) return process.env.DSH_BIN
  const candidates = [
    path.join(process.env.APPDATA ?? '', 'npm', 'dsh.cmd'),
    path.join(process.env.ProgramFiles ?? '', 'nodejs', 'dsh.cmd'),
    path.join(process.env.LOCALAPPDATA ?? '', 'pnpm', 'dsh.cmd'),
    path.join(process.env.LOCALAPPDATA ?? '', 'Volta', 'bin', 'dsh.exe'),
    path.join(os.homedir(), '.volta', 'bin', 'dsh.exe'),
    path.join(os.homedir(), 'scoop', 'shims', 'dsh.cmd'),
    path.join(process.env.ProgramData ?? '', 'chocolatey', 'bin', 'dsh.exe'),
    path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Links', 'dsh.exe'),
  ]
  for (const candidate of candidates) if (candidate && fs.existsSync(candidate)) return candidate
  const found = which('dsh')
  if (found) return found
  return null
}

function log(sender, message) {
  sender?.send('launcher:log', `${message}\n`)
}

function extractZip(zipPath, destination, sender) {
  fs.rmSync(destination, { recursive: true, force: true })
  fs.mkdirSync(destination, { recursive: true })
  log(sender, `解压 ${path.basename(zipPath)}`)
  const tar = spawnSync(isWin ? 'tar.exe' : 'tar', ['-xf', zipPath, '-C', destination], {
    encoding: 'utf8',
    windowsHide: true,
  })
  if (tar.status === 0) return
  log(sender, `tar 解压失败（${tar.status ?? '-'}），尝试 PowerShell`)
  const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const quote = (value) => String(value).replaceAll("'", "''")
  const command = `Expand-Archive -LiteralPath '${quote(zipPath)}' -DestinationPath '${quote(destination)}' -Force`
  const fallback = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    windowsHide: true,
  })
  if (fallback.status !== 0) {
    throw new Error(`解压失败：${tar.stderr || fallback.stderr || 'tar/PowerShell 都不可用'}`)
  }
}

async function download(url, target, sender) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const temp = `${target}.part`
    try {
      log(sender, `下载 ${url}`)
      log(sender, '使用 Electron 网络栈（跟随系统代理）下载')
      const res = await net.fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60 * 1000) })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(temp))
      fs.renameSync(temp, target)
      return
    } catch (err) {
      fs.rmSync(temp, { force: true })
      if (attempt === 3) throw err
      log(sender, `下载中断，重试 ${attempt}/3（${err?.message ?? err}）`)
    }
  }
}

async function proxyEnvironment(sender) {
  try {
    const resolved = await session.defaultSession.resolveProxy('https://registry.npmjs.org')
    log(sender, `系统代理：${resolved || 'DIRECT'}`)
    const proxy = resolved.split(';').map((item) => item.trim()).find((item) => /^PROXY\s+/i.test(item))
    if (!proxy) return {}
    const address = proxy.replace(/^PROXY\s+/i, '').trim()
    const url = `http://${address}`
    return {
      HTTP_PROXY: url,
      HTTPS_PROXY: url,
      npm_config_proxy: url,
      npm_config_https_proxy: url,
    }
  } catch (err) {
    log(sender, `读取系统代理失败：${err?.message ?? err}`)
    return {}
  }
}

function npmPath() {
  if (fs.existsSync(runtimeNpm)) return runtimeNpm
  return which('npm')
}

function quoteWin(value) {
  const text = String(value)
  return /[\s"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function nodeInfo() {
  if (fs.existsSync(runtimeNode)) {
    const version = versionOf(runtimeNode)
    return { path: runtimeNode, version, supported: supportedNode(version) }
  }
  const node = which('node')
  if (!node) return null
  const version = versionOf(node)
  return { path: node, version, supported: supportedNode(version) }
}

function run(command, args, { cwd, sender, env } = {}) {
  log(sender, `$ ${command} ${args.join(' ')}`)
  const cmdScript = isWin && /\.(cmd|bat)$/i.test(command)
  const executable = cmdScript ? (process.env.ComSpec ?? 'cmd.exe') : command
  const spawnArgs = cmdScript
    ? ['/d', '/s', '/c', [command, ...args].map(quoteWin).join(' ')]
    : args
  return new Promise((resolve) => {
    const child = spawn(executable, spawnArgs, {
      cwd,
      env: { ...process.env, PATH: extraPath(), ...env },
      shell: false,
      windowsHide: true,
    })
    child.stdout.on('data', (chunk) => log(sender, chunk.toString().trimEnd()))
    child.stderr.on('data', (chunk) => log(sender, chunk.toString().trimEnd()))
    child.on('error', (err) => resolve({ ok: false, error: err.message }))
    child.on('exit', (code) => resolve({ ok: code === 0, code }))
  })
}

async function ensureNode(sender) {
  const existing = nodeInfo()
  if (existing?.supported) {
    if (!fs.existsSync(runtimeNode)) {
      fs.mkdirSync(runtimeDir, { recursive: true })
      fs.copyFileSync(existing.path, runtimeNode)
    }
    return existing
  }
  if (!fs.existsSync(runtimeNode)) {
    throw new Error('没有可用 Node。请先下载 Node 24.22.3（推荐）或 26.13.1。')
  }
  return nodeInfo()
}

async function installNodeVersion(version, sender) {
  const temp = path.join(installRoot, '.node-download.zip')
  const bases = [
    `https://nodejs.org/dist/v${version}`,
    `https://npmmirror.com/mirrors/node/v${version}`,
  ]
  let lastError = null
  for (const base of bases) {
    try {
      await download(`${base}/node-v${version}-win-x64.zip`, temp, sender)
      lastError = null
      break
    } catch (err) {
      lastError = err
      log(sender, `Node 源失败，尝试镜像：${err?.message ?? err}`)
    }
  }
  if (lastError) throw lastError
  const tempDir = path.join(installRoot, '.node-extract')
  extractZip(temp, tempDir, sender)
  const root = fs.readdirSync(tempDir, { withFileTypes: true }).find((entry) => entry.isDirectory())
  if (!root) throw new Error('Node zip 结构异常')
  fs.rmSync(runtimeDir, { recursive: true, force: true })
  fs.cpSync(path.join(tempDir, root.name), runtimeDir, { recursive: true })
  fs.rmSync(temp, { force: true })
  fs.rmSync(tempDir, { recursive: true, force: true })
  log(sender, `Node ${version} 已安装到 ${runtimeDir}`)
}

async function ensureApp(sender) {
  const marker = path.join(appDir, '.service-version')
  if (fs.existsSync(path.join(appDir, 'bin', 'install.mjs')) && fs.existsSync(marker)
    && fs.readFileSync(marker, 'utf8').trim() === sourceVersion) return
  const preserve = path.join(installRoot, '.preserve')
  fs.rmSync(preserve, { recursive: true, force: true })
  if (fs.existsSync(path.join(appDir, 'data'))) {
    fs.mkdirSync(path.dirname(path.join(preserve, 'data')), { recursive: true })
    fs.cpSync(path.join(appDir, 'data'), path.join(preserve, 'data'), { recursive: true })
  }
  if (fs.existsSync(path.join(appDir, 'config', 'local.json'))) {
    fs.mkdirSync(preserve, { recursive: true })
    fs.cpSync(path.join(appDir, 'config', 'local.json'), path.join(preserve, 'local.json'))
  }
  const temp = path.join(installRoot, '.service.zip')
  let lastError = null
  for (const url of sourceUrls) {
    try {
      await download(url, temp, sender)
      lastError = null
      break
    } catch (err) {
      lastError = err
      log(sender, `GitHub 源码源失败，尝试下一个：${err?.message ?? err}`)
    }
  }
  if (lastError) throw lastError
  const tempDir = path.join(installRoot, '.service-extract')
  extractZip(temp, tempDir, sender)
  const root = fs.readdirSync(tempDir, { withFileTypes: true }).find((entry) => entry.isDirectory())
  if (!root) throw new Error('服务源码结构异常')
  const source = path.join(tempDir, root.name)
  fs.rmSync(appDir, { recursive: true, force: true })
  fs.mkdirSync(appDir, { recursive: true })
  for (const item of ['bin', 'src', 'config', 'adapters', 'package.json', 'package-lock.json', '.npmrc', 'packaging']) {
    if (!fs.existsSync(path.join(source, item))) continue
    fs.cpSync(path.join(source, item), path.join(appDir, item), { recursive: true })
  }
  fs.writeFileSync(marker, `${sourceVersion}\n`)
  if (fs.existsSync(path.join(preserve, 'data'))) {
    fs.cpSync(path.join(preserve, 'data'), path.join(appDir, 'data'), { recursive: true })
  }
  if (fs.existsSync(path.join(preserve, 'local.json'))) {
    fs.mkdirSync(path.join(appDir, 'config'), { recursive: true })
    fs.cpSync(path.join(preserve, 'local.json'), path.join(appDir, 'config', 'local.json'))
  }
  fs.rmSync(preserve, { recursive: true, force: true })
  fs.rmSync(temp, { force: true })
  fs.rmSync(tempDir, { recursive: true, force: true })
  const pluginDir = path.join(appDir, 'adapters', 'dsh', 'plugin')
  fs.mkdirSync(pluginDir, { recursive: true })
  await download(pluginUrl, path.join(pluginDir, `dsh-memory-core-${sourceVersion}.tgz`), sender)
}

async function downloadModel(sender) {
  const files = [
    'config.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'special_tokens_map.json',
    'added_tokens.json',
    'vocab.json',
    'merges.txt',
    'onnx/model_quantized.onnx',
  ]
  const bases = [
    'https://hf-mirror.com/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main',
    'https://huggingface.co/onnx-community/Qwen3-Embedding-0.6B-ONNX/resolve/main',
  ]
  for (const file of files) {
    const target = path.join(modelDir, file)
    if (fs.existsSync(target)) continue
    let lastError = null
    for (const base of bases) {
      try {
        await download(`${base}/${file}`, target, sender)
        lastError = null
        break
      } catch (err) {
        lastError = err
        log(sender, `模型源失败，尝试下一个：${err?.message ?? err}`)
      }
    }
    if (lastError) throw lastError
  }
}

function writeConfig({ port, dbPath, token }) {
  const file = path.join(appDir, 'config', 'local.json')
  const existing = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const resolvedToken = token || existing.server?.token || crypto.randomUUID().replaceAll('-', '')
  const next = {
    ...existing,
    server: {
      ...(existing.server ?? {}),
      host: '127.0.0.1',
      port: Number(port) || 7801,
      token: resolvedToken,
    },
    embedding: {
      ...(existing.embedding ?? {}),
      localModelPath: modelDir,
    },
    ...(dbPath ? { db: { ...(existing.db ?? {}), path: dbPath } } : {}),
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`)
  return resolvedToken
}

function autostartFile() {
  return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
    'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'memory-core.vbs')
}

function setAutostart(enabled) {
  const file = autostartFile()
  if (!enabled) {
    fs.rmSync(file, { force: true })
    return
  }
  const vbs = `Set sh = CreateObject("WScript.Shell")\r
sh.Run """${runtimeNode}"" ""${path.join(appDir, 'bin', 'supervise.mjs')}""", 0, False\r
`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, vbs)
}

async function healthy(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/v1/health`, { signal: AbortSignal.timeout(1500) })
    return res.ok
  } catch {
    return false
  }
}

async function waitHealthy(port) {
  for (let i = 0; i < 40; i += 1) {
    if (await healthy(port)) return true
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

function startService() {
  const logFd = fs.openSync(path.join(installRoot, 'launcher-service.log'), 'a')
  serviceProcess = spawn(runtimeNode, [path.join(appDir, 'bin', 'supervise.mjs')], {
    cwd: appDir,
    env: { ...process.env, PATH: extraPath() },
    detached: true,
    stdio: ['ignore', logFd, logFd],
  })
  serviceProcess.unref()
  fs.closeSync(logFd)
}

function stopService() {
  try {
    const pid = Number(fs.readFileSync(path.join(appDir, 'data', 'supervisor.pid'), 'utf8'))
    if (pid) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {}
  serviceProcess = null
}

function info() {
  const node = nodeInfo()
  const port = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(appDir, 'config', 'local.json'), 'utf8')).server?.port ?? 7801 } catch { return 7801 }
  })()
  return {
    node,
    npm: npmPath(),
    dsh: dshPath(),
    installed: fs.existsSync(path.join(appDir, 'bin', 'install.mjs')),
    healthy: false,
    model: fs.existsSync(path.join(modelDir, 'onnx', 'model_quantized.onnx')),
    modelPath: modelDir,
    autostart: fs.existsSync(autostartFile()),
    port,
    dbPath: (() => { try { return JSON.parse(fs.readFileSync(path.join(appDir, 'config', 'local.json'), 'utf8')).db?.path ?? '' } catch { return '' } })(),
  }
}

async function diagnose() {
  const node = nodeInfo()
  const dsh = dshPath()
  const installed = fs.existsSync(path.join(appDir, 'bin', 'install.mjs'))
  const port = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(appDir, 'config', 'local.json'), 'utf8')).server?.port ?? 7801 } catch { return 7801 }
  })()
  const running = await healthy(port)
  const hasModel = fs.existsSync(path.join(modelDir, 'onnx', 'model_quantized.onnx'))
  const autostart = fs.existsSync(autostartFile())
  const checks = [
    {
      id: 'node',
      title: 'Node.js 运行时',
      state: node?.supported ? 'ok' : 'bad',
      detail: node ? `${node.version}${node.supported ? '（满足要求）' : '（版本过低）'}` : '未找到；需要 24.22.3+ 或 26.13.1+',
      action: 'node',
      optional: false,
    },
    {
      id: 'dsh',
      title: 'DSH 桥接',
      state: dsh ? 'ok' : 'warn',
      detail: dsh || '未找到 dsh；仍可只安装核心服务，但不会自动采集/注入',
      action: 'dsh',
      optional: false,
    },
    {
      id: 'core',
      title: 'Memory Core 服务',
      state: installed ? 'ok' : 'bad',
      detail: installed ? `已安装：${appDir}` : '尚未安装',
      action: 'core',
      optional: false,
    },
    {
      id: 'service',
      title: '服务运行状态',
      state: running ? 'ok' : installed ? 'warn' : 'bad',
      detail: running ? `运行中：http://127.0.0.1:${port}` : installed ? '已安装，但健康检查失败' : '安装 core 后启动',
      action: 'service',
      optional: false,
    },
    {
      id: 'model',
      title: 'Qwen3-Embedding 模型',
      state: hasModel ? 'ok' : 'optional',
      detail: hasModel ? modelDir : '未下载；跳过则使用 FTS 检索（可选）',
      action: 'model',
      optional: true,
    },
    {
      id: 'autostart',
      title: 'Windows 登录自启动',
      state: autostart ? 'ok' : 'optional',
      detail: autostart ? '已开启' : '未开启；不影响手动使用（可选）',
      action: 'autostart',
      optional: true,
    },
  ]
  const blocking = checks.filter((check) => !check.optional && check.state === 'bad')
  const warnings = checks.filter((check) => !check.optional && check.state === 'warn')
  return {
    ready: blocking.length === 0 && running,
    blocking: blocking.length,
    warnings: warnings.length,
    running,
    node,
    dsh,
    port,
    checks,
    installRoot,
    modelPath: modelDir,
    dbPath: (() => { try { return JSON.parse(fs.readFileSync(path.join(appDir, 'config', 'local.json'), 'utf8')).db?.path ?? '' } catch { return '' } })(),
  }
}

async function install(options, sender) {
  await ensureNode(sender)
  await ensureApp(sender)
  const npm = npmPath()
  if (!npm) throw new Error('npm 不可用，请先下载 Node')
  const proxy = await proxyEnvironment(sender)
  let installResult = null
  for (const registry of ['https://registry.npmjs.org', 'https://registry.npmmirror.com']) {
    installResult = await run(npm, ['install', '--omit=dev', '--no-audit', '--no-fund', '--registry', registry], {
      cwd: appDir,
      sender,
      env: proxy,
    })
    if (installResult.ok) break
    log(sender, `npm 源失败，尝试下一个：${registry}`)
  }
  if (!installResult?.ok) throw new Error(`npm install 失败（退出码 ${installResult?.code ?? '-'}）`)
  const token = writeConfig(options)
  const dsh = dshPath()
  const args = [path.join(appDir, 'bin', 'install.mjs'), '--bundled', '--no-service', '--token', token]
  if (!dsh) args.push('--no-plugin')
  const env = { DSH_BIN: dsh || '', DSH_HOME: process.env.DSH_HOME || path.join(os.homedir(), '.dsh') }
  const configured = await run(runtimeNode, args, { cwd: appDir, sender, env })
  if (!configured.ok) throw new Error(`服务配置失败（退出码 ${configured.code}）`)
  stopService()
  startService()
  if (!(await waitHealthy(options.port))) throw new Error('服务启动后健康检查失败')
  return { ok: true, skipBridge: !dsh }
}

ipcMain.handle('launcher:info', async () => {
  const data = info()
  data.healthy = await healthy(data.port)
  return data
})

ipcMain.handle('launcher:node', async (event, version) => {
  await installNodeVersion(version, event.sender)
  return { ok: true }
})

ipcMain.handle('launcher:model', async (event) => {
  try {
    await downloadModel(event.sender)
    const current = info()
    if (current.installed) {
      stopService()
      startService()
      if (!(await waitHealthy(current.port))) throw new Error('模型下载完成，但服务重启后健康检查失败')
    }
    return { ok: true }
  } catch (err) {
    log(event.sender, `模型失败：${String(err?.message ?? err)}`)
    return { ok: false, error: String(err?.message ?? err) }
  }
})

ipcMain.handle('launcher:diagnose', async () => diagnose())

ipcMain.handle('launcher:start', async () => {
  try {
    if (!fs.existsSync(path.join(appDir, 'bin', 'install.mjs'))) throw new Error('尚未安装 core')
    const port = (() => { try { return JSON.parse(fs.readFileSync(path.join(appDir, 'config', 'local.json'), 'utf8')).server?.port ?? 7801 } catch { return 7801 } })()
    stopService()
    startService()
    if (!(await waitHealthy(port))) throw new Error('服务启动后健康检查失败')
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) }
  }
})

ipcMain.handle('launcher:choose-dsh', async () => {
  const result = await dialog.showOpenDialog({ title: '选择 dsh 可执行文件', properties: ['openFile'] })
  if (result.canceled || !result.filePaths[0]) return null
  chosenDsh = result.filePaths[0]
  return chosenDsh
})

ipcMain.handle('launcher:install', async (event, options) => {
  try {
    return await install(options, event.sender)
  } catch (err) {
    log(event.sender, `失败：${String(err?.message ?? err)}`)
    return { ok: false, error: String(err?.message ?? err) }
  }
})

ipcMain.handle('launcher:uninstall', async (event, removeData) => {
  try {
    stopService()
    setAutostart(false)
    if (removeData) fs.rmSync(installRoot, { recursive: true, force: true })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) }
  }
})

ipcMain.handle('launcher:config', async (event, options) => {
  try {
    const token = writeConfig(options)
    const dsh = dshPath()
    const args = [path.join(appDir, 'bin', 'install.mjs'), '--bundled', '--no-service', '--token', token]
    if (!dsh) args.push('--no-plugin')
    await run(runtimeNode, args, { cwd: appDir, sender: event.sender, env: { DSH_BIN: dsh || '' } })
    stopService()
    startService()
    if (!(await waitHealthy(options.port))) throw new Error('健康检查失败')
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) }
  }
})

ipcMain.handle('launcher:autostart', async (_event, enabled) => {
  setAutostart(enabled)
  return { ok: true }
})

ipcMain.handle('launcher:open-dsh', () => shell.openExternal('http://127.0.0.1:3079'))

function createWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 720,
    minWidth: 760,
    minHeight: 600,
    backgroundColor: '#0b1220',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.removeMenu()
  win.loadFile(path.join(__dirname, 'index.html'))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

app.whenReady().then(() => {
  logFile('launcher window starting')
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch(crash)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
