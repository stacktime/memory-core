import { loadConfig } from '../src/config.mjs'
import { openDb } from '../src/db.mjs'
import { runBatch } from '../src/service.mjs'
import { createLlm } from '../src/llm.mjs'
import { applyRuntimeFile } from '../src/runtime.mjs'
import { createEmbedder } from '../src/embedding.mjs'

const config = loadConfig()
applyRuntimeFile(config)
const db = openDb(config.db.path)
const embedder = createEmbedder(config)
try {
  const stats = await runBatch(db, config, { llm: createLlm(config.llm), embedder })
  console.log(JSON.stringify(stats, null, 2))
} finally {
  db.close()
}
