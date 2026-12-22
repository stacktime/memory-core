import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { planWorkspaceMigration, applyWorkspaceMigration } from '../src/migrate.mjs'
import { sessionCwdIndex } from '../adapters/dsh/sessions.mjs'

function parseArgs(argv) {
  const out = {
    sessions: process.env.DSH_HOME ? `${process.env.DSH_HOME}/sessions` : '/data/dsh/sessions',
    fallback: '',
    apply: false,
    backup: true,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') out.db = argv[++i]
    else if (arg === '--sessions') out.sessions = argv[++i]
    else if (arg === '--fallback') out.fallback = argv[++i]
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
if (!fs.existsSync(args.sessions)) {
  console.error(`sessions dir not found: ${args.sessions}`)
  process.exit(2)
}

const cwdBySession = sessionCwdIndex(args.sessions)
const db = openDb(config.db.path)
try {
  const plan = planWorkspaceMigration(db, { cwdBySession, fallback: args.fallback })
  console.log(JSON.stringify({
    db: config.db.path,
    sessions: cwdBySession.size,
    fallback: args.fallback || null,
    dryRun: !args.apply,
    episodes: plan.episodes,
    inbox: plan.inbox,
    unmappedConversations: plan.unmappedConversations.slice(0, 20),
    unmappedInboxConversations: plan.unmappedInboxConversations.slice(0, 20),
  }, null, 2))

  if (!args.apply) {
    console.log('dry-run only; pass --apply to write')
  } else {
    if (args.backup) {
      const backup = `${config.db.path}.bak-${Date.now()}`
      db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`)
      console.log(`backup: ${backup}`)
    }
    const result = applyWorkspaceMigration(db, plan)
    console.log(`applied episodes=${result.episodes} inbox=${result.inbox}; digests cleared`)
    console.log('run a batch to regenerate per-workspace digests')
  }
} finally {
  db.close()
}
