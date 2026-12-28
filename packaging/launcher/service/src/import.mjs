import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { meta, openDb, setMeta } from './db.mjs'
import { bigrams } from './text.mjs'

const TABLE_ORDER = [
  'core_memory',
  'person',
  'episode',
  'episode_cold',
  'episode_embedding',
  'episode_person',
  'reflection',
  'edge',
  'digest',
  'proposal',
  'inbox',
  'batch_run',
  'extraction_log',
  'audit',
  'meta',
]

const OPTIONAL_TABLES = new Set(['inbox', 'audit'])

function findManifest(input) {
  const abs = path.resolve(input)
  const stat = fs.statSync(abs)
  const dir = stat.isDirectory() ? abs : path.dirname(abs)
  const manifests = fs.readdirSync(dir)
    .filter((name) => name.startsWith('manifest-') && name.endsWith('.json'))
    .sort()
  const manifestPath = manifests.length ? path.join(dir, manifests[manifests.length - 1]) : null
  if (!manifestPath) throw new Error(`no manifest in ${dir}`)
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.format !== 'memory-core-export' || manifest.version !== 1) {
    throw new Error(`unsupported export format: ${manifest.format} v${manifest.version}`)
  }
  const jsonlPath = stat.isDirectory()
    ? path.join(dir, manifest.jsonl)
    : abs
  if (!fs.existsSync(jsonlPath)) throw new Error(`missing JSONL: ${jsonlPath}`)
  return { jsonlPath, manifestPath, manifest }
}

async function verifyChecksum(jsonlPath, expected) {
  const hash = crypto.createHash('sha256')
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(jsonlPath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', resolve)
  })
  const actual = hash.digest('hex')
  if (expected && actual !== expected) throw new Error('JSONL checksum mismatch')
  return actual
}

async function countTables(jsonlPath) {
  const counts = {}
  const rl = readline.createInterface({ input: fs.createReadStream(jsonlPath) })
  for await (const line of rl) {
    if (!line.trim()) continue
    const record = JSON.parse(line)
    counts[record.table] = (counts[record.table] ?? 0) + 1
  }
  return counts
}

function columns(db, table) {
  return new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((row) => row.name))
}

function rebuildFts(db) {
  db.exec('DELETE FROM episode_fts')
  db.exec('DELETE FROM inbox_fts')
  const episodes = db.prepare('SELECT * FROM episode').all()
  const insertEpisode = db.prepare(
    `INSERT INTO episode_fts(episode_id, title_grams, summary_grams, place_grams, persons_grams)
     VALUES(?,?,?,?,?)`,
  )
  const persons = db.prepare(
    'SELECT p.canonical FROM episode_person ep JOIN person p ON p.id = ep.person_id WHERE ep.episode_id = ?',
  )
  for (const row of episodes) {
    insertEpisode.run(
      row.id,
      bigrams(row.title).join(' '),
      bigrams(row.summary).join(' '),
      bigrams(row.place_raw ?? '').join(' '),
      bigrams(persons.all(row.id).map((item) => item.canonical).join(' ')).join(' '),
    )
  }
  const inbox = db.prepare('SELECT event_id, text FROM inbox').all()
  const insertInbox = db.prepare('INSERT INTO inbox_fts(event_id, grams) VALUES(?,?)')
  for (const row of inbox) insertInbox.run(row.event_id, bigrams(row.text).join(' '))
  setMeta(db, 'fts5', '1')
  setMeta(db, 'inbox_fts_ready', '1')
}

export async function inspectExport(input) {
  const source = findManifest(input)
  const sha256 = await verifyChecksum(source.jsonlPath, source.manifest.sha256)
  const counts = await countTables(source.jsonlPath)
  return { ...source, sha256, counts }
}

export async function importExport(input, {
  targetPath,
  includeVectors = true,
  includeInbox = true,
  includeAudit = true,
} = {}) {
  if (!targetPath) throw new Error('targetPath is required')
  const target = path.resolve(targetPath)
  if (fs.existsSync(target)) throw new Error(`target already exists: ${target}`)
  const inspected = await inspectExport(input)
  const db = openDb(target)
  const counts = {}
  try {
    const rl = readline.createInterface({ input: fs.createReadStream(inspected.jsonlPath) })
    db.exec('BEGIN')
    for await (const line of rl) {
      if (!line.trim()) continue
      const { table, row } = JSON.parse(line)
      if (!TABLE_ORDER.includes(table)) throw new Error(`unknown table: ${table}`)
      if (table === 'inbox' && !includeInbox) continue
      if (table === 'audit' && !includeAudit) continue
      if (table === 'episode_embedding' && !includeVectors) continue
      if (table === 'meta' && ['schema_version', 'fts5', 'inbox_fts_ready'].includes(row.key)) continue
      const record = { ...row }
      if (table === 'episode_embedding') {
        record.vector = Buffer.from(record.vector_base64 ?? '', 'base64')
        delete record.vector_base64
        if (record.vector.length !== record.dim * 4) {
          throw new Error(`bad vector length for ${record.episode_id}`)
        }
      }
      const allowed = columns(db, table)
      const keys = Object.keys(record).filter((key) => allowed.has(key))
      if (!keys.length) continue
      const sql = `INSERT OR REPLACE INTO "${table}" (${keys.map((key) => `"${key}"`).join(',')})
        VALUES (${keys.map(() => '?').join(',')})`
      db.prepare(sql).run(...keys.map((key) => record[key]))
      counts[table] = (counts[table] ?? 0) + 1
    }
    db.exec('COMMIT')
    rebuildFts(db)
    const result = {
      target,
      counts,
      source: inspected.jsonlPath,
      manifest: inspected.manifestPath,
      sha256: inspected.sha256,
      schemaVersion: Number(meta(db, 'schema_version') ?? 0),
    }
    fs.chmodSync(target, 0o600)
    db.close()
    return result
  } catch (err) {
    try { db.exec('ROLLBACK') } catch {}
    db.close()
    fs.rmSync(target, { force: true })
    for (const suffix of ['-wal', '-shm']) fs.rmSync(`${target}${suffix}`, { force: true })
    throw err
  }
}
