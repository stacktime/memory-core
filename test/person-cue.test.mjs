import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { context, ingest, runBatch } from '../src/service.mjs'
import { validateIngest } from '../src/schema.mjs'

test('query cue uses workspace person aliases, not a fixed seed list', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-person-cue-'))
  const config = loadConfig({
    db: { path: path.join(dir, 'memory.db') },
    knownPersons: [],
    knownPlaces: [],
  })
  const db = openDb(config.db.path)
  try {
    const now = Date.now()
    const make = (conversationId, workspaceKey, text) => ingest(db, validateIngest({
      channel: 'dsh',
      conversationId,
      conversationKind: 'private',
      workspaceKey,
      messages: [
        { id: `${conversationId}-1`, role: 'user', text, ts: now },
        { id: `${conversationId}-2`, role: 'assistant', text: '收到，已经记录了详细结果。', ts: now + 1000 },
      ],
    }))
    make('cue-conv', '/cue/ws', '项目进展记录，包含具体步骤和验证结果。')
    make('other-conv', '/other/ws', '另一个工作区的项目记录。')
    await runBatch(db, config)
    const cueEpisode = db.prepare("SELECT id FROM episode WHERE conversation_id = 'cue-conv'").get()
    const otherEpisode = db.prepare("SELECT id FROM episode WHERE conversation_id = 'other-conv'").get()
    db.prepare("INSERT INTO person(id, canonical, aliases_json, first_seen, last_seen) VALUES('p-wang','王小明','[\"小王\"]',?,?)").run(now, now)
    db.prepare("INSERT INTO person(id, canonical, aliases_json, first_seen, last_seen) VALUES('p-li','李四','[\"小李\"]',?,?)").run(now, now)
    db.prepare("INSERT INTO episode_person(episode_id, person_id, role) VALUES(?, 'p-wang', 'mentioned')").run(cueEpisode.id)
    db.prepare("INSERT INTO episode_person(episode_id, person_id, role) VALUES(?, 'p-li', 'mentioned')").run(otherEpisode.id)

    const hit = await context(db, config, {
      channel: 'dsh',
      conversationId: 'query',
      conversationKind: 'private',
      visibility: 'private',
      workspaceKey: '/cue/ws',
      recentMessages: [{ role: 'user', text: '小王最近在忙什么' }],
    })
    assert.ok(hit.retrieved.some((item) => item.episodeId === cueEpisode.id))
    assert.ok(hit.meta.cues.includes('person'))

    const miss = await context(db, config, {
      channel: 'dsh',
      conversationId: 'query2',
      conversationKind: 'private',
      visibility: 'private',
      workspaceKey: '/cue/ws',
      recentMessages: [{ role: 'user', text: '李四最近在忙什么' }],
    })
    assert.equal(miss.retrieved.length, 0)
  } finally {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
