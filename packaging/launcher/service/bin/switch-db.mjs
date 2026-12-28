import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { projectRoot } from '../src/config.mjs'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : null
}

const target = path.resolve(arg('target'))
const current = path.resolve(arg('current'))
const pid = Number(arg('pid'))
const host = arg('host') ?? '127.0.0.1'
const port = Number(arg('port') ?? 7801)
const logPath = path.resolve(arg('log') ?? path.join(projectRoot, 'data', 'switch.log'))
const serverScript = path.join(projectRoot, 'bin', 'server.mjs')
const staged = `${current}.switch-new`
const previous = `${current}.switch-old`

function log(message) {
  fs.mkdirSync(path.dirname(logPath), { recursive: true })
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`, { mode: 0o600 })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function alive(value) {
  try {
    process.kill(value, 0)
    return true
  } catch {
    return false
  }
}

async function waitForExit() {
  for (let i = 0; i < 75; i += 1) {
    if (!alive(pid)) return
    await sleep(200)
  }
  log(`old process ${pid} did not exit; sending SIGKILL`)
  try { process.kill(pid, 'SIGKILL') } catch {}
  for (let i = 0; i < 25; i += 1) {
    if (!alive(pid)) return
    await sleep(200)
  }
  throw new Error('old process is still alive')
}

function checkpointTarget(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all()
    if (integrity[0]?.integrity_check !== 'ok') throw new Error('imported DB integrity check failed')
  } finally {
    db.close()
  }
}

function removeSidecars(file) {
  for (const suffix of ['-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true })
}

function restore() {
  if (fs.existsSync(previous)) {
    fs.rmSync(current, { force: true })
    fs.renameSync(previous, current)
  }
  fs.rmSync(staged, { force: true })
  removeSidecars(current)
}

async function startServer() {
  fs.mkdirSync(path.dirname(logPath), { recursive: true })
  const fd = fs.openSync(logPath, 'a', 0o600)
  const child = spawn(process.execPath, [serverScript], {
    cwd: projectRoot,
    env: { ...process.env, MEMORY_CORE_DB: current },
    detached: true,
    stdio: ['ignore', fd, fd],
  })
  child.unref()
  fs.closeSync(fd)
  return child
}

async function waitForHealth() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://${host}:${port}/v1/health`, {
        signal: AbortSignal.timeout(1000),
      })
      if (res.ok) return true
    } catch {}
    await sleep(500)
  }
  return false
}

async function main() {
  log(`switch requested: ${current} -> ${target}`)
  checkpointTarget(target)
  await waitForExit()
  removeSidecars(current)
  fs.copyFileSync(target, staged)
  fs.chmodSync(staged, 0o600)
  checkpointTarget(staged)
  if (fs.existsSync(current)) fs.renameSync(current, previous)
  fs.renameSync(staged, current)
  removeSidecars(current)
  log('imported DB swapped into place')
  let child = null
  try {
    child = await startServer()
    const healthy = await waitForHealth()
    if (!healthy) throw new Error('restarted service did not become healthy')
    fs.rmSync(previous, { force: true })
    fs.rmSync(target, { force: true })
    log('service restarted and healthy; old snapshot removed')
  } catch (err) {
    log(`switch failed: ${err?.message ?? err}; restoring old DB`)
    if (child?.pid) {
      try { process.kill(child.pid, 'SIGKILL') } catch {}
    }
    restore()
    await startServer()
    process.exitCode = 1
  }
}

await main()
