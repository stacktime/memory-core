import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { context, ingest, runBatch } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'

function fakeEmbedder() {
  return {
    enabled: true,
    modelId: 'fake',
    dim: 2,
    available: () => true,
    load: async () => true,
    embedDocument: async (text) => (
      text.includes('alpha') ? new Float32Array([1, 0]) : new Float32Array([0, 1])
    ),
    embedQuery: async () => new Float32Array([1, 0]),
  }
}

test('vector-only retrieval finds an episode when FTS misses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-embedding-'))
  const config = loadConfig({ db: { path: path.join(dir, 'memory.db') }, context: { maxEpisodes: 3 } })
  const db = openDb(config.db.path)
  try {
    const now = Date.now()
    ingest(db, validateIngest({
      channel: 'dsh',
      conversationId: 'alpha-conv',
      conversationKind: 'private',
      workspaceKey: '/embed/ws',
      messages: [
        { id: 'a1', role: 'user', text: 'project alpha 记录', ts: now },
        { id: 'a2', role: 'assistant', text: '收到', ts: now + 1000 },
      ],
    }))
    ingest(db, validateIngest({
      channel: 'dsh',
      conversationId: 'beta-conv',
      conversationKind: 'private',
      workspaceKey: '/embed/ws',
      messages: [
        { id: 'b1', role: 'user', text: 'project beta 记录', ts: now },
        { id: 'b2', role: 'assistant', text: '收到', ts: now + 1000 },
      ],
    }))
    const embedder = fakeEmbedder()
    await runBatch(db, config, { embedder })
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM episode_embedding').get().n, 2)

    const result = await context(db, config, {
      channel: 'dsh',
      conversationId: 'query',
      conversationKind: 'private',
      visibility: 'private',
      workspaceKey: '/embed/ws',
      recentMessages: [{ role: 'user', text: 'zzz 不存在的关键词' }],
    }, { embedder })
    assert.ok(result.retrieved.some((item) => /alpha/.test(item.title)))
    assert.equal(result.meta.vector, 'ready')
  } finally {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
