import fs from 'node:fs'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { createEmbedder } from '../src/embedding.mjs'
import { planEmbeddingRebuild, rebuildEmbeddings } from '../src/rebuild.mjs'

function parseArgs(argv) {
  const out = { apply: false, batchSize: 16, backup: true }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') out.db = argv[++i]
    else if (arg === '--apply') out.apply = true
    else if (arg === '--batch-size') out.batchSize = Number(argv[++i])
    else if (arg === '--no-backup') out.backup = false
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const config = loadConfig(args.db ? { db: { path: args.db } } : {})
if (!fs.existsSync(config.db.path)) {
  console.error(`database not found: ${config.db.path}`)
  process.exit(2)
}
const embedder = createEmbedder(config)
if (!embedder.available()) {
  console.error('embedding model is not available')
  process.exit(2)
}
const db = openDb(config.db.path)
try {
  const plan = planEmbeddingRebuild(db, embedder)
  console.log(JSON.stringify({ db: config.db.path, dryRun: !args.apply, ...plan }, null, 2))
  if (!args.apply) {
    console.log('dry-run only; pass --apply to rebuild')
  } else {
    if (args.backup) {
      const backup = `${config.db.path}.bak-${Date.now()}`
      db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`)
      console.log(`backup: ${backup}`)
    }
    const result = await rebuildEmbeddings(db, config, embedder, {
      batchSize: Math.max(1, args.batchSize),
      onProgress: (progress) => {
        process.stdout.write(`\rindexed ${progress.done}/${progress.total}`)
      },
    })
    process.stdout.write('\n')
    console.log(JSON.stringify(result, null, 2))
  }
} finally {
  db.close()
}
