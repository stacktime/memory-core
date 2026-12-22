import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { createHandler } from '../src/http.mjs'
import { buildBatches, countMessages } from '../adapters/fake/fixtures.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-core-'))
const config = loadConfig({
  db: { path: path.join(tmp, 'memory.db') },
  server: { token: 'test-token' },
})
const db = openDb(config.db.path)
const server = http.createServer(createHandler({ db, config }))
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`

test.after(() => {
  server.close()
  db.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

async function post(route, body, token = 'test-token') {
  const res = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

async function get(route) {
  const res = await fetch(`${base}${route}`, {
    headers: { authorization: 'Bearer test-token' },
  })
  return { status: res.status, body: await res.json() }
}

test('auth is required except health', async () => {
  const health = await fetch(`${base}/v1/health`)
  assert.equal(health.status, 200)
  const denied = await post('/v1/context', { channel: 'dsh', conversationId: 'x' }, 'wrong')
  assert.equal(denied.status, 401)
})

test('ingest is idempotent and batch creates episodes', async () => {
  const batches = buildBatches()
  assert.equal(countMessages(batches), 20)
  let accepted = 0
  for (const batch of batches) {
    const res = await post('/v1/ingest', batch)
    assert.equal(res.status, 202)
    accepted += res.body.accepted
  }
  assert.equal(accepted, 20)

  let duplicates = 0
  for (const batch of batches) {
    const res = await post('/v1/ingest', batch)
    duplicates += res.body.duplicates
  }
  assert.equal(duplicates, 20)

  const batch = await post('/v1/admin/run-batch', {})
  assert.equal(batch.status, 200)
  assert.ok(batch.body.episodes >= 5)
})

test('time cue resolves to the right episode with a citation', async () => {
  const res = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-movie',
    conversationKind: 'private',
    recentMessages: [{ role: 'user', text: '前天中午我们做了什么' }],
  })
  assert.equal(res.status, 200)
  assert.ok(res.body.retrieved.length >= 1)
  assert.match(res.body.retrieved[0].title, /流浪地球/)
  assert.match(res.body.retrieved[0].citation, /^dsh:session-movie:msg:m1/)
  assert.ok(res.body.meta.cues.includes('time'))
})

test('place + time cue finds the cinema episode', async () => {
  const res = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-movie',
    conversationKind: 'private',
    recentMessages: [{ role: 'user', text: '前天中午我们去电影院看了什么' }],
  })
  assert.ok(res.body.retrieved.some((r) => /电影院/.test(r.title)))
  assert.ok(res.body.meta.cues.includes('place'))
})

test('person cue uses the person index', async () => {
  const res = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-movie',
    conversationKind: 'private',
    recentMessages: [{ role: 'user', text: '上次和小王一起，你还记得吗' }],
  })
  assert.ok(res.body.retrieved.length >= 1)
  assert.ok(res.body.meta.cues.includes('person'))
  assert.ok(res.body.retrieved.some((r) => /流浪地球|小王/.test(r.summary + r.title)))
})

test('event cue falls back to FTS', async () => {
  const res = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-project',
    conversationKind: 'private',
    recentMessages: [{ role: 'user', text: '之前那个记忆插件项目' }],
  })
  assert.ok(res.body.retrieved.length >= 1)
  assert.ok(res.body.retrieved.some((r) => /插件|项目/.test(r.title + r.summary)))
})

test('group visibility never returns private episodes, and vice versa', async () => {
  const group = await post('/v1/context', {
    channel: 'qq',
    conversationId: 'group-123',
    conversationKind: 'group',
    recentMessages: [{ role: 'user', text: '今晚聚餐吗' }],
  })
  assert.ok(group.body.retrieved.length >= 1)
  assert.ok(group.body.retrieved.every((r) => r.citation.startsWith('qq:group-123')))
  assert.ok(!group.body.snapshot.core.some((c) => c.key === '称呼'))
  assert.ok(group.body.snapshot.digest.some((d) => /聚餐/.test(d.text)))

  const privateRes = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-movie',
    conversationKind: 'private',
    recentMessages: [{ role: 'user', text: '今晚聚餐吗' }],
  })
  assert.ok(!privateRes.body.retrieved.some((r) => r.citation.startsWith('qq:group-123')))
  assert.ok(!privateRes.body.snapshot.digest.some((d) => /聚餐/.test(d.text)))
})

test('context respects the token budget', async () => {
  const res = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-movie',
    conversationKind: 'private',
    budgetTokens: 80,
    recentMessages: [{ role: 'user', text: '上次和小王一起，你还记得吗' }],
  })
  assert.ok(res.body.budgetUsed.total <= 80)
})

test('proposal accept writes core memory and shows up in context', async () => {
  const proposal = await post('/v1/propose', {
    kind: 'core',
    payload: { track: 'private', scope: 'user-global', key: '时区', value: 'Asia/Shanghai' },
    evidence: 'user said so',
  })
  assert.equal(proposal.status, 201)
  const decision = await post('/v1/decision', {
    proposalId: proposal.body.proposalId,
    action: 'accept',
  })
  assert.equal(decision.status, 200)
  const res = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-movie',
    conversationKind: 'private',
    recentMessages: [{ role: 'user', text: '你好' }],
  })
  assert.ok(res.body.snapshot.core.some((c) => c.key === '时区' && c.value === 'Asia/Shanghai'))
})

test('episode and timeline endpoints are readable', async () => {
  const res = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'session-movie',
    conversationKind: 'private',
    recentMessages: [{ role: 'user', text: '前天中午我们做了什么' }],
  })
  const episodeId = res.body.retrieved[0].episodeId
  const episode = await get(`/v1/episode/${episodeId}`)
  assert.equal(episode.status, 200)
  assert.equal(episode.body.id, episodeId)

  const person = await get(`/v1/person/${encodeURIComponent('小王')}/timeline`)
  assert.equal(person.status, 200)
  assert.ok(person.body.episodes.length >= 1)
})

test('async batch endpoint returns a pollable batch', async () => {
  await post('/v1/ingest', {
    channel: 'dsh',
    conversationId: 'session-async',
    conversationKind: 'private',
    messages: [
      { id: 'a1', role: 'user', text: '我们决定明天接向量层', ts: Date.now() },
      { id: 'a2', role: 'assistant', text: '好', ts: Date.now() + 1000 },
    ],
  })
  const started = await post('/v1/admin/run-batch?async=1', {})
  assert.equal(started.status, 202)
  assert.ok(started.body.batchId)
  let batch
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    batch = await get(`/v1/admin/batch/${started.body.batchId}`)
    if (batch.body.status !== 'running') break
  }
  assert.equal(batch.body.status, 'done')
  assert.ok(batch.body.stats.episodes >= 1)
})

test('schedule status is exposed', async () => {
  const res = await get('/v1/admin/schedule')
  assert.equal(res.status, 200)
  assert.equal(res.body.enabled, false)
})

test('workspace isolation keeps episodes and digests separate', async () => {
  const ts = Date.now()
  await post('/v1/ingest', {
    channel: 'dsh',
    conversationId: 'ws-alpha',
    conversationKind: 'private',
    workspaceKey: '/projects/alpha',
    messages: [
      { id: 'a1', role: 'user', text: 'alpha 项目的记忆插件方案', ts },
      { id: 'a2', role: 'assistant', text: '收到', ts: ts + 1000 },
    ],
  })
  await post('/v1/ingest', {
    channel: 'dsh',
    conversationId: 'ws-beta',
    conversationKind: 'private',
    workspaceKey: '/projects/beta',
    messages: [
      { id: 'b1', role: 'user', text: 'beta 项目的部署记录', ts },
      { id: 'b2', role: 'assistant', text: '收到', ts: ts + 1000 },
    ],
  })
  await post('/v1/admin/run-batch', {})

  const alpha = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'ws-alpha',
    conversationKind: 'private',
    workspaceKey: '/projects/alpha',
    recentMessages: [{ role: 'user', text: 'alpha 项目' }],
  })
  assert.ok(alpha.body.retrieved.some((item) => /alpha/.test(item.title)))
  assert.ok(!alpha.body.retrieved.some((item) => /beta/.test(item.title)))
  assert.ok(alpha.body.snapshot.digest.some((item) => /alpha/.test(item.text)))
  assert.ok(!alpha.body.snapshot.digest.some((item) => /beta/.test(item.text)))

  const beta = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'ws-beta',
    conversationKind: 'private',
    workspaceKey: '/projects/beta',
    recentMessages: [{ role: 'user', text: 'beta 项目' }],
  })
  assert.ok(beta.body.retrieved.some((item) => /beta/.test(item.title)))
  assert.ok(!beta.body.retrieved.some((item) => /alpha/.test(item.title)))
  assert.ok(!beta.body.snapshot.digest.some((item) => /alpha/.test(item.text)))
})

test('stats exposes counts and diagnostics', async () => {
  const res = await get('/v1/stats')
  assert.equal(res.status, 200)
  assert.ok(res.body.episodes.total >= 1)
  assert.ok(res.body.inbox.total >= 1)
  assert.ok(['ok', 'warn'].includes(res.body.diagnostics.level))
  assert.ok(Array.isArray(res.body.diagnostics.issues))
})

test('pending inbox is searchable before the batch', async () => {
  const ts = Date.now()
  await post('/v1/ingest', {
    channel: 'dsh',
    conversationId: 'fast-index',
    conversationKind: 'private',
    workspaceKey: '/projects/fast',
    messages: [
      { id: 'f1', role: 'user', text: 'fast pending needle 记忆索引', ts },
      { id: 'f2', role: 'assistant', text: '收到', ts: ts + 1000 },
    ],
  })
  const before = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'fast-index',
    conversationKind: 'private',
    workspaceKey: '/projects/fast',
    recentMessages: [{ role: 'user', text: 'fast pending needle' }],
  })
  const raw = before.body.retrieved.find((item) => item.kind === 'raw')
  assert.ok(raw)
  assert.match(raw.citation, /^dsh:fast-index:msg:f1/)

  await post('/v1/admin/run-batch', {})
  const after = await post('/v1/context', {
    channel: 'dsh',
    conversationId: 'fast-index',
    conversationKind: 'private',
    workspaceKey: '/projects/fast',
    recentMessages: [{ role: 'user', text: 'fast pending needle' }],
  })
  assert.ok(!after.body.retrieved.some((item) => item.kind === 'raw'))
  assert.ok(after.body.retrieved.some((item) => /fast pending needle/.test(item.title)))
})
