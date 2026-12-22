import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { ingest, runBatch } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'
import { planEmbeddingRebuild, rebuildEmbeddings } from '../src/rebuild.mjs'

function fakeEmbedder(modelId = 'new-model', dim = 4) {
  return {
    enabled: true,
    modelId,
    dim,
    available: () => true,
    load: async () => true,
    embedDocument: async () => new Float32Array([1, 0, 0, 0]),
    embedDocuments: async (texts) => texts.map(() => new Float32Array([1, 0, 0, 0])),
  }
}

test('rebuild replaces stale vectors and cleans old model rows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-rebuild-'))
  const config = loadConfig({ db: { path: path.join(dir, 'memory.db') } })
  const db = openDb(config.db.path)
  try {
    const now = Date.now()
    ingest(db, validateIngest({
      channel: 'dsh',
      conversationId: 'rebuild-conv',
      conversationKind: 'private',
      workspaceKey: '/rebuild/ws',
      messages: [
        { id: 'r1', role: 'user', text: 'rebuild memory', ts: now },
        { id: 'r2', role: 'assistant', text: '收到', ts: now + 1000 },
      ],
    }))
    await runBatch(db, config)
    const episode = db.prepare("SELECT id FROM episode WHERE conversation_id = 'rebuild-conv'").get()
    db.prepare(
      'INSERT INTO episode_embedding(episode_id, model, dim, vector, updated_at) VALUES(?,?,?,?,?)',
    ).run(episode.id, 'old-model', 2, Buffer.from(new Float32Array([1, 0]).buffer), now)

    const embedder = fakeEmbedder()
    const plan = planEmbeddingRebuild(db, embedder)
    assert.equal(plan.stale, 1)
    assert.equal(plan.needsRebuild, 1)
    const result = await rebuildEmbeddings(db, config, embedder)
    assert.equal(result.indexed, 1)
    assert.equal(result.failed, 0)
    assert.equal(result.removedStale, 0)
    const row = db.prepare("SELECT model, dim FROM episode_embedding WHERE episode_id = ?").get(episode.id)
    assert.equal(row.model, 'new-model')
    assert.equal(row.dim, 4)
  } finally {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
