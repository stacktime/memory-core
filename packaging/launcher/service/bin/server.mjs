import http from 'node:http'
import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { createHandler } from '../src/http.mjs'
import { createLlm } from '../src/llm.mjs'
import { applyRetention, runBatch } from '../src/service.mjs'
import { createEmbedder } from '../src/embedding.mjs'
import { indexMissingEmbeddings } from '../src/service.mjs'
import { createScheduler } from '../src/schedule.mjs'
import { createRuntimeConfig } from '../src/runtime.mjs'
import { createMaintenance } from '../src/maintenance.mjs'

const config = loadConfig()
const db = openDb(config.db.path)
const llm = createLlm(config.llm)
const embedder = createEmbedder(config)
const scheduler = createScheduler({
  db,
  config,
  run: () => runBatch(db, config, { llm, embedder }),
})
const runtime = createRuntimeConfig({ config, scheduler })
const maintenance = createMaintenance({ db, config, embedder })
const retention = applyRetention(db, config)
const handler = createHandler({
  db,
  config,
  llm,
  embedder,
  scheduler,
  runtime,
  maintenance,
})
const server = http.createServer(handler)

server.listen(config.server.port, config.server.host, () => {
  console.log(
    `memory-core listening on http://${config.server.host}:${config.server.port} (db: ${config.db.path})`,
  )
  console.log(`llm: ${llm.available() ? config.llm.model : 'disabled (rule-based fallback)'}`)
  console.log(`embedding: ${embedder.available() ? `${embedder.modelId} (${config.embedding.dtype})` : 'unavailable (FTS fallback)'}`)
  console.log(`retention: cold=${retention.cold} archived=${retention.archived}`)
  const status = scheduler.status()
  console.log(
    `schedule: ${status.enabled ? `${status.at} (next ${new Date(status.nextRunAt).toISOString()})` : 'disabled'}`,
  )
  scheduler.start()
  embedder.load()
    .then((ready) => ready ? indexMissingEmbeddings(db, config, embedder, { limit: 500 }) : null)
    .then((stats) => {
      if (stats) console.log(`embedding backfill: indexed=${stats.indexed} failed=${stats.failed}`)
    })
    .catch((err) => console.warn(`[embedding] backfill failed: ${err?.message ?? err}`))
})

const shutdown = () => {
  scheduler.stop()
  server.close(() => {
    db.close()
    process.exit(0)
  })
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
