import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const BASE = process.env.MEMORY_CORE_URL ?? 'http://127.0.0.1:7801'
const TOKEN = process.env.MEMORY_CORE_TOKEN ?? 'change-me'
const SKIP_SOURCES = new Set([
  'agent-instructions',
  'runtime-context',
  'skill-catalog',
  'time-context',
  'compaction',
  'compaction-checkpoint',
])

function parseArgs(argv) {
  const out = { dir: process.env.DSH_HOME ? `${process.env.DSH_HOME}/sessions` : '/data/dsh/sessions' }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--dir') out.dir = argv[++i]
    else if (a === '--dry-run') out.dryRun = true
    else if (a === '--no-batch') out.noBatch = true
    else if (a === '--include-agent-messages') out.includeAgentMessages = true
    else if (a === '--limit-sessions') out.limitSessions = Number(argv[++i])
    else if (a === '--limit-messages') out.limitMessages = Number(argv[++i])
  }
  return out
}

function walk(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (entry.name === 'session.v4.jsonl.zstd') out.push(full)
  }
  return out
}

function textOfUser(data) {
  const blocks = Array.isArray(data?.content) ? data.content : []
  return blocks
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim()
}

function textOfAssistant(data) {
  const blocks = Array.isArray(data?.message?.content) ? data.message.content : []
  return blocks
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim()
}

function readSession(file, opts) {
  let text
  try {
    text = zlib.zstdDecompressSync(fs.readFileSync(file)).toString('utf8')
  } catch (err) {
    return { error: `decompress failed: ${err.message}`, messages: [] }
  }
  const lines = text.split('\n').filter(Boolean)
  let header = null
  const messages = []
  for (const line of lines) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event.type === 'session') {
      header = event
      continue
    }
    if (!header) continue
    if (event.type === 'user/message') {
      const kind = event.data?.source?.kind
      if (kind && SKIP_SOURCES.has(kind)) continue
      if (kind === 'agent-message' && !opts.includeAgentMessages) continue
      const body = textOfUser(event.data)
      if (!body) continue
      messages.push({
        id: `dsh:${event.seq}`,
        role: 'user',
        text: body.slice(0, 4000),
        ts: Number(event.time ?? header.createdAt ?? Date.now()),
      })
    } else if (event.type === 'assistant/message') {
      const body = textOfAssistant(event.data)
      if (!body) continue
      messages.push({
        id: `dsh:${event.seq}`,
        role: 'assistant',
        text: body.slice(0, 4000),
        ts: Number(event.time ?? header.createdAt ?? Date.now()),
      })
    }
  }
  const sessionId = header?.id ?? path.basename(path.dirname(file))
  return { sessionId, cwd: header?.cwd ?? null, createdAt: header?.createdAt ?? null, messages }
}

async function post(route, body) {
  const res = await fetch(`${BASE}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`${route}: ${json?.error?.code ?? res.status}`)
  return json
}

async function get(route) {
  const res = await fetch(`${BASE}${route}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`${route}: ${json?.error?.code ?? res.status}`)
  return json
}

const opts = parseArgs(process.argv.slice(2))
if (!fs.existsSync(opts.dir)) {
  console.error(`sessions dir not found: ${opts.dir}`)
  process.exit(2)
}
const files = walk(opts.dir).slice(0, opts.limitSessions ?? Infinity)
let sessions = 0
let total = 0
let skipped = 0
for (const file of files) {
  const session = readSession(file, opts)
  if (session.error) {
    console.error(`${file}: ${session.error}`)
    continue
  }
  const messages = session.messages.slice(0, opts.limitMessages ?? Infinity)
  sessions += 1
  total += messages.length
  if (opts.dryRun) {
    console.log(`${session.sessionId}: ${messages.length} messages${session.cwd ? ` @ ${session.cwd}` : ''}`)
    continue
  }
  for (let i = 0; i < messages.length; i += 200) {
    const chunk = messages.slice(i, i + 200)
    const out = await post('/v1/ingest', {
      channel: 'dsh',
      conversationId: session.sessionId,
      conversationKind: 'private',
      workspaceKey: session.cwd ?? '',
      messages: chunk,
    })
    skipped += out.duplicates
  }
}
console.log(
  `${opts.dryRun ? '[dry-run] ' : ''}sessions=${sessions} messages=${total} duplicates=${skipped}`,
)
if (!opts.dryRun && !opts.noBatch && total > 0) {
  const started = await post('/v1/admin/run-batch?async=1', {})
  console.log('batch started:', started.batchId)
  let status = { status: 'running' }
  for (let i = 0; i < 1800; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    status = await get(`/v1/admin/batch/${started.batchId}`)
    if (status.status !== 'running') break
  }
  console.log('batch:', status)
}
