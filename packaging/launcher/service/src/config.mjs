import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const projectRoot = path.resolve(here, '..')

export function loadConfig(overrides = {}) {
  const defaults = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'config/default.json'), 'utf8'),
  )
  const localPath = path.join(projectRoot, 'config/local.json')
  const local = fs.existsSync(localPath) ? JSON.parse(fs.readFileSync(localPath, 'utf8')) : {}
  const merged = {
    ...defaults,
    ...local,
    ...overrides,
    server: { ...defaults.server, ...(local.server ?? {}), ...(overrides.server ?? {}) },
    db: { ...defaults.db, ...(local.db ?? {}), ...(overrides.db ?? {}) },
    context: { ...defaults.context, ...(local.context ?? {}), ...(overrides.context ?? {}) },
    batch: { ...defaults.batch, ...(local.batch ?? {}), ...(overrides.batch ?? {}) },
    runtime: { ...defaults.runtime, ...(local.runtime ?? {}), ...(overrides.runtime ?? {}) },
    embedding: { ...defaults.embedding, ...(local.embedding ?? {}), ...(overrides.embedding ?? {}) },
    llm: { ...defaults.llm, ...(local.llm ?? {}), ...(overrides.llm ?? {}) },
  }
  merged.db.path = path.resolve(projectRoot, merged.db.path)
  merged.runtime.path = path.resolve(projectRoot, merged.runtime.path)
  merged.embedding.localModelPath = path.resolve(
    projectRoot,
    merged.embedding.localModelPath ?? 'data/models/qwen3-embedding-0.6b',
  )
  if (process.env.MEMORY_CORE_TOKEN) merged.server.token = process.env.MEMORY_CORE_TOKEN
  if (process.env.MEMORY_CORE_DB) merged.db.path = process.env.MEMORY_CORE_DB
  if (process.env.MEMORY_CORE_PORT) merged.server.port = Number(process.env.MEMORY_CORE_PORT)
  if (process.env.MEMORY_CORE_HOST) merged.server.host = process.env.MEMORY_CORE_HOST
  if (process.env.MEMORY_CORE_LLM === 'off') merged.llm.enabled = false
  return merged
}
