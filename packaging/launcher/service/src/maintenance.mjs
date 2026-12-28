import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { projectRoot } from './config.mjs'
import { exportDatabase } from './export.mjs'
import { planEmbeddingRebuild, rebuildEmbeddings } from './rebuild.mjs'
import { importExport } from './import.mjs'

function latestManifest(dir) {
  const files = fs.readdirSync(dir)
    .filter((name) => name.startsWith('manifest-') && name.endsWith('.json'))
    .sort()
  return files.length ? path.join(dir, files[files.length - 1]) : null
}

export function createMaintenance({
  db,
  config,
  embedder,
  backupRoot = path.join(projectRoot, 'data', 'exports'),
  logger = console,
}) {
  fs.mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
  let exporting = false
  const state = {
    status: 'idle',
    startedAt: null,
    finishedAt: null,
    progress: null,
    result: null,
    error: null,
    backup: null,
  }

  async function exportNow() {
    if (exporting) throw new Error('another export is already running')
    exporting = true
    try {
      const outDir = path.join(backupRoot, `export-${Date.now()}`)
      const result = await exportDatabase(db, { outDir })
      return {
        outDir: result.outDir,
        jsonl: result.jsonlPath,
        snapshot: result.snapshotPath,
        manifest: result.manifestPath,
        counts: result.manifest.counts,
        bytes: result.manifest.bytes,
        sha256: result.manifest.sha256,
      }
    } finally {
      exporting = false
    }
  }

  function listBackups(limit = 5) {
    if (!fs.existsSync(backupRoot)) return []
    return fs.readdirSync(backupRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('export-'))
      .map((entry) => {
        const dir = path.join(backupRoot, entry.name)
        const manifestPath = latestManifest(dir)
        if (!manifestPath) return null
        try {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
          return {
            name: entry.name,
            exportedAt: manifest.exportedAt,
            counts: manifest.counts,
            bytes: manifest.bytes,
            sha256: manifest.sha256,
            snapshot: manifest.snapshot,
            manifest: path.basename(manifestPath),
            dir,
          }
        } catch {
          return null
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.exportedAt - a.exportedAt)
      .slice(0, Math.max(1, limit))
  }

  function rebuildPlan() {
    if (!embedder?.available()) return { available: false }
    return { available: true, ...planEmbeddingRebuild(db, embedder) }
  }

  function rebuildStatus() {
    return { ...state, plan: rebuildPlan() }
  }

  function startRebuild() {
    if (state.status === 'running') return rebuildStatus()
    const plan = rebuildPlan()
    if (!plan.available) throw new Error('embedding model is unavailable')
    if (plan.needsRebuild === 0) {
      return { ...rebuildStatus(), plan }
    }
    const backup = path.join(backupRoot, `pre-rebuild-${Date.now()}.db`)
    db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`)
    fs.chmodSync(backup, 0o600)
    Object.assign(state, {
      status: 'running',
      startedAt: Date.now(),
      finishedAt: null,
      progress: { done: 0, total: plan.needsRebuild, indexed: 0, failed: 0 },
      result: null,
      error: null,
      backup,
    })
    const run = async () => {
      try {
        const result = await rebuildEmbeddings(db, config, embedder, {
          batchSize: 16,
          onProgress: (progress) => { state.progress = progress },
        })
        state.status = 'done'
        state.result = result
      } catch (err) {
        state.status = 'failed'
        state.error = String(err?.message ?? err)
        logger.warn(`[rebuild] failed: ${state.error}`)
      } finally {
        state.finishedAt = Date.now()
      }
    }
    run()
    return rebuildStatus()
  }

  async function importFiles(files) {
    if (!Array.isArray(files) || files.length === 0) throw new Error('no files uploaded')
    const decoded = files.map((file) => ({
      name: path.basename(String(file.name ?? '')),
      buffer: Buffer.from(String(file.dataBase64 ?? ''), 'base64'),
    }))
    if (decoded.some((file) => !file.name)) throw new Error('file name is required')
    if (decoded.reduce((sum, file) => sum + file.buffer.length, 0) > 200 * 1024 * 1024) {
      throw new Error('upload exceeds 200MB')
    }
    const manifestFile = decoded.find((file) => file.name.endsWith('.json'))
    const jsonlFile = decoded.find((file) => file.name.endsWith('.jsonl'))
    if (!manifestFile || !jsonlFile) throw new Error('one manifest .json and one .jsonl are required')
    const manifest = JSON.parse(manifestFile.buffer.toString('utf8'))
    const jsonlName = path.basename(jsonlFile.name)
    manifest.jsonl = jsonlName
    const dir = path.join(backupRoot, 'imports', `upload-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`)
    const target = path.join(backupRoot, 'imports', `imported-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.db`)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(dir, `manifest-upload.json`), JSON.stringify(manifest), { mode: 0o600 })
    fs.writeFileSync(path.join(dir, jsonlName), jsonlFile.buffer, { mode: 0o600 })
    try {
      const result = await importExport(dir, { targetPath: target })
      fs.chmodSync(target, 0o600)
      return result
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  function validateSwitchTarget(target) {
    const importsRoot = fs.realpathSync(path.join(backupRoot, 'imports'))
    const real = fs.realpathSync(path.resolve(target))
    if (real !== importsRoot && !real.startsWith(`${importsRoot}${path.sep}`)) {
      throw new Error('switch target must be inside data/exports/imports')
    }
    if (real === path.resolve(config.db.path)) throw new Error('switch target is the live DB')
    const check = new DatabaseSync(real, { readOnly: true })
    try {
      const integrity = check.prepare('PRAGMA integrity_check').all()
      if (integrity[0]?.integrity_check !== 'ok') throw new Error('target DB integrity check failed')
      const schema = check.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()
      const episodes = check.prepare('SELECT COUNT(*) AS n FROM episode').get()
      return { target: real, schemaVersion: Number(schema?.value ?? 0), episodes: episodes.n }
    } finally {
      check.close()
    }
  }

  async function switchDatabase(target) {
    const checked = validateSwitchTarget(target)
    const backup = path.join(backupRoot, `pre-switch-${Date.now()}.db`)
    db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`)
    fs.chmodSync(backup, 0o600)
    const helper = path.join(projectRoot, 'bin', 'switch-db.mjs')
    const log = path.join(projectRoot, 'data', 'switch.log')
    const child = spawn(process.execPath, [
      helper,
      '--target', checked.target,
      '--current', path.resolve(config.db.path),
      '--pid', String(process.pid),
      '--host', String(config.server.host),
      '--port', String(config.server.port),
      '--log', log,
    ], {
      cwd: projectRoot,
      env: process.env,
      detached: true,
      stdio: 'ignore',
    })
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', reject)
    })
    child.unref()
    setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1200).unref()
    return { accepted: true, ...checked, backup, log, pid: process.pid }
  }

  return {
    exportNow,
    listBackups,
    rebuildPlan,
    rebuildStatus,
    startRebuild,
    importFiles,
    validateSwitchTarget,
    switchDatabase,
  }
}
