import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { projectRoot } from '../src/config.mjs'

const logPath = path.join(projectRoot, 'data', 'supervisor.log')
const pidPath = path.join(projectRoot, 'data', 'supervisor.pid')
const serverScript = path.join(projectRoot, 'bin', 'server.mjs')
fs.mkdirSync(path.dirname(logPath), { recursive: true })
const logFd = fs.openSync(logPath, 'a', 0o600)
fs.writeFileSync(pidPath, `${process.pid}\n`, { mode: 0o600 })

let child = null
let stopping = false
let restartTimer = null

function log(message) {
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`)
}

function start() {
  if (stopping) return
  child = spawn(process.execPath, [serverScript], {
    cwd: projectRoot,
    env: process.env,
    stdio: ['ignore', logFd, logFd],
  })
  log(`server started pid=${child.pid}`)
  child.on('exit', (code, signal) => {
    log(`server exited code=${code} signal=${signal ?? '-'}`)
    child = null
    if (stopping) return
    restartTimer = setTimeout(start, 2000)
  })
}

function stop(signal) {
  if (stopping) return
  stopping = true
  if (restartTimer) clearTimeout(restartTimer)
  log(`supervisor stopping (${signal})`)
  if (child) {
    child.once('exit', () => {
      fs.rmSync(pidPath, { force: true })
      process.exit(0)
    })
    child.kill('SIGTERM')
    setTimeout(() => {
      try { child?.kill('SIGKILL') } catch {}
      fs.rmSync(pidPath, { force: true })
      process.exit(0)
    }, 5000).unref()
  } else {
    fs.rmSync(pidPath, { force: true })
    process.exit(0)
  }
}

process.on('SIGTERM', () => stop('SIGTERM'))
process.on('SIGINT', () => stop('SIGINT'))
log(`supervisor started pid=${process.pid}`)
start()
