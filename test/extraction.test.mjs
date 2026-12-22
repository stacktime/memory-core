import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { validateIngest } from '../src/schema.mjs'
import { ingest, runBatch } from '../src/service.mjs'

function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-extract-'))
  const config = loadConfig({
    db: { path: path.join(tmp, 'memory.db') },
    server: { token: 'test-token' },
    llm: { enabled: true, minConfidence: 0.4, minImportance: 0.2 },
  })
  const db = openDb(config.db.path)
  return {
    db,
    config,
    cleanup() {
      db.close()
      fs.rmSync(tmp, { recursive: true, force: true })
    },
  }
}

function seedOne(db, conversationId, messages) {
  const input = validateIngest({
    channel: 'dsh',
    conversationId,
    conversationKind: 'private',
    messages: messages.map((m, i) => ({
      id: `${conversationId}-${i}`,
      role: m.role,
      text: m.text,
      ts: Date.now() - 60_000 + i * 1000,
    })),
  })
  ingest(db, input)
}

function fakeLlm(handler) {
  return { available: () => true, model: 'fake-1', chatJson: handler }
}

const goodExtraction = {
  worth_remembering: true,
  drop_reason: null,
  title: '决定先做 episode 表',
  summary: '决定先做 episode 表，因为双份真相风险太高。',
  time_bucket: 'morning',
  place: '会议室',
  persons: ['小王', '张三'],
  event_type: 'decision',
  importance: 0.8,
  confidence: 0.9,
  evidence_quote: '双份真相风险太高',
  reflection: {
    decision: '先做 episode 表',
    reason: '双份真相风险太高',
    alternatives: '先复制聊天',
    outcome: null,
  },
}

test('LLM extraction writes episode, reflection, and filters ungrounded entities', async () => {
  const { db, config, cleanup } = setup()
  try {
    seedOne(db, 'c-good', [
      { role: 'user', text: '我们决定先做 episode 表，因为双份真相风险太高' },
      { role: 'assistant', text: '小王也同意，会议室里讨论过' },
    ])
    const llm = fakeLlm(async () => ({
      json: goodExtraction,
      usage: { prompt_tokens: 100, completion_tokens: 50 },
      model: 'fake-1',
    }))
    const stats = await runBatch(db, config, { llm })
    assert.equal(stats.episodes, 1)
    assert.equal(stats.llmCalls, 1)
    assert.equal(stats.fallback, 0)
    const episode = db.prepare('SELECT * FROM episode').get()
    assert.equal(episode.extraction, 'llm')
    assert.equal(episode.title, '决定先做 episode 表')
    assert.equal(episode.evidence_quote, '双份真相风险太高')
    assert.equal(episode.place_raw, '会议室')
    const persons = db
      .prepare('SELECT p.canonical FROM episode_person ep JOIN person p ON p.id = ep.person_id')
      .all()
      .map((r) => r.canonical)
    assert.deepEqual(persons, ['小王'])
    const reflection = db.prepare('SELECT * FROM reflection WHERE episode_id = ?').get(episode.id)
    assert.equal(reflection.decision, '先做 episode 表')
    assert.equal(reflection.reason, '双份真相风险太高')
  } finally {
    cleanup()
  }
})

test('quality gate drops greetings', async () => {
  const { db, config, cleanup } = setup()
  try {
    seedOne(db, 'c-greeting', [
      { role: 'user', text: '大家晚上好' },
      { role: 'assistant', text: '晚上好呀' },
    ])
    const llm = fakeLlm(async () => ({
      json: { worth_remembering: false, drop_reason: 'greeting' },
      usage: {},
      model: 'fake-1',
    }))
    const stats = await runBatch(db, config, { llm })
    assert.equal(stats.episodes, 0)
    assert.equal(stats.dropped, 1)
    const log = db.prepare("SELECT * FROM extraction_log WHERE status = 'dropped'").get()
    assert.equal(log.reason, 'greeting')
  } finally {
    cleanup()
  }
})

test('quality gate rejects an evidence quote that is not in the transcript', async () => {
  const { db, config, cleanup } = setup()
  try {
    seedOne(db, 'c-bad-quote', [
      { role: 'user', text: '今天在咖啡馆聊了记忆插件' },
      { role: 'assistant', text: '好的' },
    ])
    const llm = fakeLlm(async () => ({
      json: { ...goodExtraction, evidence_quote: '这句话不在对话里' },
      usage: {},
      model: 'fake-1',
    }))
    const stats = await runBatch(db, config, { llm })
    assert.equal(stats.episodes, 0)
    assert.equal(stats.dropped, 1)
    const log = db.prepare("SELECT * FROM extraction_log WHERE status = 'dropped'").get()
    assert.equal(log.reason, 'evidence_mismatch')
  } finally {
    cleanup()
  }
})

test('LLM failure falls back to rule-based extraction', async () => {
  const { db, config, cleanup } = setup()
  try {
    seedOne(db, 'c-fallback', [
      { role: 'user', text: '我们继续做记忆插件项目，先定接口' },
      { role: 'assistant', text: '好' },
    ])
    const llm = fakeLlm(async () => {
      throw new Error('upstream 502')
    })
    const stats = await runBatch(db, config, { llm })
    assert.equal(stats.fallback, 1)
    assert.equal(stats.episodes, 1)
    const episode = db.prepare('SELECT * FROM episode').get()
    assert.equal(episode.extraction, 'rule')
    const log = db.prepare("SELECT * FROM extraction_log WHERE status = 'error'").get()
    assert.match(log.reason, /upstream 502/)
  } finally {
    cleanup()
  }
})

test('LLM digest is stored for the latest day', async () => {
  const { db, config, cleanup } = setup()
  try {
    seedOne(db, 'c-digest', [
      { role: 'user', text: '今天完成了抽取层，决定明天接向量' },
      { role: 'assistant', text: '好的' },
    ])
    const llm = fakeLlm(async ({ system }) => {
      if (system.includes('日记整理器')) {
        return { json: { digest: '今日摘要：完成抽取层，明天接向量。' }, usage: {}, model: 'fake-1' }
      }
      return {
        json: {
          ...goodExtraction,
          title: '完成抽取层',
          summary: '完成抽取层，决定明天接向量。',
          evidence_quote: '今天完成了抽取层',
          persons: [],
          place: null,
        },
        usage: {},
        model: 'fake-1',
      }
    })
    await runBatch(db, config, { llm })
    const digest = db.prepare("SELECT text FROM digest WHERE kind = 'daily'").get()
    assert.equal(digest.text, '今日摘要：完成抽取层，明天接向量。')
    const second = await runBatch(db, config, { llm })
    assert.equal(second.digestCalls, 0)
  } finally {
    cleanup()
  }
})
