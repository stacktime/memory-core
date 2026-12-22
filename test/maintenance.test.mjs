import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { ingest, runBatch } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'
import { createMaintenance } from '../src/maintenance.mjs'

function fakeEmbedder() {
  return {
    enabled: true,
    modelId: 'new-model',
    modelKey: 'new-model:q8',
    dim: 4,
    available: () => true,
    load: async () => true,
    embedDocument: async () => new Float32Array([1, 0, 0, 0]),
    embedDocuments: async (texts) => texts.map(() => new Float32Array([1, 0, 0, 0])),
  }
}

test('maintenance exports, lists backups, and runs a rebuild job', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-maintenance-'))
  const config = loadConfig({ db: { path: path.join(dir, 'memory.db') } })
  const db = openDb(config.db.path)
  const backupRoot = path.join(dir, 'backups')
  try {
    const now = Date.now()
    ingest(db, validateIngest({
      channel: 'dsh',
      conversationId: 'maintenance-conv',
      conversationKind: 'private',
      workspaceKey: '/maintenance/ws',
      messages: [
        { id: 'm1', role: 'user', text: 'maintenance memory', ts: now },
        { id: 'm2', role: 'assistant', text: '收到', ts: now + 1000 },
      ],
    }))
    await runBatch(db, config)
    const episode = db.prepare("SELECT id FROM episode WHERE conversation_id = 'maintenance-conv'").get()
    db.prepare(
      'INSERT INTO episode_embedding(episode_id, model, dim, vector, updated_at) VALUES(?,?,?,?,?)',
    ).run(episode.id, 'old-model', 2, Buffer.from(new Float32Array([1, 0]).buffer), now)

    const maintenance = createMaintenance({
      db,
      config,
      embedder: fakeEmbedder(),
      backupRoot,
    })
    const exported = await maintenance.exportNow()
    assert.ok(fs.existsSync(exported.snapshot))
    const backups = maintenance.listBackups()
    assert.equal(backups.length, 1)
    assert.equal(backups[0].counts.episode, 1)

    const started = maintenance.startRebuild()
    assert.equal(started.status, 'running')
    for (let i = 0; i < 100; i += 1) {
      if (maintenance.rebuildStatus().status !== 'running') break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    const done = maintenance.rebuildStatus()
    assert.equal(done.status, 'done')
    assert.equal(done.result.indexed, 1)
    const row = db.prepare('SELECT model, dim FROM episode_embedding WHERE episode_id = ?').get(episode.id)
    assert.equal(row.model, 'new-model:q8')
    assert.equal(row.dim, 4)

    const manifestText = fs.readFileSync(
      fs.readdirSync(exported.outDir).map((name) => path.join(exported.outDir, name)).find((file) => file.includes('manifest-')),
      'utf8',
    )
    const manifest = JSON.parse(manifestText)
    const jsonl = fs.readFileSync(path.join(exported.outDir, manifest.jsonl))
    const imported = await maintenance.importFiles([
      { name: 'manifest-upload.json', dataBase64: Buffer.from(manifestText).toString('base64') },
      { name: manifest.jsonl, dataBase64: jsonl.toString('base64') },
    ])
    assert.equal(imported.counts.episode, 1)
    assert.ok(fs.existsSync(imported.target))
    const checked = maintenance.validateSwitchTarget(imported.target)
    assert.equal(checked.episodes, 1)
    assert.equal(checked.schemaVersion, 7)
    const restored = openDb(imported.target)
    try {
      assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM episode').get().n, 1)
      assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM episode_fts').get().n, 1)
    } finally {
      restored.close()
      fs.rmSync(imported.target, { force: true })
    }
  } finally {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
