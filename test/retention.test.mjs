import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { applyRetention, context, getEpisode, ingest, runBatch, stats } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-retention-'))
  const config = loadConfig({
    db: { path: path.join(dir, 'memory.db') },
    retention: { hotDays: 30, archiveAfterDays: 365 },
  })
  const db = openDb(config.db.path)
  return { db, config, cleanup() { db.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}

test('retention moves old episodes to cold, keeps details, then archives', async () => {
  const { db, config, cleanup } = setup()
  try {
    const now = Date.now()
    const old = now - 40 * 86_400_000
    ingest(db, validateIngest({
      channel: 'dsh',
      conversationId: 'retention-conv',
      conversationKind: 'private',
      workspaceKey: '/retention/ws',
      messages: [
        { id: 'r1', role: 'user', text: 'retentioncold 老记忆内容', ts: old },
        { id: 'r2', role: 'assistant', text: '收到', ts: old + 1000 },
      ],
    }))
    await runBatch(db, config, { now })

    const row = db.prepare("SELECT id, status, details FROM episode WHERE conversation_id = 'retention-conv'").get()
    assert.equal(row.status, 'cold')
    assert.equal(row.details, '')
    const cold = db.prepare('SELECT details FROM episode_cold WHERE episode_id = ?').get(row.id)
    assert.match(cold.details, /retentioncold/)
    const detail = getEpisode(db, row.id)
    assert.match(detail.details, /retentioncold/)
    assert.equal(detail.cold, true)

    const shallow = await context(db, config, {
      channel: 'dsh',
      conversationId: 'shallow',
      conversationKind: 'private',
      visibility: 'private',
      workspaceKey: '/retention/ws',
      recentMessages: [{ role: 'user', text: 'retentioncold' }],
    })
    assert.ok(!shallow.retrieved.some((item) => /retentioncold/.test(item.title)))

    const deep = await context(db, config, {
      channel: 'dsh',
      conversationId: 'deep',
      conversationKind: 'private',
      visibility: 'private',
      workspaceKey: '/retention/ws',
      recentMessages: [{ role: 'user', text: '很久以前 retentioncold 老记忆' }],
    })
    assert.ok(deep.retrieved.some((item) => /retentioncold/.test(item.title)))
    assert.ok(deep.meta.cues.includes('deep'))

    config.retention.archiveAfterDays = 35
    const archived = applyRetention(db, config, now)
    assert.equal(archived.archived, 1)
    assert.equal(db.prepare("SELECT status FROM episode WHERE id = ?").get(row.id).status, 'archived')
    const summary = stats(db)
    assert.equal(summary.episodes.archived, 1)
    assert.ok(summary.coldDetails >= 1)
  } finally {
    cleanup()
  }
})
