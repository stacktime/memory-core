import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { ingest, runBatch, context } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'
import { exportDatabase } from '../src/export.mjs'
import { importExport, inspectExport } from '../src/import.mjs'

test('import restores export rows, FTS, cold details, and vectors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-import-'))
  const config = loadConfig({ db: { path: path.join(dir, 'source.db') } })
  const source = openDb(config.db.path)
  try {
    const now = Date.now()
    ingest(source, validateIngest({
      channel: 'dsh',
      conversationId: 'import-conv',
      conversationKind: 'private',
      workspaceKey: '/import/ws',
      messages: [
        { id: 'i1', role: 'user', text: 'import test memory', ts: now },
        { id: 'i2', role: 'assistant', text: '收到', ts: now + 1000 },
      ],
    }))
    await runBatch(source, config)
    const episode = source.prepare("SELECT id FROM episode WHERE conversation_id = 'import-conv'").get()
    source.prepare(
      'INSERT INTO episode_embedding(episode_id, model, dim, vector, updated_at) VALUES(?,?,?,?,?)',
    ).run(episode.id, 'test-model', 4, Buffer.from(new Float32Array([1, 0, 0, 0]).buffer), now)

    const exportDir = path.join(dir, 'export')
    await exportDatabase(source, { outDir: exportDir })
    const target = path.join(dir, 'restored.db')
    const result = await importExport(exportDir, { targetPath: target })
    assert.equal(result.counts.episode, 1)
    assert.equal(result.counts.episode_embedding, 1)
    const restored = openDb(target)
    try {
      assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM episode').get().n, 1)
      assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM episode_fts').get().n, 1)
      const found = await context(restored, config, {
        channel: 'dsh',
        conversationId: 'import-query',
        conversationKind: 'private',
        visibility: 'private',
        workspaceKey: '/import/ws',
        recentMessages: [{ role: 'user', text: 'import test memory' }],
      })
      assert.ok(found.retrieved.length >= 1)
    } finally {
      restored.close()
    }
  } finally {
    source.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('import rejects a bad checksum before creating a target', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-import-'))
  const config = loadConfig({ db: { path: path.join(dir, 'source.db') } })
  const source = openDb(config.db.path)
  try {
    const exportDir = path.join(dir, 'export')
    await exportDatabase(source, { outDir: exportDir })
    const manifestName = fs.readdirSync(exportDir).find((name) => name.startsWith('manifest-'))
    const manifestPath = path.join(exportDir, manifestName)
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    manifest.sha256 = 'bad'
    fs.writeFileSync(manifestPath, JSON.stringify(manifest))
    const target = path.join(dir, 'restored.db')
    await assert.rejects(() => importExport(exportDir, { targetPath: target }), /checksum/)
    assert.equal(fs.existsSync(target), false)
  } finally {
    source.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
