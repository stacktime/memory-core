import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { ingest, runBatch } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'
import { planWorkspaceMigration, applyWorkspaceMigration } from '../src/migrate.mjs'
import { sessionCwdIndex } from '../adapters/dsh/sessions.mjs'

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-migrate-'))
  const config = loadConfig({ db: { path: path.join(dir, 'memory.db') } })
  const db = openDb(config.db.path)
  return { dir, db, config, cleanup() { db.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}

function seed(db) {
  const now = Date.now()
  ingest(db, validateIngest({
    channel: 'dsh',
    conversationId: 's-mapped',
    conversationKind: 'private',
    messages: [
      { id: 'm1', role: 'user', text: 'mapped 项目记录', ts: now },
      { id: 'm2', role: 'assistant', text: '收到', ts: now + 1000 },
    ],
  }))
  ingest(db, validateIngest({
    channel: 'dsh',
    conversationId: 's-other',
    conversationKind: 'private',
    messages: [
      { id: 'o1', role: 'user', text: 'other 项目记录', ts: now },
      { id: 'o2', role: 'assistant', text: '收到', ts: now + 1000 },
    ],
  }))
}

test('sessionCwdIndex reads compressed session headers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-sessions-'))
  const sessionDir = path.join(dir, 'session-abc')
  fs.mkdirSync(sessionDir, { recursive: true })
  const body = `${JSON.stringify({ type: 'session', id: 's-abc', cwd: '/projects/abc', createdAt: 1 })}\n`
  fs.writeFileSync(path.join(sessionDir, 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(body)))
  const index = sessionCwdIndex(dir)
  assert.equal(index.get('s-abc'), '/projects/abc')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('workspace migration maps episodes/inbox and clears digests', async () => {
  const { db, config, cleanup } = setup()
  try {
    seed(db)
    await runBatch(db, config)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM episode').get().n, 2)
    assert.ok(db.prepare('SELECT COUNT(*) AS n FROM digest').get().n >= 1)

    const plan = planWorkspaceMigration(db, {
      cwdBySession: new Map([['s-mapped', '/projects/mapped']]),
    })
    assert.equal(plan.episodes.total, 2)
    assert.equal(plan.episodes.mapped, 1)
    assert.equal(plan.episodes.unmapped, 1)
    assert.equal(plan.inbox.mapped, 1)
    assert.deepEqual(plan.episodes.byWorkspace, { '/projects/mapped': 1 })

    const result = applyWorkspaceMigration(db, plan)
    assert.equal(result.episodes, 1)
    assert.equal(result.inbox, 2)
    const mapped = db.prepare(
      "SELECT workspace_key FROM episode WHERE conversation_id = 's-mapped'",
    ).get()
    const other = db.prepare(
      "SELECT workspace_key FROM episode WHERE conversation_id = 's-other'",
    ).get()
    assert.equal(mapped.workspace_key, '/projects/mapped')
    assert.equal(other.workspace_key, '')
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM digest').get().n, 0)
  } finally {
    cleanup()
  }
})

test('fallback assigns otherwise unmapped data', async () => {
  const { db, config, cleanup } = setup()
  try {
    seed(db)
    await runBatch(db, config)
    const plan = planWorkspaceMigration(db, { cwdBySession: new Map(), fallback: '/fallback' })
    assert.equal(plan.episodes.mapped, 2)
    applyWorkspaceMigration(db, plan)
    const rows = db.prepare('SELECT DISTINCT workspace_key FROM episode').all()
    assert.deepEqual(rows.map((row) => row.workspace_key), ['/fallback'])
  } finally {
    cleanup()
  }
})
