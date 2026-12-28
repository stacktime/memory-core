import fs from 'node:fs'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { planCleanup, applyCleanup } from '../src/cleanup.mjs'

function parseArgs(argv) {
  const out = { workspaces: [], conversations: [], persons: [], apply: false, backup: true }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') out.db = argv[++i]
    else if (arg === '--workspace') out.workspaces.push(argv[++i])
    else if (arg === '--conversation') out.conversations.push(argv[++i])
    else if (arg === '--person') out.persons.push(argv[++i])
    else if (arg === '--apply') out.apply = true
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
const db = openDb(config.db.path)
try {
  const plan = planCleanup(db, {
    workspaces: args.workspaces,
    conversations: args.conversations,
    persons: args.persons,
  })
  console.log(JSON.stringify({
    db: config.db.path,
    dryRun: !args.apply,
    episodes: plan.episodes,
    inbox: plan.inbox,
    persons: plan.persons,
    affectedWorkspaces: plan.affectedWorkspaces,
    sampleEpisodes: plan.sampleEpisodes,
    samplePersons: plan.samplePersons,
  }, null, 2))
  if (!args.apply) {
    console.log('dry-run only; pass --apply to write')
  } else {
    if (args.backup) {
      const backup = `${config.db.path}.bak-${Date.now()}`
      db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`)
      console.log(`backup: ${backup}`)
    }
    const result = applyCleanup(db, plan)
    console.log(`deleted episodes=${result.episodes} inbox=${result.inbox} persons=${result.persons}`)
    console.log('affected digests cleared; run a batch to rebuild')
  }
} finally {
  db.close()
}
