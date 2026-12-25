import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'
let chosenDsh = null
const payloadRoot = app.isPackaged
  ? path.join(process.resourcesPath, 'payload')
  : path.join(__dirname, 'payload')

function installRoot() {
  if (isWin) return path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'MemoryCore')
  if (isMac) return path.join(os.homedir(), 'Library', 'Application Support', 'MemoryCore')
  return path.join(os.homedir(), '.local', 'share', 'memory-core')
}

function extraPath() {
  const values = (process.env.PATH ?? '').split(path.delimiter)
  if (isWin) {
    values.unshift(
      path.join(process.env.APPDATA ?? '', 'npm'),
      path.join(process.env.ProgramFiles ?? '', 'nodejs'),
    )
  } else {
    values.unshift('/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin'))
  }
  return [...new Set(values.filter(Boolean))].join(path.delimiter)
}

function whichDsh() {
  if (chosenDsh && fs.existsSync(chosenDsh)) return chosenDsh
  const explicit = process.env.DSH_BIN
  if (explicit && fs.existsSync(explicit)) return explicit
  const candidates = isWin
    ? [
        path.join(process.env.APPDATA ?? '', 'npm', 'dsh.cmd'),
        path.join(process.env.ProgramFiles ?? '', 'nodejs', 'dsh.cmd'),
        path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'dsh', 'dsh.exe'),
        path.join(process.env.LOCALAPPDATA ?? '', 'pnpm', 'dsh.cmd'),
        path.join(process.env.LOCALAPPDATA ?? '', 'Volta', 'bin', 'dsh.exe'),
        path.join(os.homedir(), '.volta', 'bin', 'dsh.exe'),
        path.join(os.homedir(), 'scoop', 'shims', 'dsh.cmd'),
        path.join(process.env.ProgramData ?? '', 'chocolatey', 'bin', 'dsh.exe'),
        path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Links', 'dsh.exe'),
      ]
    : [
        '/opt/homebrew/bin/dsh',
        '/usr/local/bin/dsh',
        path.join(os.homedir(), '.local', 'bin', 'dsh'),
        path.join(os.homedir(), '.npm-global', 'bin', 'dsh'),
        path.join(os.homedir(), '.volta', 'bin', 'dsh'),
        path.join(os.homedir(), '.asdf', 'shims', 'dsh'),
        path.join(os.homedir(), '.bun', 'bin', 'dsh'),
        path.join(os.homedir(), '.local', 'share', 'pnpm', 'dsh'),
        '/snap/bin/dsh',
      ]
  for (const candidate of candidates) if (candidate && fs.existsSync(candidate)) return candidate
  const env = { ...process.env, PATH: extraPath() }
  const locator = isWin ? 'where' : 'which'
  try {
    const out = spawnSync(locator, ['dsh'], { env, encoding: 'utf8' })
    if (out.status === 0) {
      const found = String(out.stdout).trim().split(/\r?\n/)[0]
      if (found) return fs.realpathSync(found)
    }
  } catch {}
  const roots = isWin
    ? [path.join(process.env.LOCALAPPDATA ?? '', 'Programs'), process.env.ProgramFiles ?? '']
    : isMac
      ? ['/Applications', path.join(os.homedir(), 'Applications')]
      : ['/opt', '/usr/local', path.join(os.homedir(), '.local')]
  const names = isWin ? ['dsh.cmd', 'dsh.exe', 'dsh'] : ['dsh']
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
    const found = visit(root, 3)
    if (found) return found
  }
  return null
}

function createWindow() {
  const win = new BrowserWindow({
    width: 760,
    height: 560,
    minWidth: 680,
    minHeight: 480,
    backgroundColor: '#0b1220',
    title: 'Memory Core',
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
  return win
}

function copyPayload(target, sender) {
  sender.send('installer:log', `准备内置运行时：${payloadRoot}\n`)
  fs.mkdirSync(target, { recursive: true })
  sender.send('installer:log', '复制 app…\n')
  fs.cpSync(path.join(payloadRoot, 'app'), path.join(target, 'app'), { recursive: true, force: true })
  sender.send('installer:log', '复制 Node 运行时…\n')
  fs.cpSync(path.join(payloadRoot, 'runtime'), path.join(target, 'runtime'), { recursive: true, force: true })
  if (!isWin) {
    fs.chmodSync(path.join(target, 'runtime', 'node'), 0o755)
  }
}

function runInstaller(target, sender, { dsh, skipBridge }) {
  const nodeBin = path.join(target, 'runtime', isWin ? 'node.exe' : 'node')
  const script = path.join(target, 'app', 'bin', 'install.mjs')
  const env = {
    ...process.env,
    PATH: extraPath(),
    DSH_HOME: process.env.DSH_HOME || path.join(os.homedir(), '.dsh'),
    DSH_BIN: dsh || '',
  }
  sender.send('installer:log', `运行安装器：${script}\n`)
  const args = [script, '--bundled']
  if (skipBridge) args.push('--no-plugin')
  const child = spawn(nodeBin, args, {
    cwd: path.join(target, 'app'),
    env,
    windowsHide: true,
  })
  child.stdout.on('data', (chunk) => sender.send('installer:log', chunk.toString()))
  child.stderr.on('data', (chunk) => sender.send('installer:log', chunk.toString()))
  return new Promise((resolve) => {
    child.on('error', (err) => resolve({ ok: false, error: String(err.message ?? err) }))
    child.on('exit', (code) => resolve({ ok: code === 0, code }))
  })
}

ipcMain.handle('installer:info', () => ({
  version: app.getVersion(),
  dsh: whichDsh(),
  installRoot: installRoot(),
  platform: process.platform,
  arch: process.arch,
}))

ipcMain.handle('installer:choose-dsh', async () => {
  const result = await dialog.showOpenDialog({
    title: '选择 dsh 可执行文件',
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  chosenDsh = result.filePaths[0]
  return chosenDsh
})

ipcMain.handle('installer:start', async (event) => {
  const sender = event.sender
  try {
    const dsh = whichDsh()
    const skipBridge = !dsh
    if (skipBridge) {
      sender.send('installer:log', '没有找到 dsh，本次只安装核心记忆服务；不会自动采集/注入或安装工具。\n')
    }
    const target = installRoot()
    copyPayload(target, sender)
    const result = await runInstaller(target, sender, { dsh, skipBridge })
    if (result.ok) {
      sender.send(
        'installer:log',
        skipBridge
          ? '\n核心服务安装完成。安装 DSH 后重新运行安装器即可补装桥接。\n'
          : '\n安装完成。刷新 DSH 设置页即可看到 Memory Core。\n',
      )
      result.skipBridge = skipBridge
    } else {
      sender.send('installer:log', `\n安装失败（退出码 ${result.code ?? '-'}）。\n`)
    }
    return result
  } catch (err) {
    sender.send('installer:log', `\n安装失败：${String(err?.message ?? err)}\n`)
    return { ok: false, error: String(err?.message ?? err) }
  }
})

ipcMain.handle('installer:open-dsh', () => {
  shell.openExternal('http://127.0.0.1:3079')
})

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
