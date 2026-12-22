import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { ingest, runBatch } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'
import { exportDatabase } from '../src/export.mjs'

test('export writes a snapshot, JSONL rows, and a checksum manifest', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-export-'))
  const config = loadConfig({ db: { path: path.join(dir, 'memory.db') } })
  const db = openDb(config.db.path)
  try {
    const now = Date.now()
    ingest(db, validateIngest({
      channel: 'dsh',
      conversationId: 'export-conv',
      conversationKind: 'private',
      workspaceKey: '/export/ws',
      messages: [
        { id: 'e1', role: 'user', text: 'export test memory', ts: now },
        { id: 'e2', role: 'assistant', text: '收到', ts: now + 1000 },
      ],
    }))
    await runBatch(db, config)
    const episode = db.prepare("SELECT id FROM episode WHERE conversation_id = 'export-conv'").get()
    const vector = new Float32Array([0.1, 0.2, 0.3, 0.4])
    db.prepare(
      'INSERT INTO episode_embedding(episode_id, model, dim, vector, updated_at) VALUES(?,?,?,?,?)',
    ).run(episode.id, 'test-model', 4, Buffer.from(vector.buffer), now)

    const outDir = path.join(dir, 'out')
    const result = await exportDatabase(db, { outDir })
    const manifest = JSON.parse(fs.readFileSync(result.manifestPath, 'utf8'))
    assert.equal(manifest.format, 'memory-core-export')
    assert.equal(manifest.counts.episode, 1)
    assert.equal(manifest.counts.episode_embedding, 1)
    assert.ok(fs.existsSync(result.snapshotPath))
    assert.equal(fs.statSync(result.snapshotPath).mode & 0o777, 0o600)

    const raw = fs.readFileSync(result.jsonlPath)
    assert.equal(crypto.createHash('sha256').update(raw).digest('hex'), manifest.sha256)
    const lines = raw.toString('utf8').trim().split('\n').map((line) => JSON.parse(line))
    const embedding = lines.find((line) => line.table === 'episode_embedding')
    assert.equal(embedding.row.model, 'test-model')
    assert.equal(Buffer.from(embedding.row.vector_base64, 'base64').length, 16)
    assert.equal('vector' in embedding.row, false)
  } finally {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
