import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { meta } from './db.mjs'

const TABLES = [
  'meta',
  'core_memory',
  'person',
  'episode',
  'episode_cold',
  'episode_person',
  'reflection',
  'edge',
  'digest',
  'proposal',
  'inbox',
  'batch_run',
  'extraction_log',
  'audit',
  'episode_embedding',
]

function exportRow(table, row) {
  if (table !== 'episode_embedding') return row
  const { vector, ...rest } = row
  return {
    ...rest,
    vector_base64: Buffer.from(vector).toString('base64'),
  }
}

function snapshot(db, file) {
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`)
  fs.chmodSync(file, 0o600)
}

export async function exportDatabase(db, { outDir, includeSnapshot = true } = {}) {
  const dir = path.resolve(outDir)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.chmodSync(dir, 0o700)
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  const jsonlPath = path.join(dir, `memory-export-${stamp}.jsonl`)
  const snapshotPath = includeSnapshot ? path.join(dir, `memory-snapshot-${stamp}.db`) : null
  const manifestPath = path.join(dir, `manifest-${stamp}.json`)
  if (snapshotPath) snapshot(db, snapshotPath)

  const hash = crypto.createHash('sha256')
  const counts = {}
  const stream = fs.createWriteStream(jsonlPath, { mode: 0o600 })
  let streamError = null
  stream.on('error', (err) => { streamError = err })
  let bytes = 0
  const write = (line) => new Promise((resolve, reject) => {
    if (streamError) {
      reject(streamError)
      return
    }
    hash.update(`${line}\n`)
    bytes += Buffer.byteLength(line) + 1
    if (stream.write(`${line}\n`)) resolve()
    else stream.once('drain', resolve)
  })

  for (const table of TABLES) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all()
    counts[table] = rows.length
    for (const row of rows) {
      await write(JSON.stringify({ table, row: exportRow(table, row) }))
    }
  }
  await new Promise((resolve, reject) => {
    stream.end(resolve)
    stream.once('error', reject)
  })

  const manifest = {
    format: 'memory-core-export',
    version: 1,
    exportedAt: Date.now(),
    schemaVersion: Number(meta(db, 'schema_version') ?? 0),
    tables: TABLES,
    counts,
    jsonl: path.basename(jsonlPath),
    snapshot: snapshotPath ? path.basename(snapshotPath) : null,
    sha256: hash.digest('hex'),
    bytes,
    embedding: {
      models: db.prepare('SELECT DISTINCT model FROM episode_embedding').all().map((row) => row.model),
    },
  }
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 })
  return { outDir: dir, jsonlPath, snapshotPath, manifestPath, manifest }
}
