import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { createRuntimeConfig } from '../src/runtime.mjs'

test('runtime config snapshot and update persist allowed fields', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-runtime-'))
  const file = path.join(dir, 'runtime.json')
  const config = loadConfig({
    db: { path: path.join(dir, 'memory.db') },
    runtime: { path: file },
    batch: { schedule: { enabled: true, at: '03:00', catchUp: true }, gapMinutes: 30, maxMessagesPerEpisode: 12 },
    context: { budgetTokens: 2500, maxEpisodes: 3 },
  })
  let reconfigured = 0
  const scheduler = { status: () => ({ enabled: true, at: '03:00' }), reconfigure: () => { reconfigured += 1 } }
  const runtime = createRuntimeConfig({ config, scheduler })
  const before = runtime.snapshot()
  assert.equal(before.schedule.at, '03:00')
  assert.equal(before.batch.gapMinutes, 30)
  assert.equal(before.context.maxEpisodes, 3)

  const after = runtime.update({
    schedule: { at: '04:15', enabled: false },
    batch: { gapMinutes: 60 },
    context: { maxEpisodes: 5 },
  })
  assert.equal(after.schedule.at, '04:15')
  assert.equal(after.schedule.enabled, false)
  assert.equal(config.batch.schedule.at, '04:15')
  assert.equal(config.batch.gapMinutes, 60)
  assert.equal(config.context.maxEpisodes, 5)
  assert.equal(reconfigured, 1)

  const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(stored.schedule.at, '04:15')
  assert.equal(stored.batch.gapMinutes, 60)
  assert.equal(stored.context.maxEpisodes, 5)
  assert.equal('server' in stored, false)
  const unlimited = runtime.update({ retention: { archiveAfterDays: 0 } })
  assert.equal(unlimited.retention.archiveAfterDays, null)
  assert.equal(config.retention.archiveAfterDays, null)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).retention.archiveAfterDays, null)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('runtime config rejects invalid schedule and ranges', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-runtime-'))
  const config = loadConfig({
    db: { path: path.join(dir, 'memory.db') },
    runtime: { path: path.join(dir, 'runtime.json') },
  })
  const runtime = createRuntimeConfig({ config })
  assert.throws(() => runtime.update({ schedule: { at: '25:00' } }), /schedule.at/)
  assert.throws(() => runtime.update({ batch: { gapMinutes: 0 } }), /batch.gapMinutes/)
  assert.throws(() => runtime.update({ context: { maxEpisodes: 21 } }), /context.maxEpisodes/)
  assert.throws(() => runtime.update({}), /no supported fields/)
  fs.rmSync(dir, { recursive: true, force: true })
})
