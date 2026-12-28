import path from 'node:path'
import { loadConfig, projectRoot } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { exportDatabase } from '../src/export.mjs'

function parseArgs(argv) {
  const out = { includeSnapshot: true }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') out.db = argv[++i]
    else if (arg === '--out') out.out = argv[++i]
    else if (arg === '--no-snapshot') out.includeSnapshot = false
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const config = loadConfig(args.db ? { db: { path: args.db } } : {})
const outDir = args.out ?? path.join(projectRoot, 'data', 'exports', `export-${Date.now()}`)
const db = openDb(config.db.path)
try {
  const result = await exportDatabase(db, { outDir, includeSnapshot: args.includeSnapshot })
  console.log(JSON.stringify({
    outDir: result.outDir,
    jsonl: result.jsonlPath,
    snapshot: result.snapshotPath,
    manifest: result.manifestPath,
    counts: result.manifest.counts,
    sha256: result.manifest.sha256,
    bytes: result.manifest.bytes,
  }, null, 2))
} finally {
  db.close()
}
