import fs from 'node:fs'
import path from 'node:path'
import { projectRoot } from '../src/config.mjs'
import { importExport, inspectExport } from '../src/import.mjs'

function parseArgs(argv) {
  const out = { apply: false, includeVectors: true, includeInbox: true, includeAudit: true }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--db') out.db = argv[++i]
    else if (arg === '--apply') out.apply = true
    else if (arg === '--no-vectors') out.includeVectors = false
    else if (arg === '--no-inbox') out.includeInbox = false
    else if (arg === '--no-audit') out.includeAudit = false
    else if (!arg.startsWith('--')) out.input = arg
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
if (!args.input) {
  console.error('usage: node bin/import-export.mjs <export-dir|file.jsonl> [--db new.db] [--apply]')
  process.exit(2)
}
const inspected = await inspectExport(args.input)
console.log(JSON.stringify({
  source: inspected.jsonlPath,
  manifest: inspected.manifestPath,
  sha256: inspected.sha256,
  dryRun: !args.apply,
  counts: inspected.counts,
}, null, 2))
if (!args.apply) {
  console.log('dry-run only; pass --apply --db <new-path> to import')
  process.exit(0)
}
const target = args.db
  ? path.resolve(args.db)
  : path.join(projectRoot, 'data', 'imported.db')
const result = await importExport(args.input, {
  targetPath: target,
  includeVectors: args.includeVectors,
  includeInbox: args.includeInbox,
  includeAudit: args.includeAudit,
})
console.log(JSON.stringify(result, null, 2))
console.log(`imported to ${result.target}; stop memory-core, back up the current DB, then swap it into place`)
