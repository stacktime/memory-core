import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { ingest, runBatch } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'
import { planCleanup, applyCleanup } from '../src/cleanup.mjs'

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-cleanup-'))
  const config = loadConfig({ db: { path: path.join(dir, 'memory.db') } })
  const db = openDb(config.db.path)
  return { db, config, cleanup() { db.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}

test('cleanup removes episodes, inbox rows, FTS entries, and digests', async () => {
  const { db, config, cleanup } = setup()
  try {
    const now = Date.now()
    for (const [conversationId, workspaceKey, text] of [
      ['test-conv', '/test/ws', 'test workspace memory'],
      ['real-conv', '/real/ws', 'real workspace memory'],
    ]) {
      ingest(db, validateIngest({
        channel: 'dsh',
        conversationId,
        conversationKind: 'private',
        workspaceKey,
        messages: [
          { id: `${conversationId}-1`, role: 'user', text, ts: now },
          { id: `${conversationId}-2`, role: 'assistant', text: '收到', ts: now + 1000 },
        ],
      }))
    }
    await runBatch(db, config)
    const episode = db.prepare("SELECT id FROM episode WHERE conversation_id = 'test-conv'").get()
    assert.ok(episode)

    const plan = planCleanup(db, { workspaces: ['/test/ws'] })
    assert.equal(plan.episodes, 1)
    assert.equal(plan.inbox, 2)
    const result = applyCleanup(db, plan)
    assert.equal(result.episodes, 1)
    assert.equal(result.inbox, 2)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM episode WHERE conversation_id = 'test-conv'").get().n, 0)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE conversation_id = 'test-conv'").get().n, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM episode_fts WHERE episode_id = ?').get(episode.id).n, 0)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM digest WHERE workspace_key = '/test/ws'").get().n, 0)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM episode WHERE conversation_id = 'real-conv'").get().n, 1)
  } finally {
    cleanup()
  }
})

test('cleanup can remove a false person and its links only', async () => {
  const { db, config, cleanup } = setup()
  try {
    const now = Date.now()
    ingest(db, validateIngest({
      channel: 'dsh',
      conversationId: 'person-conv',
      conversationKind: 'private',
      messages: [
        { id: 'p1', role: 'user', text: '像不像和一个人聊天', ts: now },
        { id: 'p2', role: 'assistant', text: '收到', ts: now + 1000 },
      ],
    }))
    await runBatch(db, config)
    db.prepare("INSERT INTO person(id, canonical, aliases_json, first_seen, last_seen) VALUES('person-fake','一个人','[\"一个人\"]',?,?)").run(now, now)
    const episode = db.prepare("SELECT id FROM episode WHERE conversation_id = 'person-conv'").get()
    db.prepare("INSERT INTO episode_person(episode_id, person_id, role) VALUES(?, 'person-fake', 'mentioned')").run(episode.id)

    const plan = planCleanup(db, { persons: ['一个人'] })
    assert.equal(plan.persons, 1)
    applyCleanup(db, plan)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM person WHERE canonical = '一个人'").get().n, 0)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM episode_person WHERE person_id = 'person-fake'").get().n, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM episode WHERE id = ?').get(episode.id).n, 1)
  } finally {
    cleanup()
  }
})
