import test from 'node:test'
import assert from 'node:assert/strict'
import { dailyAt, isDue, nextDailyAt, previousDailyAt } from '../src/schedule.mjs'
import { createScheduler } from '../src/schedule.mjs'
import { openDb } from '../src/db.mjs'
import { loadConfig } from '../src/config.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OFFSET = 480
// 2026-12-17 02:00 北京时间 = 2026-12-16T18:00Z
const at2am = Date.UTC(2026, 11, 16, 18, 0, 0)

test('nextDailyAt returns today when the time has not passed', () => {
  const next = nextDailyAt(at2am, '03:00', OFFSET)
  assert.equal(next, at2am + 3_600_000)
})

test('nextDailyAt rolls to tomorrow after the time', () => {
  const at4am = at2am + 2 * 3_600_000
  const next = nextDailyAt(at4am, '03:00', OFFSET)
  assert.equal(next, at4am + 23 * 3_600_000)
})

test('previousDailyAt returns yesterday before the time', () => {
  assert.equal(previousDailyAt(at2am, '03:00', OFFSET), at2am - 23 * 3_600_000)
})

test('isDue only when the previous occurrence is newer than the last run', () => {
  assert.equal(isDue(null, at2am, '03:00', OFFSET), true)
  assert.equal(isDue(at2am - 60_000, at2am, '03:00', OFFSET), false)
  assert.equal(isDue(at2am - 24 * 3_600_000, at2am, '03:00', OFFSET), true)
})

test('dailyAt rejects invalid times', () => {
  assert.throws(() => dailyAt(at2am, '25:00', OFFSET), /invalid schedule time/)
})

test('scheduler reconfigure follows the mutable config', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-schedule-'))
  const config = loadConfig({
    db: { path: path.join(dir, 'memory.db') },
    batch: { schedule: { enabled: true, at: '03:00', catchUp: false } },
  })
  const db = openDb(config.db.path)
  const scheduler = createScheduler({
    db,
    config,
    run: async () => ({ episodes: 0 }),
    logger: { log() {}, error() {} },
  })
  try {
    assert.equal(scheduler.status().at, '03:00')
    config.batch.schedule.at = '04:30'
    scheduler.reconfigure()
    assert.equal(scheduler.status().at, '04:30')
    assert.ok(scheduler.status().nextRunAt > Date.now())
  } finally {
    scheduler.stop()
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
